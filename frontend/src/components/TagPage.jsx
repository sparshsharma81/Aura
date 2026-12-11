import axios from 'axios';
import { Hash, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useParams } from 'react-router-dom';

import { API_URL } from '@/lib/config';
import { setSelectedPost } from '@/redux/postSlice';

import CommentDialog from './CommentDialog';
import { Button } from './ui/button';

/** /explore/tags/:tag — grid of posts with a hashtag. */
const TagPage = () => {
  const { tag } = useParams();
  const dispatch = useDispatch();
  const [posts, setPosts] = useState([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const load = useCallback(
    async (before) => {
      setLoading(true);
      try {
        const res = await axios.get(`${API_URL}/api/v1/post/tag/${encodeURIComponent(tag)}`, {
          params: before ? { cursor: before } : {},
          withCredentials: true,
        });
        setPosts((list) => (before ? [...list, ...res.data.posts] : res.data.posts));
        setTotal(res.data.total);
        setCursor(res.data.nextCursor);
        setHasMore(res.data.hasMore);
      } catch {
        if (!before) setPosts([]);
      } finally {
        setLoading(false);
      }
    },
    [tag],
  );

  useEffect(() => {
    load(null);
  }, [load]);

  return (
    <div className="max-w-4xl mx-auto px-2 sm:px-6 py-6">
      <div className="flex items-center gap-4 sm:gap-8 mb-8 px-2">
        <div className="h-20 w-20 sm:h-36 sm:w-36 rounded-full bg-gray-100 flex items-center justify-center shrink-0">
          <Hash className="h-10 w-10 sm:h-16 sm:w-16 text-gray-500" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold">#{tag}</h1>
          <p className="text-gray-500">
            <span className="font-semibold text-black">{total}</span> {total === 1 ? 'post' : 'posts'}
          </p>
        </div>
      </div>

      {!loading && posts.length === 0 && (
        <p className="text-center text-gray-500 py-12">No posts with #{tag} yet.</p>
      )}

      <div className="grid grid-cols-3 gap-1 sm:gap-2">
        {posts.map((post) => (
          <button
            key={post._id}
            onClick={() => {
              dispatch(setSelectedPost(post));
              setOpen(true);
            }}
            className="relative aspect-square bg-gray-100"
          >
            <img src={post.image} alt="" loading="lazy" className="h-full w-full object-cover" />
            {post.media?.length > 1 && (
              <span className="absolute top-1.5 right-1.5 text-white text-xs bg-black/50 rounded px-1">
                {post.media.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading && (
        <div className="flex justify-center py-6 text-gray-500">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
      {hasMore && !loading && (
        <div className="flex justify-center py-6">
          <Button variant="secondary" onClick={() => load(cursor)}>
            Load more
          </Button>
        </div>
      )}

      <CommentDialog open={open} setOpen={setOpen} scopePosts={posts} />
    </div>
  );
};

export default TagPage;
