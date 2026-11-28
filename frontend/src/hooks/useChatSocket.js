import axios from 'axios';
import { useEffect } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { toast } from 'sonner';

import { fetchConversations, markSeenOnServer } from '@/lib/chatApi';
import { API_URL } from '@/lib/config';
import { messagePreview } from '@/lib/messagePreview';
import {
  markConversationRead,
  markSentMessagesSeen,
  setMessages,
  setTyping,
  touchConversation,
  updateMessage,
  upsertMessage,
} from '@/redux/chatSlice';

const TYPING_TIMEOUT_MS = 4000;

/**
 * All real-time chat events, wired once for the whole app:
 * new messages (any conversation), seen receipts, typing indicators,
 * and a resync after the socket reconnects.
 */
const useChatSocket = () => {
  const dispatch = useDispatch();
  const store = useStore();
  const { socket } = useSelector((s) => s.socketio);
  const userId = useSelector((s) => s.auth.user?._id);

  useEffect(() => {
    if (!socket || !userId) return undefined;
    const typingTimers = new Map();
    const openChatId = () => store.getState().auth.selectedUser?._id;

    const clearTyping = (from) => {
      clearTimeout(typingTimers.get(from));
      typingTimers.delete(from);
      dispatch(setTyping({ userId: from, typing: false }));
    };

    const onNewMessage = (message) => {
      const senderId = String(message.senderId);
      const receiverId = String(message.receiverId);
      const incoming = receiverId === String(userId);
      const otherId = incoming ? senderId : receiverId;
      const isOpen = String(openChatId()) === otherId;

      if (incoming) clearTyping(senderId);
      if (isOpen) {
        dispatch(upsertMessage({ message }));
        if (incoming && document.visibilityState === 'visible') markSeenOnServer(otherId);
      }

      const state = store.getState();
      const knownUser =
        state.chat.conversations.find((c) => String(c.user?._id) === otherId)?.user ||
        state.auth.suggestedUsers?.find((u) => String(u._id) === otherId) ||
        (isOpen ? state.auth.selectedUser : null);

      dispatch(
        touchConversation({
          otherUser: knownUser || otherId,
          message,
          incrementUnread: incoming && !(isOpen && document.visibilityState === 'visible'),
        }),
      );
      // Unknown sender (first message from someone new): reload the inbox to get their profile.
      if (!knownUser) fetchConversations(dispatch);

      if (incoming && !isOpen) {
        toast(knownUser?.username || 'New message', { description: messagePreview(message, userId) });
      }
    };

    const onMessagesSeen = (payload) => dispatch(markSentMessagesSeen(payload));

    const onTyping = ({ from }) => {
      clearTimeout(typingTimers.get(from));
      dispatch(setTyping({ userId: from, typing: true }));
      // Safety net in case the stopTyping event is lost.
      typingTimers.set(
        from,
        setTimeout(() => clearTyping(from), TYPING_TIMEOUT_MS),
      );
    };
    const onStopTyping = ({ from }) => clearTyping(from);

    // After a reconnect, catch up on anything missed while offline.
    const onReconnect = async () => {
      fetchConversations(dispatch);
      const chatId = openChatId();
      if (!chatId) return;
      try {
        const res = await axios.get(`${API_URL}/api/v1/message/all/${chatId}`, { withCredentials: true });
        if (res.data.success && String(openChatId()) === String(chatId)) {
          dispatch(setMessages(res.data.messages));
          dispatch(markConversationRead(chatId));
        }
      } catch {
        // ignore; the next reconnect will retry
      }
    };

    // When the tab becomes visible again, mark the open chat as seen.
    const onVisible = () => {
      const chatId = openChatId();
      if (document.visibilityState === 'visible' && chatId) {
        markSeenOnServer(chatId);
        dispatch(markConversationRead(chatId));
      }
    };

    const onReaction = ({ messageId, reactions }) => dispatch(updateMessage({ messageId, reactions }));

    socket.on('newMessage', onNewMessage);
    socket.on('messageReaction', onReaction);
    socket.on('messagesSeen', onMessagesSeen);
    socket.on('typing', onTyping);
    socket.on('stopTyping', onStopTyping);
    socket.io.on('reconnect', onReconnect);
    document.addEventListener('visibilitychange', onVisible);
    fetchConversations(dispatch);

    return () => {
      socket.off('newMessage', onNewMessage);
      socket.off('messageReaction', onReaction);
      socket.off('messagesSeen', onMessagesSeen);
      socket.off('typing', onTyping);
      socket.off('stopTyping', onStopTyping);
      socket.io.off('reconnect', onReconnect);
      document.removeEventListener('visibilitychange', onVisible);
      typingTimers.forEach(clearTimeout);
    };
  }, [socket, userId, dispatch, store]);
};

export default useChatSocket;
