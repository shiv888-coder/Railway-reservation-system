# Indian Railway Reservation System — Production Deployment & Hosting Guide
## Stage 5 Audit & Hosting-Readiness Documentation
**Academic Context:** B.Tech Computer Science & Engineering (Object-Oriented Programming Project)  
**Student:** Shiv Shankar Mal | **Roll No:** 27600124048 | **Group:** 9  
**Technology Stack:** Java 21 LTS, Spring Boot 3.2.4, Thymeleaf, SQLite JDBC 3.45.2, Apache Maven 3.8.7  

---

## 1. System Architecture Overview

The system is an enterprise-grade, browser-based Railway Reservation System implementing authentic Indian Railways business logic, strict Object-Oriented Programming (OOP), and an offline-first normalized SQLite database:

```
┌────────────────────────────────────────────────────────────────────────┐
│                       BROWSER CLIENT INTERFACE                         │
│   Server-Rendered HTML5 + Thymeleaf + Railway Theme CSS                │
│   - 13 Responsive Pages (Dashboard, Search, Details, Booking, etc.)    │
│   - Verified Fleet: 38 Trains, 367 Stations, 254 Halts                 │
│   - Accessible via Desktop, Tablet, and Mobile Screen Sizes            │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTP / HTTPS (Port 8080 or Port 3000)
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   SPRING BOOT 3.2.4 APPLICATION TIER                   │
│   Java 21 LTS Web Application Engine                                   │
│   - 10 Spring MVC Controllers & Global Exception Handler               │
│   - Stage 5 Security: BCrypt Password Hashing (12 rounds)              │
│   - AdminAuthInterceptor enforcing session protection on /admin/**     │
│   - 8 Java OOP Business Services (Polymorphism, Composition)           │
│   - 8 Transactional JDBC Data Access Objects (DAOs)                    │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ JDBC (PRAGMA journal_mode = WAL)
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                        DATA PERSISTENCE TIER                           │
│   Normalized SQLite Relational Database (`railway.db`)                 │
│   - 11 Relational Tables with Foreign Key Constraints                  │
│   - Atomic Transactions (Rollback on Insufficient Seats)               │
│   - 100% Offline Capable — Zero External API Subscriptions Required    │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Port Configuration & Runtime Environments

### 2.1 Independent Execution (Outside Google AI Studio)
When running on a local workstation, standard server, or cloud hosting platform:
- **Default Port:** `8080` (or configured via environment variable `SERVER_PORT`).
- **Command:**
  ```bash
  java -jar railway-backend/target/railway-reservation-system-1.0.0.jar --server.port=8080
  ```
- **Direct Access:** Open `http://localhost:8080/` in any web browser.

### 2.2 Google AI Studio Development Environment
Inside the AI Studio container:
- AI Studio requires its preview iframe to be routed to port `3000`.
- The container runtime binds port `8080` internally for infrastructure monitoring.
- Therefore, `server.ts` listens on port `3000` and transparently proxies all browser page requests to the Spring Boot application running on internal port `8085`.

---

## 3. Environment Variables Reference

All runtime parameters are fully externalized and configurable via environment variables:

| Variable Name | Default Value | Description |
| :--- | :--- | :--- |
| `SERVER_PORT` | `8085` (in AI Studio) / `8080` (standalone) | HTTP port on which Spring Boot Tomcat listens. |
| `RAILWAY_DB_PATH` | `railway.db` | Absolute or relative path to the SQLite database file on disk. |
| `RAILWAY_ADMIN_USERNAME` | `admin` | Administrative account username. |
| `RAILWAY_ADMIN_PASSWORD` | *(empty)* | When set, securely bootstraps/updates the admin password with a BCrypt hash on application startup. |

---

## 4. Security Architecture (Stage 5 Hardening)

1. **Password Encryption:**
   - Replaced legacy SHA-256 with **BCrypt** (`BCryptPasswordEncoder` with strength factor 12).
   - Random salt generation per hash prevents rainbow table and collision attacks.
   - Transparent legacy hash migration upgrades existing accounts to BCrypt automatically.
2. **Session Protection & Interceptors:**
   - `AdminAuthInterceptor` guards all `/admin/**` routes (except public `/admin/login` and `/admin/authenticate`).
   - Unauthenticated administrative requests receive immediate HTTP 302 redirects to `/admin/login?error=auth_required`.
   - Login flow invalidates previous session IDs before issuing new authenticated sessions, preventing session fixation.
3. **SQL Injection Defense:**
   - 100% of database queries use parameterized JDBC `PreparedStatement` with bind variables (`?`). Zero dynamic string concatenation in SQL.
4. **Data Privacy:**
   - Sensitive credentials, password hashes, and database internals are never exposed in user-facing views or logs.

---

## 5. SQLite Hosting Persistence Investigation

### 5.1 Can SQLite Safely Persist Data on Cloud Platforms?
- **YES**, provided the host platform supports **Persistent Disk Volumes** (e.g., Render Persistent Disk, Railway Volume, Fly.io Volumes, AWS EBS, Docker volume mounts).
- When deploying with a persistent volume:
  1. Mount the volume (e.g. at `/var/data`).
  2. Set `RAILWAY_DB_PATH=/var/data/railway.db`.
  3. All bookings, seat inventories, cancellations, and admin records persist permanently across restarts and deployments.
  4. SQLite operates in **WAL mode** (`PRAGMA journal_mode = WAL; busy_timeout = 10000;`), allowing concurrent reads without lock contention.

### 5.2 Ephemeral / Free-Tier Hosts Limitation
- If deployed to an ephemeral, stateless container platform without an attached disk (e.g., standard free-tier Heroku or stateless serverless containers), the local disk is wiped on redeployment.
- **Academic Recommendation:**
  - For college project evaluation, run the standalone packaged JAR locally or on a VPS/Docker host with a mounted directory.
  - No paid database subscription (MySQL/PostgreSQL) is strictly necessary, saving hosting costs while guaranteeing 100% offline autonomy.

---

## 6. How to Build & Run Outside AI Studio

### Prerequisites
- **Java Development Kit (JDK):** Version 21 LTS (e.g. Eclipse Temurin, Amazon Corretto, or OpenJDK).
- **Apache Maven:** Version 3.8 or higher.

### Step 1: Clone and Navigate to Backend
```bash
git clone <repository-url>
cd railway-reservation-system/railway-backend
```

### Step 2: Build the Application JAR
```bash
mvn clean package -DskipTests
```
*Output: `target/railway-reservation-system-1.0.0.jar` (Executable Spring Boot JAR)*

### Step 3: Run the Test Suite
```bash
mvn test
```
*Executes all 46 comprehensive unit, integration, and security tests.*

### Step 4: Start the Server
```bash
# Standard local start on port 8080:
java -jar target/railway-reservation-system-1.0.0.jar --server.port=8080

# Or with custom admin credentials and custom database path:
export SERVER_PORT=8080
export RAILWAY_DB_PATH=/data/railway.db
export RAILWAY_ADMIN_PASSWORD="SecureCollegePassword#2026"
java -jar target/railway-reservation-system-1.0.0.jar
```

### Step 5: Access the Web Interface
Open your browser and navigate to:  
👉 **`http://localhost:8080/`**
