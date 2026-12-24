// Battle replay on the real minimap: tracks the BattleSync mod recorded (what the
// player's own minimap showed: own tank and allies, enemies while spotted), deaths,
// shots and hits, with a time slider. Positions are world x/z inside the arena's
// boundingBox, which the minimap image (img/maps/<map>.webp) covers exactly. Tanks are
// drawn with the in-game class markers; the map zooms (wheel, pinch, buttons) and pans.
// Beside it, the battle's timeline follows the replay. A platoon mate who also runs the
// mod sent his own record: picking him on the map switches the timeline to his.
import { esc, icon, placeIndicator, tierRoman } from './ui.js?v=my13ofxg';

const VIEW = 1000; // SVG user units across the map
const ALLY = '#5bd08a';
const ENEMY = '#e8475e';
const ME = '#ffffff';
const HOLD = 12; // s: a point stays valid this long without a newer one (the mod adds one every 10 s)
const SPEEDS = [1, 4, 10, 20];
const ZMAX = 5; // most minimap images are 512 px in the client
const LABELS_FROM = 520; // px of map width: tank names from here on
const REL_UA = { me: 'я', ally: 'союзник', enemy: 'противник' };
const CLASS_UA = { __proto__: null, lightTank: 'легкий танк', mediumTank: 'середній танк', heavyTank: 'важкий танк', 'AT-SPG': 'ПТ-САУ', SPG: 'САУ' };

// Class markers as on the in-game minimap, in screen pixels around (0, 0): light,
// medium and heavy tanks are diamonds cut by 0, 1 and 2 stripes, tank destroyers a
// triangle pointing down, artillery a square.
const SHAPES = {
  __proto__: null,
  lightTank: ['M0 -6.5L6.5 0L0 6.5L-6.5 0Z', ''],
  mediumTank: ['M0 -7.5L7.5 0L0 7.5L-7.5 0Z', 'M-3.75 3.75L3.75 -3.75'],
  heavyTank: ['M0 -9L9 0L0 9L-9 0Z', 'M-6 3L3 -6M-3 6L6 -3'],
  'AT-SPG': ['M-7.5 -5.5H7.5L0 7.5Z', ''],
  SPG: ['M-5.5 -5.5H5.5V5.5H-5.5Z', ''],
};
const shapeOf = (cls) => SHAPES[cls] || SHAPES.lightTank;
const classIcon = (cls) => {
  const [body, cuts] = shapeOf(cls);
  return `<svg class="cls-ico" viewBox="-10 -10 20 20" aria-hidden="true"><path d="${body}"/>${cuts ? `<path class="cut" d="${cuts}"/>` : ''}</svg>`;
};

const mmss = (s) => {
  const v = Math.max(0, Math.round(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};
const n0 = (v) => (v == null ? '—' : Math.round(v).toLocaleString('uk-UA'));

/** Per vehicle: sorted points [{t, x, z}] and gaps (times it left the minimap). */
function prepareTracks(raw) {
  const out = new Map();
  for (const [vid, pts] of Object.entries(raw || {})) {
    const list = [];
    for (const p of pts) {
      if (!Array.isArray(p) || typeof p[0] !== 'number') continue;
      list.push(p.length >= 3 ? { t: p[0], x: p[1], z: p[2] } : { t: p[0], gap: true });
    }
    list.sort((a, b) => a.t - b.t);
    out.set(Number(vid), list);
  }
  return out;
}

/** Position at time t, or null when the vehicle was not on the minimap. */
function posAt(list, t) {
  if (!list || !list.length || t < list[0].t) return null;
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = list[lo];
  if (a.gap) return null;
  const b = list[lo + 1];
  if (b && !b.gap && b.t - a.t <= HOLD + 1) {
    const k = (t - a.t) / (b.t - a.t || 1);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  }
  return t - a.t <= HOLD ? { x: a.x, z: a.z } : null;
}

/** Last known position at or before t, even across gaps (where a tank died, or was last spotted). */
function lastSeen(list, t) {
  if (!list) return null;
  let found = null;
  for (const p of list) {
    if (p.t > t) break;
    if (!p.gap) found = p;
  }
  return found;
}

/**
 * @param timeline [{rt, cls, html}] my events, oldest first (the page builds them)
 * Returns { seek(rt), setMate(vid, {status: 'loading'|'ok'|'none', timeline}) }: the page
 * reports each platoon mate's own record as it loads.
 */
export function battleMap(el, n, { acc, timeline: myTimeline = [] }) {
  const meta = n.timeline?.meta || {};
  const geo = meta.map || {};
  const bbox = geo.bbox;
  const raw = n.timeline?.tracks;
  const hasMap = bbox && raw && Object.keys(raw).length;
  const b = n.battle || {};

  // Whose timeline is beside the map: mine (pov = null) or a platoon mate's.
  const mates = new Map(); // vid -> { status, timeline }
  let pov = null;
  let timeline = myTimeline;
  let onTimeline = () => {};
  const playerOf = (vid) => (n.players || []).find((p) => p.vehicle_id === vid);
  const side = `<div class="panel bm-side"><div class="bm-side-h"><span>Хронологія <span class="muted small bm-side-sub"></span></span><div class="seg sm bm-who" role="group" aria-label="Чия хронологія" hidden></div></div><div class="bm-tl"></div></div>`;
  const renderSide = () => {
    const mate = pov != null ? playerOf(pov) : null;
    el.querySelector('.bm-side-sub').textContent = mate ? `взводний ${mate.name}: його дії, що сталося з ним, і хто кого знищив` : 'мої дії, що сталося зі мною, і хто кого знищив';
    const ready = [...mates].filter(([, m]) => m.status === 'ok');
    const who = el.querySelector('.bm-who');
    who.hidden = !ready.length;
    who.innerHTML = ready.length
      ? `<button data-v="" class="${pov == null ? 'on' : ''}">Моя</button>${ready.map(([vid]) => `<button data-v="${esc(vid)}" class="${pov === vid ? 'on' : ''}" title="Хронологія взводного">${esc(playerOf(vid)?.name || '#' + vid)}</button>`).join('')}`
      : '';
    who.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => setPov(btn.dataset.v ? Number(btn.dataset.v) : null)));
    if (ready.length) requestAnimationFrame(() => placeIndicator(who));
    el.querySelector('.bm-tl').innerHTML = timeline.length
      ? timeline.map((e, i) => `<button class="bd-ev ${e.cls}" data-i="${i}" title="${hasMap ? 'Показати на карті' : ''}">${e.html}</button>`).join('')
      : `<div class="muted small bm-tl-empty">${mate ? 'У хронології взводного немає подій.' : 'Хронології немає: мод не записував цей бій від початку.'}</div>`;
    onTimeline();
  };
  function setPov(vid) {
    const m = vid != null ? mates.get(vid) : null;
    if (vid != null && m?.status !== 'ok') return false;
    pov = vid;
    timeline = m ? m.timeline : myTimeline;
    renderSide();
    return true;
  }
  const setMate = (vid, info) => {
    mates.set(vid, info);
    if (info.status !== 'loading' || pov === vid) renderSide();
  };

  if (!hasMap) {
    el.innerHTML = `<div class="bm"><div class="panel muted small">Карта є для боїв, записаних модом BattleSync 0.3.0 і новішим. У цьому бою позиції танків ще не записувались.</div>${side}</div>`;
    renderSide();
    return { seek() {}, setMate };
  }

  const [x0, z0, x1, z1] = bbox;
  const X = (x) => ((x - x0) / (x1 - x0)) * VIEW;
  const Y = (z) => ((z1 - z) / (z1 - z0)) * VIEW;
  const mapName = geo.name || n.battle?.map?.name || '';
  const myTeam = b.team;
  const players = n.players || [];
  const byVid = new Map(players.map((p) => [p.vehicle_id, p]));
  const myRow = players.find((p) => String(p.account_id) === String(acc));
  const myVid = meta.player_vehicle_id ?? myRow?.vehicle_id;
  const tracks = prepareTracks(raw);
  const events = (n.timeline?.events || []).filter((e) => typeof e.rt === 'number');
  const kills = events.filter((e) => e.e === 'kill');
  const deathAt = new Map(kills.map((e) => [e.victim, e.rt]));
  const shots = events.filter((e) => e.e === 'shot');
  const myHits = events.filter((e) => e.e === 'feedback' && e.type === 'PLAYER_DAMAGED_HP_ENEMY');
  const gotHits = events.filter((e) => e.e === 'feedback' && e.type === 'ENEMY_DAMAGED_HP_PLAYER');
  // Every hit with damage I could see: arena health changes (any visible tank, with
  // the attacker), plus my own hits and hits on me the arena did not report.
  const dmgHits = events.filter((e) => e.e === 'health' && e.damage > 0).map((e) => ({ rt: e.rt, from: e.attacker, to: e.vehicle, dmg: e.damage }));
  const known = (to, from, rt) => dmgHits.some((h) => h.to === to && (from == null || h.from === from) && Math.abs(h.rt - rt) < 1);
  for (const e of myHits) if (e.damage > 0 && !known(e.target, myVid, e.rt)) dmgHits.push({ rt: e.rt, from: myVid, to: e.target, dmg: e.damage });
  for (const e of gotHits) if (e.damage > 0 && !known(myVid, null, e.rt)) dmgHits.push({ rt: e.rt, from: e.target, to: myVid, dmg: e.damage });
  dmgHits.sort((a, b) => a.rt - b.rt);
  let end = b.duration || 0;
  for (const list of tracks.values()) if (list.length) end = Math.max(end, list[list.length - 1].t);
  for (const e of events) end = Math.max(end, e.rt);
  const start = 0;
  // Where the recording stops: the player left the battle (the mod no longer sees the minimap).
  let recEnd = 0;
  for (const list of tracks.values()) if (list.length) recEnd = Math.max(recEnd, list[list.length - 1].t);

  const relation = (vid) => (vid === myVid ? 'me' : byVid.get(vid)?.team === myTeam ? 'ally' : 'enemy');
  const colorOf = (vid) => ({ me: ME, ally: ALLY, enemy: ENEMY })[relation(vid)];
  const nameOf = (vid) => {
    const p = byVid.get(vid);
    return p ? `${p.tank?.short_name || '?'} · ${p.name}` : `#${vid}`;
  };

  const classes = [...new Set(players.map((p) => p.tank?.class).filter((c) => SHAPES[c]))];
  const order = ['lightTank', 'mediumTank', 'heavyTank', 'AT-SPG', 'SPG'].filter((c) => classes.includes(c));
  el.innerHTML = `<div class="bm">
    <div class="bm-main">
      <div class="bm-left">
        <div class="bm-stage">
          <svg viewBox="0 0 ${VIEW} ${VIEW}" class="bm-svg" role="img" aria-label="Карта бою: маршрути танків і події">
            <image class="bm-img" href="img/maps/${encodeURIComponent(mapName)}.webp" x="0" y="0" width="${VIEW}" height="${VIEW}" preserveAspectRatio="none"/>
            <g class="bm-static"></g><g class="bm-trails"></g><g class="bm-fx"></g><g class="bm-dots"></g><g class="bm-nums"></g>
          </svg>
          <div class="bm-zoom">
            <button class="bm-zb" data-z="in" aria-label="Наблизити" title="Наблизити">+</button>
            <button class="bm-zb" data-z="out" aria-label="Віддалити" title="Віддалити">−</button>
            <button class="bm-zb bm-zr" data-z="reset" aria-label="Уся карта" title="Уся карта" hidden>1:1</button>
          </div>
          <div class="bm-tip" hidden></div>
          <div class="bm-whint" hidden>Щоб наблизити, тримай Ctrl і крути коліщатко</div>
        </div>
        <div class="bm-ctl">
          <button class="btn sm bm-play" aria-label="Відтворити">${icon('play')}<span>Відтворити</span></button>
          <input type="range" class="bm-range" min="${start}" max="${Math.ceil(end)}" step="0.5" value="${Math.ceil(end)}" aria-label="Час бою">
          <span class="bm-time">${mmss(end)}</span>
          <div class="seg sm bm-speed" role="group" aria-label="Швидкість">${SPEEDS.map((s) => `<button data-s="${s}" class="${s === 10 ? 'on' : ''}">×${s}</button>`).join('')}</div>
        </div>
      </div>
      ${side}
    </div>
    ${recEnd < (b.duration || 0) - 15 ? `<div class="bm-note small">${icon('info')}Запис закінчується на ${mmss(recEnd)}: тоді ти вийшов з бою, і далі мод уже не бачив мінікарту. Бій тривав до ${mmss(b.duration)}.</div>` : ''}
    <div class="bm-legend small">
      <span><i class="lg-me"></i>Я</span><span><i class="lg-ally"></i>Союзники</span><span><i class="lg-enemy"></i>Противники</span>
      ${order.map((c) => `<span class="lg-cls">${classIcon(c)}${CLASS_UA[c]}</span>`).join('')}
      <span class="lg-cls lg-ghost">${classIcon('mediumTank')}Де противника бачили востаннє</span>
      <span><b class="lg-x">✕</b>Знищено</span><span><i class="lg-dmg"></i>Влучання: постріл, спалах і урон (мій золотий)</span><span><i class="lg-hit"></i>Мої влучання</span><span><i class="lg-got"></i>Влучання в мене</span>
    </div>
    <div class="bm-hint small muted">Масштаб: Ctrl + коліщатко, два пальці, подвійний клік або кнопки «+ −». Наближену карту можна перетягувати й крутити коліщатком без Ctrl.</div>
  </div>`;

  const svg = el.querySelector('svg');
  const gStatic = svg.querySelector('.bm-static');
  const gTrails = svg.querySelector('.bm-trails');
  const gFx = svg.querySelector('.bm-fx');
  const gDots = svg.querySelector('.bm-dots');
  const gNums = svg.querySelector('.bm-nums');
  const range = el.querySelector('.bm-range');
  const timeEl = el.querySelector('.bm-time');
  const playBtn = el.querySelector('.bm-play');
  const tip = el.querySelector('.bm-tip');
  const stage = el.querySelector('.bm-stage');
  const resetBtn = el.querySelector('.bm-zr');
  const whint = el.querySelector('.bm-whint');
  let whintT = 0;
  const tlBox = el.querySelector('.bm-tl');
  let tlItems = [];

  // The image may be missing for a new map: the grid stays on a plain background then.
  svg.querySelector('.bm-img').addEventListener('error', (e) => e.target.remove());

  // --- zoom ------------------------------------------------------------------------
  let z = 1;
  let vx = 0;
  let vy = 0;
  const vw = () => VIEW / z;
  const stagePx = () => stage.clientWidth || 680;
  const unitsPerPx = () => vw() / stagePx(); // markers are drawn in screen pixels times this

  const drawStatic = () => {
    const s = unitsPerPx();
    const letters = 'ABCDEFGHJK';
    let st = '';
    for (let i = 1; i < 10; i++) st += `<line class="bm-grid" x1="${i * 100}" y1="0" x2="${i * 100}" y2="${VIEW}"/><line class="bm-grid" x1="0" y1="${i * 100}" x2="${VIEW}" y2="${i * 100}"/>`;
    for (let i = 0; i < 10; i++) {
      st += `<text class="bm-gl" transform="translate(${vx + 5 * s} ${i * 100 + 50}) scale(${s})" dominant-baseline="middle">${letters[i]}</text>`;
      st += `<text class="bm-gl" transform="translate(${i * 100 + 50} ${vy + vw() - 5 * s}) scale(${s})" text-anchor="middle">${(i + 1) % 10}</text>`;
    }
    (geo.bases || []).forEach((list, i) => {
      const c = i + 1 === myTeam ? ALLY : ENEMY;
      for (const [x, zz] of list || []) st += `<g transform="translate(${X(x)} ${Y(zz)})"><circle r="26" class="bm-base" style="--c:${c}"/><path d="M-6 10V-12M-6 -12h14l-4 5 4 5h-14" class="bm-flag" style="--c:${c}"/></g>`;
    });
    for (const [x, zz] of geo.control_points || []) st += `<circle cx="${X(x)}" cy="${Y(zz)}" r="26" class="bm-base" style="--c:#f2c25e"/>`;
    gStatic.innerHTML = st;
  };

  const applyView = () => {
    const w = vw();
    vx = Math.min(Math.max(vx, 0), VIEW - w);
    vy = Math.min(Math.max(vy, 0), VIEW - w);
    svg.setAttribute('viewBox', `${vx} ${vy} ${w} ${w}`);
    stage.classList.toggle('zoomed', z > 1.001);
    resetBtn.hidden = z <= 1.001;
    drawStatic();
    lastDrawn = null;
    draw();
  };
  /** Zoom by factor keeping the map point under (mx, my) (px in the stage) in place. */
  const zoomAt = (factor, mx = stagePx() / 2, my = stagePx() / 2) => {
    const px = stagePx();
    const w = vw();
    const ux = vx + (mx / px) * w;
    const uy = vy + (my / px) * w;
    z = Math.min(ZMAX, Math.max(1, z * factor));
    const w2 = vw();
    vx = ux - (mx / px) * w2;
    vy = uy - (my / px) * w2;
    applyView();
  };
  el.querySelectorAll('.bm-zb').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (btn.dataset.z === 'reset') {
        z = 1;
        applyView();
      } else zoomAt(btn.dataset.z === 'in' ? 1.6 : 1 / 1.6);
    }),
  );
  stage.addEventListener(
    'wheel',
    (e) => {
      // At full view the wheel scrolls the page (the map is at its end); Ctrl + wheel,
      // or a trackpad pinch (which arrives as one), zooms. Once zoomed, the wheel zooms.
      const ctrl = e.ctrlKey || e.metaKey;
      if (z <= 1.001 && !ctrl) {
        whint.hidden = false;
        clearTimeout(whintT);
        whintT = setTimeout(() => (whint.hidden = true), 1400);
        return;
      }
      e.preventDefault();
      whint.hidden = true;
      const r = stage.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomAt(Math.exp(-dy * (ctrl && Math.abs(dy) < 20 ? 0.012 : 0.0018)), e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );
  svg.addEventListener('dblclick', (e) => {
    const r = stage.getBoundingClientRect();
    zoomAt(2, e.clientX - r.left, e.clientY - r.top);
  });

  // --- drawing ---------------------------------------------------------------------
  let t = end;
  let lastDrawn = null;
  let curEv = -2;
  let tlRt = [];

  const tankMarker = (vid, x, y, s, { ghost = false, labels }) => {
    const p = byVid.get(vid);
    const rel = relation(vid);
    const [body, cuts] = shapeOf(p?.tank?.class);
    const k = rel === 'me' ? 1.25 : 1;
    const lbl = rel === 'me' ? 'Я' : p?.tank?.short_name || '';
    const focus = vid === pov ? ' focus' : '';
    return `<g class="bm-tank ${rel}${ghost ? ' ghost' : ''}${focus}" data-vid="${esc(vid)}" transform="translate(${x} ${y}) scale(${s})"><circle r="14" class="bm-hit"/><g transform="scale(${k})"><path class="body" d="${body}"/>${cuts ? `<path class="cut" d="${cuts}"/>` : ''}</g>${labels && lbl ? `<text class="bm-lbl" x="${rel === 'me' ? 14 : 11}" y="4">${esc(lbl)}</text>` : ''}</g>`;
  };

  const draw = () => {
    if (lastDrawn === t) return;
    lastDrawn = t;
    const s = unitsPerPx();
    const labels = stagePx() * z >= LABELS_FROM;

    // Trails up to t: one polyline per visible stretch.
    let tr = '';
    for (const [vid, list] of tracks) {
      const rel = relation(vid);
      let seg = [];
      const flush = () => {
        if (seg.length > 1) tr += `<polyline class="bm-trail ${rel}" points="${seg.join(' ')}"/>`;
        seg = [];
      };
      let prev = null;
      for (const p of list) {
        if (p.t > t) break;
        if (p.gap || (prev && p.t - prev.t > HOLD + 1)) flush();
        if (!p.gap) seg.push(`${X(p.x).toFixed(1)},${Y(p.z).toFixed(1)}`);
        prev = p.gap ? null : p;
      }
      const now = posAt(list, t);
      if (now && seg.length) seg.push(`${X(now.x).toFixed(1)},${Y(now.z).toFixed(1)}`);
      flush();
    }
    gTrails.innerHTML = tr;

    // My hits and hits on me so far, faint; shots as flashes.
    let fx = '';
    const line = (from, to, cls) => {
      if (!from || !to) return;
      fx += `<line class="bm-shot ${cls}" x1="${X(from.x)}" y1="${Y(from.z)}" x2="${X(to.x)}" y2="${Y(to.z)}"/>`;
    };
    for (const e of myHits) if (e.rt <= t) line(lastSeen(tracks.get(myVid), e.rt), lastSeen(tracks.get(e.target), e.rt), 'mine');
    for (const e of gotHits) if (e.rt <= t) line(lastSeen(tracks.get(e.target), e.rt), lastSeen(tracks.get(myVid), e.rt), 'got');
    for (const e of shots) {
      if (e.rt > t || t - e.rt > 1.5) continue;
      const p = posAt(tracks.get(e.vehicle), e.rt);
      if (p) fx += `<circle class="bm-flash" cx="${X(p.x)}" cy="${Y(p.z)}" r="${(7 + (t - e.rt) * 10) * s}" style="--c:${colorOf(e.vehicle)};opacity:${1 - (t - e.rt) / 1.5}"/>`;
    }

    // Damage as it happens, for everyone I could see: the shot's line from the
    // attacker, a burst on the target and the damage number rising above it, like
    // the game. It lasts about a second and a half of real time at any speed.
    const life = Math.min(10, Math.max(1.6, 1.5 * (raf ? speed : 1)));
    let nums = '';
    for (const h of dmgHits) {
      const age = t - h.rt;
      if (age < 0) break;
      if (age > life) continue;
      const k = age / life;
      const toList = tracks.get(h.to);
      const to = posAt(toList, t) || posAt(toList, h.rt) || lastSeen(toList, h.rt);
      if (!to) continue;
      const from = h.from ? posAt(tracks.get(h.from), h.rt) : null;
      const mine = h.from === myVid;
      const onMe = h.to === myVid;
      const cls = mine ? 'mine' : onMe ? 'onme' : relation(h.from) === 'ally' ? 'ally' : 'enemy';
      const big = mine || onMe;
      const tx = X(to.x);
      const ty = Y(to.z);
      const fade = (1 - k).toFixed(3);
      if (from) fx += `<line class="bm-tracer ${cls}" x1="${X(from.x)}" y1="${Y(from.z)}" x2="${tx}" y2="${ty}" style="opacity:${fade}"/>`;
      fx += `<circle class="bm-burst ${cls}" cx="${tx}" cy="${ty}" r="${(8 + k * (big ? 30 : 20)) * s}" style="opacity:${fade}"/>`;
      if (k < 0.35) fx += `<circle class="bm-core ${cls}" cx="${tx}" cy="${ty}" r="${(big ? 9 : 6) * (1 - k * 2) * s}"/>`;
      nums += `<text class="bm-dmg ${cls}${big ? ' big' : ''}" transform="translate(${tx} ${ty - (16 + k * 26) * s}) scale(${s})" text-anchor="middle" style="opacity:${k < 0.6 ? 1 : ((1 - k) / 0.4).toFixed(3)}">−${esc(h.dmg)}</text>`;
    }
    gFx.innerHTML = fx;
    gNums.innerHTML = nums;

    // Tanks: dead ones as a cross where they died, the ones out of sight where they
    // were last seen (faded, like the game), then the visible ones on top, me last.
    let dead = '';
    let ghosts = '';
    let live = '';
    const ids = [...tracks.keys()].sort((a, b) => (a === myVid) - (b === myVid));
    for (const vid of ids) {
      const rel = relation(vid);
      const list = tracks.get(vid);
      const died = deathAt.get(vid);
      if (died != null && died <= t) {
        const p = lastSeen(list, died);
        if (p) dead += `<g class="bm-dead ${rel}" data-vid="${esc(vid)}" transform="translate(${X(p.x)} ${Y(p.z)}) scale(${s})"><circle r="11" class="bm-hit"/><path d="M-5 -5L5 5M5 -5L-5 5"/></g>`;
        continue;
      }
      const p = posAt(list, t);
      if (p) {
        live += tankMarker(vid, X(p.x), Y(p.z), s, { labels });
        continue;
      }
      const ls = rel === 'enemy' ? lastSeen(list, t) : null;
      if (ls) ghosts += tankMarker(vid, X(ls.x), Y(ls.z), s, { ghost: true, labels });
    }
    gDots.innerHTML = dead + ghosts + live;
    followTip(); // the tank with the tooltip may have moved, or gone
    range.value = t;
    timeEl.textContent = mmss(t);
    syncTimeline();
  };

  // The timeline beside the map: what is happening now, what is still ahead.
  let follow = false;
  const syncTimeline = () => {
    let cur = -1;
    while (cur + 1 < tlRt.length && tlRt[cur + 1] <= t + 0.05) cur++;
    if (cur !== curEv) {
      curEv = cur;
      tlItems.forEach((it, i) => {
        it.classList.toggle('fut', i > cur);
        it.classList.toggle('cur', i === cur);
      });
      if (follow && cur >= 0 && tlItems[cur]) {
        const it = tlItems[cur];
        // Instantly while playing (events can come every few frames), smoothly after a seek.
        tlBox.scrollTo({ top: it.offsetTop - tlBox.clientHeight / 2 + it.offsetHeight / 2, behavior: raf ? 'auto' : 'smooth' });
      }
    }
    tlItems[cur]?.classList.toggle('live', t - tlRt[cur] < 3);
  };

  // --- tooltip ---------------------------------------------------------------------
  const tipHtml = (vid, ghost, pinned) => {
    const p = byVid.get(vid);
    const rel = relation(vid);
    if (!p) return `<b>#${esc(vid)}</b><span>${REL_UA[rel]}</span>`;
    const tk = p.tank || {};
    const me = byVid.get(myVid);
    const squad = p.platoon_id && me?.platoon_id === p.platoon_id && vid !== myVid ? ' · мій взвод' : '';
    const mate = mates.get(vid);
    const tlNote = !mate
      ? ''
      : mate.status === 'ok'
        ? `<div class="bm-tip-mate">${icon('clock')}${pov === vid ? 'Його хронологія поруч з картою' : 'Клікни, щоб побачити його хронологію'}</div>`
        : mate.status === 'loading'
          ? '<div class="faint small">Шукаємо його запис бою…</div>'
          : '<div class="faint small">Його хронології немає: сайт не відстежує цей акаунт, у нього не стоїть BattleSync, або цей бій ще не надіслано.</div>';
    const died = deathAt.get(vid) ?? (p.survived === false ? p.life_time : null);
    const killer = p.killer_vehicle_id && byVid.get(p.killer_vehicle_id);
    const fate = p.survived ? 'вижив' : died != null ? `знищено на ${mmss(died)}${killer ? ` · ${esc(nameOf(p.killer_vehicle_id))}` : ''}` : 'знищено';
    const ls = ghost ? lastSeen(tracks.get(vid), t) : null;
    return `<div class="bm-tip-h">${classIcon(tk.class)}<b>${esc(p.name)}</b>${p.clan ? `<span class="faint">[${esc(p.clan)}]</span>` : ''}</div>
      <div>${tierRoman(tk.tier) ? `<span class="faint">${tierRoman(tk.tier)}</span> ` : ''}${esc(tk.user_name || tk.short_name || '?')}</div>
      <div class="muted">${CLASS_UA[tk.class] || ''}${CLASS_UA[tk.class] ? ' · ' : ''}${REL_UA[rel]}${squad}</div>
      ${ls ? `<div class="bm-tip-ghost">Зник із засвіту на ${mmss(ls.t)}, тут його бачили востаннє</div>` : ''}
      <div class="bm-tip-s"><span>Урон <b>${n0(p.damage)}</b></span><span>Фраги <b>${n0(p.frags)}</b></span><span>Засвіт <b>${n0(p.spotted)}</b></span><span>Допомога <b>${n0((p.assist_radio || 0) + (p.assist_track || 0) + (p.assist_stun || 0))}</b></span><span>Досвід <b>${n0(p.xp)}</b></span></div>
      <div class="muted">За бій: ${fate}</div>
      ${tlNote}
      ${pinned && p.account_id ? `<a class="bm-tip-link" href="#/overall/${esc(p.account_id)}">${icon('chart')}Загальна статистика гравця</a>` : '<div class="faint small">Клікни, щоб відкрити його статистику</div>'}`;
  };
  let tipVid = null;
  let tipPinned = false;
  let tipKey = '';
  const hideTip = () => {
    tip.hidden = true;
    tipVid = null;
    tipPinned = false;
  };
  const showTip = (g, cx, cy, pinned = false) => {
    const vid = Number(g.dataset.vid);
    const ghost = g.classList.contains('ghost');
    const key = `${vid}|${ghost}|${pinned}|${ghost ? lastSeen(tracks.get(vid), t)?.t : ''}|${mates.get(vid)?.status}|${pov}`;
    if (key !== tipKey || tip.hidden) tip.innerHTML = tipHtml(vid, ghost, pinned);
    tipKey = key;
    tipVid = vid;
    tipPinned = pinned;
    tip.classList.toggle('pinned', pinned);
    tip.hidden = false;
    const box = stage.getBoundingClientRect();
    const x = cx - box.left;
    const y = cy - box.top;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    tip.style.left = `${x + 16 + w <= box.width ? x + 16 : Math.max(4, x - 16 - w)}px`;
    tip.style.top = `${Math.min(Math.max(y - h / 2, 4), box.height - h - 4)}px`;
  };
  // After a redraw (playback, zoom), keep the tooltip on its tank.
  function followTip() {
    if (tipVid == null) return;
    const g = gDots.querySelector(`[data-vid="${tipVid}"]`);
    const body = g?.querySelector('.body, path');
    if (!body) return hideTip();
    const r = body.getBoundingClientRect();
    showTip(g, r.left + r.width / 2, r.top + r.height / 2, tipPinned);
  }
  const tankAt = (cx, cy) => document.elementFromPoint(cx, cy)?.closest?.('.bm-dots [data-vid]');

  // --- pointer: hover, tap, drag to pan, pinch to zoom -------------------------------
  const pts = new Map();
  let moved = false;
  let pinchD = 0;
  const dist = () => {
    const [a, c] = [...pts.values()];
    return Math.hypot(a.x - c.x, a.y - c.y);
  };
  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) moved = false;
    if (pts.size === 2) pinchD = dist();
    if (z > 1.001 || pts.size === 2) svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'mouse' || (!tip.hidden && tip.classList.contains('pinned'))) return;
      const g = tankAt(e.clientX, e.clientY);
      if (g) showTip(g, e.clientX, e.clientY);
      else hideTip();
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (pts.size === 2) {
      p.x = e.clientX;
      p.y = e.clientY;
      const d = dist();
      const [a, c] = [...pts.values()];
      const r = stage.getBoundingClientRect();
      if (pinchD) zoomAt(d / pinchD, (a.x + c.x) / 2 - r.left, (a.y + c.y) / 2 - r.top);
      pinchD = d;
      moved = true;
      return;
    }
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    if (z > 1.001) {
      const u = unitsPerPx();
      vx -= dx * u;
      vy -= dy * u;
      p.x = e.clientX;
      p.y = e.clientY;
      applyView();
    }
  });
  const up = (e) => {
    const was = pts.has(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size < 2) pinchD = 0;
    if (!was || moved || e.type !== 'pointerup') return;
    // A tap or a click: show the tank under it (touch has no hover), or hide. A platoon
    // mate with his own record also gets his timeline beside the map.
    const g = tankAt(e.clientX, e.clientY);
    if (g) {
      const vid = Number(g.dataset.vid);
      if (vid === myVid && pov != null) setPov(null);
      else if (mates.get(vid)?.status === 'ok' && pov !== vid) setPov(vid);
      showTip(g, e.clientX, e.clientY, true);
    } else hideTip();
  };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);
  svg.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !pts.size && !tipPinned) hideTip();
  });

  // --- playback --------------------------------------------------------------------
  let speed = 10;
  let raf = 0;
  let last = 0;
  const setPlaying = (on) => {
    playBtn.classList.toggle('on', on);
    playBtn.innerHTML = on ? `${icon('pause')}<span>Пауза</span>` : `${icon('play')}<span>Відтворити</span>`;
    playBtn.setAttribute('aria-label', on ? 'Пауза' : 'Відтворити');
  };
  const tick = (now) => {
    if (!el.isConnected) return;
    t = Math.min(end, t + ((now - last) / 1000) * speed);
    last = now;
    draw();
    if (t >= end) {
      raf = 0;
      setPlaying(false);
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  const play = () => {
    if (t >= end) t = start;
    follow = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
    setPlaying(true);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    setPlaying(false);
  };
  const seekTo = (rt) => {
    pause();
    follow = true;
    t = Math.max(start, Math.min(end, rt));
    draw();
  };
  playBtn.addEventListener('click', () => (raf ? pause() : play()));
  range.addEventListener('input', () => {
    follow = true;
    t = Number(range.value);
    draw();
  });
  el.querySelectorAll('.bm-speed button').forEach((btn) =>
    btn.addEventListener('click', () => {
      speed = Number(btn.dataset.s);
      el.querySelectorAll('.bm-speed button').forEach((x) => x.classList.toggle('on', x === btn));
    }),
  );
  // The timeline was (re)drawn: new items, keep it in step with the replay.
  onTimeline = () => {
    tlItems = [...el.querySelectorAll('.bm-tl .bd-ev')];
    tlRt = timeline.map((e) => e.rt);
    curEv = -2;
    tlItems.forEach((it) => it.addEventListener('click', () => seekTo(timeline[Number(it.dataset.i)].rt)));
    lastDrawn = null;
    draw(); // also marks the picked mate on the map
  };

  // Markers are sized in screen pixels: redraw when the map changes size.
  let lastW = 0;
  new ResizeObserver(() => {
    if (!el.isConnected || stage.clientWidth === lastW) return;
    lastW = stage.clientWidth;
    applyView();
  }).observe(stage);
  applyView();
  renderSide();

  return {
    setMate,
    seek(rt) {
      seekTo(rt);
      stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  };
}
