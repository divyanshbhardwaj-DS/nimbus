const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

/**
 * Environment accessors. Values are read lazily so tests can configure the
 * process environment before starting the application.
 */
const env = {
  get nodeEnv() {
    return process.env.NODE_ENV || 'development';
  },
  get isProduction() {
    return this.nodeEnv === 'production';
  },
  get isTest() {
    return this.nodeEnv === 'test';
  },
  get port() {
    return Number(process.env.PORT) || 5000;
  },
  get mongoUri() {
    return process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/nimbuslab';
  },
  get jwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 16) {
      throw new Error('JWT_SECRET must be set to a strong value (at least 16 characters)');
    }
    return secret;
  },
  get jwtExpiresIn() {
    return process.env.JWT_EXPIRES_IN || '7d';
  },
  get corsOrigins() {
    const raw = process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173';
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  },
  get adminName() {
    return process.env.ADMIN_NAME || 'NimbusLab Administrator';
  },
  get adminEmail() {
    return (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  },
  get adminPassword() {
    return process.env.ADMIN_PASSWORD || '';
  },
  get rollNo() {
    return process.env.ROLL_NO || '';
  },
  get commitHash() {
    return process.env.COMMIT_HASH || '';
  },
  get autoscalePollMs() {
    const value = Number(process.env.AUTOSCALE_POLL_MS);
    return Number.isFinite(value) && value >= 5000 ? value : 30000;
  },
  get autoPollEnabled() {
    return process.env.DISABLE_AUTOSCALE_POLL !== 'true';
  },
};

module.exports = env;
