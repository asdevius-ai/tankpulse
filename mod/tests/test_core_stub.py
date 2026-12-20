# -*- coding: utf-8 -*-
"""Runs core.py against stubbed client modules (Python 2.7, no game).

    C:\\Python27\\python.exe -E -s mod/tests/test_core_stub.py

Covers both result paths (in battle and in the hangar), the timeline, the
hangar fetch with retries, pending battles across a restart, and the files
written to disk. It runs in a temporary folder that stands in for the game
folder.
"""
import os
import shutil
import sys
import tempfile
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'src')


class Event(object):
    def __init__(self):
        self.handlers = []

    def __iadd__(self, h):
        self.handlers.append(h)
        return self

    def __isub__(self, h):
        self.handlers.remove(h)
        return self

    def __call__(self, *a, **k):
        for h in list(self.handlers):
            h(*a, **k)


def module(name, **attrs):
    m = types.ModuleType(name)
    m.__dict__.update(attrs)
    sys.modules[name] = m
    return m


class ShellType(int):
    """Like the client's BATTLE_LOG_SHELL_TYPES: an int with its own repr()."""

    def __repr__(self):
        return 'BATTLE_LOG_SHELL_TYPES.ARMOR_PIERCING'

    __str__ = __repr__


callbacks = {}
state = {'player': None, 'time': 1000.0, 'cb_id': 0}
entities = {}  # BigWorld.entities: vehicles in the player's area of interest


class Vec(object):
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z


def ent(x, z):
    return type('Vehicle', (), {'position': Vec(x, 3.0, z), 'isStarted': True})()


def _callback(delay, fn):
    state['cb_id'] += 1
    callbacks[state['cb_id']] = fn
    return state['cb_id']


def _cancel(cb_id):
    callbacks.pop(cb_id, None)


def run_callbacks(rounds=10):
    # Callbacks may schedule more callbacks (retries); run a bounded number of rounds.
    for _ in range(rounds):
        if not callbacks:
            return
        batch = sorted(callbacks.items())
        callbacks.clear()
        for _, fn in batch:
            fn()


def install_stubs():
    module('BigWorld', callback=_callback, cancelCallback=_cancel, entities=entities,
           serverTime=lambda: state['time'], player=lambda: state['player'])

    pe = type('PE', (), {})()
    for n in ('onBattleResultsReceived', 'onAvatarReady', 'onAvatarBecomeNonPlayer', 'onAccountShowGUI'):
        setattr(pe, n, Event())
    module('PlayerEvents', g_playerEvents=pe)

    class ARENA_BONUS_TYPE:
        REGULAR = 1
        TRAINING = 2

    class ARENA_GUI_TYPE:
        RANDOM = 1

    class FINISH_REASON:
        EXTERMINATION = 1

    class ARENA_PERIOD:
        WAITING, PREBATTLE, BATTLE, AFTERBATTLE = 1, 2, 3, 4

    module('constants', ARENA_BONUS_TYPE=ARENA_BONUS_TYPE, ARENA_GUI_TYPE=ARENA_GUI_TYPE,
           FINISH_REASON=FINISH_REASON, ARENA_PERIOD=ARENA_PERIOD)

    class FEEDBACK_EVENT_ID:
        PLAYER_DAMAGED_HP_ENEMY = 2
        VEHICLE_ARMOR_PIERCED = 18

    module('gui', SystemMessages=None)
    module('gui.battle_control')
    module('gui.battle_control.battle_constants', FEEDBACK_EVENT_ID=FEEDBACK_EVENT_ID, MARKER_HIT_EVENTS={18})
    pushed = []

    class SM_TYPE:
        Information = 'info'
    sm = module('gui.SystemMessages', SM_TYPE=SM_TYPE, pushMessage=lambda text, type=None: pushed.append(text))
    sys.modules['gui'].SystemMessages = sm
    module('dossiers2')
    module('dossiers2.custom')
    module('dossiers2.custom.records', DB_ID_TO_RECORD={72: ('achievements', 'medalKay')})

    shared = type('Shared', (), {})()
    shared.feedback = type('FB', (), {})()
    shared.feedback.onPlayerFeedbackReceived = Event()
    shared.feedback.onVehicleFeedbackReceived = Event()
    shared.ammo = type('AM', (), {})()
    shared.ammo.onShellsAdded = Event()
    shared.ammo.onShellsUpdated = Event()
    shared.ammo.getOrderedShellsLayout = lambda: []  # ammo not loaded yet at onAvatarReady
    provider = type('P', (), {'shared': shared})()
    conn = type('C', (), {'serverUserName': 'WOT EU3'})()
    results_service = type('RS', (), {})()
    results_service.onResultPosted = Event()

    def instance(iface):
        return {'conn': conn, 'brs': results_service}.get(iface, provider)

    module('helpers', dependency=module('helpers.dependency', instance=instance),
           getFullClientVersion=lambda: 'v.2.4.2.2 #1018')
    module('skeletons')
    module('skeletons.gui')
    module('skeletons.gui.battle_session', IBattleSessionProvider='bsp')
    module('skeletons.gui.battle_results', IBattleResultsService='brs')
    battle_results_type = type('MT', (), {'index': staticmethod(lambda: 7)})()
    module('chat_shared', SYS_MESSAGE_TYPE=type('SMT', (), {'battleResults': battle_results_type}))
    channel = type('SC', (), {})()
    channel.onChatMessageReceived = Event()
    module('messenger')
    module('messenger.proto')
    module('messenger.proto.events', g_messengerEvents=type('ME', (), {'serviceChannel': channel})())
    module('skeletons.connection_mgr', IConnectionManager='conn')

    class VT(object):
        name = 'uk:GB100_Manticore'
        userString = u'Manticore'
        shortUserString = u'Manticore'
        level = 10

    cache = type('Cache', (), {'vehicle': lambda self, n, i: VT()})()
    vehicles = module('items.vehicles', parseIntCompactDescr=lambda cd: (1, 1, cd >> 8), g_cache=cache,
                      getVehicleClassFromVehicleType=lambda vt: 'lightTank')
    module('items', vehicles=vehicles)
    module('nations', NAMES=('ussr', 'germany', 'usa', 'china', 'france', 'uk'))

    class AT(object):
        geometryName = '120_graf_zeppelin'
        name = u'Нордскар'
        gameplayName = 'ctf'
    module('ArenaType', g_cache={810: AT()})
    vehicles.VEHICLE_DEVICE_TYPE_NAMES = ('engine', 'ammoBay', 'fuelTank', 'radio', 'track', 'gun', 'turretRotator',
                                          'surveyingDevice')
    vehicles.VEHICLE_TANKMAN_TYPE_NAMES = ('commander', 'driver', 'radioman', 'gunner', 'loader')

    class Rec(object):
        def __init__(self, **v):
            self.v = v

        def getRecord(self, *names):
            return sum(self.v.get(n, 0) for n in names)

    class Money(object):
        premiumAccountValue = Rec(credits=90000, originalCreditsToDraw=1790)
        baseAccountValue = Rec(credits=60000)
        additionalValue = Rec(autoRepairCost=39063, autoLoadCredits=46800, autoEquipCredits=0)

    info = type('Info', (), {'personal': type('P', (), {'hasAnyPremium': True})()})()
    module('gui.battle_results')
    module('gui.battle_results.reusable', createReusableInfo=lambda r: info)
    module('gui.battle_results.pbs_helpers').economics = module(
        'gui.battle_results.pbs_helpers.economics', getDirectMoneyRecords=lambda i: Money(),
        getTotalXPToShow=lambda i: 795, getTotalFreeXPToShow=lambda i: 27, getTotalCrystalsToShow=lambda i: 5)
    return shared, pushed, results_service


def wait_for(path, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        if path() if callable(path) else os.path.exists(path):
            return True
        time.sleep(0.05)
    return False


def results(arena_id, bonus=1):
    return {
        'arenaUniqueID': arena_id,
        'common': {'arenaCreateTime': 1797782712, 'duration': 247, 'arenaTypeID': 810, 'bonusType': bonus,
                   'guiType': 1, 'winnerTeam': 1, 'finishReason': 1},
        'personal': {58961: {'accountDBID': 1001, 'typeCompDescr': 58961, 'team': 1, 'damageDealt': 1500,
                             'deathReason': -1, 'credits': 1, 'achievements': [72], 'outfit': '\xff\x01',
                             'details': {(11, 1105): {'damageDealt': 1500, 'targetKills': 1,
                                                      'crits': (1 << 4) | (1 << 12) | (1 << 25)}}},
                     'avatar': {'accountDBID': 1001}},
        'players': {1001: {'name': 'me', 'team': 1}, 2002: {'name': 'enemy', 'team': 2}},
        'vehicles': {10: [{'accountDBID': 1001, 'typeCompDescr': 58961, 'team': 1}],
                     11: [{'accountDBID': 2002, 'typeCompDescr': 1105, 'team': 2, 'deathReason': 0}]},
    }


def new_arena():
    arena = type('Arena', (), {})()
    for n in ('onPeriodChange', 'onVehicleKilled', 'onVehicleHealthChanged', 'onVehicleShot'):
        setattr(arena, n, Event())
    arena.period, arena.periodEndTime, arena.periodLength, arena.periodAdditionalInfo = 2, 1030.0, 30, None
    vtype = type('VType', (), {'compactDescr': 58961, 'name': 'germany:G168_KJpz_T_III'})()
    arena.vehicles = {10: {'vehicleType': type('Descr', (), {'type': vtype})(), 'isAlive': True, 'team': 1},
                      11: {'isAlive': True, 'team': 2}}
    arena.positions = {}
    arena.arenaType = type('ArenaType', (), {
        'geometryName': '10_hills', 'boundingBox': ((-500.0, -500.0), (500.0, 500.0)),
        'teamBasePositions': ({1: (-400.0, 300.0)}, {2: Vec(400.0, 0.0, -300.0)}),
        'teamSpawnPoints': (((-450.0, 0.0, 250.0),), ((450.0, 0.0, -250.0),)),
        'controlPoints': None})()
    return arena


def sample():
    sys.modules['battlesync.core']._instance._sample_positions()


def play_battle(shared, arena_id):
    """onAvatarReady + a few events; returns the arena stub."""
    from PlayerEvents import g_playerEvents
    arena = new_arena()
    state['player'] = type('PlayerAvatar', (), {'arena': arena, 'arenaUniqueID': arena_id, 'playerVehicleID': 10,
                                                'arenaTypeID': 810, 'arenaBonusType': 1})()
    state['time'] = 1000.0
    entities.clear()
    entities[10] = ent(0.0, 0.0)          # own tank
    arena.positions[11] = (100.0, 0.0, 200.0)  # an enemy on the minimap only
    g_playerEvents.onAvatarReady()        # samples once right away
    shared.ammo.onShellsAdded(111, None, 40, 1, None, False)  # ammo arrives after onAvatarReady
    state['time'] = 1031.0
    arena.onPeriodChange(3, 1930.0, 900, None)
    state['time'] = 1100.0
    entities[10] = ent(1.0, 1.0)  # moved less than 3 m: no point
    sample()
    state['time'] = 1100.2
    entities[10] = ent(2.0, 2.0)  # 1.4 m in 0.2 s: no point
    sample()
    state['time'] = 1100.5
    entities[10] = ent(50.0, 0.0)
    sample()
    state['time'] = 1101.0
    del arena.positions[11]       # the enemy is no longer spotted
    sample()
    state['time'] = 1100.5
    arena.onVehicleShot(10)
    shared.ammo.onShellsUpdated(111, 39, 0, 0)  # the first shot must be counted
    shared.feedback.onVehicleFeedbackReceived(18, 11, (0, 390))

    class Extra(object):
        def getDamage(self):
            return 390

        def getShellType(self):
            return ShellType(0)

    class FE(object):
        def getType(self):
            return 2

        def getTargetID(self):
            return 11

        def getCount(self):
            return 1

        def getExtra(self):
            return Extra()
    shared.feedback.onPlayerFeedbackReceived([FE()])
    arena.onVehicleHealthChanged(11, 10, 390)
    arena.onVehicleKilled(11, 10, 0, 0, 1)
    return arena


def to_hangar(account):
    from PlayerEvents import g_playerEvents
    state['player'] = account
    g_playerEvents.onAccountShowGUI({})


def main():
    game = tempfile.mkdtemp()
    os.makedirs(os.path.join(game, 'mods'))
    os.chdir(game)
    try:
        shared, pushed, results_service = install_stubs()
        sys.path.insert(0, SRC)
        from battlesync import core, storage
        from PlayerEvents import g_playerEvents

        # never send to the real server from tests (server_url is on by default)
        storage.write_atomic(storage.CONFIG_PATH, storage.dumps({'server_url': ''}))
        core.init()
        bs = core._instance
        assert os.path.exists(storage.CONFIG_PATH)

        # --- battle A: results arrive while still in battle ---
        A = 42266384115694161
        play_battle(shared, A)
        g_playerEvents.onBattleResultsReceived(True, results(A))
        g_playerEvents.onAvatarBecomeNonPlayer()
        norm_a = os.path.join(storage.BATTLES_DIR, '%s_1001.json' % A)
        assert wait_for(norm_a) and wait_for(norm_a.replace('.json', '.raw.json'))
        n = storage.read_json(norm_a)
        kinds = [e['e'] for e in n['timeline']['events']]
        assert kinds == ['period', 'period', 'shot', 'ammo', 'my_hit', 'feedback', 'health', 'kill'], kinds
        shot = [e for e in n['timeline']['events'] if e['e'] == 'shot'][0]
        assert shot['rt'] == 70.5 and shot['vehicle'] == 10, shot
        ammo = [e for e in n['timeline']['events'] if e['e'] == 'ammo'][0]
        assert ammo['count'] == 1 and ammo['left'] == 39, ammo
        assert n['timeline']['meta']['tank_id'] == 58961, n['timeline']['meta']
        # positions for the battle map: battle-relative time, [t] = gone from the minimap
        # (a point every 10 s even without moving: 1100 is 100 s after 1000)
        assert n['timeline']['tracks'] == {'10': [[-30.0, 0.0, 0.0], [70.0, 1.0, 1.0], [70.5, 50.0, 0.0]],
                                           '11': [[-30.0, 100.0, 200.0], [70.0, 100.0, 200.0], [71.0]]}, n['timeline']['tracks']
        geo = n['timeline']['meta']['map']
        assert geo['bbox'] == [-500.0, -500.0, 500.0, 500.0] and geo['name'] == '10_hills', geo
        assert geo['bases'] == [[[-400.0, 300.0]], [[400.0, -300.0]]], geo
        assert geo['spawns'] == [[[-450.0, 250.0]], [[450.0, -250.0]]], geo
        assert n['timeline']['meta']['track_points'] == 5
        assert n['timeline']['meta']['tank_name'] == 'germany:G168_KJpz_T_III'
        assert n['me']['crits'] == 3 and n['me']['crit_targets'] == 1, n['me']
        assert n['targets'][0]['crits'] == {'count': 3, 'critical_devices': ['track'],
                                            'destroyed_devices': ['engine'], 'destroyed_tankmen': ['driver']}, n['targets'][0]
        assert n['economy']['screen']['credits_total'] == 91790 - 39063 - 46800, n['economy']['screen']
        assert n['economy']['screen']['xp'] == 795
        fb = [e for e in n['timeline']['events'] if e['e'] == 'feedback'][0]
        assert fb['type'] == 'PLAYER_DAMAGED_HP_ENEMY' and fb['damage'] == 390, fb
        assert fb['shellType'] == 'ARMOR_PIERCING', fb  # enum written as its name, valid JSON
        assert n['tank']['name'] == 'uk:GB100_Manticore' and n['battle']['map']['display'] == u'Нордскар'
        assert n['battle']['bonus_type_name'] == 'REGULAR'
        assert n['progress']['achievements'][0]['name'] == 'achievements/medalKay'
        assert n['captured']['source'] == 'battle' and n['captured']['server'] == 'WOT EU3'
        raw = storage.read_json(norm_a.replace('.json', '.raw.json'))
        assert raw['arenaUniqueID'] == '42266384115694161'
        assert raw['personal']['58961']['outfit'] == {'__b64__': '/wE='}
        assert bs.pending == {}

        # the notification waits for the hangar
        assert pushed == []

        class Cache(object):
            calls = []
            ready = set()

            def __init__(self):
                self._BattleResultsCache__waiting = False

            def get(self, arena_id, cb):
                Cache.calls.append(arena_id)
                if arena_id in Cache.ready:
                    cb(1, results(arena_id))
                else:
                    cb(-1, None)  # not ready yet
        cache = Cache()
        account = type('PlayerAccount', (), {'battleResultsCache': cache})()
        to_hangar(account)
        run_callbacks(1)
        assert len(pushed) == 1 and u'Нордскар' in pushed[0], pushed

        # --- battle B: left early, results come later in the hangar ---
        B = 2347749380580701769
        play_battle(shared, B)
        g_playerEvents.onAvatarBecomeNonPlayer()
        assert wait_for(storage.timeline_path(u'%s' % B))
        assert u'%s' % B in bs.pending
        # left early: no polling while the battle may still run (the results-ready message comes first)
        assert bs.pending[u'%s' % B]['next_at'] > time.time() + 15 * 60, bs.pending
        bs.pending[u'%s' % B]['next_at'] = 0  # the fallback time has come
        # the client is busy with the player's own request (net.openwg fix's attribute name)
        cache._FixedBattleResultsCache__waiting = True
        to_hangar(account)
        run_callbacks(1)
        assert Cache.calls == [], Cache.calls
        cache._FixedBattleResultsCache__waiting = False
        run_callbacks(1)
        assert Cache.calls == [B], Cache.calls  # not ready: retry scheduled
        assert bs.pending[u'%s' % B]['tries'] == 1
        Cache.ready.add(B)
        bs.pending[u'%s' % B]['next_at'] = 0
        run_callbacks(3)
        assert Cache.calls == [B, B], Cache.calls
        assert storage.load_state()['tries'] in ({}, {u'%s' % B: 1})  # writer thread may still be saving
        norm_b = os.path.join(storage.BATTLES_DIR, '%s_1001.json' % B)
        assert wait_for(norm_b)
        n2 = storage.read_json(norm_b)
        assert n2['captured']['source'] == 'hangar'
        assert [e['e'] for e in n2['timeline']['events']][2] == 'shot'  # timeline joined from disk
        assert bs.pending == {}

        # --- restart with a pending battle C (legacy 0.1.0 timeline file) ---
        C = 2346304046776193073
        with open(storage.timeline_path(u'%s' % C), 'wb') as f:
            f.write('{"events":[{"e":"feedback","shellType":BATTLE_LOG_SHELL_TYPES.HOLLOW_CHARGE,"t":1.0}],'
                    '"meta":{"battle_start_server_time":0.5}}')
        D = 2346304046776190000
        play_battle(shared, D)  # the game "crashes" here: no onAvatarBecomeNonPlayer
        assert wait_for(storage.timeline_path(u'%s' % D))
        bs.timeline = None
        bs._unsubscribe_battle()
        core.fini()
        core.init()
        bs = core._instance
        assert u'%s' % A in bs.saved and u'%s' % B in bs.saved
        assert sorted(bs.pending) == sorted([u'%s' % C, u'%s' % D]), bs.pending
        del bs.pending[u'%s' % D]
        to_hangar(account)
        # the player opens C's results window: the mod fetches right away from the cache
        Cache.ready.add(C)
        results_service.onResultPosted(type('RI', (), {'arenaUniqueID': C})(), None, None)
        run_callbacks(3)
        norm_c = os.path.join(storage.BATTLES_DIR, '%s_1001.json' % C)
        assert wait_for(norm_c)
        n3 = storage.read_json(norm_c)
        assert n3['timeline']['events'][0]['shellType'] == 'HOLLOW_CHARGE'
        assert n3['timeline']['events'][0]['rt'] == 0.5

        # --- a request whose callback never comes is timed out ---
        E = 2346304046776191111
        bs.pending[u'%s' % E] = {'tries': 0, 'next_at': 0}
        lost = []
        cache.get = lambda arena_id, cb: lost.append(cb)  # the callback is dropped
        bs._schedule_fetch(0)
        run_callbacks(2)
        assert bs._fetching is None and bs.pending[u'%s' % E]['tries'] == 1, (bs._fetching, bs.pending)
        del cache.get
        del bs.pending[u'%s' % E]

        # --- RES_NOT_AVAILABLE: retried for a recent battle, given up for an old one ---
        F, G = 2346304046776192222, 2346304046776193333
        bs.pending[u'%s' % F] = {'tries': 0, 'next_at': 0, 'since': time.time() - 60}
        bs.pending[u'%s' % G] = {'tries': 0, 'next_at': 0, 'since': time.time() - 3600}
        cache.get = lambda arena_id, cb: cb(-10, None)
        del pushed[:]
        bs._schedule_fetch(0)
        run_callbacks(4)
        assert u'%s' % F in bs.pending and bs.pending[u'%s' % F]['tries'] == 1, bs.pending
        assert u'%s' % G not in bs.pending, bs.pending
        assert bs.state['tries'][u'%s' % G] == core._FETCH_MAX_TOTAL_TRIES
        assert [p for p in pushed if u'недоступні' in p], pushed
        del cache.get
        del bs.pending[u'%s' % F]

        # --- the results service subscription is renewed, not duplicated ---
        to_hangar(account)
        to_hangar(account)
        assert len(results_service.onResultPosted.handlers) == 1
        from messenger.proto.events import g_messengerEvents
        assert len(g_messengerEvents.serviceChannel.onChatMessageReceived.handlers) == 1

        # --- the server's "battle results" message triggers an immediate fetch ---
        H = 2346304046776194444
        bs.pending[u'%s' % H] = {'tries': 3, 'next_at': time.time() + 300, 'since': time.time()}
        Cache.ready.add(H)
        msg = lambda t, a: type('Msg', (), {'type': t, 'data': {'arenaUniqueID': a}})()
        g_messengerEvents.serviceChannel.onChatMessageReceived(1, msg(8, H))  # another message type: ignored
        g_messengerEvents.serviceChannel.onChatMessageReceived(2, None)
        assert bs.pending[u'%s' % H]['next_at'] > time.time()
        g_messengerEvents.serviceChannel.onChatMessageReceived(3, msg(7, H))
        run_callbacks(2)
        assert wait_for(os.path.join(storage.BATTLES_DIR, '%s_1001.json' % H))
        assert u'%s' % H not in bs.pending

        # --- 'random' filter skips other battle types ---
        bs.cfg['battle_types'] = 'random'
        g_playerEvents.onBattleResultsReceived(True, results(555, bonus=2))
        assert wait_for(os.path.join(storage.BATTLES_DIR, '555_skipped.json'))  # remembered across restarts
        assert [x for x in os.listdir(storage.BATTLES_DIR) if x.startswith('555_')] == ['555_skipped.json']

        # --- replay playback is never recorded ---
        sys.modules['BattleReplay'] = module('BattleReplay', g_replayCtrl=type('R', (), {'isPlaying': True})())
        bs.cfg['battle_types'] = 'all'
        g_playerEvents.onAvatarReady()
        assert bs.timeline is None
        g_playerEvents.onBattleResultsReceived(True, results(777))
        time.sleep(0.3)
        assert not [x for x in os.listdir(storage.BATTLES_DIR) if x.startswith('777_')]
        del sys.modules['BattleReplay']

        # --- sending: saved battles are backfilled, a new battle is sent right away ---
        sys.path.insert(0, HERE)
        from test_sender import Server
        srv = Server()
        try:
            core.fini()
            storage.write_atomic(storage.CONFIG_PATH, storage.dumps({'server_url': srv.url}))
            core.init()
            bs = core._instance
            assert bs.sender is not None
            saved = [x for x in os.listdir(storage.BATTLES_DIR)
                     if x.endswith('.json') and not x.endswith('.raw.json') and not x.endswith('_skipped.json')]
            assert wait_for(lambda: len(srv.battles) == len(saved)), (srv.battles.keys(), saved)
            del pushed[:]
            to_hangar(account)
            time.sleep(0.1)
            run_callbacks(3)
            assert [p for p in pushed if u'відправлено боїв: %d' % len(saved) in p], pushed
            del pushed[:]
            J = 2346304046776195555
            g_playerEvents.onBattleResultsReceived(True, results(J))
            assert wait_for(lambda: (u'%s' % J, 1001) in srv.battles)
            time.sleep(0.1)
            run_callbacks(3)
            assert [p for p in pushed if u'бій відправлено (' in p], pushed
            assert not [p for p in pushed if u'локально' in p], pushed
            sent_body = srv.battles[(u'%s' % J, 1001)]
            assert sent_body['summary']['damage'] == 1500 and sent_body['summary']['bonus_type'] == 1, sent_body['summary']
            assert len(srv.battles) == len(saved) + 1  # nothing sent twice
            # the site does not track the player: one notice, the battle stays on disk
            srv.mode = 'not_tracked'
            del pushed[:]
            L = 2346304046776197777
            g_playerEvents.onBattleResultsReceived(True, results(L))
            assert wait_for(lambda: srv.requests > len(saved) + 1)
            time.sleep(0.1)
            run_callbacks(3)
            assert [p for p in pushed if u'не відстежує' in p], pushed
            assert os.path.exists(os.path.join(storage.BASE_DIR, 'outbox', '%s_1001.json' % L))
        finally:
            srv.close()

        core.fini()
        time.sleep(0.2)
        log = open(storage.LOG_PATH).read()
        assert 'ERROR' not in log, log

        # --- if the sender cannot be imported in the game, local saving still works ---
        for name in [m for m in sys.modules if m == 'battlesync' or m.startswith('battlesync.')]:
            del sys.modules[name]
        sys.modules['urllib2'] = None  # "import urllib2" now fails
        try:
            from battlesync import core as core2, storage as storage2
            assert core2.sender is None
            storage2.write_atomic(storage2.CONFIG_PATH, storage2.dumps({'server_url': 'https://x.test'}))
            core2.init()
            assert core2._instance.sender is None
            K = 2346304046776196666
            g_playerEvents.onBattleResultsReceived(True, results(K))
            assert wait_for(os.path.join(storage2.BATTLES_DIR, '%s_1001.json' % K))
            core2.fini()
            assert 'sending is unavailable (import)' in open(storage2.LOG_PATH).read()
        finally:
            del sys.modules['urllib2']
        print('core stub test: ok')
    except Exception:
        try:
            print(open(os.path.join(game, 'mods', 'configs', 'asdev1us.battlesync', 'battlesync.log')).read())
        except Exception:
            pass
        raise
    finally:
        os.chdir(HERE)
        shutil.rmtree(game, ignore_errors=True)


if __name__ == '__main__':
    main()
