# -*- coding: utf-8 -*-
"""Game hooks: collect battle results and the in-battle timeline.

Every battle is saved locally; with server_url in the config (the default) it is
also sent to the server (sender.py: outbox on disk, one background thread).

Where battle results come from (client 2.4.2.2):
- in battle: g_playerEvents.onBattleResultsReceived(True, results) fires
  when the results arrive while the player is still in the battle;
- otherwise the battle stays "pending": its timeline is on disk but there is
  no battle file yet. In the hangar the mod asks the client's own results
  cache (BigWorld.player().battleResultsCache.get), which reads the local
  cache or requests the results from the server, and retries with backoff
  until the server has them. Pending battles survive a game restart.
- when the player opens a battle's results window, the client has just
  cached them, so battleResultsService.onResultPosted triggers an immediate
  (cache-only) fetch.

The mod only subscribes to client events and never replaces client
functions. It shows nothing in battle and reads no login data.
"""
import os
import time

import BigWorld

from Queue import Empty, Queue

from . import storage
from .storage import log, log_exc

try:
    from . import sender
except Exception:  # sending is optional: local saving must keep working without it
    sender = None
    log_exc('sending is unavailable (import)')
from .jsonsafe import to_jsonable
from .normalize import normalize, account_id_of

_REGULAR = 1  # ARENA_BONUS_TYPE.REGULAR, the random battles the site counts
_MAX_TIMELINE_EVENTS = 20000
# The first hangar request waits so that the player's own click on the results
# notification (or the auto-opened window) fetches first; the mod then reads
# the client's disk cache instead of asking the server.
_FETCH_FIRST_DELAY = 45.0
_FETCH_GAP = 2.0
_FETCH_BUSY_RETRY = 5.0
_FETCH_MAX_TRIES = 20          # per game session; the battle stays pending on disk
_FETCH_MAX_TOTAL_TRIES = 60    # across sessions, then the battle is given up
_FETCH_TIMEOUT = 90.0          # a request whose callback never comes (e.g. dropped on entering a battle)
_PENDING_MAX_AGE = 3 * 86400   # older timelines without results are ignored
_RES_NOT_AVAILABLE = -10       # AccountCommands.RES_NOT_AVAILABLE
_LEFT_EARLY_FALLBACK = 16 * 60  # the battle can still run ~15 min after the player leaves it: the
                               # results-ready message is the main signal, polling is only a fallback
_DRAIN_EVERY = 2.0             # how often the main thread picks up the sender's results
# Positions for the battle map on the site: what the player's own minimap shows
# (own tank, allies, enemies while spotted), sampled on the main thread.
_TRACK_EVERY = 1.0
_TRACK_MIN_MOVE = 3.0          # metres: a still tank adds no points
_TRACK_KEEPALIVE = 10.0        # but one point every 10 s anyway
_TRACK_MAX_POINTS = 40000
_GONE_AFTER = 25 * 60          # a battle can still run 15 min after the player leaves it; after that
                               # RES_NOT_AVAILABLE means the server no longer has the results


def _enum_names(cls):
    out = {}
    for name in dir(cls):
        if name.startswith('_'):
            continue
        value = getattr(cls, name)
        if isinstance(value, (int, long)) and not isinstance(value, bool):
            out.setdefault(int(value), name)
    return out


def _is_replay_playing():
    try:
        import BattleReplay
        return bool(BattleReplay.g_replayCtrl.isPlaying)
    except Exception:
        return False


def _server_time():
    try:
        return round(BigWorld.serverTime(), 2)
    except Exception:
        return round(time.time(), 2)


def _cache_is_busy(cache):
    # vanilla BattleResultsCache and net.openwg.fix.battleresultscache
    # (FixedBattleResultsCache) both keep a private __waiting flag, under
    # different mangled names.
    try:
        for key, value in vars(cache).items():
            if key.endswith('__waiting') and value:
                return True
    except TypeError:
        pass
    return False


def _retry_delay(tries):
    # 30 s, 60 s, 2 min, 4 min, then every 5 min
    return min(30.0 * (2 ** max(tries - 1, 0)), 300.0)


class Timeline(object):
    """Events of one battle, kept in memory until the battle ends."""

    def __init__(self, arena_id, vehicle_id, arena_type_id, bonus_type):
        self.arena_id = arena_id
        self.meta = {
            'arena_unique_id': arena_id,
            'player_vehicle_id': vehicle_id,
            'arena_type_id': arena_type_id,
            'bonus_type': bonus_type,
            'recorded_at': int(time.time()),
        }
        self.battle_start = None
        self.events = []
        self.dropped = 0
        # vehicle id -> [[t, x, z], ...]; [t] alone = no longer on the minimap (hidden or dead)
        self.tracks = {}
        self.track_points = 0
        self._last_pos = {}

    def track(self, vid, t, pos):
        last = self._last_pos.get(vid)
        if pos is None:
            if last is not None and last[1] is not None:
                self.tracks[vid].append([t])
                self._last_pos[vid] = (t, None)
            return
        if self.track_points >= _TRACK_MAX_POINTS:
            return
        x, z = round(pos[0], 1), round(pos[1], 1)
        if last is not None and last[1] is not None:
            lx, lz = last[1]
            if (x - lx) ** 2 + (z - lz) ** 2 < _TRACK_MIN_MOVE ** 2 and t - last[0] < _TRACK_KEEPALIVE:
                return
        self.tracks.setdefault(vid, []).append([t, x, z])
        self._last_pos[vid] = (t, (x, z))
        self.track_points += 1

    def add(self, kind, **data):
        if len(self.events) >= _MAX_TIMELINE_EVENTS:
            self.dropped += 1
            return
        data['e'] = kind
        data['t'] = _server_time()
        self.events.append(data)

    def snapshot(self):
        meta = dict(self.meta)
        meta['battle_start_server_time'] = self.battle_start
        meta['dropped_events'] = self.dropped
        meta['track_points'] = self.track_points
        tracks = dict((unicode(vid), list(points)) for vid, points in self.tracks.items())
        return to_jsonable({'meta': meta, 'events': list(self.events), 'tracks': tracks})


def finish_timeline(tl):
    """Add battle-relative time 'rt' (seconds since the battle countdown ended)."""
    if not tl:
        return tl
    start = (tl.get('meta') or {}).get('battle_start_server_time')
    if start:
        for e in tl.get('events') or []:
            if isinstance(e.get('t'), (int, float)):
                e['rt'] = round(e['t'] - start, 2)
        for points in (tl.get('tracks') or {}).values():
            for p in points:
                if p and isinstance(p[0], (int, float)):
                    p[0] = round(p[0] - start, 1)
        tl['meta']['tracks_time'] = 'rt'
    return tl


# --- background jobs (writer thread: files and JSON only) ----------------------

def _job_write_timeline(arena_id, tl):
    storage.write_atomic(storage.timeline_path(arena_id), storage.dumps(tl))
    log('timeline saved: arena=%s events=%d', arena_id, len(tl.get('events') or []))


def _job_write_battle(arena_id, account_id, raw, normalized, tl, send=None):
    if tl is None:
        path = storage.timeline_path(arena_id)
        try:
            if os.path.exists(path):
                tl = storage.read_json(path)
        except Exception:
            log_exc('read timeline %s' % arena_id)
    tl = finish_timeline(tl)
    normalized['timeline'] = tl
    if tl is None:
        normalized['timeline_missing'] = True
    norm_path, raw_path = storage.battle_paths(arena_id, account_id)
    storage.write_atomic(raw_path, storage.dumps(raw))
    storage.write_atomic(norm_path, storage.dumps(normalized, pretty=True))
    log('battle saved: arena=%s account=%s source=%s timeline_events=%s',
        arena_id, account_id, (normalized.get('captured') or {}).get('source'),
        len(tl.get('events') or []) if tl else None)
    if send is not None:
        sender.enqueue(normalized, raw)
        send()


def _job_backfill(sent, send):
    """Battles saved before sending was set up (or while it was off) go to the outbox too."""
    count = 0
    for name in sorted(os.listdir(storage.BATTLES_DIR)):
        if not name.endswith('.json') or name.endswith('.raw.json') or name.endswith('_skipped.json'):
            continue
        key = name[:-5]
        if key in sent or os.path.exists(sender.outbox_path(key)):
            continue
        try:
            normalized = storage.read_json(os.path.join(storage.BATTLES_DIR, name))
            raw = storage.read_json(os.path.join(storage.BATTLES_DIR, key + '.raw.json'))
            sender.enqueue(normalized, raw)
            count += 1
        except Exception:
            log_exc('backfill %s' % key)
    if count:
        log('backfill: %d saved battle(s) put into the outbox', count)
    send()


class BattleSync(object):

    def __init__(self):
        self.cfg = storage.load_config()
        self.writer = storage.Writer()
        self.saved = storage.saved_arena_ids()
        self.state = storage.load_state()
        self.sender = None
        self._send_results = Queue()
        self._drain_cb = None
        self._labels = {}       # battle key -> u'Tank, Map' for notifications
        self._retry_noted = set()
        self._not_tracked_noted = False
        self._unauthorized_noted = False
        self.timeline = None
        self._battle_subs = []
        self._shells = {}
        self._counts = {}
        # arena_id (unicode) -> {'tries': n, 'next_at': unix time}
        self.pending = {}
        self._fetching = None
        self._fetch_token = None
        self._fetch_cb = None
        self._fetch_cb_at = None
        self._results_service = None
        self._service_channel = None
        self._battle_results_msg_type = None
        self._pending_notes = []
        self._track_cb = None
        self._track_failed = False
        self._names = {}
        self._marker_hits = set()

    # --- lifecycle -----------------------------------------------------------

    def start(self):
        from PlayerEvents import g_playerEvents
        g_playerEvents.onBattleResultsReceived += self.on_avatar_results
        g_playerEvents.onAvatarReady += self.on_avatar_ready
        g_playerEvents.onAvatarBecomeNonPlayer += self.on_avatar_gone
        g_playerEvents.onAccountShowGUI += self.on_account_show_gui
        self._load_names()
        self._log_environment()
        self._load_pending()
        self._start_sender()
        log('started %s %s, config: battle_types=%s notify=%s sending=%s, saved battles: %d, pending: %d',
            storage.MOD_ID, storage.MOD_VERSION, self.cfg.get('battle_types'), self.cfg.get('notify'),
            'on' if self.sender else 'off', len(self.saved), len(self.pending))

    def _start_sender(self):
        if sender is None:
            return
        url = (self.cfg.get('server_url') or '').strip()
        if url.startswith('https://'):
            sender.probe(url)
        if not url:
            return
        if not (url.startswith('https://') or url.startswith('http://127.0.0.1:')):  # the latter: local tests
            log('sending is off: server_url must start with https://')
            return
        self.sender = sender.Sender(url, self._send_results, storage.send_headers)
        self.writer.submit('backfill', _job_backfill, sender.load_sent(), self.sender.wake)
        self._drain_cb = BigWorld.callback(_DRAIN_EVERY, self._drain)

    def _drain(self):
        """Main thread: what the sender did since the last look, as notifications."""
        self._drain_cb = BigWorld.callback(_DRAIN_EVERY, self._drain)
        sent, retry, rejected, not_tracked, unauthorized = [], [], [], False, False
        while True:
            try:
                kind, key, detail = self._send_results.get_nowait()
            except Empty:
                break
            if kind == 'sent':
                sent.append(key)
                self._retry_noted.discard(key)
            elif kind == 'retry' and key not in self._retry_noted:
                self._retry_noted.add(key)
                retry.append(key)
            elif kind == 'rejected':
                rejected.append((key, detail))
            elif kind == 'not_tracked' and not self._not_tracked_noted:
                self._not_tracked_noted = not_tracked = True
            elif kind == 'unauthorized' and not self._unauthorized_noted:
                self._unauthorized_noted = unauthorized = True
        if not self.cfg.get('notify', True):
            return
        if len(sent) == 1:
            label = self._labels.get(sent[0])
            self._note(u'BattleSync: бій відправлено' + (u' (%s)' % label if label else u''))
        elif sent:
            self._note(u'BattleSync: відправлено боїв: %d' % len(sent))
        if retry:
            self._note(u'BattleSync: помилка відправки, повторю пізніше')
        if not_tracked:
            self._note(u'BattleSync: сайт тебе ще не відстежує, напиши адміністратору. Бої чекають на диску')
        if unauthorized:
            self._note(u'BattleSync: ключ недійсний або відкликаний, створи новий на сторінці акаунта. Бої чекають на диску')
        if rejected:
            self._note(u'BattleSync: сервер відхилив бій (HTTP %s), деталі в battlesync.log' % rejected[0][1])

    def stop(self):
        try:
            from PlayerEvents import g_playerEvents
            g_playerEvents.onBattleResultsReceived -= self.on_avatar_results
            g_playerEvents.onAvatarReady -= self.on_avatar_ready
            g_playerEvents.onAvatarBecomeNonPlayer -= self.on_avatar_gone
            g_playerEvents.onAccountShowGUI -= self.on_account_show_gui
        except Exception:
            log_exc('stop')
        self._unsubscribe_results_service()
        self._unsubscribe_battle()
        self._cancel_track_cb()
        self._cancel_fetch_cb()
        if self._drain_cb is not None:
            try:
                BigWorld.cancelCallback(self._drain_cb)
            except Exception:
                pass
            self._drain_cb = None
        if self.sender is not None:
            self.sender.stop()
        self.writer.stop()

    def _load_names(self):
        try:
            import constants
            self._names['bonus'] = _enum_names(constants.ARENA_BONUS_TYPE)
            self._names['gui'] = _enum_names(constants.ARENA_GUI_TYPE)
            self._names['finish'] = _enum_names(constants.FINISH_REASON)
            self._names['period'] = _enum_names(constants.ARENA_PERIOD)
        except Exception:
            log_exc('load enum names')
        try:
            from gui.battle_control.battle_constants import FEEDBACK_EVENT_ID, MARKER_HIT_EVENTS
            self._names['feedback'] = _enum_names(FEEDBACK_EVENT_ID)
            self._marker_hits = set(MARKER_HIT_EVENTS)
        except Exception:
            log_exc('load feedback names')
        try:
            from dossiers2.custom.records import DB_ID_TO_RECORD
            self._names['records'] = dict(
                (unicode(k), u'%s/%s' % (v[0], v[1])) for k, v in DB_ID_TO_RECORD.iteritems())
        except Exception:
            log_exc('load dossier record names')

    def _log_environment(self):
        # Step 2 only checks what the client's Python can do for HTTPS; no network.
        try:
            import ssl
            log('ssl: %s, SSLContext=%s, SNI=%s, TLSv1_2=%s',
                getattr(ssl, 'OPENSSL_VERSION', '?'), hasattr(ssl, 'SSLContext'),
                getattr(ssl, 'HAS_SNI', '?'), hasattr(ssl, 'PROTOCOL_TLSv1_2'))
        except Exception as e:
            log('ssl: not available (%r)', e)
        try:
            from helpers import getFullClientVersion
            log('client: %s', getFullClientVersion())
        except Exception:
            pass

    def _load_pending(self):
        now = time.time()
        try:
            for name in os.listdir(storage.TIMELINE_DIR):
                if not name.endswith('.json'):
                    continue
                arena_id = name[:-5].decode('utf-8') if isinstance(name, str) else name[:-5]
                if arena_id in self.saved:
                    continue
                age = now - os.path.getmtime(os.path.join(storage.TIMELINE_DIR, name))
                if age >= _PENDING_MAX_AGE:
                    continue
                if self.state['tries'].get(arena_id, 0) >= _FETCH_MAX_TOTAL_TRIES:
                    continue
                self.pending[arena_id] = {'tries': 0, 'next_at': 0, 'since': now - age}
        except OSError:
            pass

    # --- in battle: timeline -------------------------------------------------

    def _my_tank(self, player, arena):
        """The player's tank, so a battle without results can still be recognised."""
        try:
            info = arena.vehicles.get(player.playerVehicleID) or {}
            vtype = info['vehicleType'].type
            return {'tank_id': int(vtype.compactDescr), 'tank_name': vtype.name}
        except Exception:
            log_exc('my tank')
            return {}

    def on_avatar_ready(self):
        if _is_replay_playing():
            log('replay playback: not recording')
            return
        try:
            player = BigWorld.player()
            arena = player.arena
            arena_id = unicode(player.arenaUniqueID)
            self.timeline = Timeline(arena_id, getattr(player, 'playerVehicleID', None),
                                     getattr(player, 'arenaTypeID', None), getattr(player, 'arenaBonusType', None))
            self.timeline.meta.update(self._my_tank(player, arena))
            self.timeline.meta['map'] = self._arena_geometry(arena)
            self._track_failed = False
            self._sample_positions()
            self._shells = {}
            self._sub(arena.onPeriodChange, self.on_period)
            self._sub(arena.onVehicleKilled, self.on_vehicle_killed)
            self._sub(arena.onVehicleHealthChanged, self.on_vehicle_health)
            self.on_period(arena.period, arena.periodEndTime, arena.periodLength, arena.periodAdditionalInfo)
            from helpers import dependency
            from skeletons.gui.battle_session import IBattleSessionProvider
            shared = dependency.instance(IBattleSessionProvider).shared
            feedback = getattr(shared, 'feedback', None)
            if feedback is not None:
                self._sub(feedback.onPlayerFeedbackReceived, self.on_player_feedback)
                self._sub(feedback.onVehicleFeedbackReceived, self.on_vehicle_feedback)
            else:
                log('no feedback controller in this battle')
            ammo = getattr(shared, 'ammo', None)
            if ammo is not None:
                try:
                    for item in ammo.getOrderedShellsLayout():
                        self._shells[item[0]] = item[2]
                except Exception:
                    log_exc('read shells layout')
                # the ammo may be loaded after onAvatarReady: take the starting count from here
                self._sub(ammo.onShellsAdded, self.on_shells_added)
                self._sub(ammo.onShellsUpdated, self.on_shells_updated)
            self._counts = {}
            self._sub(arena.onVehicleShot, self.on_vehicle_shot)
            # A minimal timeline on disk right away: if the game crashes or is closed
            # during the battle, the battle is still pending and fetched after a restart.
            start = self.timeline.snapshot()
            start['meta']['incomplete'] = True
            self.writer.submit('write start timeline', _job_write_timeline, arena_id, start)
            log('battle started: arena=%s bonus=%s map=%s tank=%s shells_known=%d', arena_id,
                self.timeline.meta['bonus_type'], self.timeline.meta['arena_type_id'],
                self.timeline.meta.get('tank_name'), len(self._shells))
        except Exception:
            log_exc('on_avatar_ready')

    def on_avatar_gone(self):
        tl, self.timeline = self.timeline, None
        self._cancel_track_cb()
        self._unsubscribe_battle()
        if tl is not None:
            log('battle ended: arena=%s callbacks=%s track_points=%d', tl.arena_id, self._counts, tl.track_points)
            self.writer.submit('write timeline', _job_write_timeline, tl.arena_id, tl.snapshot())
            if tl.arena_id not in self.saved:
                now = time.time()
                self.pending.setdefault(tl.arena_id, {'tries': 0, 'next_at': now + _LEFT_EARLY_FALLBACK, 'since': now})

    # --- positions for the battle map ------------------------------------------

    def _arena_geometry(self, arena):
        """Map bounds (the minimap image covers exactly this box) and bases."""
        def xz(p):
            if hasattr(p, 'x'):
                return [round(p.x, 1), round(getattr(p, 'z', getattr(p, 'y', 0.0)), 1)]
            p = list(p)
            return [round(p[0], 1), round(p[2] if len(p) > 2 else p[1], 1)]

        def points(v):
            if v is None:
                return []
            if isinstance(v, dict):
                v = v.values()
            out = []
            for p in v:
                try:
                    out.append(xz(p))
                except Exception:
                    pass
            return out

        geo = {}
        try:
            at = arena.arenaType
            geo['name'] = getattr(at, 'geometryName', None)
            (x0, z0), (x1, z1) = at.boundingBox
            geo['bbox'] = [round(x0, 1), round(z0, 1), round(x1, 1), round(z1, 1)]
            geo['bases'] = [points(t) for t in (getattr(at, 'teamBasePositions', None) or ())]
            geo['spawns'] = [points(t) for t in (getattr(at, 'teamSpawnPoints', None) or ())]
            geo['control_points'] = points(getattr(at, 'controlPoints', None))
        except Exception:
            log_exc('map geometry')
        return geo

    def _sample_positions(self):
        """What the player's minimap shows right now: own tank and allies always,
        enemies only while spotted. Read-only, about 30 lookups a second."""
        self._track_cb = None
        tl = self.timeline
        if tl is None:
            return
        try:
            arena = BigWorld.player().arena
            t = round(_server_time(), 1)
            entities = BigWorld.entities
            positions = arena.positions
            for vid, info in arena.vehicles.items():
                pos = None
                if info.get('isAlive', True):
                    ent = entities.get(vid)
                    if ent is not None and getattr(ent, 'isStarted', True) and getattr(ent, 'position', None) is not None:
                        pos = (ent.position.x, ent.position.z)
                    else:
                        p = positions.get(vid)
                        if p is not None:
                            pos = (p[0], p[2])
                tl.track(vid, t, pos)
        except Exception:
            if not self._track_failed:
                self._track_failed = True
                log_exc('positions')
        self._track_cb = BigWorld.callback(_TRACK_EVERY, self._sample_positions)

    def _cancel_track_cb(self):
        if self._track_cb is not None:
            try:
                BigWorld.cancelCallback(self._track_cb)
            except Exception:
                pass
            self._track_cb = None

    def _sub(self, event, handler):
        event += handler
        self._battle_subs.append((event, handler))

    def _unsubscribe_battle(self):
        while self._battle_subs:
            event, handler = self._battle_subs.pop()
            try:
                event -= handler
            except Exception:
                pass

    def on_period(self, period, end_time, length, additional=None):
        tl = self.timeline
        if tl is None:
            return
        tl.add('period', period=period, name=self._names.get('period', {}).get(period),
               end_time=end_time, length=length)
        if period == 3 and end_time and length:  # ARENA_PERIOD.BATTLE
            tl.battle_start = round(end_time - length, 2)

    def _count(self, key):
        self._counts[key] = self._counts.get(key, 0) + 1

    def on_vehicle_shot(self, vehicle_id, *rest):
        tl = self.timeline
        if tl is not None:
            self._count('shot_mine' if vehicle_id == tl.meta['player_vehicle_id'] else 'shot_other')
            tl.add('shot', vehicle=vehicle_id)

    def on_vehicle_killed(self, victim_id, killer_id, equipment_id, reason_id, *rest):
        if self.timeline is not None:
            self._count('kill')
            self.timeline.add('kill', victim=victim_id, killer=killer_id, reason=reason_id,
                              equipment=equipment_id or None)

    def on_vehicle_health(self, vehicle_id, attacker_id, damage):
        if self.timeline is not None:
            self._count('health')
            self.timeline.add('health', vehicle=vehicle_id, attacker=attacker_id, damage=damage)

    def on_shells_added(self, int_cd, descriptor, quantity, quantity_in_clip, *rest):
        self._shells[int_cd] = quantity

    def on_shells_updated(self, int_cd, quantity, quantity_in_clip, result):
        tl = self.timeline
        if tl is None:
            return
        prev = self._shells.get(int_cd)
        self._shells[int_cd] = quantity
        if prev is None:
            self._count('ammo_no_baseline')
        elif 0 <= quantity < prev:
            self._count('ammo_used')
            tl.add('ammo', shell=int_cd, count=prev - quantity, left=quantity, clip=quantity_in_clip)

    def on_vehicle_feedback(self, event_id, vehicle_id, value):
        tl = self.timeline
        if tl is None or event_id not in self._marker_hits:
            return
        self._count('my_hit')
        damage = None
        if isinstance(value, (tuple, list)) and len(value) > 1:
            damage = value[1]
        tl.add('my_hit', target=vehicle_id, result=self._names.get('feedback', {}).get(event_id, event_id),
               damage=damage)

    def on_player_feedback(self, events):
        tl = self.timeline
        if tl is None:
            return
        names = self._names.get('feedback', {})
        for ev in events or []:
            try:
                kind = ev.getType()
                self._count('feedback')
                row = {'type': names.get(kind, kind), 'target': ev.getTargetID(), 'count': ev.getCount()}
                extra = ev.getExtra()
                if isinstance(extra, (int, long, float)):
                    row['value'] = extra
                elif extra is not None:
                    for attr in ('getDamage', 'getAttackReasonID', 'getSecondaryAttackReasonID', 'getShellType',
                                 'isShellGold', 'isBurst', 'getCritsCount', 'isVisible', 'isDirect',
                                 'getTargetsAmount', 'isRoleAction'):
                        value = getattr(extra, attr, None)
                        if value is None:
                            continue
                        try:
                            value = value() if callable(value) else value
                        except Exception:
                            continue
                        key = attr[3:] if attr.startswith('get') else attr
                        row[key[0].lower() + key[1:]] = value
                tl.add('feedback', **row)
            except Exception:
                log_exc('on_player_feedback')

    # --- battle results ------------------------------------------------------

    def on_avatar_results(self, is_player_vehicle, results):
        if not is_player_vehicle or _is_replay_playing():
            return
        try:
            self.save_results(results, 'battle')
        except Exception:
            log_exc('on_avatar_results')

    def on_account_show_gui(self, *args):
        BigWorld.callback(3.0, self._flush_notes)
        self._subscribe_results_service()
        if self.pending:
            self._schedule_fetch(_FETCH_FIRST_DELAY)

    def _subscribe_results_service(self):
        # Re-subscribed on every return to the hangar: the client clears some
        # event managers on logout/login, which silently drops subscribers.
        self._unsubscribe_results_service()
        try:
            from helpers import dependency
            from skeletons.gui.battle_results import IBattleResultsService
            service = dependency.instance(IBattleResultsService)
            service.onResultPosted += self.on_result_posted
            self._results_service = service
        except Exception:
            log_exc('subscribe battle results service')
        try:
            # The server's "battle results" message (the one in the notification center):
            # it comes as soon as the results of a battle the player left are ready.
            from chat_shared import SYS_MESSAGE_TYPE
            from messenger.proto.events import g_messengerEvents
            self._battle_results_msg_type = SYS_MESSAGE_TYPE.battleResults.index()
            channel = g_messengerEvents.serviceChannel
            channel.onChatMessageReceived += self.on_service_message
            self._service_channel = channel
        except Exception:
            log_exc('subscribe service channel')

    def _unsubscribe_results_service(self):
        service, self._results_service = self._results_service, None
        if service is not None:
            try:
                service.onResultPosted -= self.on_result_posted
            except Exception:
                pass
        channel, self._service_channel = self._service_channel, None
        if channel is not None:
            try:
                channel.onChatMessageReceived -= self.on_service_message
            except Exception:
                pass

    def on_service_message(self, client_id, message, *rest):
        try:
            if message is None or getattr(message, 'type', None) != self._battle_results_msg_type:
                return
            data = getattr(message, 'data', None) or {}
            arena_id = data.get('arenaUniqueID')
            if arena_id:
                self._fetch_now(unicode(arena_id), 'results ready message')
        except Exception:
            log_exc('on_service_message')

    def on_result_posted(self, reusable_info, *rest):
        # The player opened a results window: the results are in the client's cache now.
        try:
            arena_id = getattr(reusable_info, 'arenaUniqueID', None)
            if arena_id:
                self._fetch_now(unicode(arena_id), 'results window')
        except Exception:
            log_exc('on_result_posted')

    def _fetch_now(self, arena_id, why):
        if arena_id in self.saved:
            return
        log('fetching arena=%s now: %s', arena_id, why)
        item = self.pending.setdefault(arena_id, {'tries': 0, 'next_at': 0, 'since': time.time()})
        item['next_at'] = 0
        self._schedule_fetch(1.0)

    def _cancel_fetch_cb(self):
        if self._fetch_cb is not None:
            try:
                BigWorld.cancelCallback(self._fetch_cb)
            except Exception:
                pass
        self._fetch_cb = None
        self._fetch_cb_at = None

    def _schedule_fetch(self, delay):
        if self._fetching is not None:
            return
        at = time.time() + delay
        if self._fetch_cb is not None:
            if self._fetch_cb_at is not None and self._fetch_cb_at <= at:
                return  # an earlier fetch is already scheduled
            self._cancel_fetch_cb()
        self._fetch_cb_at = at
        self._fetch_cb = BigWorld.callback(delay, self._fetch_next)

    def _fetch_next(self):
        self._fetch_cb = None
        self._fetch_cb_at = None
        if self._fetching is not None or not self.pending:
            return
        cache = getattr(BigWorld.player(), 'battleResultsCache', None)
        if cache is None:
            return  # not in the hangar; resumes on onAccountShowGUI
        if _cache_is_busy(cache):
            # the client is already waiting for some results (maybe the player's own click)
            self._schedule_fetch(_FETCH_BUSY_RETRY)
            return
        now = time.time()
        due = [(item['next_at'], arena_id) for arena_id, item in self.pending.items()
               if item['tries'] < _FETCH_MAX_TRIES]
        if not due:
            return
        next_at, arena_id = min(due)
        if next_at > now:
            self._schedule_fetch(next_at - now)
            return
        if arena_id in self.saved:
            self.pending.pop(arena_id, None)
            self._schedule_fetch(0.1)
            return
        self._fetching = arena_id
        token = self._fetch_token = object()
        BigWorld.callback(_FETCH_TIMEOUT, lambda: self._fetch_timeout(token, arena_id))
        try:
            cache.get(long(arena_id), lambda code, results: self._on_fetched(arena_id, code, results, token))
        except Exception:
            self._fetching = None
            log_exc('battleResultsCache.get %s' % arena_id)
            self._fetch_failed(arena_id, 'exception')

    def _fetch_timeout(self, token, arena_id):
        if self._fetch_token is token and self._fetching == arena_id:
            self._fetching = None
            self._fetch_token = None
            self._fetch_failed(arena_id, 'timeout')
            if self.pending:
                self._schedule_fetch(_FETCH_GAP)

    def _on_fetched(self, arena_id, code, results, token=None):
        if token is not None and token is not self._fetch_token:
            # a late answer after the timeout: still use the results if they came
            if results and unicode(arena_id) not in self.saved:
                self.save_results(results, 'hangar')
            return
        self._fetch_token = None
        self._fetching = None
        try:
            if results:
                self.pending.pop(arena_id, None)
                self.save_results(results, 'hangar')
            else:
                self._fetch_failed(arena_id, code)
        except Exception:
            log_exc('_on_fetched')
            self._fetch_failed(arena_id, 'exception')
        if self.pending:
            self._schedule_fetch(_FETCH_GAP)

    def _fetch_failed(self, arena_id, code):
        item = self.pending.get(arena_id)
        if item is None:
            return
        item['tries'] += 1
        self.state['tries'][arena_id] = self.state['tries'].get(arena_id, 0) + 1
        if code == _RES_NOT_AVAILABLE and time.time() - item.get('since', time.time()) > _GONE_AFTER:
            # the server no longer has these results (e.g. they were already shown and the game restarted)
            del self.pending[arena_id]
            self.state['tries'][arena_id] = _FETCH_MAX_TOTAL_TRIES
            self.writer.submit('save state', storage.save_state, {'tries': dict(self.state['tries'])})
            log('results for arena=%s are no longer on the server (code=%s); only the timeline is kept', arena_id, code)
            if self.cfg.get('notify', True):
                self._note(u'BattleSync: результати одного бою вже недоступні на сервері WG, збережено лише хронологію')
            return
        self.writer.submit('save state', storage.save_state, {'tries': dict(self.state['tries'])})
        delay = _retry_delay(item['tries'])
        item['next_at'] = time.time() + delay
        if item['tries'] >= _FETCH_MAX_TRIES:
            log('results for arena=%s: no results after %d tries this session (code=%s); will retry after restart',
                arena_id, item['tries'], code)
        else:
            log('results for arena=%s not ready (code=%s, try %d), next try in %ds', arena_id, code, item['tries'], delay)

    def save_results(self, results, source):
        if not self.cfg.get('enabled', True) or not isinstance(results, dict):
            return
        arena_id = unicode(results.get('arenaUniqueID'))
        self.pending.pop(arena_id, None)
        if arena_id in self.saved:
            return
        common = results.get('common') or {}
        bonus = common.get('bonusType')
        if self.cfg.get('battle_types') == 'random' and bonus != _REGULAR:
            log('skipped arena=%s: bonus type %s is not random', arena_id, bonus)
            self.saved.add(arena_id)
            self.writer.submit('write skip marker', storage.write_skip_marker, arena_id, 'bonus_type=%s' % bonus)
            return
        raw = to_jsonable(results)
        account_id = account_id_of(raw)
        lookups = self._lookups(raw)
        ctx = {
            'source': source,
            'captured_at': int(time.time()),
            'mod': '%s %s' % (storage.MOD_ID, storage.MOD_VERSION),
            'client': self._client_version(),
            'server': self._server_name(),
        }
        normalized = normalize(raw, lookups, ctx)
        normalized['economy']['screen'] = self._screen_economy(results)
        tl = None
        if self.timeline is not None and self.timeline.arena_id == arena_id:
            tl = self.timeline.snapshot()
        self.saved.add(arena_id)
        send = self.sender.wake if self.sender is not None else None
        self.writer.submit('write battle %s' % arena_id, _job_write_battle, arena_id, account_id, raw, normalized, tl, send)
        tank = normalized.get('tank') or {}
        m = (normalized.get('battle') or {}).get('map') or {}
        label = u'%s, %s' % (tank.get('short_name') or tank.get('tank_id'), m.get('display') or m.get('name') or m.get('id'))
        self._labels[u'%s_%s' % (arena_id, account_id)] = label
        if self.cfg.get('notify', True) and send is None:
            self._note(u'BattleSync: бій збережено локально (%s)' % label)

    # --- lookups the normalizer cannot do on its own -------------------------

    def _lookups(self, raw):
        common = raw.get('common') or {}
        cds = set()
        for entries in (raw.get('vehicles') or {}).values():
            for e in entries if isinstance(entries, list) else [entries]:
                if isinstance(e, dict) and e.get('typeCompDescr'):
                    cds.add(e['typeCompDescr'])
        for key, section in (raw.get('personal') or {}).items():
            if key != 'avatar' and isinstance(section, dict) and section.get('typeCompDescr'):
                cds.add(section['typeCompDescr'])
        vehicles = {}
        for cd in cds:
            info = self._vehicle_info(cd)
            if info:
                vehicles[unicode(cd)] = info
        out = {
            'vehicles': vehicles,
            'map': self._map_info(common.get('arenaTypeID')),
            'bonus_type_name': self._names.get('bonus', {}).get(common.get('bonusType')),
            'gui_type_name': self._names.get('gui', {}).get(common.get('guiType')),
            'finish_reason_name': self._names.get('finish', {}).get(common.get('finishReason')),
            'achievements': self._names.get('records', {}),
            'crit_names': self._crit_names(),
        }
        return to_jsonable(out)

    def _crit_names(self):
        try:
            from items.vehicles import VEHICLE_DEVICE_TYPE_NAMES, VEHICLE_TANKMAN_TYPE_NAMES
            return {'devices': list(VEHICLE_DEVICE_TYPE_NAMES), 'tankmen': list(VEHICLE_TANKMAN_TYPE_NAMES)}
        except Exception:
            log_exc('crit names')
            return None

    def _screen_economy(self, results):
        """Totals as the post-battle screen shows them, computed by the client's own code."""
        try:
            import copy
            from gui.battle_results.reusable import createReusableInfo
            from gui.battle_results.pbs_helpers import economics
            info = createReusableInfo(copy.deepcopy(results))
            if info is None:
                return None
            money = economics.getDirectMoneyRecords(info)
            premium = bool(info.personal.hasAnyPremium)
            account = money.premiumAccountValue if premium else money.baseAccountValue
            add = money.additionalValue
            earned = account.getRecord('credits', 'originalCreditsToDraw', 'originalCreditsToDrawSquad')
            repair = add.getRecord('autoRepairCost') if add is not None else 0
            ammo = add.getRecord('autoLoadCredits') if add is not None else 0
            equip = add.getRecord('autoEquipCredits') if add is not None else 0
            return to_jsonable({
                'premium': premium,
                'credits_earned': earned,
                'cost_repair': repair,
                'cost_ammo': ammo,
                'cost_equipment': equip,
                'credits_total': earned - abs(repair) - abs(ammo) - abs(equip),
                'xp': economics.getTotalXPToShow(info),
                'free_xp': economics.getTotalFreeXPToShow(info),
                'crystal': economics.getTotalCrystalsToShow(info),
            })
        except Exception:
            log_exc('screen economy')
            return None

    def _vehicle_info(self, cd):
        try:
            from items import vehicles
            import nations
            _, nation_id, innation_id = vehicles.parseIntCompactDescr(int(cd))
            vt = vehicles.g_cache.vehicle(nation_id, innation_id)
            return {
                'name': vt.name,
                'user_name': vt.userString,
                'short_name': vt.shortUserString,
                'tier': vt.level,
                'class': vehicles.getVehicleClassFromVehicleType(vt),
                'nation': nations.NAMES[nation_id],
            }
        except Exception:
            log_exc('vehicle info %s' % cd)
            return None

    def _map_info(self, arena_type_id):
        out = {'id': arena_type_id}
        try:
            import ArenaType
            at = ArenaType.g_cache.get(arena_type_id)
            if at is not None:
                out['name'] = getattr(at, 'geometryName', None)
                out['display'] = getattr(at, 'name', None)
                out['gameplay'] = getattr(at, 'gameplayName', None)
        except Exception:
            log_exc('map info %s' % arena_type_id)
        return out

    def _server_name(self):
        try:
            from helpers import dependency
            from skeletons.connection_mgr import IConnectionManager
            return dependency.instance(IConnectionManager).serverUserName
        except Exception:
            return None

    def _client_version(self):
        try:
            from helpers import getFullClientVersion
            return getFullClientVersion()
        except Exception:
            return None

    # --- hangar notifications ------------------------------------------------

    def _note(self, text):
        self._pending_notes.append(text)
        if type(BigWorld.player()).__name__ == 'PlayerAccount':
            BigWorld.callback(0.5, self._flush_notes)

    def _flush_notes(self):
        if type(BigWorld.player()).__name__ != 'PlayerAccount':
            return
        notes, self._pending_notes = self._pending_notes, []
        if not notes:
            return
        try:
            from gui import SystemMessages
            if len(notes) > 3:
                notes = notes[:2] + [u'BattleSync: і ще %d бої(в)' % (len(notes) - 2)]
            for text in notes:
                SystemMessages.pushMessage(text, type=SystemMessages.SM_TYPE.Information)
        except Exception:
            log_exc('push notification')


_instance = None


def init():
    global _instance
    try:
        _instance = BattleSync()
        _instance.start()
    except Exception:
        log_exc('init')


def fini():
    global _instance
    if _instance is not None:
        try:
            _instance.stop()
        except Exception:
            log_exc('fini')
        _instance = None
