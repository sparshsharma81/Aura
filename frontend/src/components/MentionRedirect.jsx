import axios from 'axios';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';

import { API_URL } from '@/lib/config';

/** /u/:username — resolves an @mention to the user's profile page. */
const MentionRedirect = () => {
  const { username } = useParams();
  const [target, setTarget] = useState(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    axios
      .get(`${API_URL}/api/v1/user/by-username/${encodeURIComponent(username)}`, { withCredentials: true })
      .then((res) => !cancelled && setTarget(res.data.user._id))
      .catch(() => !cancelled && setMissing(true));
    return () => {
      cancelled = true;
    };
  }, [username]);

  if (target) return <Navigate to={`/profile/${target}`} replace />;
  if (missing) {
    return (
      <div className="text-center py-20">
        <h1 className="text-xl font-semibold">Sorry, this page isn&apos;t available.</h1>
        <p className="text-gray-500 mt-2">@{username} doesn&apos;t exist.</p>
      </div>
    );
  }
  return (
    <div className="flex justify-center py-20 text-gray-400">
      <Loader2 className="h-6 w-6 animate-spin" />
    </div>
  );
};

export default MentionRedirect;
