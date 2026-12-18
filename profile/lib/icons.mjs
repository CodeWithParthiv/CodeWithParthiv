import * as simpleIcons from 'simple-icons';

const BY_SLUG = new Map(Object.values(simpleIcons).filter((i) => i && i.slug).map((i) => [i.slug, i]));

// Simple line icons (24x24, stroked) for logos simple-icons does not have.
const LINE = {
  java: 'M5 10h11v4.5a5.5 5.5 0 0 1-5.5 5.5h0A5.5 5.5 0 0 1 5 14.5z M16 11h1.5a2.5 2.5 0 0 1 0 5H16 M8.5 3.5c-1 1.2 1 2 0 3.5 M12.5 3.5c-1 1.2 1 2 0 3.5',
  matplotlib: 'M3 3v18h18 M6.5 16l4-5.5 3.5 3 5.5-7.5 M18 6h1.5v1.5',
  powerbi: 'M5 21v-7 M10 21V9 M15 21V4 M20 21v-4 M3 21h19',
  tableau: 'M12 3v7 M8.5 6.5h7 M12 14v7 M8.5 17.5h7 M5.5 9.5v5 M3 12h5 M18.5 9.5v5 M16 12h5',
  linkedin: 'M4 4h16v16H4z M8.5 10.5V16 M8.5 7.6v.1 M12 16v-5.5 M12 13a2.6 2.6 0 0 1 5.2 0V16',
  email: 'M3 6h18v12H3z M3.5 6.5l8.5 6.5 8.5-6.5',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  activity: 'M3 12h4l2.5-6 5 12 2.5-6H21',
  repo: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3 M9 7h6',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3.5v4 M16 3.5v4',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z',
  commit: 'M3 12h5.5 M15.5 12H21 M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.3a3.5 3.5 0 0 1 0 6.4 M18 14a6.5 6.5 0 0 1 3.5 6',
  trend: 'M3 17l6-6 4 4 8-8 M15 7h6v6',
  flame: 'M12 21a6 6 0 0 0 6-6c0-4-3-5.5-4-9-2 1.5-3 3.5-3 5.5-1-.5-2-1.5-2.3-3C6.9 10 6 12.3 6 15a6 6 0 0 0 6 6z',
  pin: 'M12 21s-6-5.6-6-10.5a6 6 0 0 1 12 0C18 15.4 12 21 12 21z M12 8.2v4.6 M9.7 10.5h4.6',
};

export function hasIcon(key) {
  return BY_SLUG.has(key) || key in LINE;
}

/** SVG markup for an icon, drawn at (x, y) with the given size and colour. */
export function icon(key, x, y, size, color, fallbackText = '?') {
  const s = (size / 24).toFixed(4);
  const si = BY_SLUG.get(key);
  if (si) return `<g transform="translate(${x} ${y}) scale(${s})"><path d="${si.path}" fill="${color}"/></g>`;
  if (LINE[key]) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="${LINE[key]}" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  }
  // Last resort: a square outline with up to two letters (letters are added by the caller as text).
  return `<g transform="translate(${x} ${y}) scale(${s})"><rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="${color}" stroke-width="1.9"/></g>`;
}

/** Brand colours for the line-drawn logos above. */
export const LINE_BRAND = { java: '#E76F00', matplotlib: '#11557C', powerbi: '#F2C811', tableau: '#E97627' };

/** Brand colour for a logo key, or null. */
export function brandColor(key) {
  const si = BY_SLUG.get(key);
  return si ? '#' + si.hex : LINE_BRAND[key] ?? null;
}

export const STAR_PATH = 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z';
