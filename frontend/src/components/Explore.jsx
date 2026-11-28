import axios from 'axios';
import { ImageOff, Loader2, Lock, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import useSecurityCode from '@/hooks/useSecurityCode';
import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { needsSecurityCode } from '@/lib/securityCode';

import LiveCodeCard from './LiveCodeCard';
import { Button } from './ui/button';

const PAGE_SIZE = 12;
const MAX_IMAGES = 240; // keep memory reasonable on long scroll sessions

/** One gallery tile: skeleton while loading, clean placeholder if the image fails. */
const Tile = ({ item, onOpen }) => {
  const [state, setState] = useState('loading');
  return (
    <button
      onClick={() => state !== 'error' && onOpen(item)}
      className="relative aspect-square overflow-hidden bg-gray-200 group"
      aria-label={item.artistName ? `Artwork by ${item.artistName}` : 'Explore image'}
    >
      {state === 'loading' && <span className="absolute inset-0 animate-pulse bg-gray-200" />}
      {state === 'error' ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-gray-400 text-xs">
          <ImageOff size={20} /> Unavailable
        </span>
      ) : (
        <img
          src={`${API_URL}${item.url}`}
          alt={item.artistName ? `Artwork by ${item.artistName}` : 'Explore image'}
          loading="lazy"
          decoding="async"
          onLoad={() => setState('loaded')}
          onError={() => setState('error')}
          className={`h-full w-full object-cover transition duration-300 group-hover:brightness-90 ${
            state === 'loaded' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </button>
  );
};

/**
 * Explore gallery, protected by the live (rotating) Explore code. Every visit starts
 * locked; images are served through our backend only after the code was verified.
 */
const Explore = () => {
  const promptSecurityCode = useSecurityCode();
  const [unlocked, setUnlocked] = useState(false);
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [viewing, setViewing] = useState(null);
  // null = still checking. The server decides who is admin (no build-time configuration needed).
  const [isAdmin, setIsAdmin] = useState(null);
  const loadingRef = useRef(false);
  const promptedRef = useRef(false);
  const sentinelRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    axios
      .get(`${API_URL}/api/v1/security/explore-code`, { withCredentials: true })
      .then(() => !cancelled && setIsAdmin(true))
      .catch(() => !cancelled && setIsAdmin(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const lock = useCallback(() => {
    setUnlocked(false);
    setImages([]);
    setViewing(null);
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
        setImages((prev) => {
          const known = new Set(prev.map((i) => i.id));
          return [...prev, ...(res.data.results || []).filter((i) => !known.has(i.id))].slice(-MAX_IMAGES);
        });
      } catch (error) {
        if (needsSecurityCode(error))
          lock(); // the 15-minute unlock expired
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
      loadImages(PAGE_SIZE);
    }
  }, [promptSecurityCode, loadImages]);

  // Ask for the code when the page opens. The admin instead sees their live code card first,
  // so the prompt doesn't cover the code they need to type.
  useEffect(() => {
    if (isAdmin === false && !promptedRef.current) {
      promptedRef.current = true;
      requestUnlock();
    }
  }, [isAdmin, requestUnlock]);

  // Lock again when leaving the page.
  useEffect(
    () => () => {
      axios.post(`${API_URL}/api/v1/security/lock`, {}, { withCredentials: true }).catch(() => {});
    },
    [],
  );

  // Infinite scroll: load more when the bottom marker comes into view.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!unlocked || !sentinel) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && !loadError && loadImages(PAGE_SIZE),
      { rootMargin: '800px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [unlocked, loadImages, loadError, images.length]);

  // Close the enlarged image with Escape.
  useEffect(() => {
    if (!viewing) return undefined;
    const onKey = (e) => e.key === 'Escape' && setViewing(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewing]);

  if (!unlocked) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-4 text-center px-4 py-10">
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
    <div className="flex flex-col items-center min-h-screen overflow-x-hidden">
      <div className="flex items-center justify-between w-full max-w-5xl px-3 sm:px-4 my-4">
        <h1 className="text-xl sm:text-2xl font-bold">Explore</h1>
        <Button variant="secondary" size="sm" onClick={lock} aria-label="Lock Explore">
          <Lock className="h-4 w-4 mr-1" /> Lock
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-0.5 sm:gap-1 w-full max-w-5xl">
        {images.map((item) => (
          <Tile key={item.id} item={item} onOpen={setViewing} />
        ))}
        {loading &&
          images.length === 0 &&
          Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="aspect-square bg-gray-200 animate-pulse" />
          ))}
      </div>

      <div ref={sentinelRef} className="h-1 w-full" />
      {loading && images.length > 0 && (
        <div className="my-6 text-gray-500 flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading more…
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

      {viewing && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center p-4"
          onClick={() => setViewing(null)}
          role="dialog"
          aria-label="Image"
        >
          <button
            onClick={() => setViewing(null)}
            className="absolute top-4 right-4 text-white/90 hover:text-white"
            aria-label="Close"
          >
            <X size={28} />
          </button>
          <img
            src={`${API_URL}${viewing.fullUrl}`}
            alt="Enlarged explore image"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85dvh] rounded-lg object-contain"
          />
          {viewing.artistName && (
            <a
              href={viewing.sourceUrl || viewing.artistUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="mt-3 text-sm text-white/80 hover:text-white underline-offset-2 hover:underline"
            >
              Artwork by {viewing.artistName}
            </a>
          )}
        </div>
      )}
    </div>
  );
};

export default Explore;
