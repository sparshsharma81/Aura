import axios from 'axios';

import { setConversations } from '@/redux/chatSlice';

import { API_URL } from './config';

/** Loads the inbox (conversations with last message + unread counts). */
export const fetchConversations = async (dispatch) => {
  try {
    const res = await axios.get(`${API_URL}/api/v1/message/conversations`, { withCredentials: true });
    if (res.data.success) dispatch(setConversations(res.data.conversations));
  } catch (error) {
    console.error('Failed to load conversations', error);
  }
};

/** Tells the server we have seen everything `userId` sent us. */
export const markSeenOnServer = (userId) =>
  axios.post(`${API_URL}/api/v1/message/seen/${userId}`, {}, { withCredentials: true }).catch(() => {});
