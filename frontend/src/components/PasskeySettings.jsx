import { startRegistration } from '@simplewebauthn/browser';
import axios from 'axios';
import { Fingerprint, Loader2, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { getErrorMessage, isWebAuthnCancelled, passkeysSupported } from '@/lib/api';
import { API_URL } from '@/lib/config';

import { Button } from './ui/button';

const api = `${API_URL}/api/v1/user/passkeys`;
const opts = { withCredentials: true };

/** Lets a signed-in user add or remove passkeys (fingerprint, Face ID, device PIN or security key). */
const PasskeySettings = () => {
  const [passkeys, setPasskeys] = useState([]);
  const [busy, setBusy] = useState(false);
  const supported = passkeysSupported();

  const load = useCallback(async () => {
    try {
      const res = await axios.get(api, opts);
      setPasskeys(res.data.passkeys);
    } catch {
      setPasskeys([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    setBusy(true);
    try {
      const { data } = await axios.post(`${api}/register/options`, {}, opts);
      const response = await startRegistration({ optionsJSON: data.options });
      const name = /Android/i.test(navigator.userAgent)
        ? 'Android phone'
        : /iPhone|iPad/i.test(navigator.userAgent)
          ? 'iPhone / iPad'
          : /Mac/i.test(navigator.userAgent)
            ? 'Mac'
            : /Windows/i.test(navigator.userAgent)
              ? 'Windows PC'
              : 'This device';
      await axios.post(`${api}/register/verify`, { response, name }, opts);
      toast.success('Fingerprint login enabled on this device');
      await load();
    } catch (error) {
      if (!isWebAuthnCancelled(error)) toast.error(getErrorMessage(error, 'Could not add passkey'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    try {
      await axios.delete(`${api}/${id}`, opts);
      setPasskeys((list) => list.filter((p) => p.id !== id));
      toast.success('Passkey removed');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not remove passkey'));
    }
  };

  return (
    <div className="bg-gray-100 rounded-xl p-4" data-testid="passkey-settings">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <Fingerprint size={18} /> Fingerprint / passkey login
          </h2>
          <p className="text-sm text-gray-500">
            Sign in with your fingerprint, face or device PIN instead of typing your password.
          </p>
        </div>
        {supported && (
          <Button type="button" size="sm" onClick={add} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Add this device'}
          </Button>
        )}
      </div>
      {!supported && <p className="text-sm text-gray-500 mt-2">This browser does not support passkeys.</p>}
      {passkeys.length > 0 && (
        <ul className="mt-3 divide-y">
          {passkeys.map((p) => (
            <li key={p.id} className="flex items-center justify-between py-2 text-sm">
              <span>
                <span className="font-medium">{p.name}</span>
                <span className="text-gray-500">
                  {' '}
                  · added {new Date(p.createdAt).toLocaleDateString()}
                  {p.lastUsedAt && ` · last used ${new Date(p.lastUsedAt).toLocaleDateString()}`}
                </span>
              </span>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={() => remove(p.id)}
                className="text-gray-500 hover:text-red-600"
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default PasskeySettings;
