const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const tenantController = require('../controllers/tenantController');

const router = express.Router();

router.get('/', requireAuth, requireAdmin, tenantController.listTenants);

router.post(
  '/',
  requireAuth,
  requireAdmin,
  [
    body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Tenant name must be 2-100 characters.'),
    body('email').isEmail().withMessage('A valid email is required.').normalizeEmail(),
    body('password')
      .optional({ checkFalsy: true })
      .isString()
      .isLength({ min: 8, max: 128 })
      .withMessage('Password must be 8-128 characters.'),
    body('userName').optional({ checkFalsy: true }).trim().isLength({ min: 2, max: 80 }),
  ],
  validate,
  tenantController.createTenant
);

router.get('/:id', requireAuth, tenantController.getTenant);
router.get('/:id/bill', requireAuth, tenantController.getTenantBill);

module.exports = router;
