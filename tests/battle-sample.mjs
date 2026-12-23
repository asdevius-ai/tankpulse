// A small made-up battle in the mod's normalized format with every part the page draws, and
// ways to put a wrong value into any place of it. Shared by the unit and the browser tests.

export const MARK = '"><img src=x onerror="window.__ran=1"><b class="__injected">';

export const VALUES = [MARK, `'${MARK}`, [MARK], { [MARK]: MARK }, null, true, -1, 1e300, 0.5, '', '12', 'constructor', '__proto__', '\ud800', [], {}, [[MARK]], 'a'.repeat(5000)];

const tank = (id, name, cls) => ({ tank_id: id, name: 'x:' + name, short_name: name, user_name: name + ' long', tier: 10, class: cls, nation: 'ussr' });
const row = (vid, acc, name, team, t, extra = {}) => ({
  vehicle_id: vid, account_id: acc, name, clan: null, team, platoon_id: null, tank: t, damage: 1500, frags: 1, assist_radio: 100, assist_track: 50,
  assist_stun: 0, blocked: 300, spotted: 2, xp: 700, survived: true, life_time: 420, killer_vehicle_id: null, achievements: [], ...extra,
});

export function sample() {
  const mine = tank(1, 'Mine', 'heavyTank');
  const foe = tank(17, 'Foe', 'AT-SPG');
  return {
    schema: 1,
    key: { arena_unique_id: '424242', account_id: 1 },
    battle: {
      start_time: 1_700_000_000, duration: 420, map: { id: 5, name: '05_prohorovka', display: 'Прохорівка', gameplay: 'ctf' }, bonus_type: 1, bonus_type_name: 'REGULAR',
      gui_type: 1, gui_type_name: 'RANDOM', winner_team: 1, finish_reason: 1, finish_reason_name: 'EXTERMINATION', team: 1, result: 'win',
    },
    tank: mine,
    me: {
      damage_dealt: 2500, percent_of_team_damage: 12.5, assist_radio: 100, assist_track: 50, assist_stun: 10, blocked: 300, no_damage_hits_received: 2, frags: 1,
      damaged_vehicles: 3, hits: 8, shots: 10, penetrations: 7, crits: 3, crit_targets: 1, spotted: 2, damage_received: 900, damage_received_from_invisibles: 100,
      life_time: 420, mileage_m: 1800, dropped_capture_points: 0, survived: true,
    },
    economy: { xp_subtotal: 900, screen: { credits_earned: 30000, cost_repair: -9000, cost_ammo: -20000, cost_equipment: -2200, credits_total: -1200, xp: 1350, free_xp: 60, crystal: 5, premium: true } },
    players: [
      row(11, 1, 'Me', 1, mine, { clan: 'CLAN', platoon_id: 7 }),
      row(12, 2, 'Mate', 1, tank(33, 'Mate', 'mediumTank'), { platoon_id: 7 }),
      row(13, 3, 'Foe', 2, foe, { survived: false, life_time: 60, killer_vehicle_id: 11 }),
    ],
    targets: [
      {
        vehicle_id: 13, account_id: 3, name: 'Foe', clan: 'FOES', team: 2, tank: foe,
        stats: { damageDealt: 1500, directHits: 5, piercings: 4, spotted: 1, damageReceived: 400, damageBlockedByArmor: 300 },
        crits: { count: 3, critical_devices: ['track'], destroyed_devices: ['ammoBay', 9], destroyed_tankmen: ['driver'] },
      },
    ],
    timeline: {
      meta: {
        player_vehicle_id: 11,
        map: { name: '05_prohorovka', bbox: [-500, -500, 500, 500], bases: [[[-400, 0]], [[400, 0]]], spawns: [[], []], control_points: [[0, 0]] },
      },
      events: [
        { e: 'feedback', type: 'PLAYER_SPOTTED_ENEMY', rt: 5, t: 105, target: 13 },
        { e: 'feedback', type: 'PLAYER_DAMAGED_HP_ENEMY', rt: 10, t: 110, target: 13, damage: 400 },
        { e: 'feedback', type: 'PLAYER_DAMAGED_DEVICE_ENEMY', rt: 10, t: 110, target: 13 },
        { e: 'feedback', type: 'ENEMY_DAMAGED_HP_PLAYER', rt: 12, t: 112, target: 13, damage: 390 },
        { e: 'feedback', type: 'PLAYER_USED_ARMOR', rt: 14, t: 114, target: 13, damage: 300 },
        { e: 'shot', rt: 9.5, t: 109.5, vehicle: 11 },
        { e: 'health', rt: 10, t: 110, vehicle: 13, attacker: 11, damage: 400 },
        { e: 'health', rt: 418, t: 518, vehicle: 12, attacker: 13, damage: 250 },
        { e: 'kill', rt: 60, t: 160, victim: 13, killer: 11, reason: 0 },
      ],
      tracks: {
        11: [[0, -300, 0], [10, -280, 10], [20, -260, 20], [415, -250, 25]],
        12: [[0, -300, 50], [10, -290, 60], [414, -290, 60]],
        13: [[5, 100, 100], [20], [40, 120, 90]],
      },
    },
  };
}

/** Every place of a value, as lists of keys. */
export function paths(v, at = []) {
  if (v === null || typeof v !== 'object') return [at];
  return [...(at.length ? [at] : []), ...Object.entries(v).flatMap(([k, x]) => paths(x, [...at, k]))];
}

export function withValue(v, path, value) {
  let o = v;
  for (const k of path.slice(0, -1)) o = o[k];
  o[path.at(-1)] = value;
  return v;
}
