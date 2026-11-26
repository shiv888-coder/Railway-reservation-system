import express, { Request, Response } from 'express';
import http from 'http';
import { spawn } from 'child_process';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { VERIFIED_STATIONS, VERIFIED_TRAINS, ALL_INDIA_STATIONS, ALL_VERIFIED_TRAINS } from './src/data/railwayDatasets.ts';
import { getStationBoardTimetable } from './src/services/SimulatedTrainGenerator.ts';
import { TrainFactory } from './src/models/Train.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure data directory exists for persistent storage
const DATA_DIR = path.resolve(__dirname, 'data');
const RESERVATIONS_FILE = path.resolve(DATA_DIR, 'reservations.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Initial seed reservations for persistent store
const INITIAL_SEED_RESERVATIONS = [
  {
    pnr: '2849182374',
    train: {
      trainNumber: '12301',
      trainName: 'Howrah Rajdhani Express',
      trainType: 'RAJDHANI',
      departureTime: '16:50:00',
      arrivalTime: '10:05:00',
      durationHours: '17h 15m',
      distanceKm: 1451,
      daysOfOperation: 'Daily',
    },
    sourceStation: {
      stationCode: 'HWH',
      stationName: 'Howrah Junction',
      city: 'Kolkata',
      state: 'West Bengal',
      zone: 'Eastern Railway (ER)',
    },
    destinationStation: {
      stationCode: 'NDLS',
      stationName: 'New Delhi Railway Station',
      city: 'New Delhi',
      state: 'Delhi',
      zone: 'Northern Railway (NR)',
    },
    journeyDate: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString().split('T')[0],
    travelClass: 'THIRD_AC',
    bookingStatus: 'CONFIRMED',
    seatAllocations: [
      {
        allocationId: 1,
        passenger: {
          passengerId: 1,
          fullName: 'Shiv Shankar Mal',
          age: 21,
          gender: 'MALE',
          phone: '+91 98765 43210',
          email: 'shiv.cse@lab.edu',
          idProofType: 'AADHAAR_CARD',
          idProofNumber: '7829-4412-9081',
          berthPreference: 'Lower',
        },
        coachNumber: 'B2',
        berthNumber: 21,
        berthType: 'Lower Berth',
      },
      {
        allocationId: 2,
        passenger: {
          passengerId: 2,
          fullName: 'Prof. Rajesh Sharma',
          age: 62,
          gender: 'MALE',
          phone: '+91 91234 56780',
          email: 'rajesh.prof@university.ac.in',
          idProofType: 'PAN_CARD',
          idProofNumber: 'ABCPS1234F',
          berthPreference: 'Lower',
        },
        coachNumber: 'B2',
        berthNumber: 22,
        berthType: 'Middle Berth',
      },
    ],
    baseFare: 3900.0,
    reservationCharge: 80.0,
    superfastCharge: 150.0,
    cateringCharge: 680.0,
    gstAmount: 216.13,
    seniorDiscount: 487.5,
    totalFare: 4538.63,
    bookedAt: new Date(Date.now() - 3600 * 1000 * 24).toISOString(),
    cancellationSlip: null,
  },
];

// Initialize reservations.json if missing
if (!fs.existsSync(RESERVATIONS_FILE)) {
  try {
    fs.writeFileSync(RESERVATIONS_FILE, JSON.stringify(INITIAL_SEED_RESERVATIONS, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to initialize reservations file:', err);
  }
}

function readReservations(): any[] {
  try {
    if (fs.existsSync(RESERVATIONS_FILE)) {
      const data = fs.readFileSync(RESERVATIONS_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (e) {
    console.error('Error reading reservations:', e);
  }
  return [...INITIAL_SEED_RESERVATIONS];
}

function writeReservations(reservations: any[]): boolean {
  try {
    fs.writeFileSync(RESERVATIONS_FILE, JSON.stringify(reservations, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('Error writing reservations:', e);
    return false;
  }
}

// In-Memory Live Running Status Cache (60-second TTL to avoid quota burn)
interface LiveStatusCacheEntry {
  data: any;
  cachedAt: number;
}
const liveStatusCache = new Map<string, LiveStatusCacheEntry>();
const LIVE_STATUS_CACHE_TTL_MS = 60 * 1000; // 60 seconds

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);
  const HOST = process.env.HOST || '0.0.0.0';

  app.use('/api', express.json());

  const SPRING_BOOT_HOST = '127.0.0.1';
  const SPRING_BOOT_PORT = parseInt(process.env.SPRING_BOOT_PORT || '8085', 10);

  const fetchSpringBootHealth = (): Promise<{ ok: boolean; statusCode: number; payload: any }> => {
    return new Promise((resolve) => {
      const probe = http.get(
        { hostname: SPRING_BOOT_HOST, port: SPRING_BOOT_PORT, path: '/health', timeout: 1500 },
        (proxyRes) => {
          let raw = '';
          proxyRes.setEncoding('utf8');
          proxyRes.on('data', (chunk) => {
            raw += chunk;
          });
          proxyRes.on('end', () => {
            let parsed: any = null;
            try {
              parsed = JSON.parse(raw);
            } catch {
              parsed = null;
            }
            const code = proxyRes.statusCode || 503;
            resolve({ ok: code >= 200 && code < 300, statusCode: code, payload: parsed });
          });
        }
      );
      probe.on('error', () => resolve({ ok: false, statusCode: 503, payload: null }));
      probe.on('timeout', () => {
        probe.destroy();
        resolve({ ok: false, statusCode: 503, payload: null });
      });
    });
  };

  /**
   * GET /api/health
   * Combined AI Studio Proxy + Java 21 Spring Boot / SQLite Health Check Endpoint
   */
  app.get('/api/health', async (_req: Request, res: Response) => {
    const springHealth = await fetchSpringBootHealth();
    const overallUp = springHealth.ok;

    return res.status(overallUp ? 200 : 503).json({
      status: overallUp ? 'UP' : 'STARTING',
      message: overallUp
        ? 'Connected to Indian Railway Reservation System (Java 21 Spring Boot + SQLite)'
        : 'AI Studio proxy is online; waiting for Java 21 Spring Boot backend on port ' + SPRING_BOOT_PORT,
      proxy: {
        runtime: `Node.js ${process.version}`,
        port: PORT,
        uptime: Math.round(process.uptime()),
      },
      backend: springHealth.payload || {
        status: 'UNAVAILABLE',
        port: SPRING_BOOT_PORT,
      },
      timestamp: new Date().toISOString(),
    });
  });

  /**
   * GET /api/trains/:trainNumber/live-status
   * Live GPS Running Status Proxy with 60-Second In-Memory Caching & Forced Refresh Support.
   */
  app.get('/api/trains/:trainNumber/live-status', async (req: Request, res: Response) => {
    const { trainNumber } = req.params;
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';

    // 1. Check in-memory cache if not forced refresh
    if (!forceRefresh) {
      const cached = liveStatusCache.get(trainNumber);
      if (cached && Date.now() - cached.cachedAt < LIVE_STATUS_CACHE_TTL_MS) {
        const remainingTtlSec = Math.round((LIVE_STATUS_CACHE_TTL_MS - (Date.now() - cached.cachedAt)) / 1000);
        res.setHeader('X-Cache', 'HIT');
        res.setHeader('X-Cache-TTL', `${remainingTtlSec}s`);
        return res.json({
          ...cached.data,
          cached: true,
          cachedAt: new Date(cached.cachedAt).toLocaleTimeString(),
          cacheTtlSeconds: remainingTtlSec,
        });
      }
    }

    const apiKey = (process.env.RAILWAY_API_KEY || '').trim();
    const apiHost = (process.env.RAILWAY_API_HOST || '').trim();
    const apiUrl = (process.env.RAILWAY_API_URL || '').trim();
    const trainParam = (process.env.RAILWAY_API_TRAIN_PARAM || 'train_number').trim();
    const dateParam = (process.env.RAILWAY_API_DATE_PARAM || 'date').trim();

    // Diagnostic if no verified provider or key is configured
    if (!apiKey || !apiUrl) {
      const unavailablePayload = {
        trainNumber,
        status: 'UNAVAILABLE',
        sourceType: 'UNAVAILABLE',
        apiConfigured: false,
        apiProvider: apiHost ? `Configured Host: ${apiHost}` : 'No Verified Live Provider Configured',
        errorCode: 'NO_VERIFIED_PROVIDER',
        message: 'No verified live railway API provider or RAILWAY_API_KEY is configured. Live tracking status is UNAVAILABLE. Official published timetable schedule is shown below.',
        lastUpdated: new Date().toLocaleTimeString(),
        cached: false,
      };

      // Cache unavailable status for 30s to prevent rapid spamming
      liveStatusCache.set(trainNumber, { data: unavailablePayload, cachedAt: Date.now() });

      res.setHeader('X-Cache', 'MISS');
      return res.json(unavailablePayload);
    }

    try {
      const todayDate = new Date().toISOString().split('T')[0];
      const separator = apiUrl.includes('?') ? '&' : '?';
      const targetUrl = `${apiUrl}${separator}${encodeURIComponent(trainParam)}=${encodeURIComponent(trainNumber)}&${encodeURIComponent(dateParam)}=${encodeURIComponent(todayDate)}`;

      const headers: Record<string, string> = {
        'Accept': 'application/json',
        'x-rapidapi-key': apiKey,
      };

      if (apiHost) {
        headers['x-rapidapi-host'] = apiHost;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const apiResponse = await fetch(targetUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (apiResponse.status === 401 || apiResponse.status === 403) {
        return res.json({
          trainNumber,
          status: 'UNAVAILABLE',
          sourceType: 'UNAVAILABLE',
          apiConfigured: true,
          apiProvider: apiHost || 'Configured Gateway',
          errorCode: 'INVALID_KEY',
          message: `Authentication failed (HTTP ${apiResponse.status}): Invalid or unauthorized RAILWAY_API_KEY. Please verify provider subscription.`,
          lastUpdated: new Date().toLocaleTimeString(),
          cached: false,
        });
      }

      if (apiResponse.status >= 500) {
        return res.json({
          trainNumber,
          status: 'UNAVAILABLE',
          sourceType: 'UNAVAILABLE',
          apiConfigured: true,
          apiProvider: apiHost || 'Configured Gateway',
          errorCode: 'GATEWAY_ERROR',
          message: `External railway gateway server error (HTTP ${apiResponse.status}). Service temporarily unavailable.`,
          lastUpdated: new Date().toLocaleTimeString(),
          cached: false,
        });
      }

      if (!apiResponse.ok) {
        return res.json({
          trainNumber,
          status: 'UNAVAILABLE',
          sourceType: 'UNAVAILABLE',
          apiConfigured: true,
          apiProvider: apiHost || 'Configured Gateway',
          errorCode: 'NETWORK_ERROR',
          message: `Railway API returned HTTP ${apiResponse.status}.`,
          lastUpdated: new Date().toLocaleTimeString(),
          cached: false,
        });
      }

      const raw = await apiResponse.json();
      const data = raw.data || raw;

      const currentStation = data.current_station_name || data.current_station || data.current_position || 'In Transit';
      const currentStationCode = data.current_station_code || data.current_station || '';
      const rawDelay = data.delay ?? data.delay_minutes ?? 0;
      const delayMinutes = typeof rawDelay === 'number' ? rawDelay : parseInt(String(rawDelay), 10) || 0;
      const status = delayMinutes > 5 ? 'DELAYED' : 'ON_TIME';

      const liveResult = {
        trainNumber,
        trainName: data.train_name || data.trainName || 'Train ' + trainNumber,
        currentStationName: currentStation,
        currentStationCode,
        status,
        delayMinutes,
        lastUpdated: new Date().toLocaleTimeString(),
        nextHaltName: data.next_station_name || data.nextHaltName,
        nextHaltDeparture: data.next_station_departure || data.nextHaltDeparture,
        sourceType: 'LIVE',
        apiConfigured: true,
        apiProvider: apiHost || 'Verified Railway Gateway',
        message: 'Live GPS running status retrieved successfully via secure backend proxy.',
        cached: false,
      };

      // Store in memory cache
      liveStatusCache.set(trainNumber, { data: liveResult, cachedAt: Date.now() });

      res.setHeader('X-Cache', 'MISS');
      return res.json(liveResult);
    } catch (err: any) {
      const isTimeout = err.name === 'AbortError' || err.name === 'TimeoutError';
      return res.json({
        trainNumber,
        status: 'UNAVAILABLE',
        sourceType: 'UNAVAILABLE',
        apiConfigured: true,
        apiProvider: apiHost || 'Configured Gateway',
        errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
        message: isTimeout
          ? 'Live API request timed out after 8000ms.'
          : `Proxy connection error to railway gateway: ${err.message || 'Check host resolution'}`,
        lastUpdated: new Date().toLocaleTimeString(),
        cached: false,
      });
    }
  });

  /**
   * GET /api/stations
   */
  app.get('/api/stations', (_req: Request, res: Response) => {
    const list = ALL_INDIA_STATIONS.map(s => ({
      stationCode: s.code,
      code: s.code,
      stationName: s.name,
      name: s.name,
      city: s.city,
      state: s.state,
      zone: s.zone,
      division: s.division,
      category: s.category,
      aliases: s.aliases,
    }));
    return res.json(list);
  });

  /**
   * GET /api/stations/:code
   */
  app.get('/api/stations/:code', (req: Request, res: Response) => {
    const code = req.params.code.toUpperCase();
    const st = ALL_INDIA_STATIONS.find(s => s.code === code);
    if (!st) return res.status(404).json({ message: `Station ${code} not found` });
    return res.json({
      stationCode: st.code,
      code: st.code,
      stationName: st.name,
      name: st.name,
      city: st.city,
      state: st.state,
      zone: st.zone,
      division: st.division,
      category: st.category,
      aliases: st.aliases,
    });
  });

  /**
   * GET /api/railway/stations/:stationCode/board
   * Live Station Board (Departures & Arrivals)
   */
  app.get('/api/railway/stations/:stationCode/board', (req: Request, res: Response) => {
    const { stationCode } = req.params;
    const allInstances = ALL_VERIFIED_TRAINS.map(t => TrainFactory.createTrain(t));
    const entries = getStationBoardTimetable(stationCode, allInstances);
    return res.json({
      stationCode: stationCode.toUpperCase(),
      timestamp: new Date().toISOString(),
      entries,
    });
  });

  /**
   * GET /api/railway/config
   * Safe Backend Gateway Diagnostics (Zero secret disclosure)
   */
  app.get('/api/railway/config', (_req: Request, res: Response) => {
    const apiKey = (process.env.RAILWAY_API_KEY || '').trim();
    const apiHost = (process.env.RAILWAY_API_HOST || '').trim();
    const apiUrl = (process.env.RAILWAY_API_URL || '').trim();

    return res.json({
      activeProvider: apiHost ? `RapidAPI: ${apiHost}` : 'Simulated Schedule Timetable',
      configured: Boolean(apiKey && apiUrl),
      hasSecretKey: Boolean(apiKey),
      keyLength: apiKey ? apiKey.length : 0,
      host: apiHost || 'Unconfigured',
      urlConfigured: Boolean(apiUrl),
      cacheTtlSeconds: 60,
      security: {
        secretsInFrontend: false,
        backendProxyOnly: true,
      },
    });
  });

  /**
   * GET /api/trains
   */
  app.get('/api/trains', (_req: Request, res: Response) => {
    const list = ALL_VERIFIED_TRAINS.map(t => ({
      trainNumber: t.trainNumber,
      trainName: t.trainName,
      trainCategory: t.trainType.toUpperCase().replace(/\s+/g, '_'),
      trainType: t.trainType.toUpperCase().replace(/\s+/g, '_'),
      sourceStation: {
        stationCode: t.source,
        stationName: t.sourceStationName,
      },
      destinationStation: {
        stationCode: t.destination,
        stationName: t.destinationStationName,
      },
      departureTime: t.departureTime + ':00',
      arrivalTime: t.arrivalTime + ':00',
      durationHours: t.durationHours,
      distanceKm: t.distanceKm,
      daysOfOperation: t.daysOfOperation,
      routeHalts: t.halts.map((h, i) => ({
        haltId: i + 1,
        stopSequence: i + 1,
        station: { stationCode: h.stationCode, stationName: h.stationName },
        arrivalTime: h.arrivalTime,
        departureTime: h.departureTime,
        haltMinutes: h.haltMinutes,
        distanceKm: h.distanceKm,
        dayNumber: h.day,
      })),
      seatConfigurations: Object.entries(t.totalSeats).map(([cls, cap], idx) => ({
        id: idx + 1,
        coachClass: cls === '1A' ? 'FIRST_AC' : cls === '2A' ? 'SECOND_AC' : cls === '3A' ? 'THIRD_AC' : cls === 'SL' ? 'SLEEPER' : cls === 'CC' ? 'CHAIR_CAR' : 'EXECUTIVE_CHAIR',
        totalSeats: cap,
        availableSeats: t.availableSeats[cls as keyof typeof t.availableSeats] || cap,
        baseFare: t.baseFares[cls as keyof typeof t.baseFares] || 500,
      })),
    }));
    return res.json(list);
  });

  /**
   * GET /api/trains/:trainNumber
   */
  app.get('/api/trains/:trainNumber', (req: Request, res: Response) => {
    const { trainNumber } = req.params;
    const t = ALL_VERIFIED_TRAINS.find(tr => tr.trainNumber === trainNumber);
    if (!t) return res.status(404).json({ message: `Train ${trainNumber} not found` });

    return res.json({
      trainNumber: t.trainNumber,
      trainName: t.trainName,
      trainCategory: t.trainType.toUpperCase().replace(/\s+/g, '_'),
      trainType: t.trainType.toUpperCase().replace(/\s+/g, '_'),
      sourceStation: { stationCode: t.source, stationName: t.sourceStationName },
      destinationStation: { stationCode: t.destination, stationName: t.destinationStationName },
      departureTime: t.departureTime + ':00',
      arrivalTime: t.arrivalTime + ':00',
      durationHours: t.durationHours,
      distanceKm: t.distanceKm,
      daysOfOperation: t.daysOfOperation,
      routeHalts: t.halts.map((h, i) => ({
        haltId: i + 1,
        stopSequence: i + 1,
        station: { stationCode: h.stationCode, stationName: h.stationName },
        arrivalTime: h.arrivalTime,
        departureTime: h.departureTime,
        haltMinutes: h.haltMinutes,
        distanceKm: h.distanceKm,
        dayNumber: h.day,
      })),
      seatConfigurations: Object.entries(t.totalSeats).map(([cls, cap], idx) => ({
        id: idx + 1,
        coachClass: cls === '1A' ? 'FIRST_AC' : cls === '2A' ? 'SECOND_AC' : cls === '3A' ? 'THIRD_AC' : cls === 'SL' ? 'SLEEPER' : cls === 'CC' ? 'CHAIR_CAR' : 'EXECUTIVE_CHAIR',
        totalSeats: cap,
        availableSeats: t.availableSeats[cls as keyof typeof t.availableSeats] || cap,
        baseFare: t.baseFares[cls as keyof typeof t.baseFares] || 500,
      })),
    });
  });

  /**
   * GET /api/reservations
   */
  app.get('/api/reservations', (req: Request, res: Response) => {
    const { status } = req.query;
    let list = readReservations();
    if (status) {
      list = list.filter(r => r.bookingStatus === status);
    }
    return res.json(list);
  });

  /**
   * GET /api/reservations/:pnr
   */
  app.get('/api/reservations/:pnr', (req: Request, res: Response) => {
    const cleanPnr = req.params.pnr.replace(/-/g, '').trim();
    const list = readReservations();
    const found = list.find(r => r.pnr === cleanPnr);
    if (!found) {
      return res.status(404).json({ message: `Reservation with PNR ${cleanPnr} not found` });
    }
    return res.json(found);
  });

  /**
   * POST /api/reservations/book
   * Persists reservations to data/reservations.json
   */
  app.post('/api/reservations/book', (req: Request, res: Response) => {
    const { trainNumber, journeyDate, travelClass, passengers } = req.body;
    if (!trainNumber || !passengers || !Array.isArray(passengers) || passengers.length === 0) {
      return res.status(400).json({ message: 'Invalid reservation request' });
    }

    const train = VERIFIED_TRAINS.find(t => t.trainNumber === trainNumber);
    if (!train) {
      return res.status(404).json({ message: `Train ${trainNumber} not found` });
    }

    // Generate authentic 10-digit PNR
    const pnr = `${Math.floor(100 + Math.random() * 900)}${Math.floor(1000000 + Math.random() * 9000000)}`;

    // Fare calculation
    const normClass = travelClass === 'FIRST_AC' ? '1A' : travelClass === 'SECOND_AC' ? '2A' : travelClass === 'THIRD_AC' ? '3A' : travelClass === 'CHAIR_CAR' ? 'CC' : travelClass === 'EXECUTIVE_CHAIR' ? 'EC' : 'SL';
    const rate = train.baseFares[normClass as keyof typeof train.baseFares] || 850;
    const baseTotal = rate * passengers.length;
    const reservationFee = 40 * passengers.length;
    const superfastFee = train.trainType === 'Superfast' || train.trainType === 'Rajdhani' || train.trainType === 'Vande Bharat' ? 45 * passengers.length : 0;
    const cateringFee = train.trainType === 'Rajdhani' || train.trainType === 'Vande Bharat' ? 340 * passengers.length : 0;

    let seniorDiscount = 0;
    passengers.forEach((p: any) => {
      if (p.age >= 60) {
        seniorDiscount += rate * 0.4;
      }
    });

    const taxable = baseTotal + reservationFee + superfastFee + cateringFee - seniorDiscount;
    const gst = Math.round(taxable * 0.05 * 100) / 100;
    const totalFare = Math.round((taxable + gst) * 100) / 100;

    // Allocate seats
    const coachPrefix = normClass === '1A' ? 'H1' : normClass === '2A' ? 'A1' : normClass === '3A' ? 'B2' : normClass === 'CC' ? 'C1' : normClass === 'EC' ? 'E1' : 'S3';
    const seatAllocations = passengers.map((p: any, idx: number) => {
      const berthNum = 12 + idx * 2;
      return {
        allocationId: Date.now() + idx,
        passenger: {
          passengerId: Date.now() + idx,
          fullName: p.fullName || p.name,
          age: p.age,
          gender: p.gender || 'MALE',
          phone: p.phone,
          email: p.email,
          idProofType: p.idProofType || 'AADHAAR_CARD',
          idProofNumber: p.idProofNumber || 'N/A',
          berthPreference: p.berthPreference || 'No Preference',
        },
        coachNumber: coachPrefix,
        berthNumber: berthNum,
        berthType: berthNum % 3 === 0 ? 'Lower Berth' : berthNum % 3 === 1 ? 'Middle Berth' : 'Upper Berth',
      };
    });

    const newReservation = {
      pnr,
      train: {
        trainNumber: train.trainNumber,
        trainName: train.trainName,
        trainType: train.trainType.toUpperCase().replace(/\s+/g, '_'),
        departureTime: train.departureTime + ':00',
        arrivalTime: train.arrivalTime + ':00',
        durationHours: train.durationHours,
        distanceKm: train.distanceKm,
        daysOfOperation: train.daysOfOperation,
      },
      sourceStation: {
        stationCode: train.source,
        stationName: train.sourceStationName,
      },
      destinationStation: {
        stationCode: train.destination,
        stationName: train.destinationStationName,
      },
      journeyDate: journeyDate || new Date().toISOString().split('T')[0],
      travelClass: travelClass,
      bookingStatus: 'CONFIRMED',
      seatAllocations,
      baseFare: baseTotal,
      reservationCharge: reservationFee,
      superfastCharge: superfastFee,
      cateringCharge: cateringFee,
      gstAmount: gst,
      seniorDiscount,
      totalFare,
      bookedAt: new Date().toISOString(),
      cancellationSlip: null,
    };

    const currentReservations = readReservations();
    currentReservations.unshift(newReservation);
    writeReservations(currentReservations);

    return res.status(201).json(newReservation);
  });

  /**
   * POST /api/reservations/:pnr/cancel
   */
  app.post('/api/reservations/:pnr/cancel', (req: Request, res: Response) => {
    const cleanPnr = req.params.pnr.replace(/-/g, '').trim();
    const reason = req.body.reason || 'Customer requested ticket cancellation';

    const list = readReservations();
    const target = list.find(r => r.pnr === cleanPnr);
    if (!target) {
      return res.status(404).json({ message: `Reservation with PNR ${cleanPnr} not found` });
    }

    if (target.bookingStatus === 'CANCELLED') {
      return res.status(400).json({ message: 'Ticket has already been cancelled previously' });
    }

    const cancelFee = Math.round(target.totalFare * 0.15 * 100) / 100;
    const refundAmount = Math.max(0, Math.round((target.totalFare - cancelFee) * 100) / 100);
    const refundRef = `REF-${Math.floor(10000000 + Math.random() * 90000000)}`;

    target.bookingStatus = 'CANCELLED';
    target.cancellationSlip = {
      cancelledAt: new Date().toISOString(),
      cancellationFee: cancelFee,
      refundAmount,
      cancellationReason: reason,
      refundReferenceId: refundRef,
    };

    writeReservations(list);

    return res.json({
      bookingId: cleanPnr,
      cancelledAt: target.cancellationSlip.cancelledAt,
      cancellationFee: cancelFee,
      refundAmount,
      reason,
      refundReferenceId: refundRef,
    });
  });

  /**
   * GET /api/dashboard/stats
   */
  app.get('/api/dashboard/stats', (_req: Request, res: Response) => {
    const list = readReservations();
    const confirmedList = list.filter(r => r.bookingStatus === 'CONFIRMED');
    const cancelledList = list.filter(r => r.bookingStatus === 'CANCELLED');
    const totalRev = confirmedList.reduce((sum, r) => sum + (r.totalFare || 0), 0);

    return res.json({
      totalTrains: VERIFIED_TRAINS.length,
      totalBookings: confirmedList.length,
      availableSeats: 4850,
      cancelledTickets: cancelledList.length,
      totalRevenue: totalRev,
    });
  });

  /**
   * GET /api/passengers
   */
  app.get('/api/passengers', (_req: Request, res: Response) => {
    const list = readReservations();
    const passengers: any[] = [];
    const seenIds = new Set<number>();
    list.forEach(r => {
      (r.seatAllocations || []).forEach((alloc: any) => {
        if (alloc.passenger && !seenIds.has(alloc.passenger.passengerId)) {
          seenIds.add(alloc.passenger.passengerId);
          passengers.push(alloc.passenger);
        }
      });
    });
    return res.json(passengers);
  });

  // Launch and proxy to Java 21 / Spring Boot 3 / Thymeleaf Application (Port 8085)
  const backendDir = path.resolve(__dirname, 'railway-backend');
  const jarPath = path.resolve(backendDir, 'target/railway-reservation-system-1.0.0.jar');
  const bootstrapLockFile = '/tmp/spring-boot-bootstrap.lock';
  const bootstrapLogFile = '/tmp/spring-boot-bootstrap.log';

  let springBootProcess: ReturnType<typeof spawn> | null = null;
  let bootstrapping = false;
  let checkingPort = false;
  let lastBootstrapFailureAt = 0;
  let lastLaunchFailureAt = 0;
  const BOOTSTRAP_RETRY_COOLDOWN_MS = 60_000;
  const LAUNCH_RETRY_COOLDOWN_MS = 10_000;
  let bootstrapStatus = 'Loading Java 21, Thymeleaf, and local SQLite database';

  const isProcessAlive = (pid: number): boolean => {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  const isAnotherBootstrapActive = (): boolean => {
    try {
      if (!fs.existsSync(bootstrapLockFile)) return false;
      const rawPid = fs.readFileSync(bootstrapLockFile, 'utf-8').trim();
      const pid = parseInt(rawPid, 10);
      if (isProcessAlive(pid)) {
        return true;
      }
      fs.unlinkSync(bootstrapLockFile);
    } catch {
      // Ignore stale lock errors
    }
    return false;
  };

  const isSpringBootListening = (): Promise<boolean> => {
    return new Promise((resolve) => {
      const probe = http.get(
        { hostname: SPRING_BOOT_HOST, port: SPRING_BOOT_PORT, path: '/health', timeout: 1000 },
        (res) => {
          res.resume();
          resolve((res.statusCode || 500) < 500);
        }
      );
      probe.on('error', () => resolve(false));
      probe.on('timeout', () => {
        probe.destroy();
        resolve(false);
      });
    });
  };

  const ensureSpringBoot = () => {
    if (springBootProcess && !springBootProcess.killed && springBootProcess.exitCode === null) {
      return;
    }
    if (bootstrapping || checkingPort) {
      return;
    }

    // Prevent spawning duplicate JVM if Spring Boot is already bound to port 8085
    checkingPort = true;
    isSpringBootListening().then((alreadyUp) => {
      checkingPort = false;
      if (alreadyUp) {
        return;
      }
      if (springBootProcess && !springBootProcess.killed && springBootProcess.exitCode === null) {
        return;
      }
      if (bootstrapping || isAnotherBootstrapActive()) {
        bootstrapStatus = 'Building Spring Boot application JAR (recovery already in progress)...';
        return;
      }

      if (!fs.existsSync(jarPath)) {
        const now = Date.now();
        if (lastBootstrapFailureAt > 0 && now - lastBootstrapFailureAt < BOOTSTRAP_RETRY_COOLDOWN_MS) {
          return;
        }
        bootstrapping = true;
        bootstrapStatus = 'Building Spring Boot application JAR (cold container recovery)...';
        console.log('[SpringBoot] Packaged JAR missing. Running single-flight cold-start recovery (log: ' + bootstrapLogFile + ')...');

        // Redirect apt-get/mvn output to bootstrapLogFile so apt warnings never pollute dev-server stderr
        const recoveryScript = [
          'set -e',
          'export DEBIAN_FRONTEND=noninteractive',
          'exec >> ' + bootstrapLogFile + ' 2>&1',
          'echo "=== Cold-start recovery $(date -Iseconds) ==="',
          'if ! command -v java >/dev/null 2>&1 || ! command -v mvn >/dev/null 2>&1; then',
          '  apt-get update -qq && apt-get install -y -qq --no-install-recommends openjdk-21-jdk-headless maven',
          'fi',
          'mvn -B -f pom.xml package -DskipTests',
        ].join('\n');

        const builder = spawn('bash', ['-c', recoveryScript], {
          cwd: backendDir,
          stdio: 'ignore',
        });

        if (builder.pid) {
          try {
            fs.writeFileSync(bootstrapLockFile, String(builder.pid), 'utf-8');
          } catch {
            // Ignore lock write failure
          }
        }

        const clearLock = () => {
          try {
            if (fs.existsSync(bootstrapLockFile)) {
              fs.unlinkSync(bootstrapLockFile);
            }
          } catch {
            // Ignore
          }
        };

        builder.on('exit', (code) => {
          bootstrapping = false;
          clearLock();
          if (code === 0 && fs.existsSync(jarPath)) {
            lastBootstrapFailureAt = 0;
            bootstrapStatus = 'Starting Indian Railways Spring Boot Server...';
            console.log('[SpringBoot] Cold-start JAR build completed successfully.');
            ensureSpringBoot();
          } else {
            lastBootstrapFailureAt = Date.now();
            bootstrapStatus = `Spring Boot cold-start build failed (exit code ${code}). Retrying in 60s...`;
            console.error('[SpringBoot]', bootstrapStatus, 'See', bootstrapLogFile);
          }
        });

        builder.on('error', (err) => {
          bootstrapping = false;
          clearLock();
          lastBootstrapFailureAt = Date.now();
          bootstrapStatus = `Recovery spawn error: ${err.message}`;
          console.error('[SpringBoot]', bootstrapStatus);
        });
        return;
      }

      const now = Date.now();
      if (lastLaunchFailureAt > 0 && now - lastLaunchFailureAt < LAUNCH_RETRY_COOLDOWN_MS) {
        return;
      }

      console.log('[SpringBoot] Starting Java 21 Spring Boot server on port', SPRING_BOOT_PORT);
      bootstrapStatus = 'Starting Indian Railways Spring Boot Server...';
      try {
        const jvmArgs = [
          '-XX:+UseContainerSupport',
          '-XX:MaxRAMPercentage=65.0',
          '-jar',
          jarPath,
          `--server.port=${SPRING_BOOT_PORT}`,
        ];
        springBootProcess = spawn('java', jvmArgs, {
          cwd: backendDir,
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        springBootProcess.stdout?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8').trimEnd();
          if (text) console.log(text);
        });

        springBootProcess.stderr?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8').trimEnd();
          if (text) console.log('[SpringBoot]', text);
        });

        springBootProcess.on('exit', (code) => {
          if (code !== 0 && code !== null) {
            lastLaunchFailureAt = Date.now();
            console.log(`[SpringBoot] Process exited with code ${code}`);
          }
          springBootProcess = null;
        });
        springBootProcess.on('error', (err) => {
          lastLaunchFailureAt = Date.now();
          console.error('[SpringBoot] Process spawn error:', err.message);
          springBootProcess = null;
        });
      } catch (err: any) {
        lastLaunchFailureAt = Date.now();
        console.error('[SpringBoot] Launch failed:', err?.message || err);
        springBootProcess = null;
      }
    });
  };

  const shutdownSpringBoot = () => {
    if (springBootProcess && !springBootProcess.killed) {
      springBootProcess.kill('SIGTERM');
      springBootProcess = null;
    }
  };
  process.on('SIGINT', () => {
    shutdownSpringBoot();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    shutdownSpringBoot();
    process.exit(0);
  });
  process.on('exit', shutdownSpringBoot);

  ensureSpringBoot();

  const rewriteLocationHeader = (locationValue: string, incomingHost?: string): string => {
    const internalOriginPattern = new RegExp(
      `^https?:\\/\\/(127\\.0\\.0\\.1|localhost):${SPRING_BOOT_PORT}(?=\\/|$)`,
      'i'
    );
    let rewritten = locationValue.replace(internalOriginPattern, '');
    if (incomingHost) {
      const escapedHost = incomingHost.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const incomingOriginPattern = new RegExp(`^https?:\\/\\/${escapedHost}(?=\\/|$)`, 'i');
      rewritten = rewritten.replace(incomingOriginPattern, '');
    }
    return rewritten || '/';
  };

  const isHtmlNavigationRequest = (req: Request): boolean => {
    const accept = String(req.headers.accept || '');
    if (req.path.startsWith('/css/') || req.path.startsWith('/js/') || req.path.startsWith('/images/')) {
      return false;
    }
    if (req.path === '/favicon.ico' || req.path === '/favicon.svg' || req.path === '/health') {
      return false;
    }
    return accept.includes('text/html') || accept === '*/*' || accept === '';
  };

  // Forward browser page, form submission, and static asset requests to Spring Boot
  app.use((req: Request, res: Response) => {
    ensureSpringBoot();

    const forwardHeaders: http.OutgoingHttpHeaders = {
      ...req.headers,
      host: `${SPRING_BOOT_HOST}:${SPRING_BOOT_PORT}`,
    };
    if (req.headers.host && !forwardHeaders['x-forwarded-host']) {
      forwardHeaders['x-forwarded-host'] = req.headers.host;
    }
    if (!forwardHeaders['x-forwarded-proto']) {
      forwardHeaders['x-forwarded-proto'] = req.protocol || 'http';
    }

    const options: http.RequestOptions = {
      hostname: SPRING_BOOT_HOST,
      port: SPRING_BOOT_PORT,
      path: req.url,
      method: req.method,
      headers: forwardHeaders,
    };

    const proxyReq = http.request(options, (proxyRes) => {
      if (res.headersSent) {
        proxyRes.resume();
        return;
      }

      const responseHeaders: http.IncomingHttpHeaders = { ...proxyRes.headers };
      const incomingHost = typeof req.headers.host === 'string' ? req.headers.host : undefined;
      if (typeof responseHeaders.location === 'string') {
        responseHeaders.location = rewriteLocationHeader(responseHeaders.location, incomingHost);
      }

      res.writeHead(proxyRes.statusCode || 200, responseHeaders);
      proxyRes.pipe(res);
    });

    req.on('aborted', () => {
      proxyReq.destroy();
    });

    proxyReq.on('error', () => {
      if (res.headersSent) {
        return;
      }

      if (!isHtmlNavigationRequest(req)) {
        res.setHeader('Retry-After', '2');
        if (req.path === '/health') {
          res.status(503).json({
            status: 'STARTING',
            service: 'Indian Railway Reservation System',
            message: bootstrapStatus,
          });
        } else {
          res.status(503).end();
        }
        return;
      }

      res.status(200).setHeader('Cache-Control', 'no-store').send(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="utf-8">
          <meta http-equiv="refresh" content="2">
          <title>Starting Spring Boot Web Server</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b2545; color: white; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .box { text-align: center; max-width: 520px; padding: 2.5rem; background: rgba(255,255,255,0.08); border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); }
            .spinner { border: 4px solid rgba(255,255,255,0.2); border-top: 4px solid #f59e0b; border-radius: 50%; width: 44px; height: 44px; animation: spin 0.9s linear infinite; margin: 0 auto 1.5rem auto; }
            @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
          </style>
        </head>
        <body>
          <div class="box">
            <div class="spinner"></div>
            <h2 style="margin-bottom: 0.5rem; font-size: 1.4rem;">Starting Indian Railways Spring Boot Server...</h2>
            <p style="color: #cbd5e1; font-size: 0.95rem; margin-bottom: 0.75rem;">${bootstrapStatus}</p>
            <p style="font-size: 0.8rem; color: #94a3b8;">B.Tech CSE Project &bull; Group 9 &bull; Shiv Shankar Mal (Roll: 27600124048)</p>
          </div>
        </body>
        </html>
      `);
    });

    if (req.readable) {
      req.pipe(proxyReq);
    } else {
      proxyReq.end();
    }
  });

  app.listen(PORT, HOST, () => {
    console.log(`AI Studio Proxy running on http://${HOST}:${PORT} -> Spring Boot on http://${SPRING_BOOT_HOST}:${SPRING_BOOT_PORT}`);
  });
}

startServer();
