import axios from 'axios';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '👏', '🔥'];

/**
 * "Send message" bar under someone else's story. Replies and reactions arrive in
 * the author's DMs with a preview of the story (like Instagram).
 */
const StoryReplyBar = ({ story, author, onFocusChange }) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [focused, setFocused] = useState(false);

  const send = async (message, kind) => {
    if (!message.trim() || sending) return;
    setSending(true);
    try {
      await axios.post(
        `${API_URL}/api/v1/message/send/${author._id}`,
        { textMessage: message.trim(), storyId: story._id, kind },
        { withCredentials: true },
      );
      toast.success(kind === 'story_reaction' ? `Reaction sent to ${author.username}` : 'Reply sent');
      setText('');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not send'));
    } finally {
      setSending(false);
    }
  };

  const setFocus = (value) => {
    setFocused(value);
    onFocusChange?.(value);
  };

  return (
    <div
      className="absolute bottom-0 inset-x-0 z-20 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-gradient-to-t from-black/60 to-transparent"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {focused && (
        <div className="flex justify-around mb-3" aria-label="Quick reactions">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              onMouseDown={(e) => e.preventDefault()} // keep input focus
              onClick={() => send(emoji, 'story_reaction')}
              className="text-3xl hover:scale-125 transition"
              aria-label={`React ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text, 'story_reply');
        }}
        className="flex items-center gap-2"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          maxLength={500}
          placeholder={`Reply to ${author.username}…`}
          className="flex-1 bg-transparent border border-white/60 rounded-full px-4 py-2 text-sm text-white placeholder:text-white/70 outline-none focus:border-white"
          aria-label={`Reply to ${author.username}'s story`}
        />
        {text.trim() ? (
          <button
            type="submit"
            disabled={sending}
            className="text-white font-semibold text-sm flex items-center gap-1"
          >
            Send <Send size={14} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => send('❤️', 'story_reaction')}
            className="text-2xl"
            aria-label="Like story"
          >
            ❤️
          </button>
        )}
      </form>
    </div>
  );
};

export default StoryReplyBar;
