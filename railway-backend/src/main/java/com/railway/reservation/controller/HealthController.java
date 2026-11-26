package com.railway.reservation.controller;

import com.railway.reservation.service.StationService;
import com.railway.reservation.service.TrainSearchService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Lightweight health check endpoint for Render and standalone production monitoring.
 * Verifies SQLite JDBC connectivity without exposing secrets or filesystem paths.
 */
@RestController
public class HealthController {

    private final StationService stationService;
    private final TrainSearchService trainSearchService;

    public HealthController(StationService stationService, TrainSearchService trainSearchService) {
        this.stationService = stationService;
        this.trainSearchService = trainSearchService;
    }

    @GetMapping("/health")
    public ResponseEntity<Map<String, Object>> health() {
        Map<String, Object> body = new LinkedHashMap<>();
        try {
            int stations = stationService.getTotalStationsCount();
            int trains = trainSearchService.getAllTrains().size();
            body.put("status", "UP");
            body.put("service", "Indian Railway Reservation System");
            body.put("database", "SQLite (JDBC Connected)");
            body.put("stationsLoaded", stations);
            body.put("trainsLoaded", trains);
            body.put("timestamp", Instant.now().toString());
            return ResponseEntity.ok(body);
        } catch (Exception ex) {
            body.put("status", "DOWN");
            body.put("service", "Indian Railway Reservation System");
            body.put("database", "UNAVAILABLE");
            body.put("timestamp", Instant.now().toString());
            return ResponseEntity.status(503).body(body);
        }
    }

    @GetMapping("/favicon.ico")
    public ResponseEntity<Void> favicon() {
        return ResponseEntity.noContent().build();
    }
}
