/**
 * Simple word-list comment filter (English + Hindi/Hinglish profanity).
 *
 * Words are matched as whole words, case-insensitively, so innocent text
 * that merely contains a blocked sequence (e.g. "class", "assessment") is
 * not rejected. Extend the list as needed.
 */
const BLOCKED_WORDS = [
  'sex',
  'porn',
  'nude',
  'nudes',
  'cum',
  'madarchod',
  'behenchod',
  'bhosdike',
  'bhosda',
  'bhosdi',
  'bhosdiwala',
  'chut',
  'chutiya',
  'chutiyapa',
  'lund',
  'loda',
  'lodu',
  'randi',
  'randiwali',
  'gandu',
  'gaand',
  'gaandfat',
  'RANDI',
  'RAND',
  'rand',
  'tapatap',
  'porn',
  'chudai',
  'dhichod',
];

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const blockedPattern = new RegExp(`\\b(${BLOCKED_WORDS.map(escapeRegExp).join('|')})\\b`, 'i');

/** @returns {boolean} true when the text contains a blocked word. */
export const containsBlockedWords = (text) => blockedPattern.test(text);

export { escapeRegExp };
