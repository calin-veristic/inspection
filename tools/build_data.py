"""Convert the API RP 4G spreadsheet into JSON data files for the RigCheck app."""
import json, re, sys, collections, datetime, os
import openpyxl

SRC = sys.argv[1]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
wb = openpyxl.load_workbook(SRC, data_only=True)

RATINGS = {'OK', 'NA', 'U', 'M', 'X1', 'X2', 'X3', 'X4'}

def norm_rating(v):
    if v is None:
        return None
    s = str(v).strip()
    u = s.upper()
    if u in ('OK', 'NA', 'U', 'M'):
        return u
    m = re.match(r'^(X[1-4])', u)
    if m:
        return m.group(1)
    return None

LABEL_FIX = {
    'Fall Arrrest': 'Fall Arrest', 'Telescopiong': 'Telescoping',
    'Safety Pins/KepSheaves Turn Freely': 'Safety Pins/Keepers · Sheaves Turn Freely',
    'a Stand Offs': 'Stand Offs',
}

def clean_label(s):
    for a, b in LABEL_FIX.items():
        s = s.replace(a, b)
    return s.strip().rstrip(':')

def split_code(h):
    m = re.match(r'^([0-9]+(?:\.[0-9]+)?(?:\.?[a-z])?(?:\.[ivx]+)?)\s+(.*)$', h.strip())
    if not m:
        return None, h
    return m.group(1), m.group(2)

def section_no(code):
    return int(re.match(r'^(\d+)', code).group(1))

def build_checklist(sheet, prefix):
    ws = wb[sheet]
    hdr = [c.value for c in ws[1]]
    cols = list(zip(*ws.iter_rows(min_row=2, values_only=True)))
    sections = collections.OrderedDict()
    for h, col in zip(hdr[5:], cols[5:]):
        if not h:
            continue
        code, label = split_code(h)
        if code is None:
            continue
        sn = section_no(code)
        vals = [v for v in col if v is not None]
        rated = any(norm_rating(v) for v in vals)
        is_section_head = re.match(r'^\d+(\.0)?$', code) is not None
        sec = sections.get(sn)
        if is_section_head and sec is None:
            title = clean_label(label)
            sec = sections[sn] = {'id': f'{prefix}{sn}', 'no': str(sn), 'title': title, 'groups': []}
            if not ('Picture' in label or 'Comment' in label):
                continue
        if sec is None:
            sec = sections[sn] = {'id': f'{prefix}{sn}', 'no': str(sn), 'title': f'Section {sn}', 'groups': []}
        lab = clean_label(label)
        low = label.lower()
        if 'picture' in low or 'drawing' in low and not rated:
            kind = 'photo'
        elif 'comment' in low:
            kind = 'text'
        elif rated:
            kind = 'rate'
        else:
            # group header
            sec['groups'].append({'title': lab, 'code': code, 'items': []})
            continue
        last = sec['groups'][-1] if sec['groups'] else None
        if last is None or (kind == 'rate' and last.get('code') and not code.startswith(last['code'])):
            sec['groups'].append({'title': '', 'code': None, 'items': []})
        grp = sec['groups'][-1]
        if kind == 'photo':
            # merge consecutive photo columns into one field
            existing = [it for it in grp['items'] if it['kind'] == 'photo']
            if existing:
                existing[0]['keys'].append(h)
                continue
            grp['items'].append({'key': h, 'keys': [h], 'code': code, 'label': 'Photos', 'kind': 'photo'})
            continue
        grp['items'].append({'key': h, 'code': code, 'label': lab, 'kind': kind})
    out = []
    for sec in sections.values():
        for g in sec['groups']:
            if not g['title'] and g['items'] and re.match(r'^\d+\.\d+$', g['items'][0]['code']) and g['items'][0]['code'] != '0':
                first = g['items'][0]
                if len(g['items']) > 1 and all(i['code'].startswith(first['code']) for i in g['items'][1:]):
                    g['title'] = first['label']; first['label'] = 'Overall condition'
        sec['groups'] = [g for g in sec['groups'] if g['items']]
        if sec['groups']:
            out.append(sec)
    return out, hdr

mast, mast_hdr = build_checklist('Mast Inspection', 'M')
sub, sub_hdr = build_checklist('Substructure Inspection', 'S')

# ---------- rigs ----------
CONTRACTOR_FIX = {'Cactus': 'Cactus Drilling', 'Expand Drilling': 'Expand Drilling Company'}
def fix_contractor(c):
    c = (c or '').strip()
    return CONTRACTOR_FIX.get(c, c)

def iso(d):
    return d.date().isoformat() if isinstance(d, datetime.datetime) else None

def num(v):
    if v is None or v == '':
        return None
    try:
        f = float(v)
        return int(f) if f == int(f) else f
    except (TypeError, ValueError):
        return None

def rig_name(v):
    if isinstance(v, float) and v == int(v):
        return str(int(v))
    return str(v).strip() if v is not None else ''

ws = wb['Rigs']
rh = [c.value for c in ws[1]]
rigs = []
for r in ws.iter_rows(min_row=2, values_only=True):
    if not r[0]:
        continue
    d = {}
    for k, v in zip(rh, r):
        if k not in d or d[k] in (None, ''):
            d[k] = v
    contractor = fix_contractor(d['Drilling Contractor'])
    if contractor in ('Test Contractor',) or d.get('Mast Serial Number') == 'something':
        continue
    rigs.append({
        'series': (str(d.get('Series') or '').strip()) or None,
        'modifier': (str(d.get('Modifier') or '').strip()),
        'id': d['ID'], 'contractor': contractor, 'name': rig_name(d['Rig Name']),
        'mastSerial': (d['Mast Serial Number'] or '').strip() if d['Mast Serial Number'] not in (None, 'NA') else '',
        'subSerial': (d['Substructure Serial Number'] or '').strip() if d['Substructure Serial Number'] not in (None, 'NA') else '',
        'hookLoad': num(d['Hook Load [kip]']), 'rotaryLoad': num(d['Rotary Load [kip]']), 'setbackLoad': num(d['Setback Load [kip]']),
        'mastMfr': (d['Mast Manufacturer'] or '').strip(), 'mastDate': iso(d['Mast date of manufacture']),
        'clearHeight': num(d['Mast Clear Height [ft]']), 'mastType': (d['Mast Type'] or '').strip(),
        'crown': (d['Crown Assembly'] or '').strip(),
        'mainSheaveQty': num(d['Main cluster sheave quantity']), 'mainSheaveDia': num(d['Main cluster sheave diameter']),
        'fastSheaveQty': num(d['Fast line sheave quantity']), 'fastSheaveDia': num(d['Fast line sheave diameter']),
        'deadSheaveQty': num(d['Dead line sheave quantity']), 'deadSheaveDia': num(d['Dead line sheave diameter']),
        'subMfr': (d['Substructure Manufacturer'] or '').strip(), 'subDate': iso(d['Substructure Date of Manufacture']),
        'subHeight': num(d['Substructure Height [ft]']), 'subType': (d['Substructure Type'] or '').strip(),
    })
rig_ids = {r['id'] for r in rigs}

# ---------- rig series (A–E, BOSS, Conventional) ----------
# Taken from the Series / Modifier columns of the Rigs tab when they are filled in;
# otherwise worked out from the Cactus rig number. Same rule as js/presets.js.
SERIES_RANGES = [(136, 139, 'A'), (140, 148, 'B'), (149, 155, 'C'), (156, 166, 'D'), (167, 172, 'E')]
def default_series(contractor, name):
    if contractor != 'Cactus Drilling':
        return 'Conventional'
    try:
        n = int(float(re.sub(r'[^0-9.]', '', str(name)) or 'x'))
    except ValueError:
        return 'Conventional'
    if 400 <= n < 500:
        return 'BOSS'
    for a, b, s in SERIES_RANGES:
        if a <= n <= b:
            return s
    return 'Conventional'

for r in rigs:
    if not r['series']:
        r['series'] = default_series(r['contractor'], r['name'])


# ---------- history: latest inspection per rig ----------
ins_ws = wb['Inspections']
ih = [c.value for c in ins_ws[1]]
inspections = {r[0]: dict(zip(ih, r)) for r in ins_ws.iter_rows(min_row=2, values_only=True) if r[0]}

def ratings_by_insp(sheet, hdr):
    ws = wb[sheet]
    out = {}
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not r or not r[2]:
            continue
        vals = {}
        for h, v in zip(hdr[5:], r[5:]):
            nr = norm_rating(v)
            if h and nr and nr != 'OK':
                vals[h] = nr
        out[r[2]] = vals
    return out

mast_r = ratings_by_insp('Mast Inspection', mast_hdr)
sub_r = ratings_by_insp('Substructure Inspection', sub_hdr)

f_ws = wb['Findings']
fh = [c.value for c in f_ws[1]]
findings_by_insp = collections.defaultdict(list)
for r in f_ws.iter_rows(min_row=2, values_only=True):
    if not r[0]:
        continue
    d = dict(zip(fh, r))
    findings_by_insp[d['Inspection ID']].append({
        'id': d['ID'], 'part': d['Damage Type'], 'damage': d['Damage Description'],
        'notes': d['Notes'], 'status': d['Status'] or 'Damaged',
        'remote': {k: v for k, v in (('location', d.get('Damage Location')), ('damage', d.get('Damage Picture')),
                                     ('repair', d.get('Repair Picture'))) if v and str(v).strip()}})

history = {}
for iid, ins in inspections.items():
    rid = ins['Rig ID No']
    if rid not in rig_ids or iid not in mast_r or not isinstance(ins['Inspection Date'], datetime.datetime):
        continue
    cur = history.get(rid)
    if cur and cur['date'] >= iso(ins['Inspection Date']):
        continue
    history[rid] = {
        'inspectionId': iid, 'date': iso(ins['Inspection Date']), 'type': ins['Inspection Type'],
        'mast': mast_r.get(iid, {}), 'sub': sub_r.get(iid, {}),
        'openFindings': [f for f in findings_by_insp.get(iid, []) if f['status'] != 'Repaired'],
        'mastPosition': ins['Mast Position'], 'subPosition': ins['Substructure Position'],
        'conditions': {k: (v if isinstance(v, bool) else None) for k, v in (
            ('mastNameplate', ins.get('Mast Nameplate')), ('mastCompNums', ins.get('Component Numbers Present')),
            ('mastDrawings', ins.get('Mast Drawings Used in Inspection')), ('subNameplate', ins.get('Substructure Nameplate on Structure')),
            ('subCompNums', ins.get('Substructure Component Numbers Present')), ('subDrawingAvail', ins.get('Substructure Drawing Available')),
            ('subDrawings', ins.get('Substructure Assembly Drawings Used in Inspection')))},
    }

# fleet-wide N/A rate (used for rigs with no history)
def na_rates(rmap):
    c = collections.Counter(); n = len(rmap)
    for vals in rmap.values():
        for k, v in vals.items():
            if v == 'NA':
                c[k] += 1
    return {k: round(v / n, 2) for k, v in c.items() if n and v / n >= 0.9}

# ---------- past inspections (for the records table and reprinting reports) ----------
CODE = {'OK': 'o', 'NA': 'n', 'U': 'u', 'M': 'm', 'X1': '1', 'X2': '2', 'X3': '3', 'X4': '4'}

def item_list(cl, kind):
    return [it for s in cl for g in s['groups'] for it in g['items'] if it['kind'] == kind]

def full_rows(sheet, hdr):
    ws = wb[sheet]; out = {}
    for r in ws.iter_rows(min_row=2, values_only=True):
        if r and r[2]:
            out[r[2]] = dict(zip(hdr, r))
    return out

mast_full = full_rows('Mast Inspection', mast_hdr)
sub_full = full_rows('Substructure Inspection', sub_hdr)

def encode(cl, row):
    if not row:
        return ''
    return ''.join(CODE.get(norm_rating(row.get(it['key'])), '.') for it in item_list(cl, 'rate'))

def texts(cl, row, part):
    out = {}
    if not row:
        return out
    for it in item_list(cl, 'text'):
        v = row.get(it['key'])
        if v and str(v).strip():
            out[f'{part}:{it["key"]}'] = str(v).strip()
    return out

def photo_paths(cl, row, part):
    out = {}
    if not row:
        return out
    for it in item_list(cl, 'photo'):
        paths = [str(row.get(k)).strip() for k in it['keys'] if row.get(k) and str(row.get(k)).strip()]
        if paths:
            out[f'{part}:{it["key"]}'] = paths
    return out

def yn(v):
    return v if isinstance(v, bool) else None

def gps(v):
    try:
        lat, lng = [float(x) for x in str(v).split(',')]
        return None if lat == 0 and lng == 0 else {'lat': lat, 'lng': lng, 'acc': 0}
    except (TypeError, ValueError):
        return None

STATUS_FIX = {'Pass': 'Complete', 'Fail': 'Complete'}
rig_by_id = {r['id']: r for r in rigs}
past = []
for iid, ins in inspections.items():
    contractor = fix_contractor(ins['Drilling Contractor'])
    if contractor == 'Test Contractor' or not isinstance(ins['Inspection Date'], datetime.datetime):
        continue
    rig = rig_by_id.get(ins['Rig ID No']) or {'id': ins['Rig ID No'], 'contractor': contractor, 'name': rig_name(ins['Rig Name'])}
    rig = dict(rig, contractor=contractor)
    fs = []
    for f in findings_by_insp.get(iid, []):
        fs.append({'id': f['id'], 'area': '', 'part': f['part'] or '', 'damage': f['damage'] or '',
                   'location': f['notes'] or '', 'notes': '', 'status': 'Repaired' if f['status'] == 'Repaired' else 'Damaged',
                   'remote': f['remote']})
    t = texts(mast, mast_full.get(iid), 'mast'); t.update(texts(sub, sub_full.get(iid), 'sub'))
    past.append({
        'id': iid, 'rigId': rig['id'], 'rig': rig, 'type': ins['Inspection Type'] or '', 'date': iso(ins['Inspection Date']),
        'inspector': (ins['Inspector'] or '').split('@')[0].replace('.', ' ').title() if ins['Inspector'] else '',
        'status': STATUS_FIX.get(ins['Status'], ins['Status'] or 'Unknown'), 'origStatus': ins['Status'] or '',
        'gps': gps(ins['GPS Location']),
        'conditions': {'mastPosition': ins['Mast Position'] or '', 'subPosition': ins['Substructure Position'] or '',
                       'mastNameplate': yn(ins['Mast Nameplate']), 'mastCompNums': yn(ins['Component Numbers Present']),
                       'mastDrawings': yn(ins['Mast Drawings Used in Inspection']), 'subNameplate': yn(ins['Substructure Nameplate on Structure']),
                       'subCompNums': yn(ins['Substructure Component Numbers Present']), 'subDrawings': yn(ins['Substructure Assembly Drawings Used in Inspection'])},
        'r': {'mast': encode(mast, mast_full.get(iid)), 'sub': encode(sub, sub_full.get(iid))},
        'text': t, 'findings': fs,
        'rphotos': {**photo_paths(mast, mast_full.get(iid), 'mast'), **photo_paths(sub, sub_full.get(iid), 'sub')},
    })
past.sort(key=lambda p: p['date'], reverse=True)

damage = collections.OrderedDict()
for r in wb['Damage'].iter_rows(min_row=2, values_only=True):
    if r[0]:
        damage.setdefault(r[0], []).append(r[1])

json.dump({'mast': mast, 'sub': sub, 'mastHeaders': mast_hdr[5:], 'subHeaders': sub_hdr[5:],
           'fleetNA': {'mast': na_rates(mast_r), 'sub': na_rates(sub_r)}},
          open(f'{OUT}/checklist.json', 'w'), indent=1)
json.dump(rigs, open(f'{OUT}/rigs.json', 'w'), indent=1)
json.dump(history, open(f'{OUT}/history.json', 'w'))
json.dump(damage, open(f'{OUT}/damage.json', 'w'), indent=1)
json.dump(past, open(f'{OUT}/past.json', 'w'))
print('past inspections', len(past), collections.Counter(p['status'] for p in past))

n_items = lambda cl: sum(1 for s in cl for g in s['groups'] for i in g['items'] if i['kind'] == 'rate')
print('mast sections', len(mast), 'items', n_items(mast))
print('sub sections', len(sub), 'items', n_items(sub))
print('rigs', len(rigs), 'history', len(history))
for s in mast + sub:
    print(s['id'], s['title'], [(g['title'], len(g['items'])) for g in s['groups']])
