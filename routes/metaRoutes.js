const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { isAuthenticated } = require('../middleware/authMiddleware');

router.get('/categories', isAuthenticated, adminController.getCategories);
router.get('/locations', isAuthenticated, adminController.getLocations);
router.get('/stats', isAuthenticated, adminController.getStats);

module.exports = router;
