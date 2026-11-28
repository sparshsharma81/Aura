import { ChevronLeft, ChevronRight, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const VideoSlide = ({ item, active, className }) => {
  const ref = useRef(null);
  const [muted, setMuted] = useState(true);

  // Autoplay (muted) while visible, pause otherwise — like Instagram.
  useEffect(() => {
    const video = ref.current;
    if (!video) return undefined;
    if (!active) {
      video.pause();
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.6 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [active]);

  return (
    <div className="relative h-full w-full">
      <video
        ref={ref}
        src={item.url}
        poster={item.poster || undefined}
        muted={muted}
        loop
        playsInline
        preload="metadata"
        className={className}
        onClick={(e) => {
          e.stopPropagation();
          if (ref.current.paused) ref.current.play().catch(() => {});
          else ref.current.pause();
        }}
      />
      <button
        onClick={(e) => {
          e.stopPropagation();
          setMuted((m) => !m);
        }}
        className="absolute bottom-3 right-3 h-8 w-8 rounded-full bg-black/60 text-white flex items-center justify-center"
        aria-label={muted ? 'Unmute' : 'Mute'}
      >
        {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>
    </div>
  );
};

/**
 * Swipeable photo/video carousel with arrows and dots.
 * `onDoubleTap` lets the parent implement double-tap-to-like.
 */
const MediaCarousel = ({
  media = [],
  className = '',
  mediaClassName = 'w-full h-full object-cover',
  onDoubleTap,
  onTap,
}) => {
  const [index, setIndex] = useState(0);
  const touchStartRef = useRef(null);
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef(null);
  const count = media.length;

  useEffect(() => setIndex(0), [count]);
  useEffect(() => () => clearTimeout(tapTimerRef.current), []);

  if (count === 0) return null;
  const go = (delta) => setIndex((i) => Math.min(Math.max(i + delta, 0), count - 1));

  const handleClick = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      clearTimeout(tapTimerRef.current);
      lastTapRef.current = 0;
      onDoubleTap?.();
      return;
    }
    lastTapRef.current = now;
    if (onTap) tapTimerRef.current = setTimeout(onTap, 300);
  };

  return (
    <div
      className={`relative overflow-hidden select-none ${className}`}
      onClick={handleClick}
      onTouchStart={(e) => {
        touchStartRef.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (touchStartRef.current === null) return;
        const dx = e.changedTouches[0].clientX - touchStartRef.current;
        if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
        touchStartRef.current = null;
      }}
    >
      <div
        className="flex h-full transition-transform duration-300 ease-out"
        style={{ transform: `translateX(-${index * 100}%)` }}
      >
        {media.map((item, i) => (
          <div key={`${item.url}-${i}`} className="w-full h-full shrink-0">
            {item.type === 'video' ? (
              <VideoSlide item={item} active={i === index} className={mediaClassName} />
            ) : (
              <img src={item.url} alt="" loading="lazy" draggable={false} className={mediaClassName} />
            )}
          </div>
        ))}
      </div>

      {count > 1 && (
        <>
          {index > 0 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                go(-1);
              }}
              className="absolute left-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-white/80 shadow flex items-center justify-center"
              aria-label="Previous"
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {index < count - 1 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                go(1);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-white/80 shadow flex items-center justify-center"
              aria-label="Next"
            >
              <ChevronRight size={18} />
            </button>
          )}
          <div className="absolute top-2 right-2 bg-black/60 text-white text-xs rounded-full px-2 py-0.5">
            {index + 1}/{count}
          </div>
          <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1">
            {media.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 w-1.5 rounded-full ${i === index ? 'bg-[#0095F6]' : 'bg-white/70'}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default MediaCarousel;
