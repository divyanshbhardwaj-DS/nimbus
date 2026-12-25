const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const vmController = require('../controllers/vmController');
const systemConfig = require('../config/systemConfig');

const router = express.Router();
const OS_IDS = systemConfig.osImages.map((image) => image.id);

router.get('/', requireAuth, vmController.listVms);

router.post(
  '/',
  requireAuth,
  [
    body('name').trim().isLength({ min: 1, max: 80 }).withMessage('VM name must be 1-80 characters.'),
    body('tenantId').optional({ checkFalsy: true }).isMongoId().withMessage('tenantId must be a valid id.'),
    body('vcpu')
      .isInt({ min: systemConfig.vmLimits.minVcpu, max: systemConfig.vmLimits.maxVcpu })
      .withMessage(`vCPU must be an integer between ${systemConfig.vmLimits.minVcpu} and ${systemConfig.vmLimits.maxVcpu}.`)
      .toInt(),
    body('ramGB')
      .isFloat({ min: systemConfig.vmLimits.minRamGB, max: systemConfig.vmLimits.maxRamGB })
      .withMessage(`RAM must be between ${systemConfig.vmLimits.minRamGB} and ${systemConfig.vmLimits.maxRamGB} GB.`)
      .toFloat(),
    body('osImage').isIn(OS_IDS).withMessage('Unsupported OS image.'),
  ],
  validate,
  vmController.createVm
);

router.get('/:id', requireAuth, vmController.getVm);

router.patch(
  '/:id',
  requireAuth,
  [body('action').isIn(['start', 'stop']).withMessage('Action must be "start" or "stop".')],
  validate,
  vmController.patchVm
);

router.delete('/:id', requireAuth, vmController.terminateVm);

router.post(
  '/:id/migrate',
  requireAuth,
  requireAdmin,
  [body('destinationHostId').trim().notEmpty().withMessage('destinationHostId is required.')],
  validate,
  vmController.migrateVm
);

module.exports = router;
