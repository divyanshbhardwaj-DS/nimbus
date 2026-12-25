const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');
const { initializeHosts } = require('./services/hostService');
const { initializeAdminFromEnv } = require('./services/authService');
const autoscalingService = require('./services/autoscalingService');

let pollTimer = null;

async function start() {
  await connectDB();
  await initializeHosts();
  const adminResult = await initializeAdminFromEnv({ required: env.isProduction });
  if (adminResult.created) {
    // eslint-disable-next-line no-console
    console.log(`[init] Administrator account created for ${env.adminEmail}`);
  } else if (!adminResult.user) {
    // eslint-disable-next-line no-console
    console.warn('[init] No admin initialized: set ADMIN_EMAIL and ADMIN_PASSWORD in environment.');
  }

  const app = createApp();
  const server = app.listen(env.port, () => {
    // eslint-disable-next-line no-console
    console.log(`[server] NimbusLab API listening on port ${env.port} (${env.nodeEnv})`);
  });

  // Periodic auto-scaling evaluation (bonus feature).
  if (env.autoPollEnabled && !env.isTest) {
    pollTimer = setInterval(async () => {
      try {
        await autoscalingService.evaluateAllGroups({});
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('[autoscaling] poll failed:', err.message);
      }
    }, env.autoscalePollMs);
    if (typeof pollTimer.unref === 'function') pollTimer.unref();
  }

  const shutdown = async (signal) => {
    // eslint-disable-next-line no-console
    console.log(`[server] ${signal} received, shutting down`);
    if (pollTimer) clearInterval(pollTimer);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
}

if (require.main === module) {
  start().catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[server] Failed to start:', err.message);
    process.exit(1);
  });
}

module.exports = { start };
