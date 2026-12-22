const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const { isAuthenticated } = require('../middleware/authMiddleware');

router.get('/', isAuthenticated, notificationController.listNotifications);
router.patch('/read-all', isAuthenticated, notificationController.markAllRead);
router.patch('/:id/read', isAuthenticated, notificationController.markRead);

module.exports = router;
