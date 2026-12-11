import axios from 'axios';
import { Bookmark, Link2, MessageCircle, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { FaHeart, FaRegHeart } from 'react-icons/fa';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import useSafetyActions from '@/hooks/useSafetyActions';
import { getErrorMessage } from '@/lib/api';
import { ADMIN_USER_ID, API_URL } from '@/lib/config';
import { postMedia } from '@/lib/media';
import { commentCountOf } from '@/lib/utils';
import { formatShortAgo } from '@/lib/time';
import { setPosts, setSelectedPost, updatePost } from '@/redux/postSlice';

import CommentDialog from './CommentDialog';
import ReportDialog from './safety/ReportDialog';
import MediaCarousel from './MediaCarousel';
import RichText from './RichText';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Textarea } from './ui/textarea';

const CAPTION_PREVIEW = 140;

/** A post in the feed: carousel, double-tap like, caption with #tags/@mentions, edit & delete. */
const Post = ({ post }) => {
  const dispatch = useDispatch();
  const { user } = useSelector((store) => store.auth);
  const { posts } = useSelector((store) => store.post);

  const [text, setText] = useState('');
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const { toggleBlock, toggleMute } = useSafetyActions();
  const [draftCaption, setDraftCaption] = useState(post.caption || '');
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [heartBurst, setHeartBurst] = useState(0);

  const liked = Boolean(post.likes?.some((id) => String(id) === String(user?._id)));
  const likeCount = post.likes?.length || 0;
  const commentCount = commentCountOf(post);
  const isAuthor = String(user?._id) === String(post.author?._id);
  const canDelete = isAuthor || String(user?._id) === ADMIN_USER_ID;
  const media = postMedia(post);

  const setLiked = (value) => {
    const likes = (post.likes || []).filter((id) => String(id) !== String(user._id));
    dispatch(updatePost({ _id: post._id, likes: value ? [...likes, user._id] : likes }));
  };

  const toggleLike = async (forceLike = false) => {
    if (forceLike && liked) return; // double-tap never unlikes (Instagram behaviour)
    const next = forceLike ? true : !liked;
    setLiked(next); // optimistic
    try {
      await axios.get(`${API_URL}/api/v1/post/${post._id}/${next ? 'like' : 'dislike'}`, {
        withCredentials: true,
      });
    } catch (error) {
      setLiked(!next);
      toast.error(getErrorMessage(error));
    }
  };

  const onDoubleTap = () => {
    setHeartBurst((n) => n + 1);
    toggleLike(true);
  };

  const openComments = () => {
    dispatch(setSelectedPost(post));
    setCommentsOpen(true);
  };

  const addComment = async () => {
    if (!text.trim()) return;
    try {
      const res = await axios.post(
        `${API_URL}/api/v1/post/${post._id}/comment`,
        { text },
        { withCredentials: true },
      );
      if (res.data.success) {
        dispatch(updatePost({ _id: post._id, commentCount: commentCount + 1 }));
        setText('');
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to add comment'));
    }
  };

  const deletePost = async () => {
    if (!window.confirm('Delete this post?')) return;
    try {
      const res = await axios.delete(`${API_URL}/api/v1/post/delete/${post._id}`, { withCredentials: true });
      if (res.data.success) {
        dispatch(setPosts(posts.filter((p) => p._id !== post._id)));
        toast.success(res.data.message);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to delete post'));
    } finally {
      setMenuOpen(false);
    }
  };

  const saveCaption = async () => {
    setSaving(true);
    try {
      const res = await axios.patch(
        `${API_URL}/api/v1/post/${post._id}`,
        { caption: draftCaption },
        { withCredentials: true },
      );
      dispatch(updatePost(res.data.post));
      toast.success('Caption updated');
      setEditOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to update caption'));
    } finally {
      setSaving(false);
    }
  };

  const bookmark = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/v1/post/${post._id}/bookmark`, { withCredentials: true });
      toast.success(res.data.message);
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/p/${post._id}`);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy the link');
    }
    setMenuOpen(false);
  };

  const caption = post.caption || '';
  const longCaption = caption.length > CAPTION_PREVIEW && !expanded;

  return (
    <article data-testid="post" className="my-4 sm:my-8 w-full max-w-[470px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2 min-w-0">
          <Link to={`/profile/${post.author?._id}`}>
            <Avatar className="h-8 w-8">
              <AvatarImage src={post.author?.profilePicture} alt="" className="object-cover" />
              <AvatarFallback>
                <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
              </AvatarFallback>
            </Avatar>
          </Link>
          <Link to={`/profile/${post.author?._id}`} className="font-semibold text-sm truncate">
            {post.author?.username}
          </Link>
          <span className="text-gray-500 text-sm">• {formatShortAgo(post.createdAt)}</span>
          {isAuthor && <Badge variant="secondary">Author</Badge>}
        </div>
        <button onClick={() => setMenuOpen(true)} aria-label="Post options" className="p-1">
          <MoreHorizontal />
        </button>
      </div>

      {/* Media */}
      <div className="relative mt-2">
        <MediaCarousel
          media={media}
          className="aspect-square w-full rounded-sm bg-black"
          mediaClassName="w-full h-full object-cover"
          onDoubleTap={onDoubleTap}
        />
        {heartBurst > 0 && (
          <FaHeart
            key={heartBurst}
            className="pointer-events-none absolute inset-0 m-auto h-24 w-24 text-white drop-shadow-lg animate-[heart-burst_900ms_ease-out_forwards]"
          />
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-between my-2 px-1">
        <div className="flex items-center gap-4">
          <button
            onClick={() => toggleLike()}
            aria-label={liked ? 'Unlike' : 'Like'}
            className="active:scale-90 transition"
          >
            {liked ? <FaHeart size={24} className="text-red-600" /> : <FaRegHeart size={24} />}
          </button>
          <button onClick={openComments} aria-label="Comment">
            <MessageCircle />
          </button>
          <button onClick={copyLink} aria-label="Copy link">
            <Link2 />
          </button>
        </div>
        <button onClick={bookmark} aria-label="Save">
          <Bookmark />
        </button>
      </div>

      <div className="px-1 text-sm space-y-1">
        <div className="font-semibold">
          {likeCount} {likeCount === 1 ? 'like' : 'likes'}
        </div>
        {caption && (
          <p>
            <Link to={`/profile/${post.author?._id}`} className="font-semibold mr-1.5">
              {post.author?.username}
            </Link>
            <RichText text={longCaption ? `${caption.slice(0, CAPTION_PREVIEW)}…` : caption} />
            {longCaption && (
              <button onClick={() => setExpanded(true)} className="text-gray-500 ml-1">
                more
              </button>
            )}
            {post.editedAt && <span className="text-gray-500 text-xs ml-1">(edited)</span>}
          </p>
        )}
        {commentCount > 0 && (
          <button onClick={openComments} className="text-gray-500">
            View all {commentCount} comments
          </button>
        )}
        <div className="flex items-center gap-2 pt-1">
          <input
            type="text"
            placeholder="Add a comment..."
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addComment()}
            maxLength={500}
            className="outline-none text-sm w-full bg-transparent"
          />
          {text.trim() && (
            <button onClick={addComment} className="text-[#0095F6] font-semibold text-sm">
              Post
            </button>
          )}
        </div>
      </div>
      <div className="border-b border-gray-200 mt-3" />

      <CommentDialog open={commentsOpen} setOpen={setCommentsOpen} />

      {/* Options */}
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent className="sm:max-w-sm p-0 overflow-hidden" showCloseButton={false}>
          <DialogTitle className="sr-only">Post options</DialogTitle>
          <DialogDescription className="sr-only">Actions for this post</DialogDescription>
          <div className="flex flex-col divide-y text-sm">
            {isAuthor && (
              <button
                className="py-3.5 flex items-center justify-center gap-2"
                onClick={() => {
                  setDraftCaption(post.caption || '');
                  setMenuOpen(false);
                  setEditOpen(true);
                }}
              >
                <Pencil size={16} /> Edit caption
              </button>
            )}
            {canDelete && (
              <button
                className="py-3.5 flex items-center justify-center gap-2 text-red-600 font-semibold"
                onClick={deletePost}
              >
                <Trash2 size={16} /> Delete
              </button>
            )}
            {!isAuthor && (
              <>
                <button
                  className="py-3.5 text-red-600 font-semibold"
                  onClick={() => {
                    setMenuOpen(false);
                    setReportOpen(true);
                  }}
                >
                  Report
                </button>
                <button
                  className="py-3.5"
                  onClick={() => {
                    setMenuOpen(false);
                    toggleMute(post.author);
                  }}
                >
                  Mute @{post.author?.username}
                </button>
                <button
                  className="py-3.5 text-red-600"
                  onClick={() => {
                    setMenuOpen(false);
                    toggleBlock(post.author);
                  }}
                >
                  Block @{post.author?.username}
                </button>
              </>
            )}
            <button className="py-3.5" onClick={copyLink}>
              Copy link
            </button>
            <Link to={`/profile/${post.author?._id}`} className="py-3.5 text-center">
              About this account
            </Link>
            <button className="py-3.5" onClick={() => setMenuOpen(false)}>
              Cancel
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        targetType="post"
        targetId={post._id}
        label="post"
      />

      {/* Edit caption */}
      <Dialog open={editOpen} onOpenChange={(value) => !saving && setEditOpen(value)}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>Edit caption</DialogTitle>
          <DialogDescription>Use #hashtags and @mentions. Mentioned people get notified.</DialogDescription>
          <Textarea
            value={draftCaption}
            onChange={(e) => setDraftCaption(e.target.value)}
            maxLength={2200}
            rows={5}
            className="focus-visible:ring-transparent"
          />
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span>{draftCaption.length}/2200</span>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button className="bg-[#0095F6] hover:bg-[#1877c9]" onClick={saveCaption} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
};

export default Post;
