import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { getCorsOrigins } from '../config/env.js';
import { verifyAccessToken } from '../utils/jwt.js';

export function createSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: getCorsOrigins(),
      credentials: true,
    },
  });

  // Authenticate WebSocket handshakes using JWT
  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : undefined;

    if (!token) {
      next(new Error('Authentication required'));
      return;
    }

    try {
      const payload = verifyAccessToken(token);
      socket.data.user = payload;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.user?.sub as string | undefined;
    if (userId) {
      socket.join(`user:${userId}`);
    }

    socket.on('workspace:join', (workspaceId: unknown) => {
      if (typeof workspaceId === 'string' && workspaceId.length > 0) {
        socket.join(`workspace:${workspaceId}`);
      }
    });

    socket.on('disconnect', () => {
      // Cleanup handled automatically by Socket.IO
    });
  });

  return io;
}
