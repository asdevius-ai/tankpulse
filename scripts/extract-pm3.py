"""Витягує ЛБЗ кампанії «Сектор 3» (Windhund, Dravec, Black Rock) і операції Fossa
з локально встановленого клієнта World of Tanks EU, а також ролі техніки.

Запуск:  python -I scripts/extract-pm3.py "C:/Games/World_of_Tanks_EU"
Результат: docs/data/pm3.json, docs/data/roles.json і docs/data/vclass.json
"""
import base64, gettext, io, json, os, re, struct, sys, zipfile
from itertools import permutations
import xml.etree.ElementTree as ET

GAME = sys.argv[1] if len(sys.argv) > 1 else r'C:/Games/World_of_Tanks_EU'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'data')
NATIONS = ['ussr', 'germany', 'usa', 'china', 'france', 'uk', 'japan', 'czech', 'sweden', 'poland', 'italy']

# ---------- packed XML (BigWorld) ----------
def _rdict(f):
    out = []
    while True:
        s = bytearray()
        while True:
            c = f.read(1)
            if not c or c == b'\x00':
                break
            s += c
        if not s:
            return out
        out.append(s.decode('latin1'))

def _rdesc(f):
    d, = struct.unpack('<I', f.read(4))
    return d & 0x0fffffff, d >> 28

def _relem(f, el, dic):
    n, = struct.unpack('<H', f.read(2))
    selfd = _rdesc(f)
    ch = []
    for _ in range(n):
        idx, = struct.unpack('<H', f.read(2))
        ch.append((idx, _rdesc(f)))
    off = _rdata(f, el, 0, selfd, dic)
    for idx, d in ch:
        off = _rdata(f, ET.SubElement(el, dic[idx]), off, d, dic)

def _rdata(f, el, off, d, dic):
    end, typ = d
    ln = end - off
    if typ == 0:
        _relem(f, el, dic)
    elif typ == 1:
        el.text = f.read(ln).decode('utf8', 'replace')
    elif typ == 2:
        el.text = str(int.from_bytes(f.read(ln), 'little', signed=True)) if ln else '0'
    elif typ == 3:
        el.text = ' '.join('%g' % x for x in struct.unpack('<%df' % (ln // 4), f.read(ln)))
    elif typ == 4:
        b = f.read(ln)
        el.text = 'true' if ln and b[0] else 'false'
    else:
        el.text = base64.b64encode(f.read(ln)).decode()
    return end

def unpack(data):
    if data[:4] != b'\x45\x4e\xa1\x62':
        return ET.fromstring(data)
    f = io.BytesIO(data[5:])
    dic = _rdict(f)
    root = ET.Element('root')
    _relem(f, root, dic)
    return root

# ---------- helpers ----------
def kids(e):
    return {c.tag: c for c in e}

def num(x):
    x = float(x)
    return int(x) if x == int(x) else x

def fmt(v):
    v = num(v)
    s = f'{v:,}'.replace(',', '\u00a0') if isinstance(v, int) else str(v).replace('.', ',')
    return s

def results_keys(e):
    keys = []
    for c in e:
        if c.tag == 'key':
            keys.append(c.text)
        elif c.tag == 'plus':
            keys += [k.text for k in c]
    return keys

def node_family(e):
    k = e.tag
    a = kids(e)
    if k == 'vehicleDamage':
        return 'hits' if 'eventCount' in a else 'damage'
    if k == 'vehicleKills':
        return 'kills'
    if k == 'vehicleBlockedByArmor':
        return 'blocked'
    if k in ('vehicleStun', 'multiStunEvent'):
        return 'stun'
    if k == 'isAlive':
        return 'alive'
    if k == 'win':
        return 'win'
    if k == 'achievements':
        return 'medal'
    if k == 'crits':
        return 'crits'
    if k == 'results':
        keys = results_keys(e)
        if 'max' in a:
            return 'topexp' if 'xp' in keys else 'topdmg'
        if 'markOfMastery' in keys:
            return 'medal'
        if 'damageDealt' in keys and len(keys) > 1:
            return 'combo'
        if keys == ['damageDealt']:
            return 'damage'
        if keys == ['damageBlockedByArmor']:
            return 'blocked'
        if keys[0] in ('stunNum', 'stunDuration'):
            return 'stun'
        if keys[0].startswith('spotted'):
            return 'spot'
        if 'Piercing' in keys[0] or keys[0].startswith('piercing'):
            return 'pierce'
        if keys[0] == 'percentFromTotalTeamDamage':
            return 'pct'
        return 'assist'
    return k

DESC_FAMILY = {
    'damage': 'damage', 'damageCausedAtMovementSpeed': 'damage', 'damageCausedBlindly': 'damage',
    'damageWhileUnharmed': 'damage', 'counterAttack': 'damage',
    'hits': 'hits', 'hitsBlindly': 'hits',
    'kills': 'kills', 'killsDiversity': 'kills', 'killWithCausingDamage': 'kills', 'soloAssist': 'kills',
    'killsCausedAtMovementSpeed': 'kills',
    'blockedDamage': 'blocked', 'damageandBlock': 'combo', 'damageDealtReceivedAndBlocked': 'combo',
    'damageAndAssist': 'combo', 'topByDamage': 'topdmg', 'topByExp': 'topexp', 'medal': 'medal',
    'alive': 'alive', 'win': 'win', 'crits': 'crits', 'stunNumber': 'stun', 'stunTime': 'stun',
    'spotNumber': 'spot', 'piercings': 'pierce', 'piercingSeries': 'pierce', 'assist': 'assist',
    'assistedHits': 'assist', 'assistedKills': 'assist', 'totalDamagePercent': 'pct',
}
NEEDS = {  # placeholder -> attribute that the matching node must have
    'uniqueGoal': 'classesDiversity', 'timeLimit': 'limittedTime',
    'distanceShortOrEqual': 'distance', 'distanceGreatOrEqual': 'distance',
    'attackerMovingSpeedGreaterOrEqual': 'whileMovingAtSpeed', 'stunSeveralTargets': 'stunnedByShot',
    'vehicleHealthFactor': 'compareWithMaxHealth',
}

def score(desc_name, text, node):
    base = desc_name[:-3] if desc_name.endswith('Alt') else desc_name
    s = 10 if DESC_FAMILY.get(base) == node_family(node) else 0
    a = kids(node)
    for ph in re.findall(r'%\((\w+)\)s', text):
        need = NEEDS.get(ph)
        if not need:
            continue
        ok = need in a
        if ph == 'distanceShortOrEqual':
            ok = ok and int(a['distance'].text) < 0
        if ph == 'distanceGreatOrEqual':
            ok = ok and int(a['distance'].text) > 0
        s += 3 if ok else -5
    return s

def leaves(e):
    out = []
    for c in e:
        if c.tag in ('and', 'or'):
            out += leaves(c)
        else:
            out.append(c)
    return out

def fill(text, node):
    a = kids(node)
    goal = a['greaterOrEqual'].text if 'greaterOrEqual' in a else None
    if goal is None:  # e.g. crits/destroyed/crit/greaterOrEqual
        deep = node.find('.//greaterOrEqual')
        goal = deep.text if deep is not None else None
    vals = {'goal': goal, 'hits': goal, 'vehicleHealthFactor': goal}
    if 'classesDiversity' in a:
        vals['uniqueGoal'] = a['classesDiversity'].text
    if 'limittedTime' in a:
        vals['timeLimit'] = str(num(int(a['limittedTime'].text) / 60))
    if 'distance' in a:
        d = int(a['distance'].text)
        vals['distanceShortOrEqual'] = str(-d - 1)
        vals['distanceGreatOrEqual'] = str(d + 1)
    if 'whileMovingAtSpeed' in a:
        vals['attackerMovingSpeedGreaterOrEqual'] = a['whileMovingAtSpeed'].text
    if 'stunnedByShot' in a:
        vals['stunSeveralTargets'] = a['stunnedByShot'].text
    vals['damageDealt'] = goal
    if 'damageDealt' in a:
        dd = a['damageDealt']
        v = dd.find('greaterOrEqual')
        vals['damageDealt'] = (v.text if v is not None else (dd.text or '').strip()) or None

    def rep(m):
        v = vals.get(m.group(1))
        if v is None:
            raise ValueError('no value for %s' % m.group(1))
        return fmt(v)
    return re.sub(r'%\((\w+)\)s', rep, text).replace('%%', '%')

def build(e, text_of):
    """postBattle tree -> {op, items} with filled texts."""
    items = []
    for c in e:
        if c.tag in ('and', 'or'):
            sub = build(c, text_of)
            if sub['items']:
                items.append(sub if c.tag != e.tag else sub)
        elif id(c) in text_of:
            items.append(text_of[id(c)])
    op = e.tag if e.tag in ('and', 'or') else 'and'
    if len(items) == 1 and isinstance(items[0], dict):
        return items[0]
    return {'op': op, 'items': items}

def main():
    z = zipfile.ZipFile(os.path.join(GAME, 'res', 'packages', 'scripts.pkg'))
    lc = os.path.join(GAME, 'res', 'text', 'lc_messages')
    D = gettext.GNUTranslations(open(os.path.join(lc, 'personal_missions_details.mo'), 'rb'))._catalog
    P30 = gettext.GNUTranslations(open(os.path.join(lc, 'personal_missions_30.mo'), 'rb'))._catalog
    uniq_label = P30.get('conditions/requiredVehicle/bottomLabel', 'Виконайте умову на %(count)s різних машинах')

    lst = unpack(z.read('scripts/item_defs/potapov_quests/list.xml'))
    ops = {}
    problems = []
    for q in lst:
        if not re.match(r'pm[34]_\d+_\d+_\d+$', q.tag):
            continue
        key = q.tag
        camp, tile, chain, n = key.split('_')
        tile, chain, n = int(tile), int(chain), int(n)
        x = unpack(z.read('scripts/item_defs/potapov_quests/%s/tile_%d/chain_%d/%s.xml' % (camp, tile, chain, key)))
        quests = {pq.find('id').text: pq for pq in x.find('quests')}
        main_q = quests[key + '_main']
        cond = main_q.find('conditions')
        pb = cond.find('postBattle')
        nodes = leaves(pb)
        descs = sorted(((k[len(key) + len('_description_'):], v) for k, v in D.items()
                        if isinstance(k, str) and k.startswith(key + '_description_')),
                       key=lambda kv: (kv[0].endswith('Alt'), kv[0]))
        # best assignment descs -> nodes
        best, best_s = [], None  # list of (desc index, node index)
        if len(descs) >= len(nodes):
            cands = ([(perm[j], j) for j in range(len(nodes))] for perm in permutations(range(len(descs)), len(nodes)))
        else:
            cands = ([(i, perm[i]) for i in range(len(descs))] for perm in permutations(range(len(nodes)), len(descs)))
        for pairs in cands:
            s = sum(score(descs[i][0], descs[i][1], nodes[j]) for i, j in pairs)
            s -= sum(abs(i - j) * 0.01 for i, j in pairs)  # tie-break: keep order
            if best_s is None or s > best_s:
                best, best_s = pairs, s
        text_of = {}
        for i, j in best:
            name, text = descs[i]
            try:
                text_of[id(nodes[j])] = fill(text, nodes[j])
            except ValueError as err:
                problems.append('%s %s: %s' % (key, name, err))
                text_of[id(nodes[j])] = re.sub(r'%\(\w+\)s', '?', text)
            if score(name, text, nodes[j]) < 10:
                problems.append('%s %s: weak match with %s' % (key, name, nodes[j].tag))
        tree = build(pb, text_of)
        common = cond.find('common')
        note = None
        if common is not None and common.find('battles/count') is not None:
            note = uniq_label.replace('%(count)s', common.find('battles/count').text)
        pts = 0
        add = quests.get(key + '_add')
        if add is not None:
            for t in add.iter('token'):
                if t.find('id') is not None and t.find('id').text.endswith(':points'):
                    pts += int(t.find('count').text)
        tags = (q.find('tags').text or '').split()
        cat = next(t for t in tags if t in ('Assault', 'Sniper', 'Support'))
        op = ops.setdefault(tile, {'id': tile, 'name': D.get('tile_%d' % tile, str(tile)), 'descr': D.get('tile_%d_descr' % tile, ''), 'max': 0,
                                   'campaign': 'Сектор 3' if camp == 'pm3' else 'Fossa', 'missions': []})
        mn, mx = int(q.find('minLevel').text), int(q.find('maxLevel').text)
        op.setdefault('mins', []).append(mn)
        op['max'] = max(op['max'], mx)
        m = {'id': key, 'n': n, 'cat': cat.lower(), 'min': mn, 'max': mx, 'name': D.get(key, key), 'cond': tree}
        if note:
            m['note'] = note
        if pts:
            m['pts'] = pts
        if 'final' in tags:
            m['final'] = True
        op['missions'].append(m)

    out_ops = []
    for tid in sorted(ops):
        op = ops[tid]
        mins = op.pop('mins')
        op['min'] = max(set(mins), key=mins.count)
        op['missions'].sort(key=lambda m: (['assault', 'sniper', 'support'].index(m['cat']), m['n']))
        out_ops.append(op)
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'pm3.json'), 'w', encoding='utf8') as f:
        json.dump({'source': 'World of Tanks EU client ' + client_version(), 'ops': out_ops}, f,
                  ensure_ascii=False, separators=(',', ':'))

    roles = {}
    for idx, nat in enumerate(NATIONS):
        for v in unpack(z.read('scripts/item_defs/vehicles/%s/list.xml' % nat)):
            t, i = v.find('tags'), v.find('id')
            if t is None or i is None:
                continue
            r = next((x[5:] for x in (t.text or '').split() if x.startswith('role_')), None)
            if r:
                roles[str((int(i.text) << 8) | (idx << 4) | 1)] = r
    with open(os.path.join(OUT, 'roles.json'), 'w', encoding='utf8') as f:
        json.dump(roles, f, separators=(',', ':'), sort_keys=True)

    # Vehicle kinds the Wargaming API can't tell apart: collector vehicles (tag collectorVehicle; the API
    # reports them as regular) and premium vehicles given as personal-mission rewards (the API calls them premium).
    collector = []
    for idx, nat in enumerate(NATIONS):
        for v in unpack(z.read('scripts/item_defs/vehicles/%s/list.xml' % nat)):
            t, i = v.find('tags'), v.find('id')
            if t is not None and i is not None and 'collectorVehicle' in (t.text or '').split():
                collector.append((int(i.text) << 8) | (idx << 4) | 1)
    with open(os.path.join(OUT, 'vclass.json'), 'w', encoding='utf8') as f:
        json.dump({'collector': sorted(collector), 'reward': PM_REWARD_TANKS}, f, separators=(',', ':'))

    print('ops:', [(o['name'], len(o['missions'])) for o in out_ops], 'roles:', len(roles))
    for p in problems:
        print('WARN', p)

# Personal-mission reward tanks: StuG IV, T28 HTC, T 55A, Obj. 260 (campaign 1), Excalibur, Chimera,
# Obj. 279 (e) (campaign 2), Windhund, Dravec, Black Rock (Sector 3), Fossa VM 68.
PM_REWARD_TANKS = [60689, 56609, 60945, 58369, 57681, 57425, 46849, 30993, 7281, 67361, 66577]

def client_version():
    try:
        t = open(os.path.join(GAME, 'version.xml'), encoding='utf8', errors='ignore').read()
        m = re.search(r'<version>\s*v?\.?([^<#]+)', t)
        return m.group(1).strip() if m else ''
    except OSError:
        return ''

if __name__ == '__main__':
    main()
