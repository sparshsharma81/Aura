import axios from 'axios';
import { ChevronLeft, ChevronRight, Eye, Loader2, Pause, Play, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { formatShortAgo } from '@/lib/time';

import StoryReplyBar from './StoryReplyBar';

const STORY_DURATION_MS = 5000;

/** Who viewed one of your stories. */
const ViewersSheet = ({ storyId, onClose }) => {
  const [viewers, setViewers] = useState(null);
  useEffect(() => {
    let cancelled = false;
    axios
      .get(`${API_URL}/api/v1/story/${storyId}/viewers`, { withCredentials: true })
      .then((res) => !cancelled && setViewers(res.data.viewers || []))
      .catch(() => !cancelled && setViewers([]));
    return () => {
      cancelled = true;
    };
  }, [storyId]);

  return (
    <div
      className="absolute inset-x-0 bottom-0 max-h-[60%] bg-white text-black rounded-t-2xl p-4 overflow-y-auto z-20"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold">Viewers {viewers ? `(${viewers.length})` : ''}</h3>
        <button onClick={onClose} aria-label="Close viewers">
          <X size={20} />
        </button>
      </div>
      {!viewers && <Loader2 className="h-5 w-5 animate-spin mx-auto text-gray-500" />}
      {viewers?.length === 0 && <p className="text-sm text-gray-500 text-center py-4">No views yet.</p>}
      {viewers?.map(({ user, viewedAt }) => (
        <Link
          key={user._id}
          to={`/profile/${user._id}`}
          className="flex items-center gap-3 py-2 hover:bg-gray-50 rounded"
        >
          <img
            src={user.profilePicture || '/profile.jpeg'}
            alt=""
            className="h-10 w-10 rounded-full object-cover"
          />
          <span className="font-medium flex-1">{user.username}</span>
          <span className="text-xs text-gray-500">{formatShortAgo(viewedAt)}</span>
        </Link>
      ))}
    </div>
  );
};

/**
 * Full-screen story player: progress bars, auto-advance, tap/keyboard navigation,
 * hold to pause, and moving on to the next person's stories.
 */
const StoryViewer = ({ groups, startGroup, onClose, onSeen, onDeleted }) => {
  const [groupIndex, setGroupIndex] = useState(startGroup);
  const [storyIndex, setStoryIndex] = useState(() => {
    const first = groups[startGroup]?.stories.findIndex((s) => !s.seen);
    return first > 0 ? first : 0;
  });
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [replying, setReplying] = useState(false);
  const elapsedRef = useRef(0);
  const holdTimerRef = useRef(null);
  const heldRef = useRef(false);

  const group = groups[groupIndex];
  const story = group?.stories[storyIndex];

  const goTo = useCallback(
    (nextGroup, nextStory) => {
      if (nextGroup < 0) return;
      if (nextGroup >= groups.length) {
        onClose();
        return;
      }
      setGroupIndex(nextGroup);
      setStoryIndex(nextStory);
    },
    [groups.length, onClose],
  );

  const next = useCallback(() => {
    if (!group) return;
    if (storyIndex < group.stories.length - 1) goTo(groupIndex, storyIndex + 1);
    else goTo(groupIndex + 1, 0);
  }, [group, groupIndex, storyIndex, goTo]);

  const prev = useCallback(() => {
    if (storyIndex > 0) goTo(groupIndex, storyIndex - 1);
    else if (groupIndex > 0) goTo(groupIndex - 1, groups[groupIndex - 1].stories.length - 1);
    else {
      elapsedRef.current = 0;
      setProgress(0);
    }
  }, [groupIndex, storyIndex, groups, goTo]);

  // Reset timer when the story changes, and record the view.
  useEffect(() => {
    elapsedRef.current = 0;
    setProgress(0);
    setLoaded(false);
    setShowViewers(false);
    if (!story) return;
    if (!story.seen && !group.isMine) {
      axios.post(`${API_URL}/api/v1/story/${story._id}/view`, {}, { withCredentials: true }).catch(() => {});
      onSeen?.(group.user._id, story._id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?._id]);

  // Progress / auto-advance.
  useEffect(() => {
    if (!story || paused || !loaded || showViewers || replying) return undefined;
    let last = performance.now();
    let frame;
    const tick = (now) => {
      elapsedRef.current += now - last;
      last = now;
      const ratio = Math.min(elapsedRef.current / STORY_DURATION_MS, 1);
      setProgress(ratio);
      if (ratio >= 1) next();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [story, paused, loaded, showViewers, replying, next]);

  // Keyboard controls.
  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLInputElement) return; // typing a reply
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, onClose]);

  // Lock page scroll while open.
  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  // Nothing left to show (e.g. the last story was deleted): close.
  if (!group || !story) {
    queueMicrotask(onClose);
    return null;
  }

  // Press and hold to pause; a quick tap navigates.
  const onPointerDown = () => {
    heldRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      heldRef.current = true;
      setPaused(true);
    }, 200);
  };
  const onPointerUp = (side) => {
    clearTimeout(holdTimerRef.current);
    if (heldRef.current) {
      setPaused(false);
      return;
    }
    if (side === 'left') prev();
    else next();
  };

  const remove = async () => {
    if (!window.confirm('Delete this story?')) return;
    try {
      await axios.delete(`${API_URL}/api/v1/story/${story._id}`, { withCredentials: true });
      toast.success('Story deleted');
      onDeleted?.(group.user._id, story._id);
      if (group.stories.length === 1) goTo(groupIndex + 1, 0);
      else if (storyIndex >= group.stories.length - 1) setStoryIndex(storyIndex - 1);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not delete story'));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-neutral-950/95 flex items-center justify-center"
      role="dialog"
      data-keep-colors
      aria-label="Stories"
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 text-white/80 hover:text-white z-30"
        aria-label="Close stories"
      >
        <X size={30} />
      </button>

      {groupIndex > 0 && (
        <button
          onClick={() => goTo(groupIndex - 1, 0)}
          className="hidden md:flex absolute left-[calc(50%-260px)] h-9 w-9 rounded-full bg-white/80 items-center justify-center z-30"
          aria-label="Previous person"
        >
          <ChevronLeft />
        </button>
      )}
      {groupIndex < groups.length - 1 && (
        <button
          onClick={() => goTo(groupIndex + 1, 0)}
          className="hidden md:flex absolute right-[calc(50%-260px)] h-9 w-9 rounded-full bg-white/80 items-center justify-center z-30"
          aria-label="Next person"
        >
          <ChevronRight />
        </button>
      )}

      <div className="relative h-[100dvh] w-full sm:h-[92vh] sm:w-auto sm:aspect-[9/16] bg-black sm:rounded-xl overflow-hidden select-none">
        {/* Progress bars */}
        <div className="absolute top-2 inset-x-2 flex gap-1 z-20">
          {group.stories.map((s, i) => (
            <div key={s._id} className="h-0.5 flex-1 bg-white/30 rounded overflow-hidden">
              <div
                className="h-full bg-white"
                style={{ width: `${i < storyIndex ? 100 : i === storyIndex ? progress * 100 : 0}%` }}
              />
            </div>
          ))}
        </div>

        {/* Header */}
        <div className="absolute top-5 inset-x-3 flex items-center gap-2 z-20 text-white">
          <Link
            to={`/profile/${group.user._id}`}
            onClick={onClose}
            className="flex items-center gap-2 min-w-0"
          >
            <img
              src={group.user.profilePicture || '/profile.jpeg'}
              alt=""
              className="h-8 w-8 rounded-full object-cover border border-white/40"
            />
            <span className="font-semibold text-sm truncate">
              {group.isMine ? 'Your story' : group.user.username}
            </span>
          </Link>
          <span className="text-xs text-white/70">{formatShortAgo(story.createdAt)}</span>
          <button
            onClick={() => setPaused((p) => !p)}
            className="ml-auto mr-9 sm:mr-0 text-white/90"
            aria-label={paused ? 'Play' : 'Pause'}
          >
            {paused ? <Play size={18} /> : <Pause size={18} />}
          </button>
        </div>

        {/* Media */}
        {!loaded && <Loader2 className="absolute inset-0 m-auto h-8 w-8 animate-spin text-white/60" />}
        <img
          key={story._id}
          src={story.image}
          alt={story.caption || `Story by ${group.user.username}`}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(true)}
          className="h-full w-full object-contain"
          draggable={false}
        />

        {story.caption && (
          <div className="absolute bottom-20 inset-x-6 text-center text-white text-sm font-medium bg-black/40 rounded-lg px-3 py-2 z-10 break-words">
            {story.caption}
          </div>
        )}

        {/* Tap zones */}
        <div className="absolute inset-0 flex z-10">
          <div
            className="w-1/3 h-full"
            onPointerDown={onPointerDown}
            onPointerUp={() => onPointerUp('left')}
            onPointerLeave={() => clearTimeout(holdTimerRef.current)}
          />
          <div
            className="w-2/3 h-full"
            onPointerDown={onPointerDown}
            onPointerUp={() => onPointerUp('right')}
            onPointerLeave={() => clearTimeout(holdTimerRef.current)}
          />
        </div>

        {/* Reply / react to someone else's story */}
        {!group.isMine && <StoryReplyBar story={story} author={group.user} onFocusChange={setReplying} />}

        {/* Owner actions */}
        {group.isMine && (
          <div className="absolute bottom-4 inset-x-4 flex items-center justify-between z-20 text-white">
            <button
              onClick={() => setShowViewers(true)}
              className="flex items-center gap-1.5 text-sm bg-black/40 rounded-full px-3 py-1.5"
            >
              <Eye size={16} /> {story.viewCount ?? 0}
            </button>
            <button onClick={remove} className="bg-black/40 rounded-full p-2" aria-label="Delete story">
              <Trash2 size={18} />
            </button>
          </div>
        )}

        {showViewers && <ViewersSheet storyId={story._id} onClose={() => setShowViewers(false)} />}
      </div>
    </div>
  );
};

export default StoryViewer;
