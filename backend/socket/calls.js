import { User } from '../models/user.model.js';
import { isBlockedBetween } from '../utils/blocking.js';
import { createMessage } from '../utils/chatMessages.js';

/**
 * WebRTC call signaling over Socket.IO.
 *
 * Media flows peer-to-peer between browsers; the server only relays the
 * setup messages (invite / accept / SDP / ICE candidates / end) between the
 * two participants, using the authenticated user id of each socket.
 *
 * Client -> server events (payload always includes `to` and `callId`):
 *   call:invite  { to, callId, type: 'audio' | 'video' }
 *   call:accept  { to, callId }
 *   call:reject  { to, callId, reason? }
 *   call:signal  { to, callId, data }   // { sdp } or { candidate }
 *   call:end     { to, callId, reason? }
 *
 * Server -> client events:
 *   call:incoming, call:accepted, call:rejected, call:signal, call:ended,
 *   call:unavailable (callee offline), call:busy, call:handled (answered/declined in another tab)
 */

/** userId -> call entry for users currently ringing or in a call (both sides share `shared`). */
const activeCalls = new Map();

const CALL_TYPES = new Set(['audio', 'video']);
/** Socket payloads come from clients: treat anything that is not a plain object as empty. */
const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const isValidId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 100;

const clearCall = (userId, callId) => {
  const entry = activeCalls.get(userId);
  if (entry && (!callId || entry.callId === callId)) activeCalls.delete(userId);
};

/**
 * Writes the call into the chat history (like Instagram: "Missed video call", "Audio call · 3:24").
 * Stored as sent by the caller, so it appears on the caller's side of the thread.
 */
const logCall = (call, status) => {
  if (!call || call.logged) return;
  call.logged = true;
  const answered = Boolean(call.acceptedAt);
  const finalStatus = status === 'completed' && !answered ? 'missed' : status;
  const duration = finalStatus === 'completed' ? Math.round((Date.now() - call.acceptedAt) / 1000) : 0;
  createMessage({
    senderId: call.callerId,
    receiverId: call.calleeId,
    kind: 'call',
    call: { type: call.type, status: finalStatus, duration },
    notifyReceiver: false,
  }).catch((error) => console.error('[calls] Failed to log call', error));
};

/** The shared call object for a user, if any. */
const sharedCall = (userId) => activeCalls.get(userId)?.shared;

/** True if both users are in the same call. */
const inCallTogether = (a, b, callId) =>
  activeCalls.get(a)?.callId === callId && activeCalls.get(b)?.callId === callId;

export const registerCallHandlers = (socket, { emitToUser, isOnline }) => {
  const { userId } = socket.data;

  socket.on('call:invite', async (payload) => {
    const { to, callId, type } = asObject(payload);
    if (!isValidId(to) || !isValidId(callId) || !CALL_TYPES.has(type) || to === userId) return;
    if (await isBlockedBetween(userId, to).catch(() => true)) {
      socket.emit('call:unavailable', { callId, to });
      return;
    }

    if (!isOnline(to)) {
      socket.emit('call:unavailable', { callId, to });
      return;
    }
    if (activeCalls.has(to)) {
      socket.emit('call:busy', { callId, to });
      return;
    }

    const shared = { callId, callerId: userId, calleeId: to, type, acceptedAt: null, logged: false };
    activeCalls.set(userId, { callId, peerId: to, shared });
    activeCalls.set(to, { callId, peerId: userId, shared });

    const caller = await User.findById(userId).select('username profilePicture').lean();
    emitToUser(to, 'call:incoming', {
      callId,
      type,
      from: userId,
      fromUser: caller
        ? { _id: String(caller._id), username: caller.username, profilePicture: caller.profilePicture }
        : null,
    });
  });

  socket.on('call:accept', (payload) => {
    const { to, callId } = asObject(payload);
    if (!isValidId(to) || !inCallTogether(userId, to, callId)) return;
    const shared = sharedCall(userId);
    if (shared && !shared.acceptedAt) shared.acceptedAt = Date.now();
    emitToUser(to, 'call:accepted', { callId, from: userId });
    // Stop ringing in this user's other tabs.
    socket.to(userId).emit('call:handled', { callId });
  });

  socket.on('call:reject', (payload) => {
    const { to, callId, reason } = asObject(payload);
    if (!isValidId(to) || !inCallTogether(userId, to, callId)) return;
    logCall(sharedCall(userId), reason === 'busy' ? 'missed' : 'declined');
    clearCall(userId, callId);
    clearCall(to, callId);
    emitToUser(to, 'call:rejected', {
      callId,
      from: userId,
      reason: reason === 'busy' ? 'busy' : 'declined',
    });
    socket.to(userId).emit('call:handled', { callId });
  });

  socket.on('call:signal', (payload) => {
    const { to, callId, data } = asObject(payload);
    if (!isValidId(to) || !inCallTogether(userId, to, callId) || !data || typeof data !== 'object') return;
    emitToUser(to, 'call:signal', { callId, from: userId, data });
  });

  socket.on('call:end', (payload) => {
    const { to, callId, reason } = asObject(payload);
    if (!isValidId(to) || !isValidId(callId)) return;
    // Only the two participants can end a call; anyone else is ignored.
    if (!inCallTogether(userId, to, callId)) {
      clearCall(userId, callId); // still drop a stale entry of our own
      return;
    }
    logCall(sharedCall(userId), 'completed');
    clearCall(userId, callId);
    clearCall(to, callId);
    emitToUser(to, 'call:ended', { callId, from: userId, reason: String(reason || 'ended').slice(0, 30) });
  });

  // Hanging up when the last tab of a user disconnects in the middle of a call.
  socket.on('disconnect', () => {
    if (isOnline(userId)) return; // another tab is still connected
    const entry = activeCalls.get(userId);
    if (!entry) return;
    logCall(entry.shared, 'completed');
    clearCall(userId, entry.callId);
    clearCall(entry.peerId, entry.callId);
    emitToUser(entry.peerId, 'call:ended', { callId: entry.callId, from: userId, reason: 'disconnected' });
  });
};
