class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

class AllocationError extends AppError {
  constructor(message) {
    super(message, 409, 'ALLOCATION_REJECTED');
    this.name = 'AllocationError';
  }
}

module.exports = { AppError, AllocationError };
