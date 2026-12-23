import crypto from 'node:crypto';
import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createBridgeApp } from './app.js';
import { loadBridgeConfig } from './config.js';

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const config = loadBridgeConfig();
const { app, watcherService, terminalService, previewService } = createBridgeApp(config);
const httpServer = http.createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: config.allowedOrigins,
    credentials: true,
  },
});

io.use((socket, next) => {
  const token =
    typeof socket.handshake.auth?.token === 'string'
      ? socket.handshake.auth.token.trim()
      : '';

  if (!token || !timingSafeEquals(token, config.token)) {
    next(new Error('Unauthorized: invalid Local Bridge token'));
    return;
  }
  next();
});

io.on('connection', (socket) => {
  socket.on('root:subscribe', (rootId: unknown) => {
    if (typeof rootId === 'string' && rootId.length > 0) {
      socket.join(`root:${rootId}`);
    }
  });
  socket.on('root:unsubscribe', (rootId: unknown) => {
    if (typeof rootId === 'string' && rootId.length > 0) {
      socket.leave(`root:${rootId}`);
    }
  });
});

watcherService.onChange((event) => {
  io.to(`root:${event.rootId}`).emit('fs:change', event);
});

terminalService.onOutput((event) => {
  io.to(`root:${event.rootId}`).emit('terminal:output', event);
});

terminalService.onExit((event) => {
  io.to(`root:${event.rootId}`).emit('terminal:exit', event);
});

httpServer.listen(config.port, config.host, () => {
  console.log(`[nexus-bridge] listening on http://${config.host}:${config.port} (Phase 2)`);
  console.log(`[nexus-bridge] allowed origins: ${config.allowedOrigins.join(', ')}`);
  console.log(
    `[nexus-bridge] max file size: ${Math.round(config.maxFileSizeBytes / (1024 * 1024))} MB`,
  );
  if (config.ephemeralToken) {
    console.log('');
    console.log('  Local Bridge Pairing Token (paste into IDE Explorer to connect):');
    console.log(`  ${config.token}`);
    console.log('');
    console.log('  Tip: Set BRIDGE_TOKEN in .env to keep a persistent token across restarts.');
  } else {
    console.log('[nexus-bridge] using configured BRIDGE_TOKEN from environment.');
  }
});

const shutdown = async () => {
  console.log('[nexus-bridge] shutting down...');
  previewService.stopAll();
  terminalService.killAll();
  await watcherService.closeAll();
  io.close();
  httpServer.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
