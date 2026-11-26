package com.railway.reservation;

import com.railway.reservation.db.DatabaseManager;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

/**
 * Spring Boot Application Entry Point for Indian Railway Reservation System (Web Edition).
 * Group 9 - B.Tech Computer Science & Engineering.
 */
@SpringBootApplication
public class RailwayReservationApplication {

    public static void main(String[] args) {
        SpringApplication.run(RailwayReservationApplication.class, args);
    }

    @Bean
    public CommandLineRunner databaseInitializer(
            @Value("${railway.db.path:railway.db}") String dbPath,
            @Value("${server.port:8080}") int serverPort,
            @Value("${railway.admin.username:admin}") String adminUsername,
            @Value("${railway.admin.password:}") String adminPassword,
            DatabaseManager dbManager,
            com.railway.reservation.dao.AdminUserDAO adminUserDAO) {
        return args -> {
            dbManager.initializeDatabase();

            // Stage 5 Security: Ensure BCrypt password hashing and environment credential configuration
            if (adminPassword != null && !adminPassword.trim().isEmpty()) {
                adminUserDAO.createOrUpdateAdmin(adminUsername.trim(), adminPassword.trim(), "System Administrator", "ADMIN");
                System.out.println("   [SECURITY] Admin credentials successfully initialized/updated from environment configuration.");
            } else {
                adminUserDAO.ensureDefaultAdminSecured();
            }

            System.out.println("=====================================================================");
            System.out.println("🚆 Indian Railway Reservation System (Spring Boot Web Interface)");
            System.out.println("   Database: " + dbPath + " [INITIALIZED & VERIFIED]");
            System.out.println("   Server listening on port: " + serverPort);
            System.out.println("   Security: BCrypt Password Encryption Active (Rounds: 12)");
            System.out.println("=====================================================================");
        };
    }
}
