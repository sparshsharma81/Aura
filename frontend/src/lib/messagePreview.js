const formatDuration = (seconds = 0) => {
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
};

/** One-line description of a message call log. */
export const callSummary = (message, myId) => {
  const { type = 'audio', status, duration } = message.call || {};
  const kind = type === 'video' ? 'Video call' : 'Audio call';
  const outgoing = String(message.senderId) === String(myId);
  if (status === 'completed') return `${kind} · ${formatDuration(duration)}`;
  if (status === 'declined') return outgoing ? `${kind} declined` : `You declined a ${kind.toLowerCase()}`;
  return outgoing ? `${kind} · No answer` : `Missed ${kind.toLowerCase()}`;
};

/** Short text for inbox rows, notifications and toasts. */
export const messagePreview = (message, myId) => {
  if (!message) return '';
  const mine = String(message.senderId) === String(myId);
  switch (message.kind) {
    case 'call':
      return `📞 ${callSummary(message, myId)}`;
    case 'image':
      return message.message ? `📷 ${message.message}` : '📷 Photo';
    case 'story_reaction':
      return mine ? `Reacted ${message.message} to their story` : `Reacted ${message.message} to your story`;
    case 'story_reply':
      return mine
        ? `Replied to their story: ${message.message}`
        : `Replied to your story: ${message.message}`;
    default:
      return message.message || '';
  }
};
