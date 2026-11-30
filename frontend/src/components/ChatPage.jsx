import axios from 'axios';
import {
  ArrowLeft,
  ImagePlus,
  Loader2,
  MessageCircleCode,
  MoreHorizontal,
  Phone,
  Search,
  Send,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import useCall from '@/hooks/useCall';
import useSafetyActions from '@/hooks/useSafetyActions';
import { getErrorMessage } from '@/lib/api';
import { fetchConversations } from '@/lib/chatApi';
import { API_URL } from '@/lib/config';
import { messagePreview } from '@/lib/messagePreview';
import { formatShortAgo } from '@/lib/time';
import { setSelectedUser } from '@/redux/authSlice';
import { markConversationRead, removeMessage, touchConversation, upsertMessage } from '@/redux/chatSlice';

import Messages from './Messages';
import ReportDialog from './safety/ReportDialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';

const TYPING_IDLE_MS = 1500;
// Fallback refresh while the real-time connection is down.
const OFFLINE_INBOX_POLL_MS = 15000;
const OFFLINE_CHAT_POLL_MS = 10000;

const pickUser = (u) => (u ? { _id: u._id, username: u.username, profilePicture: u.profilePicture } : null);

const UserAvatar = ({ user, online, className = 'w-14 h-14' }) => (
  <div className="relative shrink-0">
    <Avatar className={className}>
      <AvatarImage src={user?.profilePicture || undefined} alt={user?.username} className="object-cover" />
      <AvatarFallback>
        <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
      </AvatarFallback>
    </Avatar>
    {online && (
      <span
        className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full bg-green-500 border-2 border-white"
        aria-label="Online"
      />
    )}
  </div>
);

const ChatPage = () => {
  const { id: chatId } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { user, selectedUser } = useSelector((store) => store.auth);
  const { onlineUsers = [], conversations = [], typingUsers = {} } = useSelector((store) => store.chat);
  const { socket } = useSelector((store) => store.socketio);
  const { startCall, call } = useCall();
  const { toggleBlock, toggleMute } = useSafetyActions();
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const [people, setPeople] = useState([]);
  const [loadingPeople, setLoadingPeople] = useState(true);
  const [chatNotFound, setChatNotFound] = useState(false);
  const [textMessage, setTextMessage] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const photoRef = useRef(null);
  const [filter, setFilter] = useState('');
  const [connected, setConnected] = useState(Boolean(socket?.connected));
  const typingSentRef = useRef(false);
  const typingTimerRef = useRef(null);
  const inputRef = useRef(null);

  const onlineSet = useMemo(() => new Set(onlineUsers.map(String)), [onlineUsers]);
  const isOnline = (id) => onlineSet.has(String(id));

  // ---- Data loading -------------------------------------------------------

  // Inbox: loaded here as well (not only by the socket hook), so it shows up even if real-time is down.
  useEffect(() => {
    fetchConversations(dispatch);
  }, [dispatch]);

  // Everyone you can message (not just the 15 "suggested" users).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`${API_URL}/api/v1/user/search`, {
          params: { query: '', limit: 200 },
          withCredentials: true,
        });
        if (!cancelled) setPeople((res.data.users || []).filter((u) => !u.blockedByMe));
      } catch (error) {
        console.error('Failed to load people', error);
      } finally {
        if (!cancelled) setLoadingPeople(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Track the socket connection to know when to fall back to polling.
  useEffect(() => {
    if (!socket) return undefined;
    setConnected(socket.connected);
    const up = () => setConnected(true);
    const down = () => setConnected(false);
    socket.on('connect', up);
    socket.on('disconnect', down);
    return () => {
      socket.off('connect', up);
      socket.off('disconnect', down);
    };
  }, [socket]);

  // The conversation shown comes from the URL (/chat/:id), so links and the Message button work.
  useEffect(() => {
    setChatNotFound(false);
    if (!chatId) {
      dispatch(setSelectedUser(null));
      return undefined;
    }
    if (String(selectedUser?._id) === String(chatId)) return undefined;

    const known =
      conversations.find((c) => String(c.user?._id) === String(chatId))?.user ||
      people.find((p) => String(p._id) === String(chatId));
    if (known) {
      dispatch(setSelectedUser(pickUser(known)));
      return undefined;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`${API_URL}/api/v1/user/${chatId}/profile`, { withCredentials: true });
        if (!cancelled && res.data.success) dispatch(setSelectedUser(pickUser(res.data.user)));
      } catch {
        if (!cancelled) setChatNotFound(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chatId, conversations, people, selectedUser?._id, dispatch]);

  // Leaving the chat page closes the conversation.
  useEffect(() => () => dispatch(setSelectedUser(null)), [dispatch]);

  const activeUser = chatId && String(selectedUser?._id) === String(chatId) ? selectedUser : null;
  const activeId = activeUser?._id;

  useEffect(() => {
    if (activeId) dispatch(markConversationRead(activeId));
  }, [activeId, dispatch]);

  // Polling fallback when the real-time connection is not available.
  const refreshOpenChat = useCallback(async () => {
    if (!activeId) return;
    try {
      const res = await axios.get(`${API_URL}/api/v1/message/all/${activeId}`, { withCredentials: true });
      (res.data.messages || []).forEach((message) => dispatch(upsertMessage({ message })));
    } catch {
      // try again on the next tick
    }
  }, [activeId, dispatch]);

  useEffect(() => {
    if (connected) return undefined;
    const inbox = setInterval(() => fetchConversations(dispatch), OFFLINE_INBOX_POLL_MS);
    const chat = setInterval(refreshOpenChat, OFFLINE_CHAT_POLL_MS);
    return () => {
      clearInterval(inbox);
      clearInterval(chat);
    };
  }, [connected, refreshOpenChat, dispatch]);

  // ---- Typing -------------------------------------------------------------

  const stopTyping = (to = activeId) => {
    clearTimeout(typingTimerRef.current);
    if (typingSentRef.current && socket && to) socket.emit('stopTyping', { to });
    typingSentRef.current = false;
  };

  useEffect(() => {
    setTextMessage('');
    inputRef.current?.focus();
    return () => stopTyping(activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const handleTyping = (value) => {
    setTextMessage(value);
    if (!socket || !activeId) return;
    if (!typingSentRef.current && value.trim()) {
      socket.emit('typing', { to: activeId });
      typingSentRef.current = true;
    }
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => stopTyping(), TYPING_IDLE_MS);
  };

  // ---- Sending ------------------------------------------------------------

  /** Sends text and/or a photo, optionally as a reply. Shown instantly, replaced by the saved copy. */
  const sendMessage = async (photo = null) => {
    const text = textMessage.trim();
    const receiver = activeUser;
    if ((!text && !photo) || !receiver?._id) return;
    if (photo && photo.size > 10 * 1024 * 1024) {
      toast.error('Photos can be at most 10 MB.');
      return;
    }

    const reply = replyTo;
    stopTyping();
    if (!photo) setTextMessage('');
    setReplyTo(null);

    const tempId = `temp-${Date.now()}`;
    const previewUrl = photo ? URL.createObjectURL(photo) : '';
    const optimistic = {
      _id: tempId,
      senderId: user._id,
      receiverId: receiver._id,
      kind: photo ? 'image' : 'text',
      message: photo ? '' : text,
      image: previewUrl,
      replyTo: reply
        ? { messageId: reply._id, senderId: reply.senderId, text: reply.message, image: reply.image }
        : undefined,
      createdAt: new Date().toISOString(),
      pending: true,
    };
    dispatch(upsertMessage({ message: optimistic }));
    dispatch(touchConversation({ otherUser: pickUser(receiver), message: optimistic }));

    try {
      let body = { textMessage: photo ? '' : text, ...(reply ? { replyToId: reply._id } : {}) };
      if (photo) {
        body = new FormData();
        body.append('image', photo);
        if (reply) body.append('replyToId', reply._id);
      }
      const res = await axios.post(`${API_URL}/api/v1/message/send/${receiver._id}`, body, {
        withCredentials: true,
      });
      if (res.data.success) {
        dispatch(upsertMessage({ message: res.data.newMessage, tempId }));
        dispatch(touchConversation({ otherUser: pickUser(receiver), message: res.data.newMessage }));
      }
    } catch (error) {
      dispatch(removeMessage(tempId));
      if (!photo) setTextMessage((current) => current || text);
      toast.error(getErrorMessage(error, 'Message not sent'));
      fetchConversations(dispatch);
    } finally {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    }
  };

  const startReply = (message) => {
    setReplyTo(message);
    inputRef.current?.focus();
  };

  // ---- Lists --------------------------------------------------------------

  const query = filter.trim().toLowerCase();
  const matches = (u) => !query || u?.username?.toLowerCase().includes(query);
  const inboxIds = new Set(conversations.map((c) => String(c.user?._id)));
  const visibleConversations = conversations.filter((c) => matches(c.user));
  const otherPeople = people.filter(
    (p) => !inboxIds.has(String(p._id)) && String(p._id) !== String(user?._id) && matches(p),
  );

  const openChat = (chatUser) => {
    dispatch(setSelectedUser(pickUser(chatUser)));
    navigate(`/chat/${chatUser._id}`);
  };

  const rowClass = (id) =>
    `w-full flex gap-3 items-center px-5 py-2.5 text-left hover:bg-gray-50 ${
      String(activeId) === String(id) ? 'bg-gray-100' : ''
    }`;

  const statusLine = () => {
    if (typingUsers[activeId]) return <span className="text-[#0095F6]">typing…</span>;
    return isOnline(activeId) ? 'Active now' : 'Offline';
  };

  return (
    <div className="flex h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] md:h-screen">
      {/* Inbox */}
      {/* Phones show one pane at a time: the inbox, or the open conversation. */}
      <section
        className={`${chatId ? 'hidden md:flex' : 'flex'} w-full md:w-[300px] lg:w-[360px] shrink-0 border-r border-gray-200 flex-col`}
      >
        <div className="px-5 pt-4 md:pt-8 pb-3 flex items-center justify-between">
          <h1 className="font-bold text-xl">{user?.username}</h1>
          {!connected && (
            <span className="text-xs text-amber-600" title="Messages refresh every few seconds">
              Reconnecting…
            </span>
          )}
        </div>
        <div className="px-5 pb-3">
          <div className="flex items-center gap-2 bg-gray-100 rounded-lg px-3 py-2">
            <Search size={16} className="text-gray-500" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search people"
              className="bg-transparent outline-none text-sm w-full"
              aria-label="Search people"
            />
          </div>
        </div>

        <div className="overflow-y-auto flex-1">
          <h2 className="px-5 py-2 font-semibold">Messages</h2>
          {visibleConversations.length === 0 && (
            <p className="px-5 py-2 text-sm text-gray-500">
              {query ? 'No matching conversations.' : 'No messages yet. Pick someone below to start.'}
            </p>
          )}
          {visibleConversations.map((conversation) => {
            const other = conversation.user;
            const last = conversation.lastMessage;
            const unread = conversation.unreadCount > 0 && String(other._id) !== String(activeId);
            const fromMe = last && String(last.senderId) === String(user?._id);
            return (
              <button key={other._id} onClick={() => openChat(other)} className={rowClass(other._id)}>
                <UserAvatar user={other} online={isOnline(other._id)} />
                <div className="flex-1 min-w-0">
                  <div className={`truncate ${unread ? 'font-bold' : 'font-medium'}`}>{other.username}</div>
                  <div
                    className={`text-sm truncate ${unread ? 'font-semibold text-black' : 'text-gray-500'}`}
                  >
                    {typingUsers[other._id] ? (
                      <span className="text-[#0095F6]">typing…</span>
                    ) : last ? (
                      <>
                        {fromMe && last.kind !== 'call' ? 'You: ' : ''}
                        {messagePreview(last, user?._id)}
                        <span className="text-gray-500 font-normal"> · {formatShortAgo(last.createdAt)}</span>
                      </>
                    ) : (
                      'Start chatting'
                    )}
                  </div>
                </div>
                {unread && (
                  <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#0095F6] text-white text-xs font-bold flex items-center justify-center">
                    {conversation.unreadCount > 9 ? '9+' : conversation.unreadCount}
                  </span>
                )}
              </button>
            );
          })}

          <h2 className="px-5 pt-4 pb-2 font-semibold text-sm text-gray-500">
            {query ? 'People' : 'All people'}
          </h2>
          {loadingPeople && (
            <div className="px-5 py-2 text-sm text-gray-500 flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          )}
          {!loadingPeople && otherPeople.length === 0 && (
            <p className="px-5 py-2 text-sm text-gray-500">No one else to show.</p>
          )}
          {otherPeople.map((person) => (
            <button key={person._id} onClick={() => openChat(person)} className={rowClass(person._id)}>
              <UserAvatar user={person} online={isOnline(person._id)} />
              <div className="min-w-0">
                <div className="font-medium truncate">{person.username}</div>
                <div className="text-sm text-gray-500">
                  {isOnline(person._id) ? 'Active now' : 'Send a message'}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Conversation */}
      {activeUser ? (
        <section className="flex-1 flex flex-col h-full min-w-0">
          <header className="flex gap-3 items-center px-2 sm:px-4 py-3 border-b border-gray-200 bg-white">
            <button
              onClick={() => navigate('/chat')}
              className="md:hidden p-1 -ml-1"
              aria-label="Back to messages"
            >
              <ArrowLeft />
            </button>
            <Link to={`/profile/${activeUser._id}`} className="flex gap-3 items-center min-w-0">
              <UserAvatar user={activeUser} online={isOnline(activeUser._id)} className="w-11 h-11" />
              <div className="flex flex-col min-w-0">
                <span className="font-semibold truncate">{activeUser.username}</span>
                <span className="text-xs text-gray-500">{statusLine()}</span>
              </div>
            </Link>
            <div className="ml-auto flex items-center gap-1">
              <button
                onClick={() => startCall(activeUser, 'audio')}
                disabled={Boolean(call)}
                className="p-2 rounded-full hover:bg-gray-100 disabled:opacity-40"
                aria-label={`Audio call ${activeUser.username}`}
                title={isOnline(activeUser._id) ? 'Audio call' : 'Audio call (user is offline)'}
              >
                <Phone size={22} />
              </button>
              <button
                onClick={() => startCall(activeUser, 'video')}
                disabled={Boolean(call)}
                className="p-2 rounded-full hover:bg-gray-100 disabled:opacity-40"
                aria-label={`Video call ${activeUser.username}`}
                title={isOnline(activeUser._id) ? 'Video call' : 'Video call (user is offline)'}
              >
                <Video size={24} />
              </button>
              <button
                onClick={() => setChatMenuOpen(true)}
                className="p-2 rounded-full hover:bg-gray-100"
                aria-label="Conversation options"
              >
                <MoreHorizontal size={22} />
              </button>
            </div>
          </header>

          <Dialog open={chatMenuOpen} onOpenChange={setChatMenuOpen}>
            <DialogContent className="sm:max-w-sm p-0 overflow-hidden" showCloseButton={false}>
              <DialogTitle className="sr-only">Options for @{activeUser.username}</DialogTitle>
              <DialogDescription className="sr-only">Profile, mute, report or block</DialogDescription>
              <div className="flex flex-col divide-y text-sm">
                <Link to={`/profile/${activeUser._id}`} className="py-3.5 text-center">
                  View profile
                </Link>
                <button
                  className="py-3.5"
                  onClick={() => {
                    setChatMenuOpen(false);
                    toggleMute(activeUser);
                  }}
                >
                  Mute @{activeUser.username}
                </button>
                <button
                  className="py-3.5 text-red-600 font-semibold"
                  onClick={() => {
                    setChatMenuOpen(false);
                    setReportOpen(true);
                  }}
                >
                  Report
                </button>
                <button
                  className="py-3.5 text-red-600"
                  onClick={async () => {
                    setChatMenuOpen(false);
                    if (await toggleBlock(activeUser)) navigate('/chat');
                  }}
                >
                  Block
                </button>
                <button className="py-3.5" onClick={() => setChatMenuOpen(false)}>
                  Cancel
                </button>
              </div>
            </DialogContent>
          </Dialog>
          <ReportDialog
            open={reportOpen}
            onOpenChange={setReportOpen}
            targetType="user"
            targetId={activeUser._id}
            label="account"
          />

          <Messages
            selectedUser={activeUser}
            isTyping={Boolean(typingUsers[activeId])}
            onReply={startReply}
          />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-2 sm:p-4"
          >
            {replyTo && (
              <div className="flex items-center gap-2 mb-2 px-3 py-2 bg-gray-50 rounded-xl text-xs">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold">
                    Replying to{' '}
                    {String(replyTo.senderId) === String(user?._id) ? 'yourself' : activeUser.username}
                  </div>
                  <div className="truncate text-gray-500">{messagePreview(replyTo, user?._id)}</div>
                </div>
                <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
                  <X size={16} />
                </button>
              </div>
            )}
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) sendMessage(file);
              }}
            />
            <div className="flex items-center gap-2 border border-gray-300 rounded-full px-4 py-2 focus-within:border-gray-400">
              <input
                ref={inputRef}
                value={textMessage}
                onChange={(e) => handleTyping(e.target.value)}
                onBlur={() => stopTyping()}
                maxLength={2000}
                type="text"
                className="flex-1 outline-none text-sm bg-transparent"
                placeholder="Message..."
                aria-label="Message"
              />
              {!textMessage.trim() && (
                <button
                  type="button"
                  onClick={() => photoRef.current?.click()}
                  className="text-gray-600 hover:text-black"
                  aria-label="Send a photo"
                >
                  <ImagePlus size={22} />
                </button>
              )}
              {textMessage.trim() && (
                <button
                  type="submit"
                  className="text-[#0095F6] font-semibold text-sm flex items-center gap-1"
                >
                  Send <Send size={14} />
                </button>
              )}
            </div>
          </form>
        </section>
      ) : (
        <div
          className={`${chatId ? 'flex' : 'hidden md:flex'} flex-1 flex-col items-center justify-center gap-2 text-center px-4`}
        >
          {chatId && !chatNotFound ? (
            <Loader2 className="h-8 w-8 animate-spin text-gray-500" />
          ) : (
            <>
              <div className="h-24 w-24 rounded-full border-2 border-black flex items-center justify-center">
                <MessageCircleCode className="w-12 h-12" />
              </div>
              <h1 className="text-xl mt-2">{chatNotFound ? 'User not found' : 'Your messages'}</h1>
              <span className="text-gray-500 text-sm">
                {chatNotFound ? 'This account may have been deleted.' : 'Send private messages to a friend.'}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ChatPage;
