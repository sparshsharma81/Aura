import axios from 'axios';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';

import { Button } from '../ui/button';

const Row = ({ user, actionLabel, onAction }) => {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-3 py-2">
      <Link to={`/profile/${user._id}`} className="shrink-0">
        <img
          src={user.profilePicture || '/profile.jpeg'}
          alt=""
          className="h-10 w-10 rounded-full object-cover"
        />
      </Link>
      <span className="flex-1 font-medium truncate">{user.username}</span>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onAction(user);
          setBusy(false);
        }}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : actionLabel}
      </Button>
    </div>
  );
};

/** Settings section: accounts you blocked or muted, with Unblock / Unmute. */
const BlockedAccounts = () => {
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/api/v1/safety/blocked`, { withCredentials: true });
      setData(res.data);
    } catch {
      setData({ blocked: [], muted: [] });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const undo = (kind) => async (user) => {
    try {
      const res = await axios.post(
        `${API_URL}/api/v1/safety/${kind}/${user._id}`,
        {},
        { withCredentials: true },
      );
      toast.success(res.data.message);
      await load();
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  return (
    <section className="rounded-xl border border-gray-200 p-4 space-y-4">
      <div>
        <h2 className="font-bold">Blocked accounts</h2>
        <p className="text-sm text-gray-500">
          They can&apos;t see your profile, posts or stories, or message or call you.
        </p>
        {!data ? (
          <Loader2 className="h-5 w-5 animate-spin text-gray-500 mt-3" />
        ) : data.blocked.length === 0 ? (
          <p className="text-sm text-gray-500 mt-2">You haven&apos;t blocked anyone.</p>
        ) : (
          <div className="mt-2 divide-y divide-gray-100">
            {data.blocked.map((user) => (
              <Row key={user._id} user={user} actionLabel="Unblock" onAction={undo('block')} />
            ))}
          </div>
        )}
      </div>
      <div>
        <h2 className="font-bold">Muted accounts</h2>
        <p className="text-sm text-gray-500">
          You still follow them, but their posts and stories are hidden from your feed.
        </p>
        {data && data.muted.length === 0 && (
          <p className="text-sm text-gray-500 mt-2">You haven&apos;t muted anyone.</p>
        )}
        {data?.muted.length > 0 && (
          <div className="mt-2 divide-y divide-gray-100">
            {data.muted.map((user) => (
              <Row key={user._id} user={user} actionLabel="Unmute" onAction={undo('mute')} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default BlockedAccounts;
