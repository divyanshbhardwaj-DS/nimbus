const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const autoscalingController = require('../controllers/autoscalingController');

const router = express.Router();

router.get('/', requireAuth, autoscalingController.listGroups);

router.post(
  '/',
  requireAuth,
  [body('name').trim().isLength({ min: 2, max: 80 }).withMessage('Group name must be 2-80 characters.')],
  validate,
  autoscalingController.createGroup
);

router.post('/evaluate', requireAuth, autoscalingController.evaluateGroups);
router.patch('/:id', requireAuth, autoscalingController.updateGroup);
router.delete('/:id', requireAuth, autoscalingController.deleteGroup);

module.exports = router;
