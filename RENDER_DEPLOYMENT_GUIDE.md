# Render Deployment Guide — Indian Railway Reservation System

**Project:** Indian Railway Reservation System (Web Edition)  
**Student:** Shiv Shankar Mal | **Roll No:** 27600124048 | **Group:** 9 (B.Tech CSE)  
**Stack:** Java 21 LTS, Spring Boot 3.2.4, Thymeleaf, JDBC DAO, SQLite 3.45.2, Apache Maven  
**Target Hosting Platform:** [Render](https://render.com) (Docker Web Service)  

> **Status:** Prepared and verified for deployment. **Not yet deployed** — follow the steps below after approving Stage 5.

---

## 1. Architecture on Render (Independent of AI Studio & `server.ts`)

When deployed to Render using the root `Dockerfile`:
- Render builds and runs **only the Java 21 / Spring Boot 3.2.4 / Thymeleaf application** inside a minimal `eclipse-temurin:21-jre-jammy` container.
- **`server.ts`, Node.js, Vite, and Google AI Studio are NOT used on Render.**
- Spring Boot binds directly to `0.0.0.0:${PORT}` (Render automatically injects `PORT=10000`).
- All 13 Thymeleaf pages, static CSS (`/css/railway-theme.css`), BCrypt admin authentication, and the `/health` check endpoint are served directly by embedded Tomcat behind Render's HTTPS reverse proxy.

---

## 2. CRITICAL: SQLite Persistence Limitation on Render Free vs. Neon PostgreSQL

Before deploying, review how database storage behaves on Render:

### 2.1 Render Free Tier + Current SQLite (`railway.db`)
- **Filesystem is Ephemeral:** Render Free web services **do not support Persistent Disks** and spin down after **15 minutes of inactivity**.
- **Impact:** Whenever the Render Free container spins down, restarts, or redeploys:
  - The container filesystem (`/app/data/railway.db`) is **wiped clean**.
  - On next startup, `DatabaseManager` automatically recreates the schema and re-seeds the 367 stations, 38 trains, 254 halts, 234 tariffs, and 234 seat quotas from the bundled CSV files.
  - **Any online bookings, generated PNRs, passengers, and cancellations created during a previous session are LOST.**
- **When SQLite on Render Free is acceptable:** Only for short live classroom demos where temporary bookings during an active session are sufficient.

### 2.2 Comparing Persistence Options for Render

| Option | Monthly Cost | Booking Persistence Across Restarts/Redeploys | Code Changes Needed | Recommendation |
| :--- | :--- | :--- | :--- | :--- |
| **A. Render Free + SQLite (Current)** | **$0/month** | **NO** (resets on spin-down after 15m idle or redeploy) | None (Ready now) | Suitable only for temporary live demo |
| **B. Render Starter + Persistent Disk + SQLite** | **~$7.25/month** ($7 Starter + $0.25/GB disk) | **YES** (mount disk at `/var/data`, set `RAILWAY_DB_PATH=/var/data/railway.db`) | None (Ready now) | Simplest persistent SQLite option (paid) |
| **C. Render Free + Neon PostgreSQL (Free Tier)** | **$0/month** (Render Free + Neon Free 0.5 GB Postgres) | **YES** (permanent cloud PostgreSQL database across spin-downs & redeploys) | Approved JDBC migration (PostgreSQL driver + schema adaptation in DAOs) | **Recommended for permanent $0/month online bookings** |

> **Important:** Per your instructions, **the database has NOT been migrated to Neon PostgreSQL yet.** The project remains 100% SQLite JDBC until you explicitly approve a PostgreSQL migration.

---

## 3. Pre-Deployment Checklist (GitHub Repository)

1. Ensure the following files are committed and pushed to your GitHub repository (`main` branch):
   - `/Dockerfile`
   - `/.dockerignore`
   - `/.env.example`
   - `/railway-backend/pom.xml`
   - `/railway-backend/src/**` (all Java sources, Thymeleaf templates, CSS, CSV datasets, SQL schema)
2. Verify `.gitignore` excludes `.env`, `railway-backend/target/`, `node_modules/`, and local `.db` runtime files so no local secrets or temporary artifacts are committed.

---

## 4. Render Web Service Setup (Step-by-Step)

### Step 1: Connect GitHub Repository
1. Log in to [https://dashboard.render.com](https://dashboard.render.com).
2. Click **New +** -> **Web Service**.
3. Select **Build and deploy from a Git repository** -> **Next**.
4. Connect your GitHub account and select your Railway Reservation System repository.

### Step 2: Configure Service Settings

| Setting | Value |
| :--- | :--- |
| **Name** | `indian-railway-reservation-system` (or your preferred name) |
| **Region** | `Singapore` (closest to India for lowest latency) |
| **Branch** | `main` |
| **Root Directory** | *(leave blank / `.`)* |
| **Runtime** | **Docker** |
| **Dockerfile Path** | `./Dockerfile` |
| **Docker Build Context Directory** | `.` |
| **Instance Type** | **Free** (512 MB RAM, 0.1 CPU) — or **Starter** if adding Persistent Disk |

### Step 3: Configure Health Check
Under **Advanced** -> **Health Check Path**:
- Set **Health Check Path** to: `/health`
- Render will poll `GET /health` and route public HTTPS traffic once Spring Boot returns HTTP `200 OK` (`{"status":"UP","database":"SQLite (JDBC Connected)","stationsLoaded":367,"trainsLoaded":38}`).

### Step 4: Configure Environment Variables
Under **Environment Variables**, add the following keys:

| Key | Value | Required? | Notes |
| :--- | :--- | :--- | :--- |
| `PORT` | `10000` | Auto-set by Render | Spring Boot reads `server.port=${PORT:${SERVER_PORT:8080}}`. |
| `RAILWAY_DB_PATH` | `/app/data/railway.db` | Recommended | Use `/var/data/railway.db` if using a Render Starter Persistent Disk mounted at `/var/data`. |
| `RAILWAY_ADMIN_USERNAME` | `admin` | Optional | Defaults to `admin`. |
| `RAILWAY_ADMIN_PASSWORD` | `<choose-strong-password>` | **Strongly Recommended** | Automatically BCrypt-hashed (12 rounds) into SQLite on startup. Never leave default password in public hosting. |
| `THYMELEAF_CACHE` | `true` | Recommended | Enables template caching in production for faster rendering. |
| `JAVA_OPTS` | `-XX:+UseContainerSupport -XX:MaxRAMPercentage=75.0` | Recommended | Prevents Out-Of-Memory kills inside Render Free's 512 MB RAM container. |

> **Zero Paid APIs:** No Railway API keys, IRCTC subscriptions, or Firebase credentials are required.

### Step 5: Deploy
1. Click **Create Web Service**.
2. Monitor the Render **Logs** tab:
   - Stage 1 downloads Maven dependencies and compiles Java 21 sources (`mvn -B clean package -DskipTests`).
   - Stage 2 builds the slim `eclipse-temurin:21-jre-jammy` runtime image.
   - Startup logs will confirm:
     - `Starter dataset loaded successfully: 367 stations, 38 trains, 254 routes, 254 schedules, 234 class tariffs, 234 seat quotas, 2 admins.`
     - `[SECURITY] Admin credentials successfully initialized/updated from environment configuration.`
     - `Server listening on port: 10000`
     - `Security: BCrypt Password Encryption Active (Rounds: 12)`
3. Once status shows **Live**, Render provides your public HTTPS link (e.g., `https://indian-railway-reservation-system.onrender.com`).

---

## 5. Local Standalone & Docker Verification Commands

### Build & Run Standalone JAR Locally (Simulating Render `PORT=10000`)
```bash
# 1. Run full Maven test suite (46+ tests)
mvn -f railway-backend/pom.xml test

# 2. Package production executable JAR
mvn -f railway-backend/pom.xml clean package -DskipTests

# 3. Run standalone simulating Render's PORT environment variable (no server.ts)
PORT=10000 RAILWAY_DB_PATH=/tmp/render-test.db RAILWAY_ADMIN_PASSWORD="StrongTestPassword#2026" \
  java -jar railway-backend/target/railway-reservation-system-1.0.0.jar
```

### Build & Run Docker Container Locally (On Any Machine With Docker Installed)
```bash
# Build production Docker image
docker build -t railway-reservation-system:latest .

# Run container simulating Render Free (512 MB RAM limit, PORT=10000)
docker run --rm -p 10000:10000 --memory=512m \
  -e PORT=10000 \
  -e RAILWAY_ADMIN_PASSWORD="StrongTestPassword#2026" \
  railway-reservation-system:latest
```
Then open `http://localhost:10000/` and `http://localhost:10000/health`.

---

## 6. Post-Deployment Verification Checklist (Run After Going Live)

- [ ] `GET /health` returns HTTP `200` with `367` stations and `38` trains.
- [ ] `GET /` and `GET /dashboard` render with Indian Railways navy-blue theme and CSS loaded.
- [ ] `GET /trains/search` finds trains (e.g., Howrah `HWH` to New Delhi `NDLS`).
- [ ] `GET /booking` completes a booking and generates a 10-digit PNR.
- [ ] `GET /pnr-enquiry` retrieves the newly booked PNR and renders the printable ticket.
- [ ] `GET /cancellation` cancels the PNR, calculates the 15% deduction / 85% refund, and restores seat inventory.
- [ ] `GET /admin/dashboard` redirects unauthenticated users to `/admin/login?error=auth_required`.
- [ ] `POST /admin/authenticate` succeeds with `RAILWAY_ADMIN_PASSWORD` and rejects wrong passwords.
- [ ] Remember Render Free cold-start delay: after 15 minutes of inactivity, the first request takes ~30–50 seconds while the container wakes up.
