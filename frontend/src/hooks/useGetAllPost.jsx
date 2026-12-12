import { useInfiniteQuery } from '@tanstack/react-query';
import axios from 'axios';
import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { API_URL } from '@/lib/config';
import { keys } from '@/lib/queryClient';
import { receiveFeedPage } from '@/redux/postSlice';

/**
 * Home feed with infinite scroll, fetched and cached by TanStack Query. Redux still holds the
 * posts (likes, comments and deletes edit them instantly), so each page that is actually fetched
 * is written to it here; a cache hit never overwrites newer local edits.
 */
const useGetAllPost = () => {
  const dispatch = useDispatch();
  const { feedCursor, feedHasMore } = useSelector((store) => store.post);

  const query = useInfiniteQuery({
    queryKey: keys.feed,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      const res = await axios.get(`${API_URL}/api/v1/post/all`, {
        params: pageParam ? { cursor: pageParam } : {},
        withCredentials: true,
      });
      if (!res.data.success) throw new Error('Failed to load feed');
      dispatch(receiveFeedPage({ ...res.data, append: Boolean(pageParam) }));
      return res.data;
    },
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : undefined),
  });

  const { fetchNextPage, hasNextPage, isFetchingNextPage, refetch } = query;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  return {
    loading: query.isLoading || isFetchingNextPage,
    error: query.isError,
    hasMore: Boolean(feedHasMore && feedCursor) || hasNextPage,
    loadMore,
    refresh: () => refetch(),
  };
};

export default useGetAllPost;
