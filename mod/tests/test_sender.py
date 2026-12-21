# -*- coding: utf-8 -*-
"""The outbox and the sender thread against a local HTTP server (Python 2.7, no game).

    C:\\Python27\\python.exe -E -s mod/tests/test_sender.py

Covers: a battle is sent once and leaves the outbox; the network is down (the
battle stays and goes later); the game is restarted with battles still in the
outbox; the site does not track the player (kept, retried rarely); a bad
request (kept aside, not retried); resending a battle the server already has.
"""
import BaseHTTPServer
import base64
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import zlib
from Queue import Empty, Queue

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'src')


class Server(object):
    """A fake POST /battle: remembers battles by key, like the real unique index."""

    def __init__(self):
        self.battles = {}
        self.requests = 0
        self.mode = 'ok'  # 'ok' | '500' | 'not_tracked' | 'bad' | 'token' | 'paused'
        self.token = None
        self.headers_seen = []
        outer = self

        class H(BaseHTTPServer.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):
                outer.requests += 1
                body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
                if outer.mode == '500':
                    return self._reply(500, {'error': 'boom'})
                outer.headers_seen.append(dict(self.headers))
                if outer.mode == 'not_tracked':
                    return self._reply(403, {'error': 'player is not tracked by the site'})
                if outer.mode == 'bad':
                    return self._reply(400, {'error': 'summary.ts is out of range'})
                if outer.mode in ('token', 'paused') and self.headers.get('Authorization') != 'Bearer ' + str(outer.token):
                    return self._reply(401, {'error': 'invalid token'})
                if outer.mode == 'paused':
                    b = json.loads(body)
                    return self._reply(200, {'ok': True, 'ignored': 'paused', 'duplicate': False,
                                             'arena_unique_id': b['key']['arena_unique_id'], 'recorded': False})
                b = json.loads(body)
                key = (b['key']['arena_unique_id'], b['key']['account_id'])
                duplicate = key in outer.battles
                outer.battles.setdefault(key, b)
                self._reply(200, {'ok': True, 'duplicate': duplicate})

            def _reply(self, code, data):
                raw = json.dumps(data)
                self.send_response(code)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

        self.httpd = BaseHTTPServer.HTTPServer(('127.0.0.1', 0), H)
        self.port = self.httpd.server_address[1]
        self.url = 'http://127.0.0.1:%d' % self.port
        self._t = threading.Thread(target=self.httpd.serve_forever)
        self._t.daemon = True
        self._t.start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


def normalized(arena, acc=594820217):
    return {
        'schema': 1,
        'key': {'arena_unique_id': u'%s' % arena, 'account_id': acc},
        'battle': {'start_time': 1797792000, 'duration': 192, 'bonus_type': 1, 'result': 'win'},
        'tank': {'tank_id': 7281},
        'me': {'damage_dealt': 1909, 'spotted': 1, 'frags': 2, 'dropped_capture_points': 0, 'survived': True},
        'economy': {'xp': 2079, 'xp_subtotal': 1341},
        'timeline': {'events': [{'e': 'shot', 't': 1.5}]},
    }


def wait(cond, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.02)
    return False


def drain(q):
    out = []
    while True:
        try:
            out.append(q.get_nowait())
        except Empty:
            return out


def main():
    game = tempfile.mkdtemp(prefix='bs_sender_')
    os.makedirs(os.path.join(game, 'mods'))
    os.chdir(game)
    sys.path.insert(0, SRC)
    from battlesync import sender, storage
    sender._RETRY_MIN = 0.2
    sender._RETRY_MAX = 2.0
    srv = Server()
    try:
        # --- the body: summary for the site, everything else compressed ---
        body = json.loads(sender.build_body(normalized(1), {'arenaUniqueID': u'1', 'personal': {}}))
        assert body['summary'] == {'tank_id': 7281, 'ts': 1797792192, 'bonus_type': 1, 'wins': 1, 'losses': 0,
                                   'damage': 1909, 'spotted': 1, 'frags': 2, 'def': 0, 'survived': 1,
                                   'xp': 1341}, body['summary']
        detail = json.loads(zlib.decompress(base64.b64decode(body['detail'])))
        assert detail['normalized']['timeline']['events'][0]['e'] == 'shot'
        assert detail['raw']['arenaUniqueID'] == '1'
        assert body['mod'] == storage.MOD_VERSION
        assert 'token' not in json.dumps(body).lower()

        # --- sent once, then the outbox is empty ---
        results = Queue()
        s = sender.Sender(srv.url, results)
        k1 = sender.enqueue(normalized(1), {})
        s.wake()
        assert wait(lambda: not os.path.exists(sender.outbox_path(k1)))
        assert sender.load_sent() == {k1}
        assert [r[0] for r in drain(results)] == ['sent']
        assert srv.requests == 1

        # --- the server is down: the battle waits in the outbox ---
        srv.mode = '500'
        k2 = sender.enqueue(normalized(2), {})
        s.wake()
        assert wait(lambda: srv.requests >= 3)  # tried, backed off, tried again
        assert os.path.exists(sender.outbox_path(k2))
        assert all(r[0] == 'retry' for r in drain(results))

        # --- the game is closed: a new sender (after a restart) sends what is left ---
        s.stop()
        srv.mode = 'ok'
        results = Queue()
        s = sender.Sender(srv.url, results)
        assert wait(lambda: not os.path.exists(sender.outbox_path(k2)))
        assert sender.load_sent() == {k1, k2}
        assert len(srv.battles) == 2

        # --- the same battle again (e.g. sent, but the answer was lost): the server says duplicate ---
        before = len(srv.battles)
        k1b = sender.enqueue(normalized(1), {})
        s.wake()
        assert wait(lambda: not os.path.exists(sender.outbox_path(k1b)))
        assert len(srv.battles) == before
        sent = [r for r in drain(results) if r[0] == 'sent']
        assert sent[-1][2]['duplicate'] is True

        # --- the site does not track the player: the battle stays in the outbox ---
        srv.mode = 'not_tracked'
        k3 = sender.enqueue(normalized(3), {})
        s.wake()
        assert wait(lambda: srv.requests and [r for r in drain(results) if r[0] == 'not_tracked'])
        assert os.path.exists(sender.outbox_path(k3))
        n = srv.requests
        time.sleep(0.6)
        assert srv.requests == n  # no hammering: the next try is _RETRY_MAX later
        # ...the admin adds the player, the next try goes through
        srv.mode = 'ok'
        assert wait(lambda: not os.path.exists(sender.outbox_path(k3)))

        # --- a bad request: kept aside in outbox/failed, never retried ---
        srv.mode = 'bad'
        k4 = sender.enqueue(normalized(4), {})
        s.wake()
        assert wait(lambda: os.path.exists(os.path.join(sender.FAILED_DIR, k4 + '.json')))
        n = srv.requests
        time.sleep(1.0)
        assert srv.requests == n
        assert [r[0] for r in drain(results)][-1] == 'rejected'
        s.stop()

        # nothing that looks like a credential is sent without a token in the config
        for h in srv.headers_seen:
            assert not [k for k in h if k.lower() in ('authorization', 'cookie', 'x-stage-key')], h

        # --- a linked account: the token from config.json goes in the header, read at send time ---
        token = 'bs1_' + 'A' * 43
        stage = 'S' * 40
        srv.token = token
        srv.mode = 'token'
        srv.headers_seen = []
        results = Queue()
        s = sender.Sender(srv.url, results, storage.send_headers)
        k5 = sender.enqueue(normalized(5), {})
        s.wake()
        assert wait(lambda: [r for r in drain(results) if r[0] == 'unauthorized'])
        assert os.path.exists(sender.outbox_path(k5))  # kept, retried rarely
        n = srv.requests
        time.sleep(0.6)
        assert srv.requests == n
        storage.write_atomic(storage.CONFIG_PATH, storage.dumps({
            'account_tokens': {'594820217': token, '1': 'not-a-token'}, 'stage_key': stage}))
        assert wait(lambda: not os.path.exists(sender.outbox_path(k5)), timeout=6)
        seen = srv.headers_seen[-1]
        assert seen.get('authorization') == 'Bearer ' + token, seen
        assert seen.get('x-stage-key') == stage, seen
        # another account gets no token (a malformed value is dropped, not sent)
        assert 'Authorization' not in storage.send_headers('1')
        assert 'Authorization' not in storage.send_headers('2')
        # --- paused on the site: acknowledged, the battle leaves the outbox and is not resent ---
        srv.mode = 'paused'
        k6 = sender.enqueue(normalized(6), {})
        s.wake()
        assert wait(lambda: not os.path.exists(sender.outbox_path(k6)))
        assert k6 in sender.load_sent()
        s.stop()
        # the token and the stage key never reach the outbox, the sent list or the log
        for root, _, files in os.walk(storage.BASE_DIR):
            for name in files:
                if name == 'config.json':
                    continue
                with open(os.path.join(root, name), 'rb') as f:
                    data = f.read()
                assert token[4:] not in data and stage not in data, name
    finally:
        srv.close()
        os.chdir(HERE)
        shutil.rmtree(game, ignore_errors=True)
    print('sender test: ok')


if __name__ == '__main__':
    main()
