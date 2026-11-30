import axios from 'axios';
import { Flag, Loader2, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { formatShortAgo } from '@/lib/time';

import { Button } from '../ui/button';

const REASON_LABELS = {
  spam: 'Spam',
  nudity: 'Nudity / sexual',
  hate: 'Hate speech',
  harassment: 'Harassment',
  violence: 'Violence',
  false_information: 'False information',
  scam: 'Scam / fraud',
  self_harm: 'Self-harm',
  other: 'Other',
};

const ReportCard = ({ report, onResolved, readOnly }) => {
  const [busy, setBusy] = useState(null);
  const act = async (action) => {
    if (
      action === 'remove_content' &&
      !window.confirm('Remove this content for everyone? This cannot be undone.')
    )
      return;
    setBusy(action);
    try {
      const res = await axios.post(
        `${API_URL}/api/v1/safety/reports/${report._id}/resolve`,
        { action },
        { withCredentials: true },
      );
      toast.success(res.data.message);
      onResolved();
    } catch (error) {
      toast.error(getErrorMessage(error));
      setBusy(null);
    }
  };

  const target = report.targetUser;
  return (
    <div className="rounded-xl border border-gray-200 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="text-sm">
          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 text-red-700 px-2 py-0.5 text-xs font-semibold mr-2">
            <Flag size={12} /> {REASON_LABELS[report.reason] || report.reason}
          </span>
          <span className="font-semibold capitalize">{report.targetType}</span>
          {target && (
            <>
              {' '}
              by{' '}
              <Link to={`/profile/${target._id}`} className="font-semibold hover:underline">
                @{target.username}
              </Link>
            </>
          )}
          {report.reportsAgainstUser > 1 && (
            <span className="ml-2 text-xs text-red-600">
              ({report.reportsAgainstUser} open reports on this account)
            </span>
          )}
        </div>
        <span className="text-xs text-gray-500 shrink-0">{formatShortAgo(report.createdAt)}</span>
      </div>

      {(report.snapshot?.text || report.snapshot?.image) && (
        <div className="flex gap-3 rounded-lg bg-gray-50 p-3 text-sm">
          {report.snapshot.image && (
            <img src={report.snapshot.image} alt="" className="h-16 w-16 rounded object-cover shrink-0" />
          )}
          <p className="whitespace-pre-wrap break-words">{report.snapshot.text}</p>
        </div>
      )}
      {report.details && <p className="text-sm text-gray-600">“{report.details}”</p>}
      <p className="text-xs text-gray-500">
        Reported by{' '}
        <Link to={`/profile/${report.reporter?._id}`} className="hover:underline">
          @{report.reporter?.username}
        </Link>
        {report.targetType === 'post' && (
          <>
            {' · '}
            <Link to={`/p/${report.targetId}`} className="hover:underline">
              Open post
            </Link>
          </>
        )}
      </p>

      {readOnly ? (
        <p className="text-xs font-semibold text-gray-500">{report.resolution}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {report.targetType !== 'user' ? (
            <Button
              size="sm"
              className="bg-red-600 hover:bg-red-700 text-white"
              disabled={Boolean(busy)}
              onClick={() => act('remove_content')}
            >
              {busy === 'remove_content' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                `Remove ${report.targetType}`
              )}
            </Button>
          ) : (
            <Link to={`/profile/${report.targetId}`}>
              <Button size="sm" variant="secondary">
                Review account
              </Button>
            </Link>
          )}
          <Button size="sm" variant="secondary" disabled={Boolean(busy)} onClick={() => act('dismiss')}>
            {busy === 'dismiss' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Dismiss'}
          </Button>
        </div>
      )}
    </div>
  );
};

/** /admin/reports — the moderation queue (the server only allows the admin). */
const AdminReports = () => {
  const [tab, setTab] = useState('open');
  const [data, setData] = useState(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/api/v1/safety/reports`, {
        params: { status: tab },
        withCredentials: true,
      });
      setData(res.data);
    } catch (error) {
      if (error.response?.status === 403) setForbidden(true);
      else toast.error(getErrorMessage(error, 'Could not load reports'));
    }
  }, [tab]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  if (forbidden) {
    return <p className="text-center py-20 text-gray-500">Only the admin can see reports.</p>;
  }

  return (
    <div className="max-w-2xl mx-auto px-3 py-6 space-y-4">
      <div className="flex items-center gap-2">
        <ShieldAlert className="text-red-600" />
        <h1 className="text-xl font-bold">Reports</h1>
        {data && <span className="text-sm text-gray-500">{data.openCount} open</span>}
      </div>
      <div className="flex gap-2">
        {['open', 'resolved', 'dismissed'].map((key) => (
          <Button
            key={key}
            size="sm"
            variant={tab === key ? 'default' : 'secondary'}
            onClick={() => setTab(key)}
            className="capitalize"
          >
            {key}
          </Button>
        ))}
      </div>
      {!data ? (
        <div className="flex justify-center py-12 text-gray-500">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : data.reports.length === 0 ? (
        <p className="text-center py-12 text-gray-500">No {tab} reports. 🎉</p>
      ) : (
        data.reports.map((report) => (
          <ReportCard key={report._id} report={report} onResolved={load} readOnly={tab !== 'open'} />
        ))
      )}
    </div>
  );
};

export default AdminReports;
