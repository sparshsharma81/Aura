import axios from 'axios';
import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { API_URL } from '@/lib/config';
import { setAuthUser } from '@/redux/authSlice';

/**
 * Returns `toggleFollow(targetUserId, username?, { code }?)`.
 * Response `type`: 'followed' | 'unfollowed' | 'requested' (private account) | 'request_cancelled'.
 * Keeps the logged-in user's `following` list in sync.
 */
const useFollowToggle = () => {
  const dispatch = useDispatch();
  const me = useSelector((store) => store.auth.user);

  return useCallback(
    async (targetUserId, _username, { code } = {}) => {
      const res = await axios.post(
        `${API_URL}/api/v1/user/followorunfollow/${targetUserId}`,
        code ? { code } : {},
        { withCredentials: true },
      );
      const type = res.data?.type;
      if (me && (type === 'followed' || type === 'unfollowed')) {
        const others = (me.following || []).filter((id) => String(id) !== String(targetUserId));
        dispatch(setAuthUser({ ...me, following: type === 'followed' ? [...others, targetUserId] : others }));
      }
      return res;
    },
    [dispatch, me],
  );
};

export default useFollowToggle;
