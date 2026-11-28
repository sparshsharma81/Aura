# Real-time events (Socket.IO)

The Socket.IO server shares the HTTP server and port with the API.

## Connecting

The server authenticates each connection with the same `token` cookie used by the REST API, so a
client must be logged in first. Connections without a valid session are rejected with `Unauthorized`.

```js
import { io } from 'socket.io-client';

const socket = io(API_URL || undefined, { withCredentials: true, transports: ['websocket'] });
```

Each connected user joins a room named after their user id. Events reach every open tab of that user.

## Server → client events

| Event                 | Sent to                             | Payload                                                                            |
| --------------------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| `getOnlineUsers`      | everyone, whenever presence changes | `string[]`: ids of online users                                                    |
| `newMessage`          | message recipient                   | the saved `Message` document                                                       |
| `messageNotification` | message recipient                   | `{ type: 'message', userId, userDetails, text, conversationId }`                   |
| `notification`        | post owner / followed user          | `{ type: 'like' \| 'comment' \| 'follow', userId, userDetails, postId?, message }` |

`userDetails` contains `_id`, `username` and `profilePicture` of the user who triggered the event.
Notifications are not sent for actions on your own content.

## Where it lives

- Server: `backend/socket/socket.js` (`initSocket`, `emitToUser`, `getReceiverSocketId`)
- Client: `frontend/src/App.jsx` (connection and listeners), `hooks/useGetRTM.jsx` (chat messages),
  `components/NotificationToast.jsx` (toasts)

## Audio & video calls (WebRTC)

Calls are peer-to-peer WebRTC: audio and video go directly between the two browsers. The server only
relays the setup messages, and only between the two participants of a call (`backend/socket/calls.js`).

| Client → server | Payload                                          | Server → other side                                           |
| --------------- | ------------------------------------------------ | ------------------------------------------------------------- |
| `call:invite`   | `{ to, callId, type: 'audio' \| 'video' }`       | `call:incoming` `{ callId, type, from, fromUser }`            |
| `call:accept`   | `{ to, callId }`                                 | `call:accepted` (+ `call:handled` to the callee's other tabs) |
| `call:reject`   | `{ to, callId }`                                 | `call:rejected` `{ reason: 'declined' \| 'busy' }`            |
| `call:signal`   | `{ to, callId, data: { sdp } \| { candidate } }` | `call:signal`                                                 |
| `call:end`      | `{ to, callId, reason? }`                        | `call:ended` `{ reason }`                                     |

The caller may also receive `call:unavailable` (callee offline) or `call:busy`. If a participant's last
tab disconnects, the other side gets `call:ended` with reason `disconnected`.

**ICE servers:** `GET /api/v1/call/ice-servers` returns public STUN servers plus an optional TURN relay
(`TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`). Without TURN, calls between some networks (strict
corporate firewalls, some mobile carriers) may fail to connect. A TURN service such as
[Metered](https://www.metered.ca/tools/openrelay/), Twilio, or a self-hosted coturn fixes that.

**Browser requirements:** camera/microphone access only works on `https://` or `http://localhost`.
