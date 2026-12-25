const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const authController = require('../controllers/authController');

const router = express.Router();

router.post(
  '/register',
  [
    body('name').trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2-80 characters.'),
    body('email').isEmail().withMessage('A valid email is required.').normalizeEmail(),
    body('password')
      .isString()
      .isLength({ min: 8, max: 128 })
      .withMessage('Password must be 8-128 characters.'),
    body('tenantName').trim().isLength({ min: 2, max: 100 }).withMessage('Tenant name must be 2-100 characters.'),
  ],
  validate,
  authController.register
);

router.post(
  '/login',
  [
    body('email').isEmail().withMessage('A valid email is required.').normalizeEmail(),
    body('password').isString().notEmpty().withMessage('Password is required.'),
  ],
  validate,
  authController.login
);

router.get('/me', requireAuth, authController.me);

router.patch(
  '/me',
  requireAuth,
  [body('name').trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2-80 characters.')],
  validate,
  authController.updateMe
);

router.patch(
  '/password',
  requireAuth,
  [
    body('currentPassword').isString().notEmpty().withMessage('Current password is required.'),
    body('newPassword')
      .isString()
      .isLength({ min: 8, max: 128 })
      .withMessage('New password must be 8-128 characters.'),
  ],
  validate,
  authController.changePassword
);

module.exports = router;
