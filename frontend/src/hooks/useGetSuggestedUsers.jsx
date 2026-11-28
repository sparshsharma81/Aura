import axios from 'axios';
import { useEffect } from 'react';
import { useDispatch } from 'react-redux';

import { API_URL } from '@/lib/config';
import { setSuggestedUsers } from '@/redux/authSlice';

/** Loads suggested users (also used as the chat contact list). */
const useGetSuggestedUsers = () => {
  const dispatch = useDispatch();

  useEffect(() => {
    const fetchSuggestedUsers = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/v1/user/suggested`, { withCredentials: true });
        if (res.data.success) dispatch(setSuggestedUsers(res.data.users || []));
      } catch (error) {
        console.error('Failed to load suggested users', error);
      }
    };
    fetchSuggestedUsers();
  }, [dispatch]);
};

export default useGetSuggestedUsers;
