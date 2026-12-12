import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogTrigger, DialogTitle, DialogDescription } from './ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Link } from 'react-router-dom';
import { MoreHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './ui/button';
import { useDispatch, useSelector } from 'react-redux';
import Comment from './Comment';
import MediaCarousel from './MediaCarousel';
import { postMedia } from '@/lib/media';
import axios from 'axios';
import { toast } from 'sonner';
import { setPosts, setSelectedPost, updatePost } from '@/redux/postSlice';
import { commentCountOf } from '@/lib/utils';
import LoadMoreSentinel from './LoadMoreSentinel';
import { getErrorMessage } from '@/lib/api';
import { ADMIN_USER_ID, API_URL } from '@/lib/config';
import { keys } from '@/lib/queryClient';

const CommentDialog = ({ open, setOpen, scopePosts }) => {
  const [text, setText] = useState('');
  const { selectedPost, posts } = useSelector((store) => store.post);
  const { user } = useSelector((store) => store.auth);
  const dispatch = useDispatch();
  const url = API_URL;

  // Use scoped posts when provided (e.g. profile view), otherwise fall back to global posts
  // Normalize navPosts so each entry is a full post object. scopePosts may be an array of post objects
  // or an array of post IDs (e.g. bookmarks). For ID entries we look up the full post in the global `posts`.
  const rawNav = Array.isArray(scopePosts) ? scopePosts : posts;
  const navPosts = useMemo(
    () =>
      rawNav
        .map((item) => {
          if (!item) return null;
          if (typeof item === 'object' && item._id) return item;
          if (typeof item === 'string') {
            const match = posts.find((p) => String(p._id) === String(item));
            return match || null;
          }
          return null;
        })
        .filter(Boolean),
    [rawNav, posts],
  );

  // Track current index within navPosts so navigation stays scoped and stable
  const [currentIndex, setCurrentIndex] = useState(-1);

  useEffect(() => {
    if (!selectedPost || !navPosts.length) {
      setCurrentIndex(-1);
      return;
    }
    const idx = navPosts.findIndex((item) => String(item._id) === String(selectedPost._id));
    setCurrentIndex(idx);
  }, [selectedPost, navPosts]);

  const canNavigate = navPosts.length > 1 && currentIndex !== -1;

  // Circular navigation: move left/right and wrap using modular arithmetic
  const goToAdjacentPost = (direction) => {
    const len = navPosts?.length || 0;
    if (len < 2 || currentIndex === -1) return;
    const delta = direction === 'left' ? -1 : 1;
    const newIdx = (currentIndex + delta + len) % len; // wrap-around
    const newPost = navPosts[newIdx];
    // Update selected post in redux so the rest of the app is in sync
    dispatch(setSelectedPost(newPost));
    setCurrentIndex(newIdx);
  };

  // Comments are loaded page by page (newest first) and cached per post, so reopening a post
  // shows its comments instantly while they revalidate.
  const selectedPostId = selectedPost?._id;
  const queryClient = useQueryClient();
  const commentsQuery = useInfiniteQuery({
    queryKey: keys.comments(selectedPostId),
    enabled: Boolean(open && selectedPostId),
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      const res = await axios.get(`${url}/api/v1/post/${selectedPostId}/comment/all`, {
        params: pageParam ? { cursor: pageParam } : {},
        withCredentials: true,
      });
      return res.data;
    },
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : undefined),
  });
  const comment = useMemo(() => {
    const seen = new Set();
    return (commentsQuery.data?.pages || [])
      .flatMap((page) => page.comments || [])
      .filter((c) => !seen.has(String(c._id)) && seen.add(String(c._id)));
  }, [commentsQuery.data]);
  const commentCursor = commentsQuery.hasNextPage;
  const loadingComments = commentsQuery.isFetching;

  useEffect(() => {
    if (commentsQuery.isError) toast.error('Failed to load comments');
  }, [commentsQuery.isError]);

  const loadMoreComments = () => {
    if (commentsQuery.hasNextPage && !commentsQuery.isFetchingNextPage) commentsQuery.fetchNextPage();
  };

  // Keyboard navigation: left/right arrow to navigate when dialog is open
  useEffect(() => {
    if (!open) return;

    const keyHandler = (e) => {
      // ignore if modifiers are pressed
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // don't navigate while typing in an input/textarea or contentEditable
      const active = document.activeElement;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || active?.isContentEditable) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToAdjacentPost('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToAdjacentPost('right');
      }
    };

    window.addEventListener('keydown', keyHandler);
    return () => window.removeEventListener('keydown', keyHandler);
  }, [open, currentIndex, navPosts.length]);

  const changeEventHandler = (e) => {
    const inputText = e.target.value;
    if (inputText.trim()) {
      setText(inputText);
    } else {
      setText('');
    }
  };

  const sendMessageHandler = async () => {
    try {
      const res = await axios.post(
        `${url}/api/v1/post/${selectedPost?._id}/comment`,
        { text },
        {
          headers: {
            'Content-Type': 'application/json',
          },
          withCredentials: true,
        },
      );

      if (res.data.success) {
        queryClient.setQueryData(keys.comments(selectedPost._id), (cached) =>
          cached
            ? {
                ...cached,
                pages: cached.pages.map((page, i) =>
                  i === 0 ? { ...page, comments: [res.data.comment, ...(page.comments || [])] } : page,
                ),
              }
            : cached,
        );
        dispatch(updatePost({ _id: selectedPost._id, commentCount: commentCountOf(selectedPost) + 1 }));
        toast.success(res.data.message);
        setText('');
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to add comment'));
    }
  };
  const deletePostHandler = async () => {
    try {
      const res = await axios.delete(`${url}/api/v1/post/delete/${selectedPost?._id}`, {
        withCredentials: true,
      });

      if (res.data.success) {
        const updatedPostData = posts.filter((postItem) => postItem?._id !== selectedPost?._id);
        dispatch(setPosts(updatedPostData));
        toast.success(res.data.message);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to delete post'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="w-[calc(100%-1rem)] sm:max-w-5xl max-h-[92dvh] p-0 overflow-hidden flex flex-col">
        <DialogTitle className="sr-only">Post comments</DialogTitle>
        <DialogDescription className="sr-only">View and add comments to the post</DialogDescription>
        {/* this oniniteractoutside is a method which prevent clicking outside */}
        <div className="flex flex-col md:flex-row flex-1 relative min-h-0">
          {/* Left / Right navigation buttons */}
          <Button
            variant="ghost"
            onClick={() => goToAdjacentPost('left')}
            disabled={!canNavigate}
            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 p-2"
            aria-label="Previous post"
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            onClick={() => goToAdjacentPost('right')}
            disabled={!canNavigate}
            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 p-2"
            aria-label="Next post"
          >
            <ChevronRight />
          </Button>
          <div className="w-full md:w-1/2 bg-black flex items-center">
            <MediaCarousel
              key={selectedPost?._id}
              media={postMedia(selectedPost)}
              className="w-full h-[40dvh] md:h-full md:min-h-[500px] md:rounded-l-lg"
              mediaClassName="w-full h-full object-contain"
            />
          </div>
          <div className="w-full md:w-1/2 flex flex-col justify-between min-h-0">
            {/* pr-12 keeps the options button clear of the dialog's close button (absolute, top-right). */}
            <div className="flex items-center justify-between p-4 pr-12">
              <div className="flex gap-3 items-center">
                <Link to={`/profile/${selectedPost?.author?._id}`} onClick={() => setOpen(false)}>
                  <Avatar>
                    <AvatarImage src={selectedPost?.author?.profilePicture} />
                    <AvatarFallback>
                      {' '}
                      <img
                        src={selectedPost?.author?.profilePicture || '/profile.jpeg'}
                        alt="default"
                        className="w-full h-full object-cover"
                      />
                    </AvatarFallback>
                  </Avatar>
                </Link>
                <div>
                  <Link
                    to={`/profile/${selectedPost?.author?._id}`}
                    onClick={() => setOpen(false)}
                    className="font-semibold text-xs"
                  >
                    {selectedPost?.author?.username}
                  </Link>
                  {/* <span className='text-gray-600 text-sm'>Bio here...</span> */}
                </div>
              </div>

              <Dialog>
                <DialogTrigger asChild>
                  <button type="button" aria-label="Post options" className="p-1 rounded hover:bg-gray-100">
                    <MoreHorizontal />
                  </button>
                </DialogTrigger>
                <DialogContent className="flex flex-col items-center text-sm text-center">
                  <DialogTitle className="sr-only">Post options</DialogTitle>
                  <DialogDescription className="sr-only">Actions for this post</DialogDescription>
                  <div className="cursor-pointer w-full text-[#ED4956] font-bold">Unfollow</div>
                  <div className="cursor-pointer w-full">Add to favorites</div>
                  {user && (user?._id === selectedPost?.author?._id || user?._id === ADMIN_USER_ID) && (
                    <Button onClick={deletePostHandler} variant="ghost" className="cursor-pointer w-fit">
                      Delete
                    </Button>
                  )}
                </DialogContent>
              </Dialog>
            </div>
            <hr />
            <div className="flex-1 overflow-y-auto max-h-[28dvh] md:max-h-96 p-4">
              {comment.map((comment) => (
                <Comment key={comment._id} comment={comment} />
              ))}
              {commentCursor && (
                <LoadMoreSentinel onVisible={loadMoreComments} loading={loadingComments} rootMargin="200px" />
              )}
              {!commentCursor && !loadingComments && comment.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-6">No comments yet.</p>
              )}
            </div>
            <div className="p-4">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={text}
                  onChange={changeEventHandler}
                  placeholder="Add a comment..."
                  className="w-full outline-none border text-sm border-gray-300 p-2 rounded"
                />
                <Button disabled={!text.trim()} onClick={sendMessageHandler} variant="outline">
                  Send
                </Button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CommentDialog;
