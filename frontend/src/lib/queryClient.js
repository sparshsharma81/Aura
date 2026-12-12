import { QueryClient } from '@tanstack/react-query';

/**
 * One shared cache for server data. Pages show cached data instantly and revalidate in the
 * background (stale-while-revalidate); identical in-flight requests are merged into one.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, // data younger than this is not refetched on mount
      gcTime: 5 * 60_000, // unused data is kept this long so revisits are instant
      retry: (failureCount, error) => {
        const status = error?.response?.status;
        if (status && status < 500 && status !== 429) return false; // 401/403/404 will not fix themselves
        return failureCount < 2;
      },
      refetchOnWindowFocus: false, // the app is realtime-ish already; avoid surprise refetch storms
    },
  },
});

/** Cache keys in one place so invalidation never drifts from the hooks that read them. */
export const keys = {
  feed: ['feed'],
  profile: (id) => ['profile', String(id)],
  post: (id) => ['post', String(id)],
  comments: (postId) => ['comments', String(postId)],
  suggested: ['suggested-users'],
  search: (q) => ['user-search', q],
};
