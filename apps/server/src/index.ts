import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { createSocketServer } from './socket/index.js';

async function bootstrap() {
  const app = createApp();
  const httpServer = http.createServer(app);
  createSocketServer(httpServer);

  await connectDatabase();

  httpServer.listen(env.PORT, () => {
    console.log(`[nexus-server] API & Socket.IO listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    console.log('[nexus-server] Shutting down gracefully...');
    httpServer.close();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((error) => {
  console.error('[nexus-server] Failed to start:', error);
  process.exit(1);
});
