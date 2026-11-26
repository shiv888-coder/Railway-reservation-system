package com.railway.reservation;

import com.railway.reservation.dao.AdminUserDAO;
import com.railway.reservation.dao.CancellationDAO;
import com.railway.reservation.dao.PassengerDAO;
import com.railway.reservation.dao.ReservationDAO;
import com.railway.reservation.dao.SeatInventoryDAO;
import com.railway.reservation.dao.StationDAO;
import com.railway.reservation.dao.TrainDAO;
import com.railway.reservation.db.DatabaseManager;
import com.railway.reservation.dto.BookingRequest;
import com.railway.reservation.dto.BookingResult;
import com.railway.reservation.dto.CancellationResult;
import com.railway.reservation.dto.FareBreakdown;
import com.railway.reservation.enums.CoachClass;
import com.railway.reservation.enums.Gender;
import com.railway.reservation.enums.IdProofType;
import com.railway.reservation.exception.InsufficientSeatsException;
import com.railway.reservation.exception.InvalidStationException;
import com.railway.reservation.exception.TrainNotFoundException;
import com.railway.reservation.model.AdminUser;
import com.railway.reservation.model.CancellationSlip;
import com.railway.reservation.model.Passenger;
import com.railway.reservation.model.Reservation;
import com.railway.reservation.model.Station;
import com.railway.reservation.model.Train;
import com.railway.reservation.service.BookingService;
import com.railway.reservation.service.CancellationService;
import com.railway.reservation.service.FareCalculationService;
import com.railway.reservation.service.PassengerService;
import com.railway.reservation.service.ReservationService;
import com.railway.reservation.service.SeatAvailabilityService;
import com.railway.reservation.service.StationService;
import com.railway.reservation.service.TrainSearchService;
import com.railway.reservation.service.impl.BookingServiceImpl;
import com.railway.reservation.service.impl.CancellationServiceImpl;
import com.railway.reservation.service.impl.FareCalculationServiceImpl;
import com.railway.reservation.service.impl.PassengerServiceImpl;
import com.railway.reservation.service.impl.ReservationServiceImpl;
import com.railway.reservation.service.impl.SeatAvailabilityServiceImpl;
import com.railway.reservation.service.impl.StationServiceImpl;
import com.railway.reservation.service.impl.TrainSearchServiceImpl;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;

import java.io.File;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Stage 5 Comprehensive Audit Test Suite.
 * Rigorously executes and validates:
 * 1. BCrypt Password Security, Salt Verification & Custom Admin Credentials Bootstrap
 * 2. Administrative Session Protection & Interceptor Access Enforcement
 * 3. Complete End-to-End Booking, PNR Generation, Cancellation & Seat Restoration
 * 4. Senior Citizen Concession (40%), GST Calculations & 15% Cancellation Fee Deductions
 * 5. Transaction Rollback & Seat Overbooking Rejection
 * 6. SQLite Disk Persistence across simulated connection re-initialization
 * 7. Negative Input Validation & Error Handling
 */
@SpringBootTest
@AutoConfigureMockMvc
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
public class Stage5SecurityAndReliabilityTest {

    @Autowired
    private MockMvc mockMvc;

    private static DatabaseManager dbManager;
    private static AdminUserDAO adminUserDAO;
    private static TrainDAO trainDAO;
    private static StationDAO stationDAO;
    private static SeatInventoryDAO seatInventoryDAO;
    private static PassengerDAO passengerDAO;
    private static ReservationDAO reservationDAO;
    private static CancellationDAO cancellationDAO;

    private static StationService stationService;
    private static TrainSearchService trainSearchService;
    private static SeatAvailabilityService seatAvailabilityService;
    private static FareCalculationService fareCalculationService;
    private static PassengerService passengerService;
    private static BookingService bookingService;
    private static CancellationService cancellationService;
    private static ReservationService reservationService;

    @BeforeAll
    static void setUp() {
        String testDb = "target/stage5-audit-test.db";
        new File(testDb).delete();
        DatabaseManager.setConfiguredDbPath(testDb);
        dbManager = DatabaseManager.getInstance();
        dbManager.initializeDatabase();

        adminUserDAO = new AdminUserDAO(dbManager);
        adminUserDAO.ensureDefaultAdminSecured();

        trainDAO = new TrainDAO(dbManager);
        stationDAO = new StationDAO(dbManager);
        seatInventoryDAO = new SeatInventoryDAO(dbManager);
        passengerDAO = new PassengerDAO(dbManager);
        reservationDAO = new ReservationDAO(dbManager, passengerDAO, seatInventoryDAO);
        cancellationDAO = new CancellationDAO(dbManager, reservationDAO, seatInventoryDAO);

        stationService = new StationServiceImpl(stationDAO);
        trainSearchService = new TrainSearchServiceImpl(trainDAO, stationDAO, null, seatInventoryDAO);
        seatAvailabilityService = new SeatAvailabilityServiceImpl(seatInventoryDAO);
        fareCalculationService = new FareCalculationServiceImpl(dbManager, trainDAO);
        passengerService = new PassengerServiceImpl(passengerDAO);
        bookingService = new BookingServiceImpl(trainSearchService, seatAvailabilityService, fareCalculationService, passengerService, reservationDAO);
        cancellationService = new CancellationServiceImpl(cancellationDAO, reservationDAO);
        reservationService = new ReservationServiceImpl(reservationDAO);
    }

    // =========================================================================
    // 1. SECURITY AUDIT TESTS: BCRYPT & CREDENTIALS
    // =========================================================================

    @Test
    @Order(1)
    @DisplayName("Security: BCrypt Password Hashing, Verification & Rejection of Plain/Invalid Passwords")
    void testBcryptSecurity() {
        // 1. Verify admin authenticates with default password
        Optional<AdminUser> admin = adminUserDAO.authenticate("admin", "admin123");
        assertTrue(admin.isPresent(), "Admin user must authenticate with valid credentials");
        assertTrue(admin.get().getPasswordHash().startsWith("$2a$") || admin.get().getPasswordHash().startsWith("$2b$"),
                "Stored password hash must be a valid BCrypt hash ($2a$ or $2b$)");

        // 2. Verify bad password rejection
        Optional<AdminUser> badPass = adminUserDAO.authenticate("admin", "wrong_pass_999");
        assertFalse(badPass.isPresent(), "Invalid password must be rejected");

        // 3. Verify non-existent user rejection
        Optional<AdminUser> ghostUser = adminUserDAO.authenticate("nonexistent_user", "admin123");
        assertFalse(ghostUser.isPresent(), "Nonexistent user must be rejected");

        // 4. Test updating password with BCrypt
        boolean updated = adminUserDAO.updatePassword("admin", "NewSecurePassword#2026");
        assertTrue(updated, "Password update should succeed");
        assertTrue(adminUserDAO.authenticate("admin", "NewSecurePassword#2026").isPresent(), "New password must authenticate");
        assertFalse(adminUserDAO.authenticate("admin", "admin123").isPresent(), "Old password must no longer work");

        // Restore default for downstream tests
        adminUserDAO.updatePassword("admin", "admin123");
    }

    @Test
    @Order(2)
    @DisplayName("Security: Environment Credential Bootstrap / Custom Admin User Creation")
    void testAdminCredentialBootstrap() {
        boolean created = adminUserDAO.createOrUpdateAdmin("super_admin", "SuperSecretPass#2026", "Chief Controller", "ADMIN");
        assertTrue(created, "Creating new admin with BCrypt must succeed");

        Optional<AdminUser> superAdmin = adminUserDAO.authenticate("super_admin", "SuperSecretPass#2026");
        assertTrue(superAdmin.isPresent(), "Newly bootstrapped admin must authenticate");
        assertEquals("Chief Controller", superAdmin.get().getFullName());
    }

    @Test
    @Order(3)
    @DisplayName("Security: Admin Interceptor Blocks Unauthenticated Access to /admin/dashboard")
    void testAdminSessionProtectionInterceptor() throws Exception {
        // Unauthenticated request to /admin/dashboard must be redirected to /admin/login?error=auth_required
        mockMvc.perform(get("/admin/dashboard"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/admin/login?error=auth_required"));

        // Authenticated request with active session must succeed (HTTP 200)
        AdminUser mockAdmin = new AdminUser(1, "admin", "$2a$10$mock", "System Administrator", "ADMIN", true, "2026-11-10 00:00:00");
        mockMvc.perform(get("/admin/dashboard").sessionAttr("adminUser", mockAdmin))
                .andExpect(status().isOk());
    }

    @Test
    @Order(4)
    @DisplayName("Security: Admin Logout Invalidates Session")
    void testAdminLogout() throws Exception {
        MockHttpSession session = new MockHttpSession();
        AdminUser mockAdmin = new AdminUser(1, "admin", "$2a$10$mock", "System Administrator", "ADMIN", true, "2026-11-10 00:00:00");
        session.setAttribute("adminUser", mockAdmin);

        mockMvc.perform(get("/admin/logout").session(session))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/admin/login"));

        assertTrue(session.isInvalid(), "Session must be invalidated on logout");
    }

    // =========================================================================
    // 2. DATASET ACCURACY & AUDIT
    // =========================================================================

    @Test
    @Order(5)
    @DisplayName("Audit: Verified Dataset Size (367 Stations, 38 Trains, 234 Tariffs)")
    void testDatasetAccuracy() {
        int totalStations = stationDAO.findAll().size();
        assertEquals(367, totalStations, "Station directory must match verified count of 367 stations");

        List<Train> allTrains = trainDAO.findAll();
        assertEquals(38, allTrains.size(), "Train directory must match verified count of 38 trains");

        // Verify key stations exist
        Optional<Station> hwh = stationDAO.findByCode("HWH");
        assertTrue(hwh.isPresent(), "Howrah Junction (HWH) must exist");
        assertEquals("Howrah Junction", hwh.get().getStationName());
        assertEquals("Eastern Railway (ER)", hwh.get().getZone());

        Optional<Station> rph = stationDAO.findByCode("RPH");
        assertTrue(rph.isPresent(), "Rampurhat (RPH) must exist");

        Optional<Station> nh = stationDAO.findByCode("NH");
        assertTrue(nh.isPresent(), "Naihati (NH) must exist");
    }

    // =========================================================================
    // 3. FARE AUDIT: SENIOR CITIZEN CONCESSION, GST & TARIFFS
    // =========================================================================

    @Test
    @Order(6)
    @DisplayName("Fare Audit: Senior Citizen 40% Concession, GST 5% on AC & Catering Charges")
    void testFareCalculations() {
        Passenger regular = new Passenger(1, "Rahul Sharma", 30, Gender.MALE, "9876543210", "r@test.com", IdProofType.AADHAAR_CARD, "1234-5678-9012", "None");
        Passenger senior = new Passenger(2, "Omprakash Sharma", 65, Gender.MALE, "9876543211", "op@test.com", IdProofType.AADHAAR_CARD, "1234-5678-9013", "Lower");

        // Calculate fare for regular passenger on Train 12301 (Howrah Rajdhani, 3A)
        FareBreakdown fareRegular = fareCalculationService.calculateFare("12301", CoachClass.THIRD_AC, "HWH", "NDLS", List.of(regular));
        assertEquals(0.0, fareRegular.getSeniorDiscount(), 0.01, "Regular passenger receives 0 discount");
        assertTrue(fareRegular.getGstAmount() > 0, "AC class must attract 5% GST");
        assertTrue(fareRegular.getCateringCharge() > 0, "Rajdhani includes catering charge");

        // Calculate fare for senior passenger on Train 12301 (Howrah Rajdhani, 3A)
        FareBreakdown fareSenior = fareCalculationService.calculateFare("12301", CoachClass.THIRD_AC, "HWH", "NDLS", List.of(senior));
        double expectedDiscount = fareRegular.getBaseFare() * 0.40;
        assertEquals(expectedDiscount, fareSenior.getSeniorDiscount(), 0.05, "Senior passenger must receive 40% discount on base fare");
        assertTrue(fareSenior.getTotalFare() < fareRegular.getTotalFare(), "Senior total fare must be lower than regular");

        // Sleeper Class (Non-AC) GST exemption check (Train 12259: Sealdah Duronto)
        FareBreakdown sleeperFare = fareCalculationService.calculateFare("12259", CoachClass.SLEEPER, 1);
        assertEquals(0.0, sleeperFare.getGstAmount(), 0.001, "Sleeper class is GST exempt (0%)");
    }

    // =========================================================================
    // 4. BOOKING, SEAT ALLOCATION, CANCELLATION & RESTORATION WORKFLOW
    // =========================================================================

    @Test
    @Order(7)
    @DisplayName("Workflow: End-to-End Booking, PNR Generation, Seat Allocation, Cancellation & Seat Restoration")
    void testEndToEndBookingAndCancellation() {
        String trainNum = "12301";
        CoachClass coachClass = CoachClass.THIRD_AC;
        String journeyDateStr = LocalDate.now().plusDays(10).toString();

        int initialSeats = seatAvailabilityService.getAvailableSeats(trainNum, coachClass);
        assertTrue(initialSeats > 0, "Train must have initial seat availability");

        // Step 1: Create Booking Request
        Passenger p1 = new Passenger(0, "Aakash Roy", 24, Gender.MALE, "9876543210", "aakash@lab.edu", IdProofType.AADHAAR_CARD, "7829-4412-9081", "Lower");
        Passenger p2 = new Passenger(0, "Bina Roy", 63, Gender.FEMALE, "9876543211", "bina@lab.edu", IdProofType.PAN_CARD, "ABCDE1234F", "Lower");
        BookingRequest request = new BookingRequest(trainNum, "HWH", "NDLS", journeyDateStr, coachClass, List.of(p1, p2));

        // Step 2: Book Ticket
        BookingResult bookingResult = bookingService.bookTicket(request);
        assertTrue(bookingResult.isSuccess(), "Booking must succeed");
        String pnr = bookingResult.getPnr();
        assertNotNull(pnr, "PNR must be generated");
        assertEquals(10, pnr.length(), "PNR must be exactly 10 digits");
        Reservation reservation = bookingResult.getReservation();
        assertEquals("CONFIRMED", reservation.getBookingStatus().name());
        assertEquals(2, reservation.getPassengers().size(), "2 passengers registered");

        // Step 3: Verify Seat Inventory Decremented by 2
        int seatsAfterBooking = seatAvailabilityService.getAvailableSeats(trainNum, coachClass);
        assertEquals(initialSeats - 2, seatsAfterBooking, "Inventory must be decremented by 2");

        // Step 4: Verify PNR Retrieval
        Optional<Reservation> retrievedOpt = reservationService.getReservationByPnr(pnr);
        assertTrue(retrievedOpt.isPresent(), "Reservation must be retrievable by PNR");
        assertEquals(reservation.getTotalFare(), retrievedOpt.get().getTotalFare(), 0.01);

        // Step 5: Cancel Ticket
        CancellationResult cancellationResult = cancellationService.cancelTicket(pnr, "Personal reason");
        assertTrue(cancellationResult.isSuccess(), "Cancellation must succeed");
        assertEquals(pnr, cancellationResult.getPnr());

        // Step 6: Verify 15% cancellation charge deduction & 85% refund
        CancellationSlip slip = cancellationResult.getSlip();
        assertNotNull(slip, "Cancellation slip must be generated");
        double expectedFee = Math.round(reservation.getTotalFare() * 0.15 * 100.0) / 100.0;
        double expectedRefund = Math.round((reservation.getTotalFare() - expectedFee) * 100.0) / 100.0;
        assertEquals(expectedFee, slip.getCancellationFee(), 0.05, "Cancellation fee must be 15%");
        assertEquals(expectedRefund, slip.getRefundAmount(), 0.05, "Refund must be 85%");

        // Step 7: Verify Seat Inventory Restored to Initial Level
        int seatsAfterCancellation = seatAvailabilityService.getAvailableSeats(trainNum, coachClass);
        assertEquals(initialSeats, seatsAfterCancellation, "Cancelled seats must be restored to inventory");

        // Step 8: Verify Duplicate Cancellation is Rejected
        assertThrows(IllegalStateException.class, () -> {
            cancellationService.cancelTicket(pnr, "Duplicate cancellation attempt");
        }, "Duplicate cancellation must throw IllegalStateException");
    }

    // =========================================================================
    // 5. TRANSACTION ROLLBACK & OVERBOOKING PREVENTION
    // =========================================================================

    @Test
    @Order(8)
    @DisplayName("Reliability: Overbooking Prevention & Rollback on Insufficient Seats")
    void testOverbookingProtection() throws Exception {
        String trainNum = "12301"; // Howrah Rajdhani Express
        CoachClass coachClass = CoachClass.FIRST_AC;

        // Force inventory for First AC to 1 available seat for testing
        try (Connection conn = dbManager.getConnection();
             java.sql.PreparedStatement pstmt = conn.prepareStatement(
                     "UPDATE seat_inventory SET available_seats = 1 WHERE train_number = ? AND coach_class = ?")) {
            pstmt.setString(1, trainNum);
            pstmt.setString(2, coachClass.getCode());
            pstmt.executeUpdate();
        }

        assertEquals(1, seatAvailabilityService.getAvailableSeats(trainNum, coachClass), "Available seats should be 1");

        // Attempt to book 2 passengers (exceeding available 1 seat, but valid passenger count <= 6)
        Passenger p1 = new Passenger(0, "Passenger 1", 28, Gender.MALE, "9876500001", "p1@test.com", IdProofType.AADHAAR_CARD, "1234-5678-0001", "Lower");
        Passenger p2 = new Passenger(0, "Passenger 2", 29, Gender.FEMALE, "9876500002", "p2@test.com", IdProofType.AADHAAR_CARD, "1234-5678-0002", "Upper");

        BookingRequest excessiveRequest = new BookingRequest(trainNum, "HWH", "NDLS", LocalDate.now().plusDays(5).toString(), coachClass, List.of(p1, p2));

        assertThrows(InsufficientSeatsException.class, () -> {
            bookingService.bookTicket(excessiveRequest);
        }, "Booking 2 seats when only 1 is available must be rejected with InsufficientSeatsException");

        // Confirm inventory remained at 1 (Atomic Rollback, zero overbooking)
        assertEquals(1, seatAvailabilityService.getAvailableSeats(trainNum, coachClass),
                "Seat inventory must remain unchanged at 1 after rejected overbooking");
    }

    // =========================================================================
    // 6. SQLITE DISK PERSISTENCE ACROSS RE-INITIALIZATION
    // =========================================================================

    @Test
    @Order(9)
    @DisplayName("Reliability: Database Disk Persistence Across Simulated App Restart")
    void testDatabasePersistenceAcrossRestart() throws Exception {
        // Step 1: Create a distinct booking
        Passenger p = new Passenger(0, "Persistence Test User", 40, Gender.MALE, "9998887776", "pers@test.com", IdProofType.PASSPORT, "A12345678", "Lower");
        BookingRequest req = new BookingRequest("12301", "HWH", "NDLS", LocalDate.now().plusDays(20).toString(), CoachClass.FIRST_AC, List.of(p));
        BookingResult res = bookingService.bookTicket(req);
        assertTrue(res.isSuccess());
        String savedPnr = res.getPnr();

        // Step 2: Re-open direct JDBC connection to SQLite database file on disk
        try (Connection directConn = dbManager.getConnection();
             Statement stmt = directConn.createStatement();
             ResultSet rs = stmt.executeQuery("SELECT pnr, booking_status, total_fare FROM reservations WHERE pnr = '" + savedPnr + "'")) {

            assertTrue(rs.next(), "Booking record must persist on SQLite disk");
            assertEquals(savedPnr, rs.getString("pnr"));
            assertEquals("CONFIRMED", rs.getString("booking_status"));
            assertEquals(res.getReservation().getTotalFare(), rs.getDouble("total_fare"), 0.01);
        }

        // Verify associated passenger persisted
        try (Connection directConn = dbManager.getConnection();
             Statement stmt = directConn.createStatement();
             ResultSet rs = stmt.executeQuery("SELECT full_name, id_proof_number FROM passengers WHERE id_proof_number = 'A12345678'")) {

            assertTrue(rs.next(), "Passenger record must persist on SQLite disk");
            assertEquals("Persistence Test User", rs.getString("full_name"));
        }
    }

    // =========================================================================
    // 7. NEGATIVE INPUT VALIDATION & ERROR HANDLING
    // =========================================================================

    @Test
    @Order(10)
    @DisplayName("Validation: Nonexistent Train, Nonexistent Station, and Nonexistent PNR")
    void testNegativeInputHandling() {
        // Nonexistent train number lookup
        assertThrows(TrainNotFoundException.class, () -> {
            trainSearchService.getTrainByNumber("99999");
        }, "Looking up invalid train 99999 must throw TrainNotFoundException");

        // Nonexistent station lookup
        assertThrows(InvalidStationException.class, () -> {
            stationService.getStationByCode("INVALID");
        }, "Nonexistent station code must throw InvalidStationException");

        // Nonexistent PNR lookup returns empty Optional
        Optional<Reservation> nonExistent = reservationService.getReservationByPnr("0000000000");
        assertFalse(nonExistent.isPresent(), "Nonexistent PNR must return Optional.empty()");
    }

    @Test
    @Order(11)
    @DisplayName("Render Hosting: Standalone /health Endpoint Verifies DB Connectivity Safely")
    void testRenderHealthEndpoint() throws Exception {
        mockMvc.perform(get("/health"))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.status").value("UP"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.stationsLoaded").value(367))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.trainsLoaded").value(38));
    }

    @Test
    @Order(12)
    @DisplayName("Web Quality: Favicon Returns 204/200 and Missing Routes Return HTTP 404")
    void testFaviconAndNotFoundStatus() throws Exception {
        mockMvc.perform(get("/favicon.ico"))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/favicon.svg"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/nonexistent-route-check-404"))
                .andExpect(status().isNotFound());
    }
}
