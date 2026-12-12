import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { useCallback, useEffect } from 'react';
import { useDispatch, useStore } from 'react-redux';

import { API_URL } from '@/lib/config';
import { keys } from '@/lib/queryClient';
import { setUserProfile } from '@/redux/authSlice';

/**
 * Loads the profile shown on /profile/:id into the store; returns `refresh()`.
 * Revisiting a profile shows the cached copy at once, then revalidates it in the background.
 */
const useGetUserProfile = (userId) => {
  const dispatch = useDispatch();
  const store = useStore();
  const queryClient = useQueryClient();

  const { refetch } = useQuery({
    queryKey: keys.profile(userId),
    enabled: Boolean(userId),
    staleTime: 0, // always revalidate: follow state and post counts change often
    queryFn: async () => {
      const res = await axios.get(`${API_URL}/api/v1/user/${userId}/profile`, { withCredentials: true });
      if (!res.data.success) throw new Error('Failed to load profile');
      dispatch(setUserProfile(res.data.user));
      return res.data.user;
    },
  });

  // Instant paint from the cache while the revalidation is in flight.
  useEffect(() => {
    const cached = queryClient.getQueryData(keys.profile(userId));
    const shown = store.getState().auth.userProfile;
    if (cached && String(shown?._id) !== String(userId)) dispatch(setUserProfile(cached));
  }, [userId, queryClient, store, dispatch]);

  const refresh = useCallback(() => refetch(), [refetch]);
  return { refresh };
};

export default useGetUserProfile;
