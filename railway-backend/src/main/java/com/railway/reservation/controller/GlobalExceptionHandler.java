package com.railway.reservation.controller;

import com.railway.reservation.exception.InsufficientSeatsException;
import com.railway.reservation.exception.InvalidBookingException;
import com.railway.reservation.exception.InvalidClassException;
import com.railway.reservation.exception.InvalidJourneyException;
import com.railway.reservation.exception.InvalidPassengerException;
import com.railway.reservation.exception.InvalidPnrException;
import com.railway.reservation.exception.InvalidStationException;
import com.railway.reservation.exception.ReservationNotFoundException;
import com.railway.reservation.exception.ResourceNotFoundException;
import com.railway.reservation.exception.TrainNotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * Centralized Global Exception Handler returning proper HTTP status codes
 * and safe, user-friendly Thymeleaf error views without leaking internal details.
 */
@ControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler({
            NoResourceFoundException.class,
            ResourceNotFoundException.class,
            TrainNotFoundException.class,
            ReservationNotFoundException.class
    })
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public String handleNotFound(Exception ex, Model model) {
        String safeMessage = (ex instanceof NoResourceFoundException)
                ? "The requested page or resource could not be found."
                : (ex.getMessage() != null ? ex.getMessage() : "The requested record could not be found.");
        model.addAttribute("errorMessage", safeMessage);
        return "error/404";
    }

    @ExceptionHandler({
            InvalidStationException.class,
            InvalidBookingException.class,
            InvalidClassException.class,
            InvalidJourneyException.class,
            InvalidPassengerException.class,
            InvalidPnrException.class,
            InsufficientSeatsException.class,
            IllegalArgumentException.class,
            IllegalStateException.class
    })
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public String handleBadRequest(RuntimeException ex, Model model) {
        model.addAttribute("errorMessage", ex.getMessage() != null ? ex.getMessage() : "Invalid request parameters.");
        model.addAttribute("exceptionType", ex.getClass().getSimpleName());
        return "error/generic";
    }

    @ExceptionHandler(Exception.class)
    @ResponseStatus(HttpStatus.INTERNAL_SERVER_ERROR)
    public String handleException(Exception ex, Model model) {
        log.error("Unhandled server exception: {}", ex.getClass().getSimpleName());
        model.addAttribute("errorMessage", "An unexpected server error occurred. Please try again or return to the dashboard.");
        model.addAttribute("exceptionType", "ServerError");
        return "error/generic";
    }
}
