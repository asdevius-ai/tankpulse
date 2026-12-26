// The avatar of a profile: initials or one of the built-in emblems. Shared by Player Center and the header.
import { esc } from './ui.js?v=my4brhta';

// Sixteen built-in avatars (kind "builtin", id 1..16): flat emblems on a hue-derived gradient. No uploads in Phase 05.
export const EMBLEMS = [
  '<path d="M4 18h16l-2 3H6z"/><path d="M7 18v-5h8l2 5"/><path d="M11 13v-3h3M14 11.5h6"/>', '<path d="M12 3l8 4v6c0 4-3 7-8 8-5-1-8-4-8-8V7z"/>',
  '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', '<path d="M12 3l2.5 6H21l-5 4 2 7-6-4-6 4 2-7-5-4h6.5z"/>',
  '<path d="M3 17l5-9 4 6 3-4 6 7z"/>', '<path d="M5 20V8l7-5 7 5v12"/><path d="M9 20v-6h6v6"/>', '<path d="M4 12h16M12 4v16"/><circle cx="12" cy="12" r="7"/>',
  '<path d="M6 4v16M6 5h12l-3 4 3 4H6"/>', '<path d="M12 3c4 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2-6 6-10z"/>', '<path d="M3 12l9-8 9 8-9 8z"/>',
  '<path d="M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4"/>', '<circle cx="9" cy="9" r="4"/><circle cx="16" cy="16" r="4"/>',
  '<path d="M4 20L12 4l8 16-8-4z"/>', '<path d="M12 3v18M3 12h18M6 6l12 12M18 6L6 18"/>', '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 12h6"/>',
  '<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/>',
];
const HUES = [32, 210, 150, 8, 265, 190, 340, 85, 20, 230, 120, 300, 50, 170, 0, 250];

export function avatar(profile, size = '') {
  const { kind, id } = profile.avatar;
  if (kind === 'builtin' && EMBLEMS[id - 1]) {
    return `<span class="ava ${size}" style="--h:${HUES[id - 1]}" data-avatar="${Number(id)}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${EMBLEMS[id - 1]}</svg></span>`;
  }
  let hue = 0;
  for (const ch of profile.name || '?') hue = (hue * 31 + ch.codePointAt(0)) % 360;
  return `<span class="ava ${size}" style="--h:${hue}" data-avatar="0" aria-hidden="true">${esc(profile.initials || '?')}</span>`;
}
