import { createContext } from 'react';

/**
 * Call context value:
 *   call         – null or { callId, peer, type: 'audio'|'video', direction, status, startedAt }
 *   startCall(peer, type), acceptCall(), declineCall(), endCall()
 *   toggleMute(), toggleCamera(), muted, cameraOff
 *   localStream, remoteStream
 */
export const CallContext = createContext(null);
