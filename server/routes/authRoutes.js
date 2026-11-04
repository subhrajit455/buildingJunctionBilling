const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const {
  login,
  logout,
  getMe,
  changePassword,
} = require('../controllers/authController');
const { requireAuth, optionalAuth } = require('../middleware/authMiddleware');

// Rate limiter for login: 10 requests per 15 minutes
// const loginLimiter = rateLimit({
//   windowMs: 15 * 60 * 1000, // 15 minutes
//   max: 10,
//   standardHeaders: true,
//   legacyHeaders: false,
//   message: {
//     success: false,
//     message: 'Too many login attempts. Please try again after 15 minutes.',
//   },
// });

// Public auth routes
router.post('/login', login);

// JWT logout is completed by clearing the token in the client.
router.post('/logout', logout);
router.get('/me', optionalAuth, getMe);

// Protected auth routes
router.post('/change-password', requireAuth, changePassword);

module.exports = router;
