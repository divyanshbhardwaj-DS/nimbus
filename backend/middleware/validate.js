const { validationResult } = require('express-validator');
const { AppError } = require('../utils/errors');

const validate = (req, res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const details = result.array().map((e) => ({ field: e.path, message: e.msg }));
  return next(new AppError('Validation failed', 422, 'VALIDATION_ERROR', details));
};

module.exports = validate;
