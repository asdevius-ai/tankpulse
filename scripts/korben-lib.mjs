// Matching KorbenDallas video titles to tanks and reading the chapter timecodes of a video.
// Titles look like "SLOGAN - Tank name" or "SLOGAN - Tank name - ТЯЖЕЛЫЙ ТАНК 11 УРОВНЯ";
// tank names are Latin for most nations and Russian for Soviet ones, sometimes mixing look-alike letters ("KБ-52").

// Cyrillic letters that look like Latin ones collapse to the same character, so "Т110Е4" equals "T110E4".
const LOOKALIKE = { а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', і: 'i' };

export function normName(s, keepHyphen = false) {
  return String(s || '')
    .toLowerCase()
    .replace(/объект\s*|об\.\s*/g, 'об ') // "Объект 279 (р)" = "Об. 279 (р)" = "ОБЪЕКТ 279 Р"
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // diacritics: Bélier → belier, Tesák → tesak
    .replace(/[авеёкмнорстухі]/g, (c) => LOOKALIKE[c])
    .replace(keepHyphen ? /[^a-z0-9Ѐ-ӿ-]/g : /[^a-z0-9Ѐ-ӿ]/g, '');
}

/** names: [[tank_id, name], …] → Map(normalized name → Set(tank_id)).
 *  idx.hyphen keeps the names with hyphens, to tell "T-34" from "T34" when both normalize alike. */
export function buildIndex(names) {
  const idx = new Map();
  idx.hyphen = new Map();
  for (const [id, name] of names) {
    const k = normName(name);
    if (k.length < 2) continue;
    if (!idx.has(k)) idx.set(k, new Set());
    idx.get(k).add(Number(id));
    idx.hyphen.set(normName(name, true) + '#' + Number(id), Number(id));
  }
  return idx;
}

// Several tanks under one name ("T-34" and "T34"): keep the ones spelled with the same hyphens as the title.
function pick(idx, k, part) {
  const ids = [...idx.get(k)];
  if (ids.length < 2 || !idx.hyphen) return ids;
  const h = normName(part, true);
  const same = ids.filter((id) => idx.hyphen.has(h + '#' + id));
  return same.length ? same : ids;
}

const LEVEL = /уровн|уровен|level/i;

/** Returns the tank ids a video title is about ([] if none). */
export function matchTitle(title, idx) {
  const parts = String(title)
    .split(/\s+[-–—|]\s+/)
    .map((p) => p.trim())
    .filter((p) => p && !LEVEL.test(p));
  // The tank name is usually after the slogan; among exact hits take the longest name
  // ("Т26Е5 - T26E5 Patriot" → T26E5 Patriot). The first part is a last resort ("ИС-7 - САМАЯ … РАКЕТА").
  for (const group of [parts.slice(1), parts.slice(0, 1)]) {
    let best = null, bestPart = null;
    for (const p of group) {
      const k = normName(p);
      if (idx.has(k) && (!best || k.length > best.length)) { best = k; bestPart = p; }
    }
    if (best) return pick(idx, best, bestPart);
  }
  // Fallback: a known name that covers most of a part ("Kranvagn с дубиной" is not, "FOCH B" → "AMX 50 Foch B" is).
  // Leftover digits mean a different model ("Jagdtiger 8,8" is not "Jagdtiger"), so those are rejected.
  let best = null;
  for (const p of parts.slice(1)) {
    const n = normName(p);
    for (const [k, ids] of idx) {
      if (k.length < 4 || !n.includes(k) || k.length / n.length < 0.6 || /\d/.test(n.replace(k, ''))) continue;
      if (!best || k.length > best[0].length) best = [k, ids];
    }
  }
  return best ? [...best[1]] : [];
}

const CHAPTERS = [
  ['eq', /оборудован|обладнан/i],
  ['fm', /полев\S* модерн|польов\S* модерн/i],
  ['cr', /перк|навык|экипаж/i],
  ['ar', /брон/i],
  ['pc', /плюс|минус/i],
];

/** Chapter timecodes from a description: { eq, fm, cr, ar, pc } in seconds (only those found). */
export function parseChapters(desc) {
  const out = {};
  for (const line of String(desc || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s*[-–—:]?\s*(.+)$/);
    if (!m) continue;
    const sec = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    for (const [key, re] of CHAPTERS) if (!(key in out) && re.test(m[4])) out[key] = sec;
  }
  return out;
}
