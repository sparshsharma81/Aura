import { createSlice } from '@reduxjs/toolkit';

const sortByTime = (a, b) => new Date(a.createdAt) - new Date(b.createdAt);
const idOf = (value) => (value && typeof value === 'object' ? String(value._id) : String(value));

const chatSlice = createSlice({
  name: 'chat',
  initialState: {
    onlineUsers: [],
    // Messages of the open conversation, oldest first.
    messages: [],
    hasMoreMessages: false,
    // Inbox: [{ _id, user, lastMessage, unreadCount, updatedAt }], newest first.
    conversations: [],
    // userId -> true while that user is typing to us.
    typingUsers: {},
  },
  reducers: {
    setOnlineUsers: (state, action) => {
      state.onlineUsers = action.payload || [];
    },
    setMessages: (state, action) => {
      state.messages = action.payload || [];
    },
    setHasMoreMessages: (state, action) => {
      state.hasMoreMessages = Boolean(action.payload);
    },
    prependMessages: (state, action) => {
      const known = new Set(state.messages.map((m) => String(m._id)));
      state.messages = [...action.payload.filter((m) => !known.has(String(m._id))), ...state.messages];
    },
    /** Adds a message, or replaces it if one with the same _id (or tempId) exists. */
    upsertMessage: (state, action) => {
      const { message, tempId } = action.payload;
      state.messages = state.messages.filter(
        (m) => String(m._id) !== String(message._id) && (!tempId || m._id !== tempId),
      );
      state.messages.push(message);
      state.messages.sort(sortByTime);
    },
    /** Applies reactions (or other changes) to a message in the open conversation. */
    updateMessage: (state, action) => {
      const { messageId, ...changes } = action.payload;
      const message = state.messages.find((m) => String(m._id) === String(messageId));
      if (message) Object.assign(message, changes);
    },
    removeMessage: (state, action) => {
      state.messages = state.messages.filter((m) => m._id !== action.payload);
    },
    /** The other user saw everything we sent them. */
    markSentMessagesSeen: (state, action) => {
      const { by, seenAt } = action.payload;
      state.messages.forEach((m) => {
        if (String(m.receiverId) === String(by) && !m.seenAt) m.seenAt = seenAt;
      });
      const conversation = state.conversations.find((c) => idOf(c.user) === String(by));
      if (conversation?.lastMessage && String(conversation.lastMessage.receiverId) === String(by)) {
        conversation.lastMessage.seenAt = conversation.lastMessage.seenAt || seenAt;
      }
    },
    setConversations: (state, action) => {
      state.conversations = action.payload || [];
    },
    /**
     * Moves the conversation with `otherUser` to the top with `message` as its preview.
     * `incrementUnread` counts it as unread (message received while that chat is closed).
     */
    touchConversation: (state, action) => {
      const { otherUser, message, incrementUnread } = action.payload;
      const otherId = idOf(otherUser);
      const index = state.conversations.findIndex((c) => idOf(c.user) === otherId);
      const existing = index >= 0 ? state.conversations.splice(index, 1)[0] : null;
      const user = existing?.user || (typeof otherUser === 'object' ? otherUser : { _id: otherId });
      state.conversations.unshift({
        _id: existing?._id || `local-${otherId}`,
        user,
        lastMessage: message,
        unreadCount: (existing?.unreadCount || 0) + (incrementUnread ? 1 : 0),
        updatedAt: message.createdAt,
      });
    },
    markConversationRead: (state, action) => {
      const conversation = state.conversations.find((c) => idOf(c.user) === String(action.payload));
      if (conversation) conversation.unreadCount = 0;
    },
    setTyping: (state, action) => {
      const { userId, typing } = action.payload;
      if (typing) state.typingUsers[userId] = true;
      else delete state.typingUsers[userId];
    },
  },
});

export const {
  setOnlineUsers,
  setMessages,
  setHasMoreMessages,
  prependMessages,
  upsertMessage,
  removeMessage,
  updateMessage,
  markSentMessagesSeen,
  setConversations,
  touchConversation,
  markConversationRead,
  setTyping,
} = chatSlice.actions;
export default chatSlice.reducer;
