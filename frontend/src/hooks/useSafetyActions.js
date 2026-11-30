import axios from 'axios';
import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { setAuthUser } from '@/redux/authSlice';
import { setConversations } from '@/redux/chatSlice';
import { setPosts } from '@/redux/postSlice';

/**
 * Block / mute actions that also tidy up the local state, so the person's
 * posts and chats disappear immediately without a reload.
 */
const useSafetyActions = () => {
  const dispatch = useDispatch();
  const me = useSelector((store) => store.auth.user);
  const posts = useSelector((store) => store.post.posts);
  const conversations = useSelector((store) => store.chat.conversations);

  const hideFromFeed = useCallback(
    (userId) => dispatch(setPosts(posts.filter((p) => String(p.author?._id) !== String(userId)))),
    [dispatch, posts],
  );

  const toggleBlock = useCallback(
    async (user, { confirm = true } = {}) => {
      if (
        confirm &&
        !window.confirm(
          `Block @${user.username}? They won't be able to find your profile, posts or stories, or message or call you. They won't be notified.`,
        )
      ) {
        return null;
      }
      try {
        const res = await axios.post(
          `${API_URL}/api/v1/safety/block/${user._id}`,
          {},
          { withCredentials: true },
        );
        toast.success(res.data.message);
        if (res.data.blocked) {
          hideFromFeed(user._id);
          dispatch(setConversations(conversations.filter((c) => String(c.user?._id) !== String(user._id))));
          if (me) {
            const without = (list = []) => list.filter((id) => String(id) !== String(user._id));
            dispatch(
              setAuthUser({ ...me, following: without(me.following), followers: without(me.followers) }),
            );
          }
        }
        return res.data.blocked;
      } catch (error) {
        toast.error(getErrorMessage(error));
        return null;
      }
    },
    [conversations, dispatch, hideFromFeed, me],
  );

  const toggleMute = useCallback(
    async (user) => {
      try {
        const res = await axios.post(
          `${API_URL}/api/v1/safety/mute/${user._id}`,
          {},
          { withCredentials: true },
        );
        toast.success(res.data.message);
        if (res.data.muted) hideFromFeed(user._id);
        return res.data.muted;
      } catch (error) {
        toast.error(getErrorMessage(error));
        return null;
      }
    },
    [hideFromFeed],
  );

  return { toggleBlock, toggleMute };
};

export default useSafetyActions;
