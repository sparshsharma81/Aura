import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import useCall from '@/hooks/useCall';

/** <video>/<audio> bound to a MediaStream. */
const MediaView = ({ stream, muted = false, mirrored = false, audioOnly = false, className = '' }) => {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream || null;
  }, [stream]);
  if (audioOnly) return <audio ref={ref} autoPlay />;
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`${className} ${mirrored ? '-scale-x-100' : ''}`}
    />
  );
};

const formatDuration = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

const CallTimer = ({ startedAt }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span>{formatDuration(now - startedAt)}</span>;
};

const PeerAvatar = ({ peer, size = 'h-28 w-28', pulse = false }) => (
  <div className="relative">
    {pulse && <span className="absolute inset-0 rounded-full bg-white/20 animate-ping" />}
    <img
      src={peer?.profilePicture || '/profile.jpeg'}
      alt=""
      className={`${size} rounded-full object-cover border-4 border-white/20 relative`}
    />
  </div>
);

const RoundButton = ({ onClick, label, className, children }) => (
  <button
    onClick={onClick}
    aria-label={label}
    title={label}
    className={`h-14 w-14 rounded-full flex items-center justify-center text-white transition active:scale-95 ${className}`}
  >
    {children}
  </button>
);

/** Full-screen call UI rendered on top of the app. */
const CallScreen = () => {
  const {
    call,
    localStream,
    remoteStream,
    muted,
    cameraOff,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleCamera,
  } = useCall();

  if (!call) return null;
  const { peer, type, direction, status, startedAt } = call;
  const isVideo = type === 'video';
  const hasRemoteVideo = isVideo && remoteStream?.getVideoTracks().length > 0;

  // Incoming call: compact card.
  if (direction === 'incoming' && status === 'ringing') {
    return (
      <div className="fixed inset-0 z-[100] flex items-start justify-center pt-10 pointer-events-none">
        <div
          role="alertdialog"
          data-keep-colors
          aria-label={`Incoming ${type} call from ${peer.username}`}
          className="pointer-events-auto w-[calc(100%-2rem)] max-w-[340px] rounded-2xl bg-neutral-900 text-white shadow-2xl p-6 flex flex-col items-center gap-3"
        >
          <PeerAvatar peer={peer} size="h-20 w-20" pulse />
          <div className="text-center">
            <div className="font-semibold text-lg">{peer.username}</div>
            <div className="text-sm text-white/70">Incoming {isVideo ? 'video' : 'audio'} call…</div>
          </div>
          <div className="flex gap-10 mt-2">
            <div className="flex flex-col items-center gap-1">
              <RoundButton onClick={declineCall} label="Decline" className="bg-red-600 hover:bg-red-700">
                <PhoneOff />
              </RoundButton>
              <span className="text-xs text-white/70">Decline</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <RoundButton
                onClick={acceptCall}
                label="Accept"
                className="bg-green-600 hover:bg-green-700 ring-4 ring-green-500/40 animate-pulse"
              >
                {isVideo ? <Video /> : <Phone />}
              </RoundButton>
              <span className="text-xs text-white/70">Accept</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const statusText =
    status === 'ringing' ? (
      'Calling…'
    ) : status === 'connecting' ? (
      'Connecting…'
    ) : call.reconnecting ? (
      'Reconnecting…'
    ) : (
      <CallTimer startedAt={startedAt} />
    );

  return (
    <div
      className="fixed inset-0 z-[100] bg-neutral-950 text-white flex flex-col"
      role="dialog"
      data-keep-colors
      aria-label="Call"
    >
      {/* Remote side */}
      <div className="relative flex-1 overflow-hidden">
        {hasRemoteVideo ? (
          <MediaView stream={remoteStream} className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <>
            {remoteStream && <MediaView stream={remoteStream} audioOnly />}
            {/* While ringing a video call, show your own camera in the background like Instagram. */}
            {isVideo && status === 'ringing' && localStream && (
              <MediaView
                stream={localStream}
                muted
                mirrored
                className="absolute inset-0 h-full w-full object-cover opacity-40"
              />
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
              <PeerAvatar peer={peer} pulse={status !== 'connected'} />
              <div className="text-2xl font-semibold">{peer.username}</div>
              <div className="text-white/70">{statusText}</div>
            </div>
          </>
        )}

        {hasRemoteVideo && (
          <div className="absolute top-6 left-1/2 -translate-x-1/2 text-center drop-shadow">
            <div className="font-semibold">{peer.username}</div>
            <div className="text-sm text-white/80">{statusText}</div>
          </div>
        )}

        {/* Your own camera (picture-in-picture) */}
        {isVideo && localStream && status !== 'ringing' && (
          <div className="absolute bottom-4 right-4 sm:bottom-6 sm:right-6 h-36 w-24 sm:h-48 sm:w-36 rounded-xl overflow-hidden border-2 border-white/30 bg-neutral-800 shadow-xl">
            {cameraOff ? (
              <div className="h-full w-full flex items-center justify-center text-white/60">
                <VideoOff />
              </div>
            ) : (
              <MediaView stream={localStream} muted mirrored className="h-full w-full object-cover" />
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center justify-center gap-6 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] bg-neutral-950/90">
        <RoundButton
          onClick={toggleMute}
          label={muted ? 'Unmute' : 'Mute'}
          className={muted ? 'bg-white !text-black' : 'bg-white/15 hover:bg-white/25'}
        >
          {muted ? <MicOff /> : <Mic />}
        </RoundButton>
        {isVideo && (
          <RoundButton
            onClick={toggleCamera}
            label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
            className={cameraOff ? 'bg-white !text-black' : 'bg-white/15 hover:bg-white/25'}
          >
            {cameraOff ? <VideoOff /> : <Video />}
          </RoundButton>
        )}
        <RoundButton onClick={endCall} label="End call" className="bg-red-600 hover:bg-red-700">
          <PhoneOff />
        </RoundButton>
      </div>
    </div>
  );
};

export default CallScreen;
