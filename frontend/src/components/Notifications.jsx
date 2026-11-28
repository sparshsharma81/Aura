import axios from 'axios';
import { Bell, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { formatShortAgo } from '@/lib/time';
import { setUnreadCount } from '@/redux/rtnSlice';

import { Button } from './ui/button';

const TEXT = {
  like: 'liked your post.',
  comment: 'commented:',
  mention: 'mentioned you:',
  follow: 'started following you',
  follow_request: 'requested to follow you.',
  follow_accepted: 'accepted your follow request.',
};

const sectionOf = (date) => {
  const days = (Date.now() - new Date(date)) / 86400000;
  if (days < 1) return 'Today';
  if (days < 7) return 'This week';
  if (days < 30) return 'This month';
  return 'Earlier';
};

const FollowRequestActions = ({ item, onDone }) => {
  const [busy, setBusy] = useState(null);
  const act = async (action) => {
    setBusy(action);
    try {
      const res = await axios.post(
        `${API_URL}/api/v1/user/follow-requests/${item.actor._id}/${action}`,
        {},
        { withCredentials: true },
      );
      toast.success(res.data.message);
      onDone(action);
    } catch (error) {
      toast.error(getErrorMessage(error));
      setBusy(null);
    }
  };
  return (
    <div className="flex gap-2 shrink-0">
      <Button
        size="sm"
        className="h-8 bg-[#0095F6] hover:bg-[#1877c9]"
        disabled={Boolean(busy)}
        onClick={() => act('approve')}
      >
        {busy === 'approve' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm'}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        className="h-8"
        disabled={Boolean(busy)}
        onClick={() => act('decline')}
      >
        {busy === 'decline' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete'}
      </Button>
    </div>
  );
};

/** Activity page: likes, comments, mentions, follows and follow requests. */
const Notifications = () => {
  const dispatch = useDispatch();
  const lastReceivedAt = useSelector((store) => store.realTimeNotification.lastReceivedAt);
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/api/v1/notifications`, { withCredentials: true });
      setItems(res.data.notifications || []);
      setHasMore(res.data.hasMore);
      if (res.data.unreadCount > 0) {
        await axios.post(`${API_URL}/api/v1/notifications/read`, {}, { withCredentials: true });
      }
      dispatch(setUnreadCount(0));
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not load notifications'));
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  // Load on open, and refresh when a new notification arrives while the page is open.
  useEffect(() => {
    load();
  }, [load, lastReceivedAt]);

  const loadMore = async () => {
    const last = items[items.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const res = await axios.get(`${API_URL}/api/v1/notifications`, {
        params: { before: last._id },
        withCredentials: true,
      });
      setItems((list) => [...list, ...(res.data.notifications || [])]);
      setHasMore(res.data.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const resolveRequest = (notification, action) =>
    setItems((list) =>
      action === 'approve'
        ? list.map((n) => (n._id === notification._id ? { ...n, requestPending: false, approved: true } : n))
        : list.filter((n) => n._id !== notification._id),
    );

  const requests = items.filter((n) => n.type === 'follow_request' && n.requestPending);
  const activity = items.filter((n) => !(n.type === 'follow_request' && n.requestPending));
  const sections = activity.reduce((acc, n) => {
    const key = sectionOf(n.createdAt);
    (acc[key] ||= []).push(n);
    return acc;
  }, {});

  const Row = ({ n }) => (
    <div className={`flex items-center gap-3 px-4 py-3 ${n.read ? '' : 'bg-blue-50/50'}`}>
      <Link to={`/profile/${n.actor._id}`} className="shrink-0">
        <img
          src={n.actor.profilePicture || '/profile.jpeg'}
          alt=""
          className="h-11 w-11 rounded-full object-cover"
        />
      </Link>
      <div className="flex-1 min-w-0 text-sm">
        <Link to={`/profile/${n.actor._id}`} className="font-semibold mr-1">
          {n.actor.username}
        </Link>
        {n.type === 'follow_request' && n.approved ? 'started following you.' : TEXT[n.type]}
        {n.type === 'follow' && n.text ? ` ${n.text}.` : n.type === 'follow' ? '.' : ''}
        {(n.type === 'comment' || n.type === 'mention') && n.text && (
          <span className="text-gray-700"> {n.text}</span>
        )}
        <span className="text-gray-400 ml-1">{formatShortAgo(n.createdAt)}</span>
      </div>
      {n.type === 'follow_request' && n.requestPending ? (
        <FollowRequestActions item={n} onDone={(action) => resolveRequest(n, action)} />
      ) : n.post?.image ? (
        <Link to={`/p/${n.post._id}`} className="shrink-0">
          <img src={n.post.image} alt="" className="h-11 w-11 object-cover rounded" />
        </Link>
      ) : null}
    </div>
  );

  return (
    <div className="max-w-xl mx-auto py-4 md:py-8">
      <h1 className="text-xl font-bold px-4 mb-4">Notifications</h1>

      {loading ? (
        <div className="flex justify-center py-16 text-gray-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center text-center gap-3 py-16 px-4 text-gray-500">
          <div className="h-20 w-20 rounded-full border-2 border-gray-300 flex items-center justify-center">
            <Bell className="h-9 w-9" />
          </div>
          <p className="font-semibold text-black">Activity on your posts</p>
          <p className="text-sm">
            When someone likes, comments, mentions or follows you, you&apos;ll see it here.
          </p>
        </div>
      ) : (
        <>
          {requests.length > 0 && (
            <section className="mb-4">
              <h2 className="px-4 py-2 font-semibold">Follow requests</h2>
              {requests.map((n) => (
                <Row key={n._id} n={n} />
              ))}
            </section>
          )}
          {['Today', 'This week', 'This month', 'Earlier'].map(
            (key) =>
              sections[key] && (
                <section key={key} className="mb-4 border-t border-gray-100 pt-2">
                  <h2 className="px-4 py-2 font-semibold">{key}</h2>
                  {sections[key].map((n) => (
                    <Row key={n._id} n={n} />
                  ))}
                </section>
              ),
          )}
          {hasMore && (
            <div className="flex justify-center py-4">
              <Button variant="secondary" size="sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Notifications;
