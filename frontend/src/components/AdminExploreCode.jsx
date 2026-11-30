import axios from 'axios';
import { Copy, Eye, EyeOff, KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { API_URL } from '@/lib/config';

/** Admin only: shows the Explore code (ACCESS_CODE from .env) so it can be shared. */
const AdminExploreCode = ({ className = '' }) => {
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);

  useEffect(() => {
    axios
      .get(`${API_URL}/api/v1/security/explore-code`, { withCredentials: true })
      .then((res) => setCode(res.data.code))
      .catch(() => {});
  }, []);

  if (!code) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  return (
    <div className={`rounded-xl border border-gray-200 bg-gray-50 p-4 ${className}`}>
      <div className="flex items-center gap-2 font-semibold text-sm">
        <KeyRound size={16} className="text-[#0095F6]" /> Explore code (admin)
      </div>
      <p className="text-xs text-gray-500 mt-1">
        Only you see this. To change it, set ACCESS_CODE in .env (and on Render).
      </p>
      <div className="flex items-center gap-2 mt-3">
        <span className="font-mono text-2xl tracking-widest font-bold" data-testid="explore-code">
          {show ? code : '•'.repeat(code.length)}
        </span>
        <button
          onClick={() => setShow((v) => !v)}
          className="p-1.5 rounded hover:bg-gray-200"
          aria-label={show ? 'Hide code' : 'Show code'}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button onClick={copy} className="p-1.5 rounded hover:bg-gray-200" aria-label="Copy code">
          <Copy size={16} />
        </button>
      </div>
    </div>
  );
};

export default AdminExploreCode;
