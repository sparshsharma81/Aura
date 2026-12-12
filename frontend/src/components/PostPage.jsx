import axios from 'axios';
import { Loader2, Lock } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { useParams } from 'react-router-dom';

import { API_URL } from '@/lib/config';
import { keys } from '@/lib/queryClient';
import { setPosts } from '@/redux/postSlice';

import Post from './Post';

/** /p/:id — a single post (linked from notifications and "Copy link"). */
const PostPage = () => {
  const { id } = useParams();
  const dispatch = useDispatch();
  const store = useStore();
  const { posts } = useSelector((store) => store.post);
  const post = posts.find((p) => String(p._id) === String(id));

  const query = useQuery({
    queryKey: keys.post(id),
    retry: false, // 403 (private) and 404 are final answers
    staleTime: 15_000,
    queryFn: async () => {
      const res = await axios.get(`${API_URL}/api/v1/post/${id}`, { withCredentials: true });
      // Put it in the store so likes/comments/edits update it like any feed post.
      const current = store.getState().post.posts;
      dispatch(setPosts([res.data.post, ...current.filter((p) => String(p._id) !== String(id))]));
      return res.data.post;
    },
  });
  const status = query.isError
    ? query.error.response?.status === 403
      ? 'private'
      : 'missing'
    : query.isSuccess
      ? 'ready'
      : 'loading';

  if (status === 'loading' && !post) {
    return (
      <div className="flex justify-center py-20 text-gray-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }
  if (status === 'private') {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-center px-4">
        <Lock className="h-10 w-10 text-gray-500" />
        <h1 className="font-semibold">This post is from a private account</h1>
        <p className="text-sm text-gray-500">Follow the account to see it.</p>
      </div>
    );
  }
  if (status === 'missing' || !post) {
    return <p className="text-center py-20 text-gray-500">This post isn&apos;t available.</p>;
  }
  return (
    <div className="px-2 py-4">
      <Post post={post} />
    </div>
  );
};

export default PostPage;
