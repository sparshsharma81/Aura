import axios from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { API_URL } from '@/lib/config';
import { receiveFeedPage } from '@/redux/postSlice';

/**
 * Home feed with infinite scroll. Loads the first page on mount and exposes
 * `loadMore()` for the next one.
 */
const useGetAllPost = () => {
  const dispatch = useDispatch();
  const { feedCursor, feedHasMore } = useSelector((store) => store.post);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const loadingRef = useRef(false);

  const fetchPage = useCallback(
    async (cursor) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      setError(false);
      try {
        const res = await axios.get(`${API_URL}/api/v1/post/all`, {
          params: cursor ? { before: cursor } : {},
          withCredentials: true,
        });
        if (res.data.success) dispatch(receiveFeedPage({ ...res.data, append: Boolean(cursor) }));
      } catch (err) {
        console.error('Failed to load feed', err);
        setError(true);
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [dispatch],
  );

  useEffect(() => {
    fetchPage(null);
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (feedHasMore && feedCursor) fetchPage(feedCursor);
  }, [feedHasMore, feedCursor, fetchPage]);

  return { loading, error, hasMore: feedHasMore, loadMore, refresh: () => fetchPage(null) };
};

export default useGetAllPost;
