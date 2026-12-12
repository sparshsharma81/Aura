import axios from 'axios';
import { toast } from 'sonner';

import { setAuthUser } from '@/redux/authSlice';

import { queryClient } from './queryClient';

/**
 * Returns a human-readable message for any request error, including network
 * failures where `error.response` is undefined (e.g. the server is waking up).
 */
export const getErrorMessage = (error, fallback = 'Something went wrong. Please try again.') => {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ERR_NETWORK') return 'Cannot reach the server. Check your connection and try again.';
  return fallback;
};

let interceptorsInstalled = false;

/**
 * When the session cookie expires the backend answers 401. Clear the stored
 * user so ProtectedRoutes sends the visitor to /login instead of leaving a
 * half-working, "logged in" UI.
 */
export const setupApiInterceptors = (store) => {
  if (interceptorsInstalled) return;
  interceptorsInstalled = true;

  axios.interceptors.response.use(
    (response) => response,
    (error) => {
      const isAuthRequest = /\/api\/v1\/user\/(login|register|logout)/.test(error?.config?.url || '');
      if (error?.response?.status === 401 && !isAuthRequest && store.getState().auth.user) {
        store.dispatch(setAuthUser(null));
        queryClient.clear();
        toast.error('Your session has expired. Please log in again.');
      }
      return Promise.reject(error);
    },
  );
};
