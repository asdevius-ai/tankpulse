// A battle's details as the pages may use them. Whatever a stored battle holds, the copy made
// here has known fields of known types: numbers in a sane range or null, ids as positive
// integers or null, strings of limited length, lists of limited size. The mod and the client
// change over time, so an unexpected value becomes "no value" instead of an error. Only a
// battle without its main parts is refused.

const MAX_INFLATED = 16_000_000; // characters of JSON; a real battle is about 200 000
const SLICE = 1024; // compressed bytes per step, so the size is checked often enough
const MAX_ROWS = 100; // vehicles: targets, tracks (the biggest battles have 60)
const MAX_PLAYERS = 600; // a row per vehicle a player used: more than one each in modes with respawns
const MAX_EVENTS = 20_000; // the most the mod records
const MAX_POINTS = 3_000; // per vehicle: one a second for 50 minutes
const CLASSES = ['lightTank', 'mediumTank', 'heavyTank', 'AT-SPG', 'SPG'];
const RESULTS = ['win', 'loss', 'draw'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (v) => (isObj(v) ? v : {});
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const num = (v, min = -1e9, max = 1e9) => (typeof v === 'number' && v >= min && v <= max ? v : null);
const id = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const str = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
const nums = (o, keys) => Object.fromEntries(keys.map((k) => [k, num(obj(o)[k])]));

const ME = [
  'damage_dealt', 'percent_of_team_damage', 'assist_radio', 'assist_track', 'assist_stun', 'blocked', 'no_damage_hits_received', 'frags',
  'damaged_vehicles', 'hits', 'shots', 'penetrations', 'crits', 'crit_targets', 'spotted', 'damage_received', 'damage_received_from_invisibles',
  'life_time', 'mileage_m', 'dropped_capture_points',
];
const SCREEN = ['credits_earned', 'cost_repair', 'cost_ammo', 'cost_equipment', 'credits_total', 'xp', 'free_xp', 'crystal'];
const PLAYER = ['damage', 'frags', 'assist_radio', 'assist_track', 'assist_stun', 'blocked', 'spotted', 'xp', 'life_time'];
const STATS = ['damageDealt', 'directHits', 'piercings', 'spotted', 'damageReceived', 'damageBlockedByArmor'];

const tank = (v) => {
  const t = obj(v);
  return {
    tank_id: id(t.tank_id),
    short_name: str(t.short_name),
    user_name: str(t.user_name),
    tier: Number.isInteger(t.tier) ? num(t.tier, 1, 20) : null,
    class: CLASSES.includes(t.class) ? t.class : null,
  };
};

const who = (p) => ({
  account_id: id(p.account_id),
  name: str(p.name) || '?',
  clan: str(p.clan),
  team: num(p.team),
  tank: tank(p.tank),
});

// A row without a usable vehicle id gets a negative one: still unique, and nothing refers to it.
const player = (p, i) => ({
  ...who(p),
  vehicle_id: id(p.vehicle_id) ?? -1 - i,
  platoon_id: id(p.platoon_id),
  killer_vehicle_id: id(p.killer_vehicle_id),
  survived: p.survived === true,
  ...nums(p, PLAYER),
});

// Devices are names, or bit numbers when the client had no name for them.
const devices = (v) => arr(v, 16).filter((d) => typeof d === 'string' || Number.isInteger(d)).map((d) => String(d).slice(0, 40));
const target = (t) => ({
  ...who(t),
  vehicle_id: id(t.vehicle_id),
  stats: nums(t.stats, STATS),
  crits: isObj(t.crits)
    ? {
        count: num(t.crits.count),
        critical_devices: devices(t.crits.critical_devices),
        destroyed_devices: devices(t.crits.destroyed_devices),
        destroyed_tankmen: devices(t.crits.destroyed_tankmen),
      }
    : null,
});

const event = (e) => ({
  e: str(e.e),
  type: str(e.type),
  rt: num(e.rt, -1e5, 1e5),
  damage: num(e.damage),
  target: id(e.target),
  victim: id(e.victim),
  killer: id(e.killer),
  vehicle: id(e.vehicle),
  attacker: id(e.attacker),
});

const coord = (v) => num(v, -1e5, 1e5);
const points = (v) => arr(v, 20).filter((p) => Array.isArray(p) && coord(p[0]) !== null && coord(p[1]) !== null).map((p) => [p[0], p[1]]);

function bounds(v) {
  const b = arr(v, 4).map(coord);
  return b.length === 4 && !b.includes(null) && b[2] > b[0] && b[3] > b[1] ? b : null;
}

/** [t, x, z], or [t] alone when the vehicle left the minimap. */
function track(v) {
  const out = [];
  for (const p of arr(v, MAX_POINTS)) {
    if (!Array.isArray(p) || num(p[0], -1e5, 1e5) === null) continue;
    if (p.length < 3) out.push([p[0]]);
    else if (coord(p[1]) !== null && coord(p[2]) !== null) out.push([p[0], p[1], p[2]]);
  }
  return out;
}

function timeline(v) {
  if (!isObj(v)) return null;
  const meta = obj(v.meta);
  const map = obj(meta.map);
  const name = str(map.name);
  return {
    meta: {
      player_vehicle_id: id(meta.player_vehicle_id),
      map: { name: fileName(name), bbox: bounds(map.bbox), bases: arr(map.bases, 10).map(points), control_points: points(map.control_points) },
    },
    // Without a time of its own an event has no place in the replay.
    events: arr(v.events, MAX_EVENTS).filter(isObj).map(event).filter((e) => e.rt !== null && (e.e !== 'kill' || e.victim !== null)),
    tracks: Object.fromEntries(
      Object.entries(obj(v.tracks))
        .filter(([vid]) => /^[1-9]\d{0,14}$/.test(vid))
        .slice(0, MAX_ROWS)
        .map(([vid, list]) => [vid, track(list)]),
    ),
  };
}

/** The map's name is also the name of its picture. */
const fileName = (s) => (/^[\w-]+$/.test(s) ? s : '');

/** The mod's normalized battle → the copy the pages use. Throws when there is no battle in it. */
export function cleanBattle(n) {
  if (!isObj(n) || !isObj(n.battle) || !isObj(n.me)) throw new Error('not a battle');
  const b = n.battle;
  const eco = isObj(n.economy) ? n.economy : null;
  return {
    battle: {
      team: num(b.team),
      result: RESULTS.includes(b.result) ? b.result : null,
      gui_type_name: str(b.gui_type_name),
      bonus_type_name: str(b.bonus_type_name),
      finish_reason_name: str(b.finish_reason_name),
      map: { name: fileName(str(obj(b.map).name)), display: str(obj(b.map).display) },
      start_time: num(b.start_time, 0, 4e9),
      duration: num(b.duration, 0, 1e5),
    },
    me: { ...nums(n.me, ME), survived: n.me.survived === true },
    tank: tank(n.tank),
    economy: eco && {
      xp_subtotal: num(eco.xp_subtotal),
      screen: isObj(eco.screen) ? { ...nums(eco.screen, SCREEN), premium: eco.screen.premium === true } : null,
    },
    players: arr(n.players, MAX_PLAYERS).filter(isObj).map(player),
    targets: arr(n.targets, MAX_ROWS).filter(isObj).map(target),
    timeline: timeline(n.timeline),
  };
}

async function inflate(bytes, max) {
  const { readable, writable } = new DecompressionStream('deflate');
  const reader = readable.getReader();
  const writer = writable.getWriter();
  let stop = false;
  const feed = async () => {
    for (let i = 0; i < bytes.length && !stop; i += SLICE) await writer.write(bytes.subarray(i, i + SLICE));
    if (!stop) await writer.close();
  };
  feed().catch(() => {}); // the reader gets the same error
  const dec = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + dec.decode();
    text += dec.decode(value, { stream: true });
    if (text.length > max) {
      stop = true; // cancelling alone does not stop the writes
      reader.cancel().catch(() => {});
      throw new Error('too large');
    }
  }
}

/** The stored zlib bytes of a battle ({normalized, raw}) → the clean copy. Throws when they are damaged. */
export async function readBattle(bytes, max = MAX_INFLATED) {
  return cleanBattle(obj(JSON.parse(await inflate(bytes, max))).normalized);
}
