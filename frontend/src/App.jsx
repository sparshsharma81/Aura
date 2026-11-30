import axios from 'axios';
import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { io } from 'socket.io-client';
import { toast } from 'sonner';

import { API_URL } from '@/lib/config';

import CallProvider from './components/call/CallProvider';
import ChatPage from './components/ChatPage';
import EditProfile from './components/EditProfile';
import Explore from './components/Explore';
import Home from './components/Home';
import Login from './components/Login';
import MainLayout from './components/MainLayout';
import MentionRedirect from './components/MentionRedirect';
import Notifications from './components/Notifications';
import NotificationToast from './components/NotificationToast';
import PostPage from './components/PostPage';
import Profile from './components/Profile';
import ProtectedRoutes from './components/ProtectedRoutes';
import Signup from './components/Signup';
import AdminReports from './components/safety/AdminReports';
import TagPage from './components/TagPage';
import useChatSocket from './hooks/useChatSocket';
import { setOnlineUsers } from './redux/chatSlice';
import { notificationReceived, setUnreadCount } from './redux/rtnSlice';
import { setSocket } from './redux/socketSlice';

// Pages inside the app shell (sidebar / mobile bars). The shell itself is protected.
const appPages = [
  { path: '/', element: <Home /> },
  { path: '/profile/:id', element: <Profile /> },
  { path: '/u/:username', element: <MentionRedirect /> },
  { path: '/p/:id', element: <PostPage /> },
  { path: '/account/edit', element: <EditProfile /> },
  { path: '/chat', element: <ChatPage /> },
  // A specific conversation, e.g. /chat/<userId> (like Instagram's /direct/t/...)
  { path: '/chat/:id', element: <ChatPage /> },
  { path: '/explore', element: <Explore /> },
  { path: '/explore/tags/:tag', element: <TagPage /> },
  { path: '/notifications', element: <Notifications /> },
  { path: '/admin/reports', element: <AdminReports /> },
];

const browserRouter = createBrowserRouter([
  {
    path: '/',
    element: (
      <ProtectedRoutes>
        <MainLayout />
      </ProtectedRoutes>
    ),
    children: appPages,
  },
  { path: '/login', element: <Login /> },
  { path: '/signup', element: <Signup /> },
]);

function App() {
  const userId = useSelector((store) => store.auth.user?._id);
  const { socket } = useSelector((store) => store.socketio);
  const dispatch = useDispatch();
  useChatSocket();

  // One browser = one login cookie. If another tab signs in as a different account, this tab
  // would silently act as that account (e.g. calling yourself). Detect it and reload as the new user.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== 'persist:root' || !event.newValue) return;
      try {
        const otherUser = JSON.parse(JSON.parse(event.newValue).auth || '{}').user;
        if (String(otherUser?._id || '') === String(userId || '')) return;
        toast.warning(
          otherUser
            ? `This browser is now signed in as @${otherUser.username}. To use two accounts at once, open the second one in a private/incognito window or another browser.`
            : 'You were signed out in another tab.',
          { duration: 6000 },
        );
        setTimeout(() => window.location.reload(), 2500);
      } catch {
        // ignore malformed storage
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);

  // Connect once per login (not on every profile/follow change, which used to drop messages).
  useEffect(() => {
    if (userId) {
      // An empty API_URL means same origin. The server identifies the user from the session cookie.
      const socketio = io(API_URL || undefined, {
        withCredentials: true,
        transports: ['websocket', 'polling'], // fall back to polling if WebSockets are blocked
      });
      dispatch(setSocket(socketio));

      socketio.on('connect_error', (error) => {
        console.warn('Real-time connection failed:', error.message);
      });
      socketio.on('getOnlineUsers', (onlineUsers) => dispatch(setOnlineUsers(onlineUsers)));
      socketio.on('notification', () => dispatch(notificationReceived()));
      // Chat events (newMessage, messagesSeen, typing, reactions) are handled by useChatSocket.

      // Unread notifications badge.
      axios
        .get(`${API_URL}/api/v1/notifications/unread-count`, { withCredentials: true })
        .then((res) => dispatch(setUnreadCount(res.data.unreadCount)))
        .catch(() => {});

      return () => {
        socketio.close();
        dispatch(setSocket(null));
      };
    } else if (socket) {
      socket.close();
      dispatch(setSocket(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, dispatch]);

  return (
    <CallProvider>
      <RouterProvider router={browserRouter} />
      <NotificationToast />
    </CallProvider>
  );
}

export default App;
