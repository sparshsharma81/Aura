import axios from 'axios';
import { useCallback, useEffect } from 'react';
import { useDispatch } from 'react-redux';

import { API_URL } from '@/lib/config';
import { setUserProfile } from '@/redux/authSlice';

/** Loads the profile shown on /profile/:id into the store; returns `refresh()`. */
const useGetUserProfile = (userId) => {
  const dispatch = useDispatch();

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await axios.get(`${API_URL}/api/v1/user/${userId}/profile`, { withCredentials: true });
      if (res.data.success) dispatch(setUserProfile(res.data.user));
    } catch (error) {
      console.error('Failed to load profile', error);
    }
  }, [userId, dispatch]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { refresh };
};

export default useGetUserProfile;
