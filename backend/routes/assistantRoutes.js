const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const assistantController = require('../controllers/assistantController');

const router = express.Router();

router.post(
  '/suggest',
  requireAuth,
  [body('prompt').isString().trim().isLength({ min: 3, max: 1000 }).withMessage('Prompt must be 3-1000 characters.')],
  validate,
  assistantController.suggest
);

module.exports = router;
