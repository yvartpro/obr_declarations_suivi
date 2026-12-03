import { createApp } from './src/app.js';
import { env } from './src/config/env.js';
import { sequelize } from './src/database/index.js';
import sessionService from './src/services/SessionService.js';

const app = createApp();

async function start() {
  await sequelize.authenticate();
  await sessionService.cleanupExpired();

  const cleanupTimer = setInterval(() => {
    sessionService.cleanupExpired().catch(() => {});
  }, 60 * 60 * 1000);
  cleanupTimer.unref();

  const server = app.listen(env.port, () => {
    console.log(
      `OBR Suivi démarré sur http://localhost:${env.port} (${env.nodeEnv})`
    );
  });

  const shutdown = async (signal) => {
    console.log(`${signal} reçu, arrêt en cours…`);
    clearInterval(cleanupTimer);
    server.close(async () => {
      await sequelize.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error) => {
  console.error('Impossible de démarrer le serveur :', error);
  process.exit(1);
});
