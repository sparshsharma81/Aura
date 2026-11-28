import axios from 'axios';
import { Loader2, Lock, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

import useSecurityCode from '@/hooks/useSecurityCode';
import { getErrorMessage } from '@/lib/api';
import { ADMIN_USER_ID, API_URL } from '@/lib/config';
import { needsSecurityCode } from '@/lib/securityCode';

import LiveCodeCard from './LiveCodeCard';
import { Button } from './ui/button';

const PAGE_SIZE = 9;

/**
 * Explore gallery. Protected by the site security code: every visit starts
 * locked, and the server only serves images after the code was verified.
 */
const Explore = () => {
  const promptSecurityCode = useSecurityCode();
  const myId = useSelector((store) => store.auth.user?._id);
  const [unlocked, setUnlocked] = useState(false);
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [modalImg, setModalImg] = useState(null);
  const loadingRef = useRef(false);
  const promptedRef = useRef(false);

  const lock = useCallback(() => {
    setUnlocked(false);
    setImages([]);
  }, []);

  const loadImages = useCallback(
    async (amount = PAGE_SIZE) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      setLoadError('');
      try {
        const res = await axios.get(`${API_URL}/api/v1/explore`, {
          params: { amount },
          withCredentials: true,
        });
        setImages((prev) => [...prev, ...(res.data.results || [])]);
      } catch (error) {
        if (needsSecurityCode(error))
          lock(); // unlock expired
        else setLoadError(getErrorMessage(error, 'Could not load images.'));
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [lock],
  );

  const requestUnlock = useCallback(async () => {
    const ok = await promptSecurityCode({
      title: 'Explore is protected',
      description: 'Enter the current Explore code (it changes every minute). Ask the admin for it.',
      confirmLabel: 'Unlock',
      submit: (code) =>
        axios.post(
          `${API_URL}/api/v1/security/verify`,
          { code, scope: 'explore' },
          { withCredentials: true },
        ),
    });
    if (ok) {
      setUnlocked(true);
      setImages([]);
      loadImages(12);
    }
  }, [promptSecurityCode, loadImages]);

  // Ask for the code as soon as the page opens, and lock again when leaving it.
  useEffect(() => {
    if (!promptedRef.current) {
      promptedRef.current = true;
      requestUnlock();
    }
    return () => {
      axios.post(`${API_URL}/api/v1/security/lock`, {}, { withCredentials: true }).catch(() => {});
    };
  }, [requestUnlock]);

  // Infinite scroll once unlocked.
  useEffect(() => {
    if (!unlocked) return undefined;
    const handleScroll = () => {
      if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 200) loadImages(PAGE_SIZE);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [unlocked, loadImages]);

  const isAdmin = Boolean(ADMIN_USER_ID) && String(myId) === ADMIN_USER_ID;

  if (!unlocked) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-4 text-center px-4">
        <div className="h-20 w-20 rounded-full border-2 border-gray-300 flex items-center justify-center">
          <Lock className="h-9 w-9 text-gray-500" />
        </div>
        <h1 className="text-2xl font-bold">Explore is locked</h1>
        <p className="text-gray-500 max-w-sm">
          Enter the live Explore code to see this page. The code changes every minute, so ask the admin for
          the current one.
        </p>
        {isAdmin && (
          <LiveCodeCard
            className="w-full max-w-sm text-left"
            title="Explore code (admin)"
            description="Only you can see this. Share it with people who should access Explore."
            endpoint="/api/v1/security/explore-code"
          />
        )}
        <Button onClick={requestUnlock} className="bg-[#0095F6] hover:bg-[#1877c9]">
          Enter security code
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center bg-[#fafafa] min-h-screen">
      <div className="flex items-center gap-3 my-4">
        <h1 className="text-2xl font-bold">Enjoy the Beauty</h1>
        <Button variant="secondary" size="sm" onClick={lock} aria-label="Lock Explore">
          <Lock className="h-4 w-4 mr-1" /> Lock
        </Button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-1 sm:gap-4 w-full max-w-5xl px-1 sm:px-4">
        {images.map((item, idx) => (
          <div
            key={item.url + idx}
            className="rounded-lg overflow-hidden shadow bg-white hover:scale-105 transition-transform"
          >
            <img
              src={item.url}
              alt={item.artistName ? `Artwork by ${item.artistName}` : 'Explore image'}
              loading="lazy"
              className="w-full aspect-square sm:aspect-auto sm:h-72 object-cover cursor-pointer"
              onClick={() => setModalImg(item.url)}
            />
          </div>
        ))}
      </div>
      {loading && (
        <div className="my-6 text-gray-500 flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading images...
        </div>
      )}
      {loadError && !loading && (
        <div className="my-6 flex flex-col items-center gap-2 text-sm text-gray-500">
          <span>{loadError}</span>
          <Button variant="secondary" size="sm" onClick={() => loadImages(PAGE_SIZE)}>
            Try again
          </Button>
        </div>
      )}

      {modalImg && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50"
          onClick={() => setModalImg(null)}
        >
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <img
              src={modalImg}
              className="max-w-[90vw] max-h-[80vh] rounded-lg shadow-lg border-4 border-white"
              alt="Enlarged explore image"
            />
            <button
              onClick={() => setModalImg(null)}
              className="absolute top-2 right-2 bg-white rounded-full p-1 text-black shadow"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Explore;
