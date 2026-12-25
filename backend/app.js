const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const { notFound, errorHandler } = require('./middleware/error');

const authRoutes = require('./routes/authRoutes');
const hostRoutes = require('./routes/hostRoutes');
const vmRoutes = require('./routes/vmRoutes');
const tenantRoutes = require('./routes/tenantRoutes');
const eventRoutes = require('./routes/eventRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const autoscalingRoutes = require('./routes/autoscalingRoutes');
const assistantRoutes = require('./routes/assistantRoutes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());

  const allowedOrigins = env.corsOrigins;
  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser clients (curl, health checks, Render probes).
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      exposedHeaders: ['Content-Disposition'],
    })
  );

  app.use(express.json({ limit: '100kb' }));

  // Hackathon health contract. ROLL_NO and COMMIT_HASH come from env only.
  app.get('/health', (_req, res) => {
    res.json({
      roll_no: env.rollNo,
      problem: 1,
      commit: env.commitHash,
    });
  });

  app.get('/', (_req, res) => {
    res.json({ name: 'NimbusLab API', status: 'ok', docs: '/health' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/hosts', hostRoutes);
  app.use('/api/vms', vmRoutes);
  app.use('/api/tenants', tenantRoutes);
  app.use('/api/events', eventRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/autoscaling', autoscalingRoutes);
  app.use('/api/assistant', assistantRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
