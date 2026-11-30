import axios from 'axios';
import { Check, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';

import { Button } from './ui/button';

/**
 * Owner of a private account: choose a follow code (a number, 4–8 digits).
 * People you give it to can type it on your profile to follow you instantly.
 * The code is stored hashed, so it can't be shown again — only changed or removed.
 */
const FollowCodeCard = ({ className = '' }) => {
  const [hasCode, setHasCode] = useState(null);
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    axios
      .get(`${API_URL}/api/v1/user/me/follow-code`, { withCredentials: true })
      .then((res) => setHasCode(res.data.hasCode))
      .catch(() => setHasCode(false));
  }, []);

  const valid = /^\d{4,8}$/.test(code);

  const save = async (event) => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      const res = await axios.put(
        `${API_URL}/api/v1/user/me/follow-code`,
        { code },
        { withCredentials: true },
      );
      toast.success(res.data.message);
      setHasCode(true);
      setEditing(false);
      setCode('');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Remove your follow code? People will need to send a follow request instead.'))
      return;
    setBusy(true);
    try {
      const res = await axios.delete(`${API_URL}/api/v1/user/me/follow-code`, { withCredentials: true });
      toast.success(res.data.message);
      setHasCode(false);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`rounded-xl border border-gray-200 bg-gray-50 p-4 ${className}`}>
      <div className="flex items-center gap-2 font-semibold text-sm">
        <KeyRound size={16} className="text-[#0095F6]" /> Follow code
      </div>
      <p className="text-xs text-gray-500 mt-1">
        Pick a number. Anyone you share it with can follow you instantly by typing it on your profile.
      </p>

      {hasCode === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-gray-500 mt-3" />
      ) : hasCode && !editing ? (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <span className="flex items-center gap-1 text-sm font-semibold text-green-700">
            <Check size={16} /> Code is set
          </span>
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={busy}>
            Change
          </Button>
          <Button size="sm" variant="secondary" onClick={remove} disabled={busy}>
            Remove
          </Button>
        </div>
      ) : (
        <form onSubmit={save} className="flex flex-wrap items-center gap-2 mt-3">
          <div className="relative">
            <input
              type={show ? 'text' : 'password'}
              inputMode="numeric"
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="e.g. 4826"
              aria-label="New follow code"
              className="w-36 rounded-lg border border-gray-300 bg-transparent px-3 py-1.5 pr-9 text-sm tracking-widest outline-none focus:border-gray-400"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500"
              aria-label={show ? 'Hide code' : 'Show code'}
            >
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <Button
            type="submit"
            size="sm"
            className="bg-[#0095F6] hover:bg-[#1877c9]"
            disabled={!valid || busy}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
          </Button>
          {editing && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
          <span className="w-full text-xs text-gray-500">4–8 digits</span>
        </form>
      )}
    </div>
  );
};

export default FollowCodeCard;
