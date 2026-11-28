/** Helpers for #hashtags and @mentions in captions and comments. */

const HASHTAG = /(?:^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,50})/gu;
const MENTION = /(?:^|[^\w.])@([a-zA-Z0-9._]{1,30})/g;

const unique = (values) => [...new Set(values)];

/** "#Sunset at the #beach" -> ['sunset', 'beach'] */
export const extractHashtags = (text = '') =>
  unique([...String(text).matchAll(HASHTAG)].map((match) => match[1].toLowerCase())).slice(0, 30);

/** "thanks @bob and @alice.k" -> ['bob', 'alice.k'] */
export const extractMentions = (text = '') =>
  unique([...String(text).matchAll(MENTION)].map((match) => match[1].replace(/\.+$/, ''))).slice(0, 20);
