# -*- coding: utf-8 -*-
"""Offline checks for the pure parts of the mod (Python 2.7, no game).

    C:\\Python27\\python.exe -E -s mod/tests/test_offline.py [replay.wotreplay ...]

Without arguments it runs the synthetic tests. With replay files it also
normalizes the results block the client wrote into each replay and prints a
short summary, so the normalizer can be checked against real battles.
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

from battlesync.jsonsafe import to_jsonable  # noqa: E402
from battlesync.normalize import normalize, account_id_of  # noqa: E402


def test_jsonsafe():
    raw = {
        'arenaUniqueID': 42266384115694161,
        'small': 7,
        (551147958, 0): {'x': 1},
        'blob': '\xff\x00\x81',
        'text': 'Нік',
        'set': set([3, 1, 2]),
        'nan': float('nan'),
        'tuple': (1, 2),
    }
    out = to_jsonable(raw)
    assert out['arenaUniqueID'] == u'42266384115694161', out['arenaUniqueID']
    assert out['small'] == 7
    assert out[u'(551147958, 0)'] == {'x': 1}
    assert out['blob'] == {'__b64__': '/wCB'}
    assert out['text'] == u'Нік'
    assert out['set'] == [1, 2, 3]
    assert out['nan'] is None
    assert out['tuple'] == [1, 2]
    json.dumps(out)  # must not raise


def _synthetic():
    me_acc, enemy_acc = 1001, 2002
    return {
        'arenaUniqueID': 42266384115694161,
        'common': {'arenaCreateTime': 1797782712, 'duration': 247, 'arenaTypeID': 810, 'bonusType': 1,
                   'guiType': 1, 'winnerTeam': 1, 'finishReason': 1},
        'personal': {
            58961: {'accountDBID': me_acc, 'typeCompDescr': 58961, 'team': 1, 'damageDealt': 1500,
                    'damageAssistedRadio': 300, 'damageAssistedTrack': 200, 'damageAssistedStun': 0,
                    'kills': 1, 'shots': 5, 'directEnemyHits': 4, 'piercingEnemyHits': 3, 'deathReason': -1,
                    'credits': 50000, 'autoRepairCost': 4000, 'autoLoadCost': (6000, 0), 'autoEquipCost': (0, 0, 0),
                    'achievements': [72], 'markOfMastery': 2,
                    'details': {(11, 1105): {'damageDealt': 1500, 'targetKills': 1, 'spotted': 1, 'crits': 4,
                                             'deathReason': 0}}},
            'avatar': {'accountDBID': me_acc},
        },
        'players': {me_acc: {'name': 'me', 'realName': 'me', 'team': 1, 'prebattleID': 0, 'clanAbbrev': ''},
                    enemy_acc: {'name': 'enemy', 'realName': 'enemy', 'team': 2, 'prebattleID': 55, 'clanAbbrev': 'CLN'}},
        'vehicles': {10: [{'accountDBID': me_acc, 'typeCompDescr': 58961, 'team': 1, 'damageDealt': 1500,
                           'kills': 1, 'deathReason': -1, 'xp': 900}],
                     11: [{'accountDBID': enemy_acc, 'typeCompDescr': 1105, 'team': 2, 'damageDealt': 200,
                           'kills': 0, 'deathReason': 0, 'xp': 100}]},
    }


def test_normalize_synthetic():
    lookups = {'vehicles': {u'58961': {'name': 'uk:GB100_Manticore', 'tier': 10, 'class': 'lightTank', 'nation': 'uk'}},
               'achievements': {u'72': 'achievements/medalKay'}}
    n = normalize(to_jsonable(_synthetic()), lookups, {'source': 'test'})
    assert n['key'] == {'arena_unique_id': u'42266384115694161', 'account_id': 1001}, n['key']
    assert n['battle']['result'] == 'win'
    assert n['tank']['tank_id'] == 58961 and n['tank']['tier'] == 10
    assert n['me']['damage_dealt'] == 1500
    assert n['me']['assist_total'] == 500
    assert n['me']['survived'] is True
    assert n['me']['crit_targets'] == 1
    assert n['economy']['expenses'] == 10000 and n['economy']['net_credits'] == 40000
    assert [k['account_id'] for k in n['kills']] == [2002]
    assert n['kills'][0]['name'] == 'enemy' and n['kills'][0]['clan'] == 'CLN'
    assert n['progress']['achievements'] == [{'id': 72, 'name': 'achievements/medalKay'}]
    enemy = [p for p in n['players'] if p['account_id'] == 2002][0]
    assert enemy['survived'] is False and enemy['platoon_id'] == 55
    json.dumps(n)


def read_replay_results(path):
    with open(path, 'rb') as f:
        _magic, blocks = struct.unpack('<II', f.read(8))
        data = []
        for _ in range(blocks):
            (size,) = struct.unpack('<I', f.read(4))
            data.append(json.loads(f.read(size)))
    if len(data) < 2:
        return None
    return data[1][0]


def summarize_replay(path):
    res = read_replay_results(path)
    name = os.path.basename(path)
    if res is None:
        print('%s: no results block' % name)
        return
    n = normalize(to_jsonable(res))
    me = n['me']
    print('%s: arena=%s acc=%s result=%s tank=%s dmg=%s assist=%s blocked=%s shots=%s/%s/%s frags=%s spotted=%s '
          'credits=%s net=%s xp=%s players=%d kills=%d' % (
              name, n['key']['arena_unique_id'], n['key']['account_id'], n['battle']['result'], n['tank']['tank_id'],
              me['damage_dealt'], me['assist_total'], me['blocked'], me['shots'], me['hits'], me['penetrations'],
              me['frags'], me['spotted'], n['economy']['credits'], n['economy']['net_credits'], n['economy']['xp'],
              len(n['players']), len(n['kills'])))
    assert n['key']['account_id'] == account_id_of(res)
    json.dumps(n)


if __name__ == '__main__':
    test_jsonsafe()
    test_normalize_synthetic()
    print('synthetic tests: ok')
    for p in sys.argv[1:]:
        summarize_replay(p)
