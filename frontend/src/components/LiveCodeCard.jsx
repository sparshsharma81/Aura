import axios from 'axios';
import { Copy, KeyRound, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';

const formatCode = (code = '') => `${code.slice(0, 3)} ${code.slice(3)}`;

/**
 * Shows a live rotating code (TOTP) with a countdown ring.
 * Used for your private-account follow code and, for the admin, the Explore code.
 */
const LiveCodeCard = ({ title, description, endpoint, resetEndpoint, className = '' }) => {
  const [data, setData] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState('');
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}${endpoint}`, { withCredentials: true });
      setData(res.data);
      setSecondsLeft(res.data.expiresIn);
      setError('');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the code'));
    }
  }, [endpoint]);

  useEffect(() => {
    load();
  }, [load]);

  // Tick every second; fetch the next code when the current one expires.
  useEffect(() => {
    if (!data) return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          load();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [data, load]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.code);
      toast.success('Code copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  const reset = async () => {
    if (!window.confirm('Reset your code? Codes you already shared will stop working.')) return;
    setResetting(true);
    try {
      const res = await axios.post(`${API_URL}${resetEndpoint}`, {}, { withCredentials: true });
      setData(res.data);
      setSecondsLeft(res.data.expiresIn);
      toast.success('New code generated');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  const step = data?.step || 60;
  const progress = data ? secondsLeft / step : 0;
  const circumference = 2 * Math.PI * 16;

  return (
    <div className={`rounded-xl border border-gray-200 bg-gray-50 p-4 ${className}`}>
      <div className="flex items-center gap-2 font-semibold text-sm">
        <KeyRound size={16} className="text-[#0095F6]" /> {title}
      </div>
      {description && <p className="text-xs text-gray-500 mt-1">{description}</p>}

      {error ? (
        <p className="text-sm text-red-600 mt-3">{error}</p>
      ) : !data ? (
        <Loader2 className="h-5 w-5 animate-spin text-gray-400 mt-3" />
      ) : (
        <div className="flex items-center gap-3 mt-3">
          <span className="font-mono text-3xl tracking-widest font-bold" aria-live="polite">
            {formatCode(data.code)}
          </span>
          <svg
            className="h-9 w-9 -rotate-90"
            viewBox="0 0 36 36"
            aria-label={`Changes in ${secondsLeft} seconds`}
          >
            <circle cx="18" cy="18" r="16" fill="none" stroke="#e5e7eb" strokeWidth="3" />
            <circle
              cx="18"
              cy="18"
              r="16"
              fill="none"
              stroke={secondsLeft <= 10 ? '#dc2626' : '#0095F6'}
              strokeWidth="3"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
              strokeLinecap="round"
              style={{ transition: 'stroke-dashoffset 1s linear' }}
            />
          </svg>
          <span className="text-xs text-gray-500 w-10">{secondsLeft}s</span>
          <button
            onClick={copy}
            className="p-1.5 rounded hover:bg-gray-200"
            aria-label="Copy code"
            title="Copy"
          >
            <Copy size={16} />
          </button>
          {resetEndpoint && (
            <button
              onClick={reset}
              disabled={resetting}
              className="p-1.5 rounded hover:bg-gray-200"
              aria-label="Reset code"
              title="Reset (invalidates shared codes)"
            >
              <RefreshCw size={16} className={resetting ? 'animate-spin' : ''} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default LiveCodeCard;
