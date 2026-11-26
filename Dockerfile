# ==============================================================================
# Stage 1: Build Spring Boot Executable JAR (Java 21 + Apache Maven)
# ==============================================================================
FROM maven:3.9.9-eclipse-temurin-21-jammy AS builder

WORKDIR /build

# Copy Maven descriptor first for optimal layer caching
COPY railway-backend/pom.xml ./pom.xml
RUN mvn -B dependency:go-offline

# Copy backend source code and resources (CSV datasets, Thymeleaf templates, CSS)
COPY railway-backend/src ./src

# Package executable Spring Boot JAR (tests executed in CI / pre-deploy verification)
RUN mvn -B clean package -DskipTests

# ==============================================================================
# Stage 2: Minimal Production Runtime Image (Java 21 JRE Jammy - glibc/SQLite safe)
# ==============================================================================
FROM eclipse-temurin:21-jre-jammy AS runtime

WORKDIR /app

# Create non-root runtime user and writable SQLite data directory
RUN groupadd --system appgroup && \
    useradd --system --gid appgroup --create-home appuser && \
    mkdir -p /app/data && \
    chown -R appuser:appgroup /app

# Copy repackaged Spring Boot executable JAR from builder stage
COPY --from=builder --chown=appuser:appgroup /build/target/railway-reservation-system-1.0.0.jar /app/app.jar

USER appuser

# Render injects PORT at runtime (typically 10000).
# Application binds to 0.0.0.0:${PORT:-10000} via application.properties.
ENV PORT=10000 \
    RAILWAY_DB_PATH=/app/data/railway.db \
    THYMELEAF_CACHE=true \
    JAVA_OPTS="-XX:+UseContainerSupport -XX:MaxRAMPercentage=75.0 -Djava.security.egd=file:/dev/./urandom"

EXPOSE 10000

# Independent Spring Boot startup (no Node.js, no server.ts, no AI Studio required)
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
