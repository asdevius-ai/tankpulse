export function socialLimits() {
  return { friends: 200, outgoing: 30, incoming: 100, blocks: 200, cooldown: 7 * 86400 };
}

// The stored form of a profile name, or null when the text is empty or breaks the rules.
// No markup characters, no control or format characters (zero-width, bidi), NFC.
export function profileName(value) {
  const text = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  return text && Array.from(text).length <= 32 && !/[\p{C}<>\u2028\u2029]/u.test(text) ? text : null;
}

export function searchKey(name) {
  const key = name?.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
  return key && Array.from(key).length >= 2 ? key : null;
}

export function initialsOf(name) {
  const words = String(name || '').trim().split(/[\s_.-]+/u).filter(Boolean);
  if (!words.length) return '?';
  const first = (word) => Array.from(word)[0].toUpperCase();
  return words.length > 1 ? first(words[0]) + first(words[1]) : Array.from(words[0]).slice(0, 2).join('').toUpperCase();
}
