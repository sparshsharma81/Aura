import axios from 'axios';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';

import { API_URL } from '@/lib/config';

import CreateStory from './CreateStory';
import StoryViewer from './StoryViewer';

const REFRESH_MS = 60000;

const Ring = ({ state, children }) => (
  <div
    className={`rounded-full p-[3px] ${
      state === 'unseen'
        ? 'bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600'
        : state === 'seen'
          ? 'bg-gray-300'
          : 'bg-transparent'
    }`}
  >
    <div className="rounded-full bg-white p-[2px]">{children}</div>
  </div>
);

/** Story circles at the top of the feed, plus the viewer and "add story" dialog. */
const StoriesBar = () => {
  const me = useSelector((store) => store.auth.user);
  const [feed, setFeed] = useState([]);
  const [viewerAt, setViewerAt] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/api/v1/story/feed`, { withCredentials: true });
      setFeed(res.data.feed || []);
    } catch (error) {
      console.error('Failed to load stories', error);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => viewerAt === null && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, viewerAt]);

  const myGroup = feed.find((g) => g.isMine);
  const others = feed.filter((g) => !g.isMine);

  const markSeen = (userId, storyId) =>
    setFeed((groups) =>
      groups.map((g) => {
        if (String(g.user._id) !== String(userId)) return g;
        const stories = g.stories.map((s) => (s._id === storyId ? { ...s, seen: true } : s));
        return { ...g, stories, hasUnseen: stories.some((s) => !s.seen) };
      }),
    );

  const removeStory = (userId, storyId) =>
    setFeed((groups) =>
      groups
        .map((g) =>
          String(g.user._id) === String(userId)
            ? { ...g, stories: g.stories.filter((s) => s._id !== storyId) }
            : g,
        )
        .filter((g) => g.stories.length > 0),
    );

  const closeViewer = () => {
    setViewerAt(null);
    // Re-sort so fully watched people move after unseen ones.
    setFeed((groups) =>
      [...groups].sort(
        (a, b) => Number(b.isMine) - Number(a.isMine) || Number(b.hasUnseen) - Number(a.hasUnseen),
      ),
    );
  };

  // The viewer plays groups in bar order; snapshot it when opening.
  const [playlist, setPlaylist] = useState([]);
  const open = (group) => {
    const list = feed.filter((g) => g.stories.length > 0);
    setPlaylist(list);
    setViewerAt(list.findIndex((g) => g.user._id === group.user._id));
  };

  return (
    <div className="w-full max-w-[470px] mx-auto mb-2">
      <div className="flex gap-4 overflow-x-auto py-3 px-1 scrollbar-hide" role="list" aria-label="Stories">
        {/* Your story */}
        <div className="flex flex-col items-center gap-1 shrink-0 w-[72px]" role="listitem">
          <div className="relative">
            <button
              onClick={() => (myGroup ? open(myGroup) : setCreateOpen(true))}
              aria-label={myGroup ? 'View your story' : 'Add to your story'}
            >
              <Ring state={myGroup ? (myGroup.hasUnseen ? 'unseen' : 'seen') : 'none'}>
                <img
                  src={me?.profilePicture || '/profile.jpeg'}
                  alt=""
                  className="h-16 w-16 rounded-full object-cover"
                />
              </Ring>
            </button>
            <button
              onClick={() => setCreateOpen(true)}
              className="absolute bottom-0 right-0 h-6 w-6 rounded-full bg-[#0095F6] border-2 border-white text-white flex items-center justify-center"
              aria-label="Add to your story"
            >
              <Plus size={14} strokeWidth={3} />
            </button>
          </div>
          <span className="text-xs truncate w-full text-center">Your story</span>
        </div>

        {others.map((group) => (
          <button
            key={group.user._id}
            onClick={() => open(group)}
            className="flex flex-col items-center gap-1 shrink-0 w-[72px]"
            role="listitem"
            aria-label={`${group.user.username}'s story${group.hasUnseen ? ', new' : ''}`}
          >
            <Ring state={group.hasUnseen ? 'unseen' : 'seen'}>
              <img
                src={group.user.profilePicture || '/profile.jpeg'}
                alt=""
                className="h-16 w-16 rounded-full object-cover"
              />
            </Ring>
            <span className={`text-xs truncate w-full text-center ${group.hasUnseen ? '' : 'text-gray-500'}`}>
              {group.user.username}
            </span>
          </button>
        ))}
      </div>

      <CreateStory open={createOpen} setOpen={setCreateOpen} onCreated={load} />

      {viewerAt !== null && viewerAt >= 0 && (
        <StoryViewer
          groups={playlist}
          startGroup={viewerAt}
          onClose={closeViewer}
          onSeen={markSeen}
          onDeleted={(userId, storyId) => {
            removeStory(userId, storyId);
            setPlaylist((list) =>
              list.map((g) =>
                String(g.user._id) === String(userId)
                  ? { ...g, stories: g.stories.filter((s) => s._id !== storyId) }
                  : g,
              ),
            );
          }}
        />
      )}
    </div>
  );
};

export default StoriesBar;
