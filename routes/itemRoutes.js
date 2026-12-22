const express = require('express');
const router = express.Router();
const itemController = require('../controllers/itemController');
const { isAuthenticated } = require('../middleware/authMiddleware');

router.get('/', isAuthenticated, itemController.listItems);
router.get('/:id', isAuthenticated, itemController.getItem);
router.post('/', isAuthenticated, itemController.createItem);
router.patch('/:id', isAuthenticated, itemController.updateItem);
router.delete('/:id', isAuthenticated, itemController.deleteItem);

module.exports = router;
