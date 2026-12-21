# -*- coding: utf-8 -*-
"""Sending saved battles to the server: an on-disk outbox and one daemon thread.

No game imports. Each battle to send is one file in outbox/ (the request body),
so nothing is lost if the game is closed or the network is down: the file stays
until the server accepts it. The thread only does files and HTTPS; what happened
goes back to the game's main thread through a Queue (core drains it from a
BigWorld.callback timer, the only place that touches the game).

For a game account linked to a TankPulse profile the server needs a BattleSync
token: the owner creates it on the account page and puts it into config.json
(account_tokens). It is read at send time, sent only as an Authorization header
and never written into the outbox or the log. Accounts without a token are sent
as before. The mod never reads or sends game logins, passwords or game tokens.
"""
import base64
import json
import os
import ssl
import threading
import time
import urllib2
import zlib
from Queue import Queue

from . import storage
from .storage import log, log_exc

OUTBOX_DIR = os.path.join(storage.BASE_DIR, 'outbox')
FAILED_DIR = os.path.join(OUTBOX_DIR, 'failed')
SENT_PATH = os.path.join(storage.BASE_DIR, 'sent.txt')

_TIMEOUT = 30
_RETRY_MIN = 30
_RETRY_MAX = 600
# The request is wrong and sending it again will not help: keep it aside.
_PERMANENT = (400, 413)
# The site does not track this player (yet): keep the battle, try again rarely.
_NOT_TRACKED = 403
# The BattleSync token is missing, wrong or revoked: keep the battle, try again rarely.
_UNAUTHORIZED = 401

for _d in (OUTBOX_DIR, FAILED_DIR):
    if not os.path.isdir(_d):
        try:
            os.makedirs(_d)
        except OSError:
            pass


def battle_key(arena_id, account_id):
    return '%s_%s' % (arena_id, account_id)


def outbox_path(key):
    return os.path.join(OUTBOX_DIR, key + '.json')


def load_sent():
    out = set()
    try:
        if os.path.exists(SENT_PATH):
            with open(SENT_PATH, 'rb') as f:
                for line in f:
                    line = line.strip()
                    if line:
                        out.add(line.decode('utf-8'))
    except Exception:
        log_exc('load_sent')
    return out


def _mark_sent(key):
    with open(SENT_PATH, 'ab') as f:
        f.write(key.encode('utf-8') + b'\n')


def _int(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def summary_of(normalized):
    """The fields that go into the site's records (the same as the WG API gives)."""
    b = normalized.get('battle') or {}
    me = normalized.get('me') or {}
    eco = normalized.get('economy') or {}
    result = b.get('result')
    return {
        'tank_id': _int((normalized.get('tank') or {}).get('tank_id')),
        'ts': _int(b.get('start_time')) + _int(b.get('duration')),  # battle end
        'bonus_type': _int(b.get('bonus_type')),
        'wins': 1 if result == 'win' else 0,
        'losses': 1 if result == 'loss' else 0,
        'damage': _int(me.get('damage_dealt')),
        'spotted': _int(me.get('spotted')),
        'frags': _int(me.get('frags')),
        'def': _int(me.get('dropped_capture_points')),
        'survived': 1 if me.get('survived') else 0,
        'xp': _int(eco.get('xp_subtotal')),  # what the WG API counts as a battle's xp
    }


def build_body(normalized, raw):
    """Request body: a small summary plus everything else, zlib-compressed."""
    key = normalized.get('key') or {}
    detail = storage.dumps({'normalized': normalized, 'raw': raw})
    if isinstance(detail, unicode):
        detail = detail.encode('utf-8')
    return storage.dumps({
        'schema': normalized.get('schema'),
        'mod': storage.MOD_VERSION,
        'key': {'arena_unique_id': key.get('arena_unique_id'), 'account_id': _int(key.get('account_id'))},
        'summary': summary_of(normalized),
        'detail': base64.b64encode(zlib.compress(detail, 6)),
    })


def enqueue(normalized, raw):
    """Writer thread: put one battle into the outbox."""
    key = normalized.get('key') or {}
    k = battle_key(key.get('arena_unique_id'), key.get('account_id'))
    storage.write_atomic(outbox_path(k), build_body(normalized, raw))
    return k


def _ssl_context():
    ctx = ssl.create_default_context()  # certificate and host name are checked
    return ctx


def probe(server_url):
    """Background check, once per game start: can the game's Python reach the server over HTTPS?"""
    def run():
        url = server_url.rstrip('/') + '/api'
        try:
            resp = urllib2.urlopen(urllib2.Request(url, headers={'User-Agent': 'BattleSync/%s' % storage.MOD_VERSION}),
                                   timeout=_TIMEOUT, context=_ssl_context())
            log('server check: %s -> HTTP %s', url, resp.getcode())
        except Exception as e:
            log('server check: %s -> %s: %s', url, type(e).__name__, e)
    t = threading.Thread(target=run, name='battlesync-probe')
    t.daemon = True
    t.start()


class Sender(object):
    """One daemon thread that sends outbox files, oldest first."""

    def __init__(self, server_url, results, headers_for=None):
        self.url = server_url.rstrip('/') + '/battle'
        self.results = results  # Queue of (kind, key, detail) for the main thread
        self.headers_for = headers_for  # account_id -> extra headers (credentials)
        self._wake = threading.Event()
        self._stop = False
        self._failures = 0
        self._thread = threading.Thread(target=self._run, name='battlesync-sender')
        self._thread.daemon = True
        self._thread.start()

    def wake(self):
        self._wake.set()

    def stop(self):
        self._stop = True
        self._wake.set()

    def _pending(self):
        try:
            names = [n for n in os.listdir(OUTBOX_DIR) if n.endswith('.json')]
        except OSError:
            return []
        paths = [os.path.join(OUTBOX_DIR, n) for n in names]
        return sorted(paths, key=lambda p: (os.path.getmtime(p), p))

    def _run(self):
        while not self._stop:
            self._wake.clear()
            delay = None
            for path in self._pending():
                if self._stop:
                    return
                outcome = self._send_one(path)
                if outcome == 'retry':
                    self._failures += 1
                    delay = min(_RETRY_MIN * 2 ** (self._failures - 1), _RETRY_MAX)
                    break
                if outcome in ('not_tracked', 'unauthorized'):
                    delay = _RETRY_MAX
                    break
                self._failures = 0
            self._wake.wait(delay if delay is not None else 3600)

    def _send_one(self, path):
        key = os.path.basename(path)[:-5]
        try:
            with open(path, 'rb') as f:
                body = f.read()
        except (IOError, OSError):
            return 'gone'
        headers = {
            'Content-Type': 'application/json',
            'User-Agent': 'BattleSync/%s' % storage.MOD_VERSION,
        }
        if self.headers_for is not None:
            try:
                headers.update(self.headers_for(key.rsplit('_', 1)[-1]))
            except Exception:
                log_exc('credentials for %s' % key)
        req = urllib2.Request(self.url, body, headers)
        try:
            resp = urllib2.urlopen(req, timeout=_TIMEOUT, context=_ssl_context())
            answer = json.loads(resp.read() or '{}')
        except urllib2.HTTPError as e:
            text = ''
            try:
                text = e.read()[:300]
            except Exception:
                pass
            if e.code == _UNAUTHORIZED:
                log('send %s: the BattleSync token is missing, wrong or revoked (HTTP 401); kept, will retry', key)
                self.results.put(('unauthorized', key, e.code))
                return 'unauthorized'
            if e.code == _NOT_TRACKED:
                log('send %s: the site does not track this player (HTTP 403 %s); kept, will retry', key, text)
                self.results.put(('not_tracked', key, e.code))
                return 'not_tracked'
            if e.code in _PERMANENT:
                log('send %s: rejected by the server (HTTP %s %s); kept in outbox/failed', key, e.code, text)
                try:
                    os.rename(path, os.path.join(FAILED_DIR, os.path.basename(path)))
                except OSError:
                    log_exc('move to failed')
                self.results.put(('rejected', key, e.code))
                return 'rejected'
            log('send %s: HTTP %s %s; will retry', key, e.code, text)
            self.results.put(('retry', key, 'HTTP %s' % e.code))
            return 'retry'
        except Exception as e:
            log('send %s: %s: %s; will retry', key, type(e).__name__, e)
            self.results.put(('retry', key, type(e).__name__))
            return 'retry'
        try:
            _mark_sent(key)
            os.remove(path)
        except Exception:
            log_exc('clear outbox %s' % key)
        if answer.get('ignored'):
            log('sent %s: accepted but not stored (%s)', key, answer.get('ignored'))
        else:
            log('sent %s: %s', key, json.dumps(answer, sort_keys=True))
        self.results.put(('sent', key, answer))
        return 'sent'
