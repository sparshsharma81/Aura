import { Loader2 } from 'lucide-react';
import { useEffect, useRef } from 'react';

/** Calls `onVisible` when scrolled near the end of a list (infinite scroll). */
const LoadMoreSentinel = ({ onVisible, loading = false, rootMargin = '600px' }) => {
  const ref = useRef(null);
  const callback = useRef(onVisible);
  callback.current = onVisible;

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) callback.current();
      },
      { rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [rootMargin]);

  return (
    <div ref={ref} className="flex justify-center py-4 text-gray-400" aria-hidden={!loading}>
      {loading && <Loader2 className="h-5 w-5 animate-spin" />}
    </div>
  );
};

export default LoadMoreSentinel;
