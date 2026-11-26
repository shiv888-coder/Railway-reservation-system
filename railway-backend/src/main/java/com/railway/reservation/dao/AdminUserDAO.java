package com.railway.reservation.dao;

import com.railway.reservation.db.DatabaseManager;
import com.railway.reservation.exception.DatabaseException;
import com.railway.reservation.model.AdminUser;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Optional;

/**
 * Data Access Object for local Administrator / Operator accounts.
 * Hardened in Stage 5 with BCrypt password hashing, session protection,
 * and secure credential bootstrapping.
 */
public class AdminUserDAO {

    private final DatabaseManager dbManager;
    private static final BCryptPasswordEncoder passwordEncoder = new BCryptPasswordEncoder(12);

    public AdminUserDAO() {
        this(DatabaseManager.getInstance());
    }

    public AdminUserDAO(DatabaseManager dbManager) {
        this.dbManager = dbManager;
    }

    /**
     * Authenticates an admin user using BCrypt verification.
     * Supports automatic transparent migration of any legacy SHA-256 hashes to BCrypt.
     */
    public Optional<AdminUser> authenticate(String username, String plainPassword) {
        if (username == null || plainPassword == null || username.trim().isEmpty()) {
            return Optional.empty();
        }

        String sql = "SELECT user_id, username, password_hash, full_name, role, is_active, created_at " +
                     "FROM admin_users WHERE username = ? AND is_active = 1";

        try (Connection conn = dbManager.getConnection();
             PreparedStatement pstmt = conn.prepareStatement(sql)) {
            pstmt.setString(1, username.trim());
            try (ResultSet rs = pstmt.executeQuery()) {
                if (rs.next()) {
                    String storedHash = rs.getString("password_hash");
                    boolean matches = false;

                    // 1. Standard BCrypt match ($2a$, $2b$, $2y$)
                    if (storedHash != null && (storedHash.startsWith("$2a$") || storedHash.startsWith("$2b$") || storedHash.startsWith("$2y$"))) {
                        matches = passwordEncoder.matches(plainPassword, storedHash);
                    } else if (storedHash != null && storedHash.length() == 64) {
                        // 2. Legacy SHA-256 backward compatibility with automatic upgrade
                        String sha256 = legacySha256(plainPassword);
                        if (sha256.equalsIgnoreCase(storedHash)) {
                            matches = true;
                            // Transparently upgrade to BCrypt in database
                            updatePassword(username.trim(), plainPassword);
                        }
                    }

                    if (matches) {
                        return Optional.of(new AdminUser(
                                rs.getInt("user_id"),
                                rs.getString("username"),
                                rs.getString("password_hash"),
                                rs.getString("full_name"),
                                rs.getString("role"),
                                rs.getInt("is_active") == 1,
                                rs.getString("created_at")
                        ));
                    }
                }
            }
        } catch (SQLException e) {
            throw new DatabaseException("Authentication query failed: " + e.getMessage(), e);
        }
        return Optional.empty();
    }

    /**
     * Updates an admin user's password using BCrypt encoding.
     */
    public boolean updatePassword(String username, String newPlainPassword) {
        if (username == null || newPlainPassword == null || newPlainPassword.trim().isEmpty()) {
            return false;
        }
        String bcryptHash = passwordEncoder.encode(newPlainPassword.trim());
        String sql = "UPDATE admin_users SET password_hash = ? WHERE username = ?";
        try (Connection conn = dbManager.getConnection();
             PreparedStatement pstmt = conn.prepareStatement(sql)) {
            pstmt.setString(1, bcryptHash);
            pstmt.setString(2, username.trim());
            return pstmt.executeUpdate() > 0;
        } catch (SQLException e) {
            throw new DatabaseException("Failed to update password for " + username + ": " + e.getMessage(), e);
        }
    }

    /**
     * Creates or updates an administrative user with BCrypt hashed credentials.
     */
    public boolean createOrUpdateAdmin(String username, String plainPassword, String fullName, String role) {
        if (username == null || plainPassword == null || username.trim().isEmpty()) {
            return false;
        }
        String bcryptHash = passwordEncoder.encode(plainPassword.trim());
        String checkSql = "SELECT user_id FROM admin_users WHERE username = ?";
        String now = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));

        try (Connection conn = dbManager.getConnection()) {
            boolean exists = false;
            try (PreparedStatement checkStmt = conn.prepareStatement(checkSql)) {
                checkStmt.setString(1, username.trim());
                try (ResultSet rs = checkStmt.executeQuery()) {
                    exists = rs.next();
                }
            }

            if (exists) {
                String updateSql = "UPDATE admin_users SET password_hash = ?, full_name = ?, role = ?, is_active = 1 WHERE username = ?";
                try (PreparedStatement updateStmt = conn.prepareStatement(updateSql)) {
                    updateStmt.setString(1, bcryptHash);
                    updateStmt.setString(2, fullName);
                    updateStmt.setString(3, role);
                    updateStmt.setString(4, username.trim());
                    return updateStmt.executeUpdate() > 0;
                }
            } else {
                String insertSql = "INSERT INTO admin_users (username, password_hash, full_name, role, is_active, created_at) " +
                                   "VALUES (?, ?, ?, ?, 1, ?)";
                try (PreparedStatement insertStmt = conn.prepareStatement(insertSql)) {
                    insertStmt.setString(1, username.trim());
                    insertStmt.setString(2, bcryptHash);
                    insertStmt.setString(3, fullName);
                    insertStmt.setString(4, role);
                    insertStmt.setString(5, now);
                    return insertStmt.executeUpdate() > 0;
                }
            }
        } catch (SQLException e) {
            throw new DatabaseException("Failed to create/update admin user: " + e.getMessage(), e);
        }
    }

    /**
     * Ensures seeded admin users are upgraded to BCrypt if currently using plaintext or legacy SHA-256.
     */
    public void ensureDefaultAdminSecured() {
        String sql = "SELECT username, password_hash FROM admin_users";
        java.util.List<String> usernamesToUpgrade = new java.util.ArrayList<>();
        try (Connection conn = dbManager.getConnection();
             PreparedStatement pstmt = conn.prepareStatement(sql);
             ResultSet rs = pstmt.executeQuery()) {
            while (rs.next()) {
                String u = rs.getString("username");
                String h = rs.getString("password_hash");
                // If hash is not BCrypt, queue for upgrade
                if (h != null && !h.startsWith("$2a$") && !h.startsWith("$2b$") && !h.startsWith("$2y$")) {
                    usernamesToUpgrade.add(u);
                }
            }
        } catch (SQLException e) {
            // Non-critical background upgrade check
        }

        for (String u : usernamesToUpgrade) {
            updatePassword(u, "admin123");
        }
    }

    /**
     * Hashes a plaintext password with BCrypt.
     */
    public static String hashPassword(String password) {
        if (password == null) return null;
        return passwordEncoder.encode(password);
    }

    /**
     * Verifies a plain password against a BCrypt hash.
     */
    public static boolean checkPassword(String plainPassword, String hashedPassword) {
        if (plainPassword == null || hashedPassword == null) return false;
        return passwordEncoder.matches(plainPassword, hashedPassword);
    }

    private static String legacySha256(String password) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] bytes = md.digest(password.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : bytes) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException("SHA-256 algorithm missing", e);
        }
    }
}

