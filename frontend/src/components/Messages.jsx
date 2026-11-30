import axios from 'axios';
import { Loader2, Phone, PhoneMissed, Reply, Smile, Video } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import useGetAllMessage from '@/hooks/useGetAllMessage';
import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { callSummary } from '@/lib/messagePreview';
import { formatClock, formatDayLabel, isDifferentDay, isLongGap } from '@/lib/time';
import { prependMessages, setHasMoreMessages, updateMessage } from '@/redux/chatSlice';

import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';

const NEAR_BOTTOM_PX = 150;
const REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍', '🔥', '👏'];

const TypingBubble = () => (
  <div className="flex items-end gap-2 justify-start" aria-label="Typing">
    <div className="bg-gray-100 rounded-3xl px-4 py-3 flex gap-1">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="h-2 w-2 rounded-full bg-gray-400 animate-bounce"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </div>
  </div>
);

const SmallAvatar = ({ user }) => (
  <Avatar className="h-7 w-7">
    <AvatarImage src={user?.profilePicture || undefined} alt="" className="object-cover" />
    <AvatarFallback>
      <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
    </AvatarFallback>
  </Avatar>
);

/** Message bubble content for every kind of message. */
const Bubble = ({ msg, mine, myId, otherName }) => {
  const bubble = `px-4 py-2 rounded-3xl text-sm break-words whitespace-pre-wrap ${
    mine ? 'bg-[#3797F0] text-white' : 'bg-gray-100 text-black'
  }`;

  if (msg.kind === 'call') {
    const missed = msg.call?.status !== 'completed';
    const Icon = msg.call?.type === 'video' ? Video : missed ? PhoneMissed : Phone;
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-gray-100 px-4 py-3 text-sm text-black">
        <span
          className={`h-9 w-9 rounded-full flex items-center justify-center ${missed ? 'bg-red-100 text-red-600' : 'bg-white'}`}
        >
          <Icon size={18} />
        </span>
        <span className="font-medium">{callSummary(msg, myId)}</span>
      </div>
    );
  }

  const storyHeader = (msg.kind === 'story_reply' || msg.kind === 'story_reaction') && (
    <div className={`text-xs text-gray-500 mb-1 ${mine ? 'text-right' : ''}`}>
      {mine ? `You replied to ${otherName}'s story` : 'Replied to your story'}
    </div>
  );

  return (
    <div className={`flex flex-col ${mine ? 'items-end' : 'items-start'} max-w-full`}>
      {storyHeader}
      {msg.story?.image && (
        <img
          src={msg.story.image}
          alt="Story"
          className={`h-40 w-24 object-cover rounded-xl mb-1 border border-gray-200 ${mine ? 'self-end' : ''}`}
        />
      )}
      {msg.replyTo && (
        <div
          className={`text-xs mb-0.5 px-3 py-1.5 rounded-2xl border border-gray-200 text-gray-500 max-w-[240px] ${mine ? 'self-end' : ''}`}
        >
          <div className="font-medium text-gray-600">
            {String(msg.replyTo.senderId) === String(myId) ? 'You' : otherName}
          </div>
          <div className="truncate">{msg.replyTo.text || (msg.replyTo.image ? '📷 Photo' : '')}</div>
        </div>
      )}
      {msg.image && (
        <a href={msg.image} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          <img
            src={msg.image}
            alt="Photo"
            className="max-h-72 max-w-[240px] rounded-2xl object-cover mb-0.5"
          />
        </a>
      )}
      {msg.kind === 'story_reaction' ? (
        <span className="text-5xl leading-none">{msg.message}</span>
      ) : (
        msg.message && <div className={bubble}>{msg.message}</div>
      )}
    </div>
  );
};

/** Message list of the open conversation: grouping, separators, reactions, replies, seen status. */
const Messages = ({ selectedUser, isTyping, onReply }) => {
  useGetAllMessage();
  const dispatch = useDispatch();
  const { messages = [], hasMoreMessages } = useSelector((store) => store.chat);
  const { user } = useSelector((store) => store.auth);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pickerFor, setPickerFor] = useState(null);

  const scrollRef = useRef(null);
  const prevCountRef = useRef(0);
  const prevScrollHeightRef = useRef(null);
  const longPressRef = useRef(null);
  const myId = String(user?._id);

  // Keep the view pinned to the newest message (unless the user scrolled up to read history).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prevScrollHeightRef.current !== null) {
      el.scrollTop = el.scrollHeight - prevScrollHeightRef.current;
      prevScrollHeightRef.current = null;
    } else {
      const last = messages[messages.length - 1];
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
      const firstLoad = prevCountRef.current === 0;
      const sentByMe = last && String(last.senderId) === myId;
      if (firstLoad || nearBottom || sentByMe) el.scrollTop = el.scrollHeight;
    }
    prevCountRef.current = messages.length;
  }, [messages, isTyping, myId]);

  const loadOlder = async () => {
    const oldest = messages.find((m) => !String(m._id).startsWith('temp-'));
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await axios.get(`${API_URL}/api/v1/message/all/${selectedUser._id}`, {
        params: { before: oldest._id },
        withCredentials: true,
      });
      if (res.data.success) {
        prevScrollHeightRef.current = scrollRef.current?.scrollHeight ?? null;
        dispatch(prependMessages(res.data.messages));
        dispatch(setHasMoreMessages(res.data.hasMore));
      }
    } finally {
      setLoadingOlder(false);
    }
  };

  const react = async (msg, emoji) => {
    setPickerFor(null);
    if (String(msg._id).startsWith('temp-') || msg.kind === 'call') return;
    // Optimistic update; the server echo (messageReaction) confirms it.
    const others = (msg.reactions || []).filter((r) => String(r.user) !== myId);
    const mineNow = (msg.reactions || []).find((r) => String(r.user) === myId);
    const reactions = mineNow?.emoji === emoji ? others : [...others, { user: myId, emoji }];
    dispatch(updateMessage({ messageId: msg._id, reactions }));
    try {
      await axios.post(`${API_URL}/api/v1/message/${msg._id}/react`, { emoji }, { withCredentials: true });
    } catch (error) {
      dispatch(updateMessage({ messageId: msg._id, reactions: msg.reactions || [] }));
      toast.error(getErrorMessage(error, 'Could not react'));
    }
  };

  let lastMineIndex = -1;
  messages.forEach((m, i) => {
    if (String(m.senderId) === myId && m.kind !== 'call') lastMineIndex = i;
  });

  return (
    <div
      ref={scrollRef}
      className="overflow-y-auto flex-1 px-3 sm:px-4 py-4"
      onClick={() => setPickerFor(null)}
    >
      <div className="flex flex-col items-center gap-1 mb-6">
        <Link to={`/profile/${selectedUser?._id}`}>
          <Avatar className="h-24 w-24">
            <AvatarImage src={selectedUser?.profilePicture || undefined} alt="" className="object-cover" />
            <AvatarFallback>
              <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
            </AvatarFallback>
          </Avatar>
        </Link>
        <span className="font-semibold text-lg">{selectedUser?.username}</span>
        <Link to={`/profile/${selectedUser?._id}`}>
          <Button variant="secondary" className="h-8 my-1">
            View profile
          </Button>
        </Link>
      </div>

      {hasMoreMessages && (
        <div className="flex justify-center mb-4">
          <Button variant="ghost" size="sm" onClick={loadOlder} disabled={loadingOlder}>
            {loadingOlder ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Load earlier messages'}
          </Button>
        </div>
      )}

      <div className="flex flex-col">
        {messages.map((msg, index) => {
          const prev = messages[index - 1];
          const next = messages[index + 1];
          const mine = String(msg.senderId) === myId && msg.kind !== 'call';
          const isCall = msg.kind === 'call';
          const showSeparator =
            !prev ||
            isDifferentDay(prev.createdAt, msg.createdAt) ||
            isLongGap(prev.createdAt, msg.createdAt);
          const startsGroup = showSeparator || String(prev?.senderId) !== String(msg.senderId);
          const endsGroup =
            !next ||
            String(next.senderId) !== String(msg.senderId) ||
            isDifferentDay(msg.createdAt, next.createdAt) ||
            isLongGap(msg.createdAt, next.createdAt);
          const reactions = msg.reactions || [];
          const pending = String(msg._id).startsWith('temp-');

          return (
            <div key={msg._id}>
              {showSeparator && (
                <div className="text-center text-xs text-gray-500 my-4">
                  {formatDayLabel(msg.createdAt)} · {formatClock(msg.createdAt)}
                </div>
              )}
              <div
                className={`group flex items-end gap-2 ${isCall ? 'justify-center' : mine ? 'justify-end' : 'justify-start'} ${
                  startsGroup ? 'mt-2' : 'mt-0.5'
                } ${reactions.length ? 'mb-3' : ''}`}
              >
                {!mine && !isCall && (
                  <div className="w-7 shrink-0">{endsGroup && <SmallAvatar user={selectedUser} />}</div>
                )}

                {/* Hover actions (desktop) */}
                {mine && !isCall && !pending && (
                  <div className="hidden group-hover:flex items-center gap-1 text-gray-500">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPickerFor(msg._id);
                      }}
                      aria-label="React"
                      className="p-1 hover:text-gray-700"
                    >
                      <Smile size={16} />
                    </button>
                    <button
                      onClick={() => onReply?.(msg)}
                      aria-label="Reply"
                      className="p-1 hover:text-gray-700"
                    >
                      <Reply size={16} />
                    </button>
                  </div>
                )}

                <div
                  className={`relative max-w-[75%] ${pending ? 'opacity-60' : ''}`}
                  title={formatClock(msg.createdAt)}
                  onDoubleClick={() => !isCall && react(msg, '❤️')}
                  onTouchStart={() => {
                    if (isCall || pending) return;
                    longPressRef.current = setTimeout(() => setPickerFor(msg._id), 450);
                  }}
                  onTouchEnd={() => clearTimeout(longPressRef.current)}
                  onTouchMove={() => clearTimeout(longPressRef.current)}
                >
                  <Bubble msg={msg} mine={mine} myId={myId} otherName={selectedUser?.username} />

                  {reactions.length > 0 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPickerFor(msg._id);
                      }}
                      className={`absolute -bottom-3.5 ${mine ? 'right-2' : 'left-2'} bg-white border border-gray-200 rounded-full px-1.5 text-xs shadow-sm`}
                      aria-label="Reactions"
                    >
                      {[...new Set(reactions.map((r) => r.emoji))].join('')}
                      {reactions.length > 1 ? ` ${reactions.length}` : ''}
                    </button>
                  )}

                  {pickerFor === msg._id && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute z-20 -top-12 ${mine ? 'right-0' : 'left-0'} flex gap-1 bg-white border border-gray-200 rounded-full shadow-lg px-2 py-1`}
                    >
                      {REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          onClick={() => react(msg, emoji)}
                          className="text-xl hover:scale-125 transition"
                          aria-label={`React ${emoji}`}
                        >
                          {emoji}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          setPickerFor(null);
                          onReply?.(msg);
                        }}
                        className="md:hidden pl-1 text-gray-500"
                        aria-label="Reply"
                      >
                        <Reply size={18} />
                      </button>
                    </div>
                  )}
                </div>

                {!mine && !isCall && (
                  <div className="hidden group-hover:flex items-center gap-1 text-gray-500">
                    <button
                      onClick={() => onReply?.(msg)}
                      aria-label="Reply"
                      className="p-1 hover:text-gray-700"
                    >
                      <Reply size={16} />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPickerFor(msg._id);
                      }}
                      aria-label="React"
                      className="p-1 hover:text-gray-700"
                    >
                      <Smile size={16} />
                    </button>
                  </div>
                )}
              </div>
              {index === lastMineIndex && (
                <div className="text-right text-xs text-gray-500 mt-1 pr-1">
                  {msg.pending ? 'Sending…' : msg.seenAt ? 'Seen' : 'Sent'}
                </div>
              )}
            </div>
          );
        })}
        {isTyping && (
          <div className="mt-2">
            <TypingBubble />
          </div>
        )}
      </div>
    </div>
  );
};

export default Messages;
