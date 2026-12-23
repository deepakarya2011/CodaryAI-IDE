import { io, type Socket } from 'socket.io-client';
import { getStoredToken } from './api';

let socket: Socket | null = null;

export function connectSocket(): Socket | null {
  const token = getStoredToken();
  if (!token) return null;

  if (socket) {
    socket.auth = { token };
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io(import.meta.env.VITE_WS_URL || window.location.origin, {
    auth: { token },
    autoConnect: true,
    reconnectionAttempts: 5,
  });

  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
