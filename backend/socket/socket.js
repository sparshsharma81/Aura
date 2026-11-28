import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import config from '../config/env.js';

import { registerCallHandlers } from './calls.js';

/** @type {Server} */
export let io;

/** userId -> number of open sockets (a user may have several tabs open). */
const onlineUsers = new Map();

const readCookie = (cookieHeader = '', name) => {
  const match = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : undefined;
};

const broadcastOnlineUsers = () => io.emit('getOnlineUsers', [...onlineUsers.keys()]);

/**
 * Each user joins a room named after their id, so emitting to the value
 * returned here reaches every open tab of that user. Returns undefined when
 * the user is offline.
 */
export const getReceiverSocketId = (userId) => {
  const id = userId?.toString();
  return id && onlineUsers.has(id) ? id : undefined;
};

/** Attaches Socket.IO to the HTTP server. Connections are authenticated with the JWT cookie. */
export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: { origin: config.corsOrigins, credentials: true },
  });

  io.use((socket, next) => {
    const token = readCookie(socket.handshake.headers.cookie, 'token');
    if (!token) return next(new Error('Unauthorized'));
    try {
      socket.data.userId = jwt.verify(token, config.jwtSecret).userId;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { userId } = socket.data;
    socket.join(userId);
    onlineUsers.set(userId, (onlineUsers.get(userId) || 0) + 1);
    broadcastOnlineUsers();
    // Lets a reconnecting client know the current online list immediately.
    socket.emit('getOnlineUsers', [...onlineUsers.keys()]);

    // Typing indicator: relayed only to the chat partner, with the sender taken
    // from the authenticated socket (clients cannot spoof `from`).
    const relayTyping = (event) => (payload) => {
      const to = typeof payload?.to === 'string' ? payload.to : null;
      if (to && to !== userId) emitToUser(to, event, { from: userId });
    };
    socket.on('typing', relayTyping('typing'));
    socket.on('stopTyping', relayTyping('stopTyping'));

    socket.on('disconnect', () => {
      const remaining = (onlineUsers.get(userId) || 1) - 1;
      if (remaining > 0) onlineUsers.set(userId, remaining);
      else onlineUsers.delete(userId);
      broadcastOnlineUsers();
    });

    // Audio/video call signaling (registered after presence so disconnects see the updated online list).
    registerCallHandlers(socket, { emitToUser, isOnline: (id) => onlineUsers.has(String(id)) });
  });

  return io;
};

/** Emits an event to a user if they are online. */
export const emitToUser = (userId, event, payload) => {
  const room = getReceiverSocketId(userId);
  if (room) io.to(room).emit(event, payload);
};
