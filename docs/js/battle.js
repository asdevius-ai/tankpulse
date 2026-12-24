// Full results of one battle the BattleSync client mod sent (#/battle/<account_id>/<arena_unique_id>).
// The Worker returns the mod's zlib bytes as they are; battledata.js inflates them and makes the typed copy used here.
import { CONFIG } from './config.js?v=my1fuz40';
import { summarize } from './wn8.js?v=my1fuz40';
import { readBattle } from './battledata.js?v=my1fuz40';
import { battleMap } from './battlemap.js?v=my1fuz40';
import { avatar, countUp, esc, fmt0, fmt1, fmtPct, fmtTimeFull, icon, num, sortableTable, tankHtml, tierRoman, wn8Html } from './ui.js?v=my1fuz40';

const NET_ERR = 'Не вдалося завантажити дані. Перевірте з’єднання і спробуйте ще раз.';
const BAD_DATA = 'Детальні результати цього бою пошкоджені, показати їх не можна.';
const cache = new Map();

function loadBattle(acc, arena) {
  const k = `${acc}_${arena}`;
  if (!cache.has(k)) {
    const p = (async () => {
      const u = new URL(CONFIG.API_BASE + '/api/battle');
      u.searchParams.set('account_id', acc);
      u.searchParams.set('arena', arena);
      let res;
      try {
        res = await fetch(u);
      } catch {
        throw new Error(NET_ERR);
      }
      if (res.status === 404) throw new Error('Для цього бою немає детальних результатів: його записано без BattleSync.');
      if (!res.ok) throw new Error(NET_ERR);
      const bytes = await res.arrayBuffer().catch(() => {
        throw new Error(NET_ERR);
      });
      return readBattle(new Uint8Array(bytes)).catch(() => {
        throw new Error(BAD_DATA);
      });
    })();
    p.catch(() => cache.delete(k));
    cache.set(k, p);
  }
  return cache.get(k);
}

const MODES = { __proto__: null, RANDOM: 'Випадковий бій', RANKED: 'Ранговий бій', TRAINING: 'Тренувальний бій', COMP7: 'Натиск', MAPBOX: 'Мапбокс', EPIC_RANDOM: 'Генеральний бій' };
const FINISH = { __proto__: null, EXTERMINATION: 'усіх знищено', BASE: 'базу захоплено', TIMEOUT: 'час вийшов', FAILURE: 'технічна помилка', TECHNICAL: 'технічна причина' };
const DEVICES = {
  __proto__: null,
  engine: 'двигун', ammoBay: 'боєукладка', fuelTank: 'паливний бак', radio: 'радіостанція', track: 'гусениця', gun: 'гармата',
  turretRotator: 'механізм повороту башти', surveyingDevice: 'прилади спостереження', wheel: 'колесо', leftTrack: 'гусениця', rightTrack: 'гусениця',
  commander: 'командир', driver: 'механік-водій', radioman: 'радист', gunner: 'навідник', loader: 'заряджаючий',
};
const RES = { __proto__: null, win: ['win', 'Перемога'], loss: ['loss', 'Поразка'], draw: ['draw', 'Нічия'] };

// More than any real battle has; a page must not send a request for each made-up player.
const MAX_MATES = 14;
const MAX_RATED = 100;

const mmss = (s) => (s == null || !Number.isFinite(s) ? '—' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
const battlesCount = (n) => `${fmt0(n)} ${n % 10 === 1 && n % 100 !== 11 ? 'бій' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'бої' : 'боїв'}`;
const signed = (v) => (v > 0 ? `+${fmt0(v)}` : fmt0(v));
const dev = (n) => DEVICES[n] || n;

function critText(c) {
  if (!c) return '';
  const parts = [
    ...(c.destroyed_devices || []).map((d) => `${dev(d)} (знищено)`),
    ...(c.critical_devices || []).map((d) => `${dev(d)} (пошкоджено)`),
    ...(c.destroyed_tankmen || []).map((d) => `${dev(d)} (контужено)`),
  ];
  return parts.join(', ');
}

// ------------------------------------------------- WN8 of the players -----
// Left of every name in both teams: tracked players get WN8 over their last 1000
// recorded battles (one /api/aggregate call for all of them), everyone else WN8 over
// the whole account (tanks/stats takes one account per call, so a few at a time).
// Only the number is cached, per account, for the browser session.
const WN8_LAST = 1000;
const WN8_TTL = 6 * 3600e3;
const WN8_PARALLEL = 3;
let trackedWn8 = null; // { at, promise }

function sessionGet(k, ttl) {
  try {
    const s = JSON.parse(sessionStorage.getItem(k));
    if (s && Date.now() - s.t < ttl) return s;
  } catch {}
  return null;
}
function sessionSet(k, v) {
  try {
    sessionStorage.setItem(k, JSON.stringify({ t: Date.now(), ...v }));
  } catch {}
}

/** Calls onValue(account_id, { wn8, title }) for each player as their WN8 arrives. */
async function loadTeamWn8(ctx, players, onValue) {
  const { state } = ctx;
  const tracked = new Set(state.players.map((p) => String(p.account_id)));
  const ids = [...new Set(players.map((p) => p.account_id).filter(Boolean).map(String))].slice(0, MAX_RATED);
  const mine = ids.filter((id) => tracked.has(id));
  const others = ids.filter((id) => !tracked.has(id));
  const failed = (id) => onValue(id, { wn8: null, title: 'Не вдалося завантажити WN8' });

  const recorded = (async () => {
    if (!mine.length) return;
    if (!trackedWn8 || Date.now() - trackedWn8.at > 5 * 60e3) {
      trackedWn8 = { at: Date.now(), promise: ctx.api('/api/aggregate', { n: WN8_LAST }) };
      trackedWn8.promise.catch(() => (trackedWn8 = null));
    }
    let data;
    try {
      data = await trackedWn8.promise;
    } catch {
      mine.forEach(failed);
      return;
    }
    for (const id of mine) {
      const p = (data?.players || []).find((x) => String(x.account_id) === id);
      const s = p ? summarize(p.tanks, state.ev) : null;
      const b = Math.round(p?.battles || 0);
      onValue(id, { wn8: s?.wn8 ?? null, title: s?.wn8 != null ? `WN8 за останні записані бої (${battlesCount(b)}, не більше ${fmt0(WN8_LAST)})` : 'Немає записаних боїв' });
    }
  })();

  const queue = others.slice();
  const one = async (id) => {
    const key = `pwn8-${id}`;
    const hit = sessionGet(key, WN8_TTL);
    if (hit) return onValue(id, { wn8: hit.wn8, title: hit.title });
    let d;
    for (let attempt = 0; ; attempt++) {
      try {
        d = await ctx.wg('/tanks/stats/', { account_id: id, extra: 'random', fields: ctx.tankFields });
        break;
      } catch {
        if (attempt >= 1) return failed(id);
        await new Promise((r) => setTimeout(r, 1200)); // WG limits requests per second
      }
    }
    const rows = (d?.[id] || []).map(ctx.wgTankRow).filter((r) => r.battles > 0);
    const s = summarize(rows, state.ev);
    const v = { wn8: s.wn8, title: s.wn8 != null ? `WN8 за весь акаунт (${battlesCount(s.battles)})` : 'Статистика гравця прихована або порожня' };
    sessionSet(key, v);
    onValue(id, v);
  };
  const worker = async () => {
    while (queue.length) await one(queue.shift());
  };
  await Promise.all([recorded, ...Array.from({ length: Math.min(WN8_PARALLEL, queue.length) }, worker)]);
}

// ------------------------------------------------------------ timeline -----

/**
 * The timeline of one player's own record: what he did, what happened to him, and who
 * destroyed whom (visible kills). `self` words it for me ("Мене знищив") or for a
 * platoon mate ("Його знищив").
 */
function buildTimeline(n, acc, state, self = true) {
  const players = n.players || [];
  const byVid = new Map(players.map((p) => [p.vehicle_id, p]));
  const row = players.find((p) => String(p.account_id) === String(acc));
  const pov = n.timeline?.meta?.player_vehicle_id ?? row?.vehicle_id;
  const team = row?.team ?? n.battle?.team;
  const ev = n.timeline?.events || [];
  const who = (vid) => {
    const p = byVid.get(vid);
    return p ? `<b>${esc(p.tank?.short_name || '?')}</b> <span class="muted">${esc(p.name)}</span>` : '<span class="muted">невідомий танк</span>';
  };
  const crit = new Set(ev.filter((e) => e.type === 'PLAYER_DAMAGED_DEVICE_ENEMY').map((e) => `${e.rt}|${e.target}`));
  const lines = [];
  for (const e of ev) {
    if (e.rt == null || e.rt < 0) continue;
    if (e.e === 'feedback') {
      const t = who(e.target);
      if (e.type === 'PLAYER_DAMAGED_HP_ENEMY') lines.push([e.rt, 'hit', `Урон <b>${fmt0(e.damage)}</b> по ${t}${crit.has(`${e.rt}|${e.target}`) ? ' + крит' : ''}`]);
      else if (e.type === 'PLAYER_KILLED_ENEMY') lines.push([e.rt, 'kill', `Знищив ${t}`]);
      else if (e.type === 'PLAYER_ASSIST_TO_KILL_ENEMY') lines.push([e.rt, 'assist', `Допомога у знищенні ${t}`]);
      else if (e.type === 'PLAYER_SPOTTED_ENEMY') lines.push([e.rt, 'spot', `Засвітив ${t}`]);
      else if (e.type === 'PLAYER_USED_ARMOR') lines.push([e.rt, 'block', `Заблокував <b>${fmt0(e.damage)}</b> від ${t}`]);
      else if (e.type === 'ENEMY_DAMAGED_HP_PLAYER') lines.push([e.rt, 'recv', `Отримав <b>${fmt0(e.damage)}</b> від ${t}`]);
      else if (e.type === 'ENEMY_DAMAGED_DEVICE_PLAYER') lines.push([e.rt, 'recv', `Крит від ${t}`]);
    } else if (e.e === 'kill') {
      if (e.victim === pov) lines.push([e.rt, 'dead', e.killer && e.killer !== pov ? `${self ? 'Мене' : 'Його'} знищив ${who(e.killer)}` : 'Танк знищено']);
      else if (e.killer !== pov) {
        const side = byVid.get(e.victim)?.team === team ? 'ally' : 'enemy';
        lines.push([e.rt, `other ${side}`, e.killer && byVid.has(e.killer) ? `${who(e.killer)} знищив ${who(e.victim)}` : `Знищено ${who(e.victim)}`]);
      }
    }
  }
  lines.sort((x, y) => x[0] - y[0]);
  const ICON = { hit: 'flame', kill: 'cross', assist: 'users', spot: 'eye', block: 'layers', recv: 'heart', dead: 'cross' };
  return lines.map(([rt, k, html]) => ({ rt, cls: k, html: `<span class="bd-t">${mmss(rt)}</span>${icon(ICON[k] || 'cross')}<span>${html}</span>` }));
}

export async function viewBattle(ctx, acc, arena, view) {
  const { app, state } = ctx;
  const owner = state.players.find((x) => String(x.account_id) === String(acc));
  const back = `<a class="crumb rise" href="#/player/${esc(acc)}">${icon('back')}${esc(owner?.nickname || 'Гравець')}</a>`;
  app.innerHTML = `${back}<div class="sk" style="height:120px;border-radius:18px"></div><div class="sk" style="height:300px;border-radius:18px;margin-top:14px"></div>`;
  let n;
  try {
    if (!/^\d{1,20}$/.test(arena) || !/^\d+$/.test(acc)) throw new Error('Неправильне посилання на бій.');
    n = await loadBattle(acc, arena);
  } catch (e) {
    if (view !== state.view) return;
    app.innerHTML = `${back}<div class="err">${icon('info')}<div>${esc(e.message)}</div></div>`;
    return;
  }
  if (view !== state.view) return;

  const b = n.battle;
  const me = n.me;
  const myTeam = b.team;
  const players = n.players || [];
  const myRow = players.find((p) => String(p.account_id) === String(acc));
  const [resCls, resLabel] = RES[b.result] || ['draw', '—'];

  const tankCell = (t) => (t && state.veh[t.tank_id] ? tankHtml(state.veh, t.tank_id) : `<span class="tank"><span class="tier-b">${tierRoman(t?.tier) || '?'}</span><span class="tn">${esc(t?.short_name || t?.user_name || '?')}</span></span>`);

  // WN8 of this one battle, like the history table does.
  const one = {
    tank_id: n.tank?.tank_id,
    battles: 1,
    wins: b.result === 'win' ? 1 : 0,
    losses: b.result === 'loss' ? 1 : 0,
    damage: me.damage_dealt,
    spotted: me.spotted,
    frags: me.frags,
    def: me.dropped_capture_points,
    survived: me.survived ? 1 : 0,
    xp: n.economy?.xp_subtotal ?? myRow?.xp ?? 0,
  };
  const wn8 = state.ev[one.tank_id] ? summarize([one], state.ev).wn8 : null;

  const sc = n.economy?.screen;
  const assist = (me.assist_radio || 0) + (me.assist_track || 0) + (me.assist_stun || 0);
  const card = (ic, k, v, d = '', i = 0) => `<div class="card rise" style="--i:${i}"><div class="k">${icon(ic)}${k}</div><div class="v">${v}</div>${d ? `<div class="d">${d}</div>` : ''}</div>`;
  const mode = MODES[b.gui_type_name] || b.bonus_type_name || '';

  app.innerHTML = `${back}
    <div class="page-head rise"><div>
      <div class="eyebrow">${icon('tank')}${esc(mode)} · BattleSync</div>
      <h1 class="bd-title">${tankCell(n.tank)} <span class="res ${resCls}">${esc(resLabel)}</span>${me.survived ? `<span class="surv" title="Вижив">${icon('heart')}</span>` : ''}</h1>
      <div class="sub bd-sub"><span>${icon('flag')}${esc(b.map?.display || b.map?.name || '—')}</span><span>${icon('calendar')}${fmtTimeFull(b.start_time)}</span><span>${icon('clock')}${mmss(b.duration)}${FINISH[b.finish_reason_name] ? ` · ${FINISH[b.finish_reason_name]}` : ''}</span></div>
    </div>${wn8 != null ? `<div class="bd-wn8"><span class="muted small">WN8 за бій</span>${wn8Html(wn8)}</div>` : ''}</div>
    <div class="cards">
      ${card('flame', 'Урон', num(me.damage_dealt), me.percent_of_team_damage != null ? `${fmt1(me.percent_of_team_damage)}% урону команди` : '', 1)}
      ${card('eye', 'Допомога', num(assist), `засвіт ${fmt0(me.assist_radio)} · гусениці ${fmt0(me.assist_track)}${me.assist_stun ? ` · оглушення ${fmt0(me.assist_stun)}` : ''}`, 2)}
      ${card('layers', 'Заблоковано', num(me.blocked), `влучань без урону: ${fmt0(me.no_damage_hits_received)}`, 3)}
      ${card('cross', 'Фраги', num(me.frags), `пошкоджено танків: ${fmt0(me.damaged_vehicles)}`, 4)}
      ${card('target', 'Влучання', `${num(me.hits)}<span class="muted bd-of"> / ${fmt0(me.shots)}</span>`, `пробиттів ${fmt0(me.penetrations)}${me.shots ? ` · точність ${fmtPct((100 * me.hits) / me.shots)}` : ''}`, 5)}
      ${card('spark', 'Крити', num(me.crits ?? 0), me.crit_targets ? `танків із критами: ${fmt0(me.crit_targets)}` : '', 6)}
      ${card('eye', 'Засвітив', num(me.spotted), '', 7)}
      ${card('heart', 'Отримано урону', num(me.damage_received), me.damage_received_from_invisibles ? `${fmt0(me.damage_received_from_invisibles)} від невидимих` : '', 8)}
      ${card('star', 'Досвід', num(sc?.xp ?? one.xp), sc ? `базовий ${fmt0(one.xp)} · вільний ${fmt0(sc.free_xp)}` : '', 9)}
      ${card('clock', 'У бою', mmss(me.life_time), me.mileage_m != null ? `проїхав ${fmt1(me.mileage_m / 1000)} км` : '', 10)}
    </div>
    ${sc ? economyHtml(sc) : ''}
    <div class="section rise" style="--i:6"><div class="section-head"><h2>Противники, з якими я взаємодіяв</h2></div><div id="bd-targets"></div></div>
    <div class="section rise" style="--i:7"><div class="section-head"><h2>Моя команда <span class="res ${resCls}">${esc(resLabel)}</span></h2></div><div id="bd-t1"></div></div>
    <div class="section rise" style="--i:8"><div class="section-head"><h2>Противники</h2></div><div id="bd-t2"></div></div>
    <div class="section rise" style="--i:9"><div class="section-head"><h2>Карта бою</h2><span class="small muted">що було на моїй мінікарті, і хронологія поруч</span></div><div id="bd-map"></div></div>`;
  countUp(app);
  const ev = n.timeline?.events || [];
  // Every player's name opens their overall stats (any EU player).
  const playerLink = (id, name) => (id ? `<a class="bd-plink" href="#/overall/${esc(id)}" title="Загальна статистика гравця">${esc(name)}</a>` : esc(name));

  // Enemies I interacted with.
  const targets = (n.targets || []).filter((t) => t.team !== myTeam);
  // When I first had to do with each of them: my hit, spotting, his hit on me...
  const firstAt = new Map();
  for (const e of ev) if (e.e === 'feedback' && e.target != null && e.rt != null && e.rt >= 0 && !firstAt.has(e.target)) firstAt.set(e.target, e.rt);
  const whenOf = (t) => firstAt.get(t.vehicle_id) ?? Infinity;
  sortableTable(
    app.querySelector('#bd-targets'),
    [
      { key: 'when', label: 'Коли', sort: whenOf, html: (t) => (Number.isFinite(whenOf(t)) ? `<span class="muted" title="Перша взаємодія">${mmss(whenOf(t))}</span>` : '<span class="faint">—</span>') },
      { key: 'tank', label: 'Танк', cls: 'sticky', sort: (t) => (t.tank?.short_name || '').toLowerCase(), html: (t) => tankCell(t.tank) },
      { key: 'name', label: 'Гравець', sort: (t) => (t.name || '').toLowerCase(), html: (t) => playerLink(t.account_id, t.name) + (t.clan ? ` <span class="faint small">[${esc(t.clan)}]</span>` : '') },
      { key: 'dmg', label: 'Урон', cls: 'num', sort: (t) => t.stats.damageDealt || 0, html: (t) => fmt0(t.stats.damageDealt || 0) },
      { key: 'hits', label: 'Влуч. / проб.', cls: 'num', sort: (t) => t.stats.directHits || 0, html: (t) => `${fmt0(t.stats.directHits || 0)} / ${fmt0(t.stats.piercings || 0)}` },
      { key: 'sp', label: 'Засвіт', sort: (t) => t.stats.spotted || 0, html: (t) => (t.stats.spotted ? icon('eye') : '') },
      { key: 'crit', label: 'Крити', cls: 'bd-crit', sort: (t) => t.crits?.count || 0, html: (t) => (t.crits ? `<span class="small">${esc(critText(t.crits))}</span>` : '') },
      { key: 'recv', label: 'Отримав від нього', cls: 'num', sort: (t) => t.stats.damageReceived || 0, html: (t) => fmt0(t.stats.damageReceived || 0) },
      { key: 'blk', label: 'Заблокував', cls: 'num', sort: (t) => t.stats.damageBlockedByArmor || 0, html: (t) => fmt0(t.stats.damageBlockedByArmor || 0) },
    ],
    targets,
    firstAt.size ? { sortKey: 'when', asc: true, empty: 'Жодної взаємодії з противниками' } : { sortKey: 'dmg', empty: 'Жодної взаємодії з противниками' },
  );

  // Both teams.
  const platoons = new Map();
  for (const p of players) if (p.platoon_id != null) platoons.set(p.platoon_id, (platoons.get(p.platoon_id) || 0) + 1);
  const platoonNo = new Map([...platoons.keys()].map((id, i) => [id, i + 1]));
  // WN8 left of the name: filled in as it arrives (a re-sort keeps the values).
  const pwn8 = new Map();
  const pwn8Html = (id) => {
    const v = pwn8.get(String(id));
    return v ? wn8Html(v.wn8, v.title, 'sm') : '<span class="wn8 none sm bd-wait" title="Завантажуємо WN8…">…</span>';
  };
  const teamCols = [
    {
      key: 'name',
      label: 'Гравець',
      cls: 'sticky',
      sort: (p) => p.name.toLowerCase(),
      html: (p) => {
        const nm = p.account_id ? `<a class="cell-player" href="#/overall/${esc(p.account_id)}" title="Загальна статистика гравця">${avatar(p.name, 'sm')}${esc(p.name)}</a>` : `<span class="bd-name">${esc(p.name)}</span>`;
        const pl = p.platoon_id != null ? `<span class="tag" title="Взвод">взвод ${platoonNo.get(p.platoon_id)}</span>` : '';
        const w = p.account_id ? `<span class="bd-pw8" data-acc="${esc(p.account_id)}">${pwn8Html(p.account_id)}</span>` : '<span class="bd-pw8"></span>';
        const extra = `${p.clan ? `<span class="faint small">[${esc(p.clan)}]</span>` : ''}${pl}`;
        return `<span class="bd-pname">${w}<span class="bd-pmain">${nm}${extra ? `<span class="bd-pextra">${extra}</span>` : ''}</span></span>`;
      },
    },
    { key: 'tank', label: 'Танк', sort: (p) => p.tank?.tier || 0, html: (p) => tankCell(p.tank) },
    { key: 'dmg', label: 'Урон', cls: 'num', sort: (p) => p.damage, html: (p) => fmt0(p.damage) },
    { key: 'as', label: 'Допомога', cls: 'num', sort: (p) => (p.assist_radio || 0) + (p.assist_track || 0) + (p.assist_stun || 0), html: (p) => fmt0((p.assist_radio || 0) + (p.assist_track || 0) + (p.assist_stun || 0)) },
    { key: 'blk', label: 'Заблок.', cls: 'num', hideSm: true, sort: (p) => p.blocked, html: (p) => fmt0(p.blocked) },
    { key: 'fr', label: 'Фраги', cls: 'num', sort: (p) => p.frags, html: (p) => fmt0(p.frags) },
    { key: 'sp', label: 'Засвіти', cls: 'num', hideSm: true, sort: (p) => p.spotted, html: (p) => fmt0(p.spotted) },
    { key: 'xp', label: 'Досвід', cls: 'num', sort: (p) => p.xp, html: (p) => fmt0(p.xp) },
    { key: 'sv', label: '', sort: (p) => (p.survived ? 1 : 0), html: (p) => (p.survived ? `<span class="surv" title="Вижив">${icon('heart')}</span>` : `<span class="faint" title="Знищено на ${mmss(p.life_time)}">✕ ${mmss(p.life_time)}</span>`) },
  ];
  const isMe = (p) => String(p.account_id) === String(acc);
  sortableTable(app.querySelector('#bd-t1'), teamCols, players.filter((p) => p.team === myTeam), { sortKey: 'xp', rowClass: (p) => (isMe(p) ? 'me' : '') });
  sortableTable(app.querySelector('#bd-t2'), teamCols, players.filter((p) => p.team !== myTeam), { sortKey: 'xp' });

  loadTeamWn8(ctx, players, (id, v) => {
    if (view !== state.view) return;
    pwn8.set(String(id), v);
    app.querySelectorAll(`.bd-pw8[data-acc="${CSS.escape(String(id))}"]`).forEach((el) => (el.innerHTML = pwn8Html(id)));
  }).catch(() => {});

  // The map with my timeline beside it. A platoon mate who also runs BattleSync sent his
  // own record of this battle: picking him on the map shows his timeline.
  const map = battleMap(app.querySelector('#bd-map'), n, { acc, timeline: buildTimeline(n, acc, state) });
  const myPlatoon = myRow?.platoon_id;
  if (myPlatoon == null) return;
  const mates = players.filter((p) => p.platoon_id === myPlatoon && p.account_id && !isMe(p));
  for (const p of mates.slice(0, MAX_MATES)) {
    map.setMate(p.vehicle_id, { status: 'loading' });
    loadBattle(p.account_id, arena)
      .then((m) => view === state.view && map.setMate(p.vehicle_id, { status: 'ok', timeline: buildTimeline(m, p.account_id, state, false) }))
      .catch(() => view === state.view && map.setMate(p.vehicle_id, { status: 'none' }));
  }
}

function economyHtml(sc) {
  const row = (k, v, cls = '') => `<div class="bd-row ${cls}"><span>${k}</span><b>${v}</b></div>`;
  const neg = (v) => (v ? fmt0(v) : '0');
  return `<div class="section rise" style="--i:5"><div class="section-head"><h2>Економіка</h2>${sc.premium ? '<span class="tag gold">преміум акаунт</span>' : ''}</div>
    <div class="bd-econ">
      <div class="panel">
        ${row('Зароблено кредитів', signed(sc.credits_earned))}
        ${row('Ремонт', neg(sc.cost_repair))}
        ${row('Боєприпаси', neg(sc.cost_ammo))}
        ${row('Спорядження', neg(sc.cost_equipment))}
        ${row('Разом', signed(sc.credits_total), sc.credits_total < 0 ? 'loss total' : 'win total')}
      </div>
      <div class="panel">
        ${row('Досвід', fmt0(sc.xp))}
        ${row('Вільний досвід', fmt0(sc.free_xp))}
        ${sc.crystal ? row('Бони', fmt0(sc.crystal)) : ''}
      </div>
    </div></div>`;
}
