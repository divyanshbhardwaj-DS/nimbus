const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const settingsController = require('../controllers/settingsController');
const systemConfig = require('../config/systemConfig');

const router = express.Router();

router.get('/', requireAuth, settingsController.getSettings);

router.patch(
  '/policy',
  requireAuth,
  requireAdmin,
  [
    body('policy')
      .isIn(systemConfig.allocationPolicies.available)
      .withMessage(`Policy must be one of: ${systemConfig.allocationPolicies.available.join(', ')}`),
  ],
  validate,
  settingsController.updatePolicy
);

module.exports = router;
