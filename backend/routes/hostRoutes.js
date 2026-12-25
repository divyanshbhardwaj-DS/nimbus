const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const hostController = require('../controllers/hostController');

const router = express.Router();

// Availability aggregate is readable by any authenticated user (needed by the
// Create VM form). Full host inventory/details are admin-only.
router.get('/availability', requireAuth, hostController.getAvailability);

router.get('/', requireAuth, requireAdmin, hostController.listHosts);
router.get('/heatmap', requireAuth, requireAdmin, hostController.getHeatmap);
router.post('/consolidate', requireAuth, requireAdmin, hostController.consolidate);
router.get('/:id', requireAuth, requireAdmin, hostController.getHost);
router.patch(
  '/:id/status',
  requireAuth,
  requireAdmin,
  [body('status').isIn(['online', 'powered_off']).withMessage('Status must be online or powered_off.')],
  validate,
  hostController.updateHostStatus
);

module.exports = router;
