import { Loader2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';

import useGetAllPost from '@/hooks/useGetAllPost';

import Post from './Post';
import { Button } from './ui/button';

const PostSkeleton = () => (
  <div className="my-6 w-full max-w-[470px] mx-auto animate-pulse" aria-hidden="true">
    <div className="flex items-center gap-2 mb-3">
      <div className="h-8 w-8 rounded-full bg-gray-200" />
      <div className="h-3 w-24 rounded bg-gray-200" />
    </div>
    <div className="aspect-square w-full rounded bg-gray-200" />
    <div className="h-3 w-40 rounded bg-gray-200 mt-3" />
  </div>
);

/** The home feed with infinite scroll. */
const Posts = () => {
  const { posts } = useSelector((store) => store.post);
  const { loading, error, hasMore, loadMore } = useGetAllPost();
  const sentinelRef = useRef(null);

  // Load the next page when the bottom of the feed comes into view.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadMore();
      },
      { rootMargin: '600px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  if (loading && posts.length === 0) {
    return (
      <div className="w-full">
        <PostSkeleton />
        <PostSkeleton />
      </div>
    );
  }

  return (
    <div className="w-full">
      {posts.length === 0 && !loading && !error && (
        <p className="text-center text-gray-500 my-16">
          No posts yet. Follow people or share your first photo!
        </p>
      )}
      {posts.map((post) => (
        <Post key={post._id} post={post} />
      ))}

      <div ref={sentinelRef} />
      {loading && posts.length > 0 && (
        <div className="flex justify-center py-6 text-gray-500">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
      {error && (
        <div className="flex flex-col items-center gap-2 py-6 text-sm text-gray-500">
          Couldn&apos;t load more posts.
          <Button variant="secondary" size="sm" onClick={loadMore}>
            Try again
          </Button>
        </div>
      )}
      {!hasMore && posts.length > 0 && (
        <p className="text-center text-sm text-gray-500 py-8">You&apos;re all caught up ✨</p>
      )}
    </div>
  );
};

export default Posts;
