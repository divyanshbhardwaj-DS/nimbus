const User = require('../models/User');
const { verifyToken } = require('../utils/token');
const { AppError } = require('../utils/errors');

/**
 * Verifies the Bearer JWT and reloads the user from MongoDB so role/tenant
 * changes take effect immediately. Access control is always enforced server-side.
 */
async function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
    }
    const token = header.slice(7).trim();
    if (!token) throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');

    let payload;
    try {
      payload = verifyToken(token);
    } catch (_err) {
      throw new AppError('Invalid or expired token', 401, 'INVALID_TOKEN');
    }

    const user = await User.findById(payload.sub).populate('tenant', 'name email');
    if (!user) throw new AppError('User account no longer exists', 401, 'INVALID_TOKEN');
    if (user.role === 'tenant' && !user.tenant) {
      throw new AppError('Tenant account is not linked to a tenant', 403, 'TENANT_UNLINKED');
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireAdmin(req, _res, next) {
  if (!req.user) return next(new AppError('Authentication required', 401, 'UNAUTHENTICATED'));
  if (req.user.role !== 'admin') {
    return next(new AppError('Administrator access required', 403, 'FORBIDDEN'));
  }
  return next();
}

module.exports = { requireAuth, requireAdmin };
