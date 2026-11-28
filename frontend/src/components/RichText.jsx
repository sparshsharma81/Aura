import { Link } from 'react-router-dom';

// #hashtag (letters/digits/_ in any language) or @mention (Instagram-style usernames).
const TOKEN = /(#[\p{L}\p{N}_]{1,50}|@[a-zA-Z0-9._]{1,30})/gu;

/** Renders text with clickable #hashtags and @mentions. */
const RichText = ({ text = '', className = '' }) => {
  if (!text) return null;
  const parts = String(text).split(TOKEN);

  return (
    <span className={`whitespace-pre-wrap break-words ${className}`}>
      {parts.map((part, index) => {
        if (part.startsWith('#') && part.length > 1) {
          return (
            <Link
              key={index}
              to={`/explore/tags/${encodeURIComponent(part.slice(1).toLowerCase())}`}
              className="text-[#00376B] hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {part}
            </Link>
          );
        }
        if (part.startsWith('@') && part.length > 1) {
          const username = part.slice(1).replace(/\.+$/, '');
          return (
            <Link
              key={index}
              to={`/u/${encodeURIComponent(username)}`}
              className="text-[#00376B] hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {part}
            </Link>
          );
        }
        return part;
      })}
    </span>
  );
};

export default RichText;
