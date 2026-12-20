// Battle replay on the real minimap: tracks the BattleSync mod recorded (what the
// player's own minimap showed: own tank and allies, enemies while spotted), deaths,
// shots and hits, with a time slider. Positions are world x/z inside the arena's
// boundingBox, which the minimap image (img/maps/<map>.webp) covers exactly.
import { esc, icon } from './ui.js?v=mxwbx9ll';

const VIEW = 1000; // SVG user units across the map
const ALLY = '#5bd08a';
const ENEMY = '#e8475e';
const ME = '#ffffff';
const HOLD = 12; // s: a point stays valid this long without a newer one (the mod adds one every 10 s)
const SPEEDS = [1, 4, 10, 20];

const mmss = (s) => {
  const v = Math.max(0, Math.round(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};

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

/** Last known position at or before t, even across gaps (where a tank died). */
function lastSeen(list, t) {
  if (!list) return null;
  let found = null;
  for (const p of list) {
    if (p.t > t) break;
    if (!p.gap) found = p;
  }
  return found;
}

export function battleMap(el, n, { acc }) {
  const meta = n.timeline?.meta || {};
  const geo = meta.map || {};
  const bbox = geo.bbox;
  const raw = n.timeline?.tracks;
  if (!bbox || !raw || !Object.keys(raw).length) {
    el.innerHTML = `<div class="panel muted small">Карта є для боїв, записаних модом BattleSync 0.3.0 і новішим. У цьому бою позиції танків ще не записувались.</div>`;
    return { seek() {} };
  }
  const [x0, z0, x1, z1] = bbox;
  const X = (x) => ((x - x0) / (x1 - x0)) * VIEW;
  const Y = (z) => ((z1 - z) / (z1 - z0)) * VIEW;
  const mapName = geo.name || n.battle?.map?.name || '';

  const b = n.battle || {};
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
  let end = b.duration || 0;
  for (const list of tracks.values()) if (list.length) end = Math.max(end, list[list.length - 1].t);
  for (const e of events) end = Math.max(end, e.rt);
  const start = 0;
  // Where the recording stops: the player left the battle (the mod no longer sees the minimap).
  let recEnd = 0;
  for (const list of tracks.values()) if (list.length) recEnd = Math.max(recEnd, list[list.length - 1].t);

  const relation = (vid) => (vid === myVid ? 'me' : byVid.get(vid)?.team === myTeam ? 'ally' : 'enemy');
  const colorOf = (vid) => ({ me: ME, ally: ALLY, enemy: ENEMY })[relation(vid)];
  const label = (vid) => {
    const p = byVid.get(vid);
    return p ? `${p.tank?.short_name || '?'} · ${p.name}` : `#${vid}`;
  };

  el.innerHTML = `<div class="bm">
    <div class="bm-stage" style="background-image:url('img/maps/${encodeURIComponent(mapName)}.webp')">
      <svg viewBox="0 0 ${VIEW} ${VIEW}" class="bm-svg" role="img" aria-label="Карта бою: маршрути танків і події">
        <g class="bm-static"></g><g class="bm-trails"></g><g class="bm-fx"></g><g class="bm-dots"></g>
      </svg>
      <div class="bm-tip" hidden></div>
    </div>
    <div class="bm-ctl">
      <button class="btn sm bm-play" aria-label="Відтворити">${icon('play')}<span>Відтворити</span></button>
      <input type="range" class="bm-range" min="${start}" max="${Math.ceil(end)}" step="0.5" value="${Math.ceil(end)}" aria-label="Час бою">
      <span class="bm-time">${mmss(end)}</span>
      <div class="seg sm bm-speed" role="group" aria-label="Швидкість">${SPEEDS.map((s) => `<button data-s="${s}" class="${s === 10 ? 'on' : ''}">×${s}</button>`).join('')}</div>
    </div>
    ${recEnd < (b.duration || 0) - 15 ? `<div class="bm-note small">${icon('info')}Запис закінчується на ${mmss(recEnd)}: тоді ти вийшов з бою, і далі мод уже не бачив мінікарту. Бій тривав до ${mmss(b.duration)}.</div>` : ''}
    <div class="bm-legend small">
      <span><i class="lg-me"></i>Я</span><span><i class="lg-ally"></i>Союзники</span><span><i class="lg-enemy"></i>Противники (коли засвічені)</span>
      <span><b class="lg-x">✕</b>Знищено</span><span><i class="lg-hit"></i>Мої влучання</span><span><i class="lg-got"></i>Влучання в мене</span>
    </div>
  </div>`;

  const svg = el.querySelector('svg');
  const gStatic = svg.querySelector('.bm-static');
  const gTrails = svg.querySelector('.bm-trails');
  const gFx = svg.querySelector('.bm-fx');
  const gDots = svg.querySelector('.bm-dots');
  const range = el.querySelector('.bm-range');
  const timeEl = el.querySelector('.bm-time');
  const playBtn = el.querySelector('.bm-play');
  const tip = el.querySelector('.bm-tip');
  const stage = el.querySelector('.bm-stage');

  // The image may be missing for a new map: keep the grid visible then.
  const probe = new Image();
  probe.onerror = () => stage.classList.add('no-img');
  probe.src = `img/maps/${encodeURIComponent(mapName)}.webp`;

  // Grid A–K / 1–0 like the in-game minimap, bases and spawns.
  const letters = 'ABCDEFGHJK';
  let st = '';
  for (let i = 1; i < 10; i++) st += `<line class="bm-grid" x1="${i * 100}" y1="0" x2="${i * 100}" y2="${VIEW}"/><line class="bm-grid" x1="0" y1="${i * 100}" x2="${VIEW}" y2="${i * 100}"/>`;
  for (let i = 0; i < 10; i++) st += `<text class="bm-gl" x="6" y="${i * 100 + 18}">${letters[i]}</text><text class="bm-gl" x="${i * 100 + 88}" y="${VIEW - 6}" text-anchor="end">${(i + 1) % 10}</text>`;
  (geo.bases || []).forEach((list, i) => {
    const c = i + 1 === myTeam ? ALLY : ENEMY;
    for (const [x, z] of list || []) st += `<g transform="translate(${X(x)} ${Y(z)})"><circle r="26" class="bm-base" style="--c:${c}"/><path d="M-6 10V-12M-6 -12h14l-4 5 4 5h-14" class="bm-flag" style="--c:${c}"/></g>`;
  });
  for (const [x, z] of geo.control_points || []) st += `<circle cx="${X(x)}" cy="${Y(z)}" r="26" class="bm-base" style="--c:#f2c25e"/>`;
  gStatic.innerHTML = st;

  let t = end;
  let lastDrawn = null;
  const draw = () => {
    if (lastDrawn === t) return;
    lastDrawn = t;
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

    // Hits so far (faint) and the last few seconds (bright); shots as flashes.
    let fx = '';
    const line = (from, to, cls, recent) => {
      if (!from || !to) return;
      fx += `<line class="bm-shot ${cls}${recent ? ' now' : ''}" x1="${X(from.x)}" y1="${Y(from.z)}" x2="${X(to.x)}" y2="${Y(to.z)}"/>`;
    };
    for (const e of myHits) if (e.rt <= t) line(lastSeen(tracks.get(myVid), e.rt), lastSeen(tracks.get(e.target), e.rt), 'mine', t - e.rt < 3);
    for (const e of gotHits) if (e.rt <= t) line(lastSeen(tracks.get(e.target), e.rt), lastSeen(tracks.get(myVid), e.rt), 'got', t - e.rt < 3);
    for (const e of shots) {
      if (e.rt > t || t - e.rt > 1.5) continue;
      const p = posAt(tracks.get(e.vehicle), e.rt);
      if (p) fx += `<circle class="bm-flash" cx="${X(p.x)}" cy="${Y(p.z)}" r="${10 + (t - e.rt) * 14}" style="--c:${colorOf(e.vehicle)};opacity:${1 - (t - e.rt) / 1.5}"/>`;
    }
    gFx.innerHTML = fx;

    // Tanks: alive ones where they are now, dead ones as a cross where they died.
    let dots = '';
    const order = [...tracks.keys()].sort((a, b) => (a === myVid) - (b === myVid));
    for (const vid of order) {
      const rel = relation(vid);
      const died = deathAt.get(vid);
      if (died != null && died <= t) {
        const p = lastSeen(tracks.get(vid), died);
        if (p) dots += `<g class="bm-dead ${rel}" data-vid="${vid}" transform="translate(${X(p.x)} ${Y(p.z)})"><circle r="16" class="bm-hit"/><path d="M-7 -7L7 7M7 -7L-7 7"/></g>`;
        continue;
      }
      const p = posAt(tracks.get(vid), t);
      if (!p) continue;
      const shape = rel === 'enemy' ? '<path d="M0 -11L11 0L0 11L-11 0Z"/>' : rel === 'me' ? '<circle r="12"/>' : '<circle r="9"/>';
      dots += `<g class="bm-tank ${rel}" data-vid="${vid}" transform="translate(${X(p.x)} ${Y(p.z)})"><circle r="20" class="bm-hit"/>${shape}${rel === 'me' ? '<text y="4.5" text-anchor="middle">Я</text>' : ''}</g>`;
    }
    gDots.innerHTML = dots;
    range.value = t;
    timeEl.textContent = mmss(t);
  };

  // Hover: which tank.
  svg.addEventListener('pointermove', (e) => {
    const g = e.target.closest('[data-vid]');
    if (!g) {
      tip.hidden = true;
      return;
    }
    const vid = Number(g.dataset.vid);
    const box = stage.getBoundingClientRect();
    const dead = g.classList.contains('bm-dead');
    tip.innerHTML = `<b>${esc(label(vid))}</b><span>${{ me: 'я', ally: 'союзник', enemy: 'противник' }[relation(vid)]}${dead ? ` · знищено на ${mmss(deathAt.get(vid))}` : ''}</span>`;
    tip.hidden = false;
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    tip.style.left = `${Math.min(x + 14, box.width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${Math.max(y - tip.offsetHeight - 10, 4)}px`;
  });
  svg.addEventListener('pointerleave', () => (tip.hidden = true));

  // Playback.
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
    last = performance.now();
    raf = requestAnimationFrame(tick);
    setPlaying(true);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    setPlaying(false);
  };
  playBtn.addEventListener('click', () => (raf ? pause() : play()));
  range.addEventListener('input', () => {
    t = Number(range.value);
    draw();
  });
  el.querySelectorAll('.bm-speed button').forEach((btn) =>
    btn.addEventListener('click', () => {
      speed = Number(btn.dataset.s);
      el.querySelectorAll('.bm-speed button').forEach((x) => x.classList.toggle('on', x === btn));
    }),
  );
  draw();

  return {
    seek(rt) {
      pause();
      t = Math.max(start, Math.min(end, rt));
      draw();
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  };
}
