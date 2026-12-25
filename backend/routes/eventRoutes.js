const express = require('express');
const { requireAuth } = require('../middleware/auth');
const eventController = require('../controllers/eventController');

const router = express.Router();

router.get('/', requireAuth, eventController.listEvents);

module.exports = router;
