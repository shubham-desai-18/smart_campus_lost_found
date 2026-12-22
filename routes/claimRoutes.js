const express = require('express');
const router = express.Router();
const claimController = require('../controllers/claimController');
const { isAuthenticated } = require('../middleware/authMiddleware');

router.post('/', isAuthenticated, claimController.createClaim);
router.get('/mine', isAuthenticated, claimController.myClaims);
router.get('/incoming', isAuthenticated, claimController.incomingClaims);
router.patch('/:id/review', isAuthenticated, claimController.reviewClaim);

module.exports = router;
