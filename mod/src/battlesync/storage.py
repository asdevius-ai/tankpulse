# -*- coding: utf-8 -*-
"""Paths, config, own log file and the background writer thread.

No game imports: file and JSON work only. Everything that touches the disk
runs on one daemon thread, so the game's main thread never waits for I/O.
"""
import io
import json
import os
import re
import threading
import time
import traceback
from Queue import Queue, Empty

MOD_ID = 'asdev1us.battlesync'
MOD_VERSION = '0.4.0'

DEFAULT_CONFIG = {
    'enabled': True,
    # 'all' or 'random' (arenaBonusType 1, the only type the site counts)
    'battle_types': 'all',
    # hangar notification after a battle is saved
    'notify': True,
    # where battles are sent; empty = keep them on disk only
    'server_url': 'https://wn8-tracker.koshyk-connector.workers.dev',
    # BattleSync tokens from the TankPulse account page, one per game account:
    # {"<account_id>": "bs1_..."}. Needed only for accounts linked to a TankPulse profile.
    'account_tokens': {},
    # Only for the isolated test server: its access key, sent as X-Stage-Key. Leave empty.
    'stage_key': '',
    'debug': False,
}

_TOKEN = re.compile(r'^bs1_[A-Za-z0-9_-]{43}$')
_STAGE_KEY = re.compile(r'^[!-~]{32,256}$')

_LOG_MAX_BYTES = 2 * 1024 * 1024


def game_root():
    cwd = os.getcwd()
    if os.path.isdir(os.path.join(cwd, 'mods')):
        return cwd
    parent = os.path.dirname(cwd)
    if os.path.isdir(os.path.join(parent, 'mods')):
        return parent
    return cwd


BASE_DIR = os.path.join(game_root(), 'mods', 'configs', MOD_ID)
CONFIG_PATH = os.path.join(BASE_DIR, 'config.json')
LOG_PATH = os.path.join(BASE_DIR, 'battlesync.log')
BATTLES_DIR = os.path.join(BASE_DIR, 'battles')
TIMELINE_DIR = os.path.join(BASE_DIR, 'timeline')


def _ensure_dirs():
    for d in (BASE_DIR, BATTLES_DIR, TIMELINE_DIR):
        if not os.path.isdir(d):
            try:
                os.makedirs(d)
            except OSError:
                pass


_ensure_dirs()

_log_lock = threading.Lock()


def log(msg, *args):
    try:
        if args:
            msg = msg % args
        if isinstance(msg, unicode):
            msg = msg.encode('utf-8')
        line = '%s %s\n' % (time.strftime('%Y-%m-%d %H:%M:%S'), msg)
        with _log_lock:
            try:
                if os.path.getsize(LOG_PATH) > _LOG_MAX_BYTES:
                    old = LOG_PATH + '.1'
                    if os.path.exists(old):
                        os.remove(old)
                    os.rename(LOG_PATH, old)
            except OSError:
                pass
            with open(LOG_PATH, 'ab') as f:
                f.write(line)
    except Exception:
        pass


def log_exc(where):
    log('ERROR in %s:\n%s', where, traceback.format_exc())


def dumps(obj, pretty=False):
    if pretty:
        s = json.dumps(obj, ensure_ascii=False, indent=1, sort_keys=True)
    else:
        s = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
    if isinstance(s, unicode):
        s = s.encode('utf-8')
    json.loads(s.decode('utf-8'))  # never write a file that is not valid JSON
    return s


def write_atomic(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    if os.path.exists(path):
        os.remove(path)
    os.rename(tmp, path)


_UNQUOTED_ENUM = re.compile(r'(:\s*)([A-Z][A-Z0-9_]*\.)([A-Z][A-Z0-9_]*)(?=\s*[,}\]])')


def read_json(path):
    with io.open(path, 'rb') as f:
        text = f.read().decode('utf-8')
    try:
        return json.loads(text)
    except ValueError:
        # files from 0.1.0 have client enums written unquoted, e.g. BATTLE_LOG_SHELL_TYPES.ARMOR_PIERCING
        return json.loads(_UNQUOTED_ENUM.sub(r'\1"\3"', text))


def load_config():
    cfg = dict(DEFAULT_CONFIG)
    try:
        if os.path.exists(CONFIG_PATH):
            user = read_json(CONFIG_PATH)
            if isinstance(user, dict):
                cfg.update(user)
                missing = [k for k in DEFAULT_CONFIG if k not in user]
                if missing:
                    full = dict(DEFAULT_CONFIG)
                    full.update(user)
                    write_atomic(CONFIG_PATH, dumps(full, pretty=True))
        else:
            write_atomic(CONFIG_PATH, dumps(DEFAULT_CONFIG, pretty=True))
    except Exception:
        log_exc('load_config (using defaults)')
    return cfg


STATE_PATH = os.path.join(BASE_DIR, 'state.json')


def load_state():
    state = {'tries': {}}
    try:
        if os.path.exists(STATE_PATH):
            data = read_json(STATE_PATH)
            if isinstance(data, dict) and isinstance(data.get('tries'), dict):
                state['tries'] = data['tries']
    except Exception:
        log_exc('load_state')
    return state


def save_state(state):
    write_atomic(STATE_PATH, dumps(state))


def write_skip_marker(arena_id, reason):
    path = os.path.join(BATTLES_DIR, '%s_skipped.json' % arena_id)
    write_atomic(path, dumps({'arena_unique_id': arena_id, 'skipped': reason}))


def battle_paths(arena_id, account_id):
    stem = '%s_%s' % (arena_id, account_id)
    return (os.path.join(BATTLES_DIR, stem + '.json'),
            os.path.join(BATTLES_DIR, stem + '.raw.json'))


def timeline_path(arena_id):
    return os.path.join(TIMELINE_DIR, '%s.json' % arena_id)


def saved_arena_ids():
    out = set()
    try:
        for name in os.listdir(BATTLES_DIR):
            if name.endswith('.json') and not name.endswith('.raw.json'):
                out.add(name.split('_', 1)[0])
    except OSError:
        pass
    return out


class Writer(object):
    """One daemon thread that runs file jobs in order."""

    def __init__(self):
        self._q = Queue()
        self._thread = threading.Thread(target=self._run, name='battlesync-writer')
        self._thread.daemon = True
        self._thread.start()

    def submit(self, name, fn, *args):
        self._q.put((name, fn, args))

    def _run(self):
        while True:
            try:
                name, fn, args = self._q.get(timeout=60)
            except Empty:
                continue
            if fn is None:
                return
            try:
                fn(*args)
            except Exception:
                log_exc(name)

    def stop(self):
        self._q.put(('stop', None, ()))


def send_headers(account_id):
    """Sender thread: credentials for one battle, read fresh from config.json so a new or
    revoked token works without a game restart. Values are never logged."""
    headers = {}
    try:
        cfg = read_json(CONFIG_PATH) if os.path.exists(CONFIG_PATH) else {}
    except Exception:
        log('config.json could not be read for sending')
        return headers
    tokens = cfg.get('account_tokens') if isinstance(cfg, dict) else None
    token = tokens.get(str(account_id)) if isinstance(tokens, dict) else None
    if isinstance(token, basestring):
        token = token.strip()
        if _TOKEN.match(token):
            headers['Authorization'] = 'Bearer ' + str(token)
        elif token:
            log('account_tokens has a malformed value for one account; it is not sent')
    stage = cfg.get('stage_key') if isinstance(cfg, dict) else None
    if isinstance(stage, basestring) and stage.strip():
        if _STAGE_KEY.match(stage.strip()):
            headers['X-Stage-Key'] = str(stage.strip())
        else:
            log('stage_key is malformed; it is not sent')
    return headers
