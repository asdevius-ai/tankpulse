# -*- coding: utf-8 -*-
"""Build the normalized battle JSON from the raw battle results.

Pure Python 2.7, no game imports. Input is the output of
jsonsafe.to_jsonable(results), so every dict key is a string. The same code
works on the results block the client writes into a .wotreplay, which is how
it is tested outside the game.

`lookups` carries what only the game knows, prepared by the caller:
  vehicles: {"<typeCompDescr>": {name, short_name, user_name, tier, class, nation}}
  map: {id, name, display, gameplay}
  bonus_type_name, gui_type_name, finish_reason_name: strings
  achievements: {"<dossier record id>": "block/name"}
"""
import re

SCHEMA_VERSION = 1

_DETAIL_KEY = re.compile(r'-?\d+')


def _int(value, default=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _get(d, key, default=0):
    if not isinstance(d, dict):
        return default
    value = d.get(key, default)
    return default if value is None else value


def _first(value, default=0):
    if isinstance(value, (list, tuple)):
        return value[0] if value else default
    return value if value is not None else default


def _str_id(value):
    if value is None:
        return None
    return unicode(value)


def personal_vehicles(results):
    """Personal sections per vehicle (skips the 'avatar' section)."""
    personal = results.get('personal') or {}
    out = []
    for key in sorted(personal.keys()):
        if key == 'avatar':
            continue
        section = personal[key]
        if isinstance(section, dict):
            out.append(section)
    return out


def account_id_of(results):
    avatar = (results.get('personal') or {}).get('avatar') or {}
    acc = avatar.get('accountDBID')
    if not acc:
        for section in personal_vehicles(results):
            acc = section.get('accountDBID')
            if acc:
                break
    return _int(acc, None) if acc is not None else None


def _vehicle_entries(results):
    """vehicleID (int) -> list of per-vehicle result dicts."""
    out = {}
    for vid, entries in (results.get('vehicles') or {}).items():
        if isinstance(entries, dict):
            entries = [entries]
        out[_int(vid)] = [e for e in (entries or []) if isinstance(e, dict)]
    return out


def _tank(lookups, type_cd):
    info = (lookups.get('vehicles') or {}).get(unicode(type_cd)) or {}
    out = {'tank_id': _int(type_cd)}
    for key in ('name', 'short_name', 'user_name', 'tier', 'class', 'nation'):
        if key in info:
            out[key] = info[key]
    return out


def _who(vehicle_id, vehicles, players, lookups):
    """Identity of a vehicle in the battle: account, nick, clan, tank."""
    entries = vehicles.get(_int(vehicle_id)) or []
    who = {'vehicle_id': _int(vehicle_id)}
    if entries:
        e = entries[0]
        acc = _int(e.get('accountDBID'), 0)
        who['account_id'] = acc or None
        who['team'] = e.get('team')
        who['tank'] = _tank(lookups, e.get('typeCompDescr'))
        p = players.get(unicode(acc)) or {}
        if p:
            who['name'] = p.get('realName') or p.get('name')
            who['clan'] = p.get('clanAbbrev') or None
    return who


_ME_FIELDS = (
    ('damage_dealt', 'damageDealt'),
    ('assist_radio', 'damageAssistedRadio'),
    ('assist_track', 'damageAssistedTrack'),
    ('assist_stun', 'damageAssistedStun'),
    ('assist_smoke', 'damageAssistedSmoke'),
    ('assist_inspire', 'damageAssistedInspire'),
    ('blocked', 'damageBlockedByArmor'),
    ('damage_received', 'damageReceived'),
    ('damage_received_from_invisibles', 'damageReceivedFromInvisibles'),
    ('potential_damage_received', 'potentialDamageReceived'),
    ('shots', 'shots'),
    ('hits', 'directEnemyHits'),
    ('penetrations', 'piercingEnemyHits'),
    ('splash_hits', 'explosionHits'),
    ('direct_hits_all', 'directHits'),
    ('team_hits', 'directTeamHits'),
    ('hits_received', 'directHitsReceived'),
    ('penetrations_received', 'piercingsReceived'),
    ('no_damage_hits_received', 'noDamageDirectHitsReceived'),
    ('splash_hits_received', 'explosionHitsReceived'),
    ('frags', 'kills'),
    ('team_kills', 'tkills'),
    ('team_damage', 'tdamageDealt'),
    ('spotted', 'spotted'),
    ('damaged_vehicles', 'damaged'),
    ('destroyed_modules', 'tdestroyedModules'),
    ('stuns', 'stunNum'),
    ('stun_duration', 'stunDuration'),
    ('capture_points', 'capturePoints'),
    ('dropped_capture_points', 'droppedCapturePoints'),
    ('life_time', 'lifeTime'),
    ('mileage_m', 'mileage'),
    ('death_reason', 'deathReason'),
    ('killer_vehicle_id', 'killerID'),
    ('health_left', 'health'),
    ('max_health', 'maxHealth'),
    ('sniper_damage', 'sniperDamageDealt'),
    ('first_blood', 'isFirstBlood'),
    ('percent_of_team_damage', 'percentFromTotalTeamDamage'),
)


def _me(section):
    me = {}
    for out_key, key in _ME_FIELDS:
        me[out_key] = _get(section, key, None)
    me['assist_total'] = sum(_int(me.get(k)) for k in ('assist_radio', 'assist_track', 'assist_stun'))
    me['survived'] = _int(section.get('deathReason'), -1) == -1
    me['crit_targets'] = None  # filled from per-target details
    return me


def _economy(section):
    repair = _int(_get(section, 'autoRepairCost', 0))
    load = section.get('autoLoadCost')
    ammo = _first(_get(section, 'autoLoadCost', 0))
    equip = _first(_get(section, 'autoEquipCost', 0))
    boosters = _first(_get(section, 'autoEquipBoostersCost', 0))
    credits = _int(_get(section, 'credits', 0))
    expenses = _int(repair) + _int(ammo) + _int(equip) + _int(boosters)
    return {
        'credits': credits,
        'credits_original': _get(section, 'originalCredits', None),
        'credits_factual': _get(section, 'factualCredits', None),
        'credits_subtotal': _get(section, 'subtotalCredits', None),
        'cost_repair': repair,
        'cost_ammo': _int(ammo),
        'cost_ammo_gold': _int(load[1]) if isinstance(load, list) and len(load) > 1 else 0,
        'cost_equipment': _int(equip),
        'cost_boosters': _int(boosters),
        'expenses': expenses,
        'net_credits': credits - expenses,
        'xp': _get(section, 'xp', None),
        'xp_original': _get(section, 'originalXP', None),
        'xp_factual': _get(section, 'factualXP', None),
        'xp_subtotal': _get(section, 'subtotalXP', None),
        'free_xp': _get(section, 'freeXP', None),
        'free_xp_original': _get(section, 'originalFreeXP', None),
        'crew_xp': _get(section, 'tmenXP', None),
        'crystal': _get(section, 'crystal', None),
        'gold': _get(section, 'gold', None),
        'premium': bool(_get(section, 'isPremium', False)),
        'prem_mask': _get(section, 'premMask', None),
    }


def _progress(section, lookups):
    names = lookups.get('achievements') or {}
    achievements = []
    for ach in section.get('achievements') or []:
        ach_id = _int(ach[0] if isinstance(ach, (list, tuple)) else ach)
        achievements.append({'id': ach_id, 'name': names.get(unicode(ach_id))})
    popups = []
    for item in section.get('dossierPopUps') or []:
        if isinstance(item, (list, tuple)) and item:
            popups.append({'id': _int(item[0]), 'value': item[1] if len(item) > 1 else None,
                           'name': names.get(unicode(_int(item[0])))})
    damage_rating = section.get('damageRating')
    return {
        'achievements': achievements,
        'dossier_popups': popups,
        'in_battle_achievements': section.get('inBattleAchievements') or [],
        'mark_of_mastery': section.get('markOfMastery'),
        'prev_mark_of_mastery': section.get('prevMarkOfMastery'),
        'marks_on_gun': section.get('marksOnGun'),
        'damage_rating_raw': damage_rating,
        'moving_avg_damage': section.get('movingAvgDamage'),
    }


def decode_crits(mask, names=None):
    """Same as the client's gui.shared.crits_mask_parser.critsParserGenerator."""
    mask = _int(mask) & -257
    devices = (names or {}).get('devices') or []
    tankmen = (names or {}).get('tankmen') or []
    parts = (('critical_devices', mask & 4095, devices),
             ('destroyed_devices', mask >> 12 & 4095, devices),
             ('destroyed_tankmen', mask >> 24 & 255, tankmen))
    out = {'count': 0}
    for key, sub, labels in parts:
        items = []
        bit = 0
        while sub:
            if sub & 1:
                items.append(labels[bit] if bit < len(labels) else bit)
            sub >>= 1
            bit += 1
        if items:
            out[key] = items
            out['count'] += len(items)
    return out


def _targets(section, vehicles, players, lookups):
    """Per-target interactions from personal 'details', keyed '(vehicleID, typeCD)'."""
    out = []
    for key, data in (section.get('details') or {}).items():
        if not isinstance(data, dict):
            continue
        nums = _DETAIL_KEY.findall(unicode(key))
        if not nums:
            continue
        vid = _int(nums[0])
        row = _who(vid, vehicles, players, lookups)
        stats = {}
        for k, v in data.items():
            if v not in (0, 0.0, None, -1, False):
                stats[k] = v
        if 'deathReason' in data and data['deathReason'] != -1:
            stats['deathReason'] = data['deathReason']
        if data.get('crits'):
            row['crits'] = decode_crits(data['crits'], lookups.get('crit_names'))
        row['stats'] = stats
        out.append(row)
    out.sort(key=lambda r: (-_int(r['stats'].get('damageDealt')), r['vehicle_id']))
    return out


def _players(results, vehicles, lookups):
    players = results.get('players') or {}
    out = []
    for vid in sorted(vehicles.keys()):
        for e in vehicles[vid]:
            acc = _int(e.get('accountDBID'), 0)
            p = players.get(unicode(acc)) or {}
            out.append({
                'vehicle_id': vid,
                'account_id': acc or None,
                'name': p.get('realName') or p.get('name'),
                'clan': p.get('clanAbbrev') or None,
                'team': e.get('team', p.get('team')),
                'platoon_id': p.get('prebattleID') or None,
                'tank': _tank(lookups, e.get('typeCompDescr')),
                'damage': e.get('damageDealt'),
                'frags': e.get('kills'),
                'assist_radio': e.get('damageAssistedRadio'),
                'assist_track': e.get('damageAssistedTrack'),
                'assist_stun': e.get('damageAssistedStun'),
                'blocked': e.get('damageBlockedByArmor'),
                'spotted': e.get('spotted'),
                'xp': e.get('xp'),
                'capture_points': e.get('capturePoints'),
                'dropped_capture_points': e.get('droppedCapturePoints'),
                'survived': _int(e.get('deathReason'), -1) == -1,
                'life_time': e.get('lifeTime'),
                'killer_vehicle_id': e.get('killerID') or None,
                'achievements': e.get('achievements') or [],
            })
    return out


def normalize(results, lookups=None, ctx=None):
    lookups = lookups or {}
    ctx = ctx or {}
    common = results.get('common') or {}
    sections = personal_vehicles(results)
    section = sections[0] if sections else {}
    vehicles = _vehicle_entries(results)
    players = results.get('players') or {}
    account_id = account_id_of(results)
    team = section.get('team')
    winner = common.get('winnerTeam')
    if winner in (None, 0):
        outcome = 'draw' if winner == 0 else None
    else:
        outcome = 'win' if winner == team else 'loss'

    targets = _targets(section, vehicles, players, lookups)
    me = _me(section)
    enemy_targets = [t for t in targets if t.get('team') is None or t.get('team') != team]
    me['crit_targets'] = sum(1 for t in enemy_targets if t.get('crits'))
    me['crits'] = sum((t.get('crits') or {}).get('count', 0) for t in enemy_targets)
    kills = [dict((k, t[k]) for k in t if k != 'stats') for t in targets if _int(t['stats'].get('targetKills'))]
    spotted = [dict((k, t[k]) for k in t if k != 'stats') for t in targets if _int(t['stats'].get('spotted'))]

    extra_tanks = [_tank(lookups, s.get('typeCompDescr')) for s in sections[1:]]

    return {
        'schema': SCHEMA_VERSION,
        'key': {'arena_unique_id': _str_id(results.get('arenaUniqueID')), 'account_id': account_id},
        'captured': ctx,
        'battle': {
            'start_time': common.get('arenaCreateTime'),
            'duration': common.get('duration'),
            'map': lookups.get('map') or {'id': common.get('arenaTypeID')},
            'bonus_type': common.get('bonusType'),
            'bonus_type_name': lookups.get('bonus_type_name'),
            'gui_type': common.get('guiType'),
            'gui_type_name': lookups.get('gui_type_name'),
            'winner_team': winner,
            'finish_reason': common.get('finishReason'),
            'finish_reason_name': lookups.get('finish_reason_name'),
            'team': team,
            'result': outcome,
            'team_health': common.get('teamHealth'),
            'players_count': sum(len(v) for v in vehicles.values()),
        },
        'tank': _tank(lookups, section.get('typeCompDescr')),
        'other_personal_tanks': extra_tanks,
        'me': me,
        'economy': _economy(section),
        'progress': _progress(section, lookups),
        'kills': kills,
        'spotted_vehicles': spotted,
        'targets': targets,
        'players': _players(results, vehicles, lookups),
    }
