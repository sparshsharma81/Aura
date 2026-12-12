import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { useDispatch } from 'react-redux';

import { API_URL } from '@/lib/config';
import { keys } from '@/lib/queryClient';
import { setSuggestedUsers } from '@/redux/authSlice';

/** Loads suggested users (also used as the chat contact list); cached for a minute. */
const useGetSuggestedUsers = () => {
  const dispatch = useDispatch();

  useQuery({
    queryKey: keys.suggested,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await axios.get(`${API_URL}/api/v1/user/suggested`, { withCredentials: true });
      const users = res.data.users || [];
      dispatch(setSuggestedUsers(users));
      return users;
    },
  });
};

export default useGetSuggestedUsers;
