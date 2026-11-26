package com.railway.reservation.interceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * Stage 5 Security: Intercepts all administrative requests to enforce session authentication.
 * Prevents unauthenticated access to admin metrics, dashboards, or management features.
 */
@Component
public class AdminAuthInterceptor implements HandlerInterceptor {

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        String uri = request.getRequestURI();
        // Whitelist public admin authentication endpoints
        if (uri.equals("/admin/login") || uri.equals("/admin/authenticate")) {
            return true;
        }

        HttpSession session = request.getSession(false);
        if (session == null || session.getAttribute("adminUser") == null) {
            response.sendRedirect("/admin/login?error=auth_required");
            return false;
        }

        return true;
    }
}
