import axios from 'axios';
import {
  Heart,
  Home,
  LogOut,
  MessageCircle,
  Moon,
  PlusSquare,
  Search,
  ShieldAlert,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { setAuthUser, setSelectedUser } from '@/redux/authSlice';
import { setConversations, setMessages } from '@/redux/chatSlice';
import { queryClient } from '@/lib/queryClient';
import { setPosts, setSelectedPost } from '@/redux/postSlice';
import { setUnreadCount } from '@/redux/rtnSlice';

import CreatePost from './CreatePost';
import SearchBox from './SearchBox';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';

const Badge = ({ count, className = '' }) =>
  count > 0 ? (
    <span
      className={`absolute h-[18px] min-w-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center border-2 border-white ${className}`}
    >
      {count > 99 ? '99+' : count}
    </span>
  ) : null;

/**
 * Navigation. Phones: top bar + bottom tab bar. Tablets: icon rail. Desktop: full sidebar.
 */
const LeftSidebar = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const dispatch = useDispatch();
  const { user } = useSelector((store) => store.auth);
  const { unreadCount } = useSelector((store) => store.realTimeNotification);
  const { conversations = [] } = useSelector((store) => store.chat);
  const unreadMessages = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
  const [createOpen, setCreateOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    if (!user?._id) return;
    axios
      .get(`${API_URL}/api/v1/safety/me`, { withCredentials: true })
      .then((res) => setIsAdmin(Boolean(res.data.isAdmin)))
      .catch(() => setIsAdmin(false));
  }, [user?._id]);
  const toggleTheme = () => setTheme(isDark ? 'light' : 'dark');

  const logout = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/v1/user/logout`, { withCredentials: true });
      if (res.data.success) {
        dispatch(setAuthUser(null));
        queryClient.clear(); // never show the previous account's cached data
        dispatch(setSelectedPost(null));
        dispatch(setPosts([]));
        dispatch(setConversations([]));
        dispatch(setMessages([]));
        dispatch(setSelectedUser(null));
        dispatch(setUnreadCount(0));
        navigate('/login');
        toast.success(res.data.message);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Logout failed'));
    }
  };

  const avatar = (
    <Avatar className="w-6 h-6">
      <AvatarImage src={user?.profilePicture} alt="" className="object-cover" />
      <AvatarFallback>
        <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
      </AvatarFallback>
    </Avatar>
  );

  const items = [
    { key: 'Home', icon: <Home />, to: '/' },
    { key: 'Search', icon: <Search />, action: () => setSearchOpen(true) },
    { key: 'Explore', icon: <TrendingUp />, to: '/explore' },
    { key: 'Messages', icon: <MessageCircle />, to: '/chat', badge: unreadMessages },
    { key: 'Notifications', icon: <Heart />, to: '/notifications', badge: unreadCount },
    { key: 'Create', icon: <PlusSquare />, action: () => setCreateOpen(true) },
    ...(isAdmin ? [{ key: 'Reports', icon: <ShieldAlert />, to: '/admin/reports' }] : []),
    { key: 'Profile', icon: avatar, to: `/profile/${user?._id}` },
    { key: isDark ? 'Light mode' : 'Dark mode', icon: isDark ? <Sun /> : <Moon />, action: toggleTheme },
    { key: 'Logout', icon: <LogOut />, action: logout },
  ];

  const isActive = (item) =>
    Boolean(item.to) &&
    (item.to === '/' ? pathname === '/' : pathname === item.to || pathname.startsWith(`${item.to}/`));
  const activate = (item) => (item.action ? item.action() : navigate(item.to));
  const mobileTabs = ['Home', 'Search', 'Explore', 'Create', 'Messages', 'Profile'].map((key) =>
    items.find((item) => item.key === key),
  );
  const notifications = items.find((item) => item.key === 'Notifications');

  return (
    <>
      {/* Tablet: icon rail · Desktop: full sidebar */}
      <aside className="hidden md:flex fixed top-0 left-0 z-20 h-screen flex-col bg-white border-r border-gray-300 px-3 w-[72px] lg:w-[245px] overflow-y-auto">
        <button onClick={() => navigate('/')} aria-label="Home" className="mt-4 mb-6">
          <img src="/Aura1.png" alt="Aura" className="hidden lg:block w-40 mx-auto" />
          <img src="/Aura.png" alt="Aura" className="lg:hidden h-8 w-8 mx-auto mt-2 object-contain" />
        </button>
        <nav className="flex flex-col gap-1" aria-label="Main">
          {items.map((item) => (
            <button
              key={item.key}
              onClick={() => activate(item)}
              title={item.key}
              aria-label={item.key}
              className={`relative flex items-center justify-center lg:justify-start gap-4 rounded-lg p-3 hover:bg-gray-100 transition ${
                isActive(item) ? 'font-bold' : ''
              }`}
            >
              <span className="relative">
                {item.icon}
                <Badge count={item.badge} className="-top-2 -right-2.5" />
              </span>
              <span className="hidden lg:inline">{item.key}</span>
            </button>
          ))}
        </nav>
      </aside>

      {/* Phone: top bar */}
      <header className="md:hidden fixed top-0 inset-x-0 z-30 h-14 bg-white border-b border-gray-200 flex items-center justify-between px-4">
        <button onClick={() => navigate('/')} aria-label="Home" className="flex items-center gap-2">
          <img src="/Aura.png" alt="" className="h-7 w-7 object-contain" />
          <span className="font-bold text-lg">Aura</span>
        </button>
        <div className="flex items-center gap-5">
          <button onClick={() => activate(notifications)} className="relative" aria-label="Notifications">
            <Heart />
            <Badge count={unreadCount} className="-top-2 -right-2.5" />
          </button>
          <button onClick={toggleTheme} aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}>
            {isDark ? <Sun /> : <Moon />}
          </button>
          <button onClick={logout} aria-label="Log out">
            <LogOut />
          </button>
        </div>
      </header>

      {/* Phone: bottom tab bar */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 flex items-center justify-around h-14 pb-[env(safe-area-inset-bottom)]"
        aria-label="Main"
      >
        {mobileTabs.map((item) => (
          <button
            key={item.key}
            onClick={() => activate(item)}
            aria-label={item.key}
            className="relative p-2"
          >
            {item.icon}
            <Badge count={item.badge} className="top-0 right-0" />
          </button>
        ))}
      </nav>

      <CreatePost open={createOpen} setOpen={setCreateOpen} />

      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="max-w-md w-full p-0 rounded-xl shadow-2xl bg-white border border-gray-200">
          <DialogTitle className="sr-only">Search</DialogTitle>
          <SearchBox closeSearch={() => setSearchOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
};

export default LeftSidebar;
