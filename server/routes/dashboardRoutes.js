const express = require('express');
const router = express.Router();
const {
  getDashboardStats,
  getDashboardAnalytics,
} = require('../controllers/dashboardController');

router.get('/analytics', getDashboardAnalytics);
router.get('/', getDashboardStats);

module.exports = router;

