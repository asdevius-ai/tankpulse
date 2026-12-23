// Checks the compressed details of a mod battle before they are stored: zlib JSON
// {normalized, raw} that belongs to the same battle as the key and the summary.
//
// The mod treats a refusal as final, so only what the mod cannot produce is refused. Names,
// classes, event types and new fields may change with the game and are not judged here; the
// site makes its own typed copy of everything it shows (docs/js/battledata.js).

// The cost grows with the size, and a post stopped by the CPU limit would be sent again and
// again and hold up the battles after it. So details larger than this (a real battle is up to
// 50 KB) are stored unchecked, which is safe: the site does not trust stored details anyway.
export const CHECKED_UP_TO = 100_000;
// Real details inflate 4-7 times. Something small that inflates to megabytes is not a battle.
const maxInflated = (zlibSize) => 100_000 + 15 * zlibSize;
const SLICE = 4096; // zlib expands up to about 1000 times: at most 4 MB per step
const RESULTS = ['win', 'loss', 'draw', null]; // null: the client gave no winner

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const optObj = (v) => v == null || isObj(v);
const optList = (v) => v == null || (Array.isArray(v) && v.every(isObj));

/**
 * zlib bytes → text, or null when they are damaged or larger than max. In steps: Workers inflate
 * everything written at once whether it is read or not, so each slice is read out and counted
 * before the next one goes in.
 */
async function inflate(bytes, max) {
  const { readable, writable } = new DecompressionStream('deflate');
  const reader = readable.getReader();
  const writer = writable.getWriter();
  const read = () => {
    const p = reader.read();
    p.catch(() => {}); // damaged data may fail the write first, and nobody waits for the read then
    return p;
  };
  const dec = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    let next = read();
    // Takes chunks until the stream ends (true), the size is exceeded (null) or `pause` comes first (false).
    const drain = async (pause) => {
      for (;;) {
        const r = await (pause ? Promise.race([next, pause]) : next);
        if (!r) return false;
        if (r.done) return true;
        size += r.value.length;
        if (size > max) return null;
        text += dec.decode(r.value, { stream: true });
        next = read();
      }
    };
    for (let i = 0; i < bytes.length; i += SLICE) {
      const written = writer.write(bytes.subarray(i, i + SLICE)).then(() => new Promise((resolve) => setTimeout(resolve, 0)));
      if ((await drain(written)) === null) {
        reader.cancel().catch(() => {});
        return null;
      }
    }
    const closed = writer.close();
    closed.catch(() => {}); // awaited below, after the rest is read
    if ((await drain()) === null) return null;
    await closed;
    return text + dec.decode();
  } catch {
    return null;
  }
}

// The same as _int() in the mod's sender.py.
function int(v) {
  if (typeof v === 'number') return Math.trunc(v);
  if (typeof v === 'string') return /^\s*[-+]?\d+\s*$/.test(v) ? Number(v) : 0;
  return v === true ? 1 : 0;
}

/** The summary the mod makes from this battle: summary_of() in sender.py. Change them together. */
function summaryOf(n) {
  const me = n.me;
  return {
    tank_id: int(n.tank?.tank_id),
    ts: int(n.battle.start_time) + int(n.battle.duration),
    bonus_type: int(n.battle.bonus_type),
    wins: n.battle.result === 'win' ? 1 : 0,
    losses: n.battle.result === 'loss' ? 1 : 0,
    damage: int(me.damage_dealt),
    spotted: int(me.spotted),
    frags: int(me.frags),
    def: int(me.dropped_capture_points),
    survived: me.survived ? 1 : 0,
    xp: int(n.economy?.xp_subtotal),
  };
}

/** What is wrong with the details of battle b ({arena, accountId, summary, detail}), or null. */
export async function detailError(b) {
  if (b.detail.length > CHECKED_UP_TO) return null;
  const text = await inflate(b.detail, maxInflated(b.detail.length));
  if (text === null) return 'detail must be zlib data of a reasonable size';
  let n;
  try {
    n = JSON.parse(text)?.normalized;
  } catch {
    return 'detail must be JSON';
  }
  if (!isObj(n) || !isObj(n.battle) || !isObj(n.me) || !isObj(n.key)) return 'detail has no battle';
  if (!optObj(n.tank) || !optObj(n.economy) || !optObj(n.timeline)) return 'detail has an unexpected shape';
  if (!optList(n.players) || !optList(n.targets) || !optList(n.timeline?.events) || !optObj(n.timeline?.tracks)) return 'detail has an unexpected shape';
  if (!RESULTS.includes(n.battle.result ?? null)) return 'detail has an unknown result';
  if (n.key.arena_unique_id !== b.arena || int(n.key.account_id) !== b.accountId) return 'detail is of another battle';
  const own = summaryOf(n);
  for (const k of Object.keys(own)) if (own[k] !== b.summary[k]) return `detail does not agree with summary.${k}`;
  return null;
}
