import axios from 'axios';
import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { API_URL } from '@/lib/config';
import { markConversationRead, setHasMoreMessages, setMessages } from '@/redux/chatSlice';

/** Loads the latest messages with the selected chat user (the server marks them as seen). */
const useGetAllMessage = () => {
  const dispatch = useDispatch();
  const selectedUserId = useSelector((store) => store.auth.selectedUser?._id);

  useEffect(() => {
    dispatch(setMessages([]));
    dispatch(setHasMoreMessages(false));
    if (!selectedUserId) return undefined;

    let cancelled = false;
    const fetchAllMessage = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/v1/message/all/${selectedUserId}`, {
          withCredentials: true,
        });
        if (cancelled || !res.data.success) return;
        dispatch(setMessages(res.data.messages || []));
        dispatch(setHasMoreMessages(res.data.hasMore));
        dispatch(markConversationRead(selectedUserId));
      } catch (error) {
        console.error('Failed to load messages', error);
      }
    };
    fetchAllMessage();

    return () => {
      cancelled = true;
    };
  }, [selectedUserId, dispatch]);
};

export default useGetAllMessage;
