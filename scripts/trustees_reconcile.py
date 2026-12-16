#!/usr/bin/env python3
"""
Lakeview records against the cemetery trustees' own burial list.

Reads  data/trustees_list_parsed.csv   the trustees' list (2 Oct 2026), parsed
                                       from their PDF. NOT in the repository:
                                       it is their compilation.
       data/timeline_people.csv, curation/duplicates.csv,
       curation/trustees_unresolved.csv
Writes data/trustees_reconciliation.csv, one line per row of their list, with
no names and no dates: the list's page, the person it is here, the raw Marker
value, and their plot only where it differs from ours or we have none.

A row is matched on surname, given names, birth, death and plot together,
best score first, one row to one record. Every row left over must be accounted
for below or in curation/, or the script stops.

Run:  python scripts/trustees_reconcile.py
"""
import csv, re, sys
from collections import Counter, defaultdict
from difflib import SequenceMatcher

SOURCE = 'lakeview-trustees'
# The PDF prints some long surnames over the next column. The parser left the
# surname on a row of its own, with no dates, plot or marker, and the rest of
# the entry on another row. Read against the PDF, 15 Dec 2026.
FRAGMENTS = {'Brown-Hayslett': 'LV0185', 'Fox-Longerbeam': 'LV1134', 'McIntire-Nagle': 'LV1481',
             'Messenheimer': 'LV1500', 'Soleyman-Begi': 'LV1870'}
TITLES = {'jr', 'sr', 'ii', 'iii', 'mrs', 'mr', 'dr', 'rev'}
MIN_SCORE = 3.5

def read(path):
    return list(csv.DictReader(open(path, encoding='utf-8-sig', newline='')))

def words(s):
    s = re.sub(r'[.,\-/()"]', ' ', s.lower()).replace("'", '')
    return [x for x in re.sub(r'[^a-z ]', '', s).split() if x not in TITLES]

def alike(a, b):
    return SequenceMatcher(None, a, b).ratio()

def plot_code(s):
    """C-31, C=38 and C-031 are one plot: the trustees' three-digit form."""
    m = re.match(r'^([A-Z]{1,2})[-=](\d{1,3})$', s.strip())
    return f'{m[1]}-{int(m[2]):03d}' if m else s.strip()

def ymd(y, m, d):
    return tuple(int(x) if x else None for x in (y, m, d))

def iso(s, precision):
    parts = [int(x) for x in s.split('-')] if s else []
    keep = {'day': 3, 'month': 2, 'year': 1}.get(precision, 0)
    return tuple((parts[:keep] + [None] * 3)[:3])

rows, ours = read('data/trustees_list_parsed.csv'), read('data/timeline_people.csv')
ours = [r for r in ours if r['cemetery'] == 'Lakeview']
for t in rows:
    t['b'], t['d'] = ymd(t['by'], t['bm'], t['bd']), ymd(t['dy'], t['dm'], t['dd'])
    t['w'], t['s'] = words(t['last'] + ' ' + t['rest']), ''.join(words(t['last']))
    # "E-037Y" is plot E-037 with the marker run into it; "C-074RIP" is the
    # same kind of overrun. The marker is carried as printed.
    m = re.match(r'^([A-Z]{1,2}-\d{1,3})([A-Z]*)$', t['plot'])
    if m and m[2]:
        t['plot'] = m[1]
        if m[2] == 'Y' and not t['marker']: t['marker'] = 'Y'
    t['plot'] = plot_code(t['plot'])
    if not t['plot']:   # a section or the columbarium, printed with no number
        m = re.search(r'\s(E|NE|N|C|Colum\w*)\s+[YyN]?\s*V?\s*$', t['raw'])
        t['place'] = m[1] if m and not (m[1] == 'N') else ''
    else: t['place'] = ''
for p in ours:
    p['b'], p['d'] = iso(p['birth_date'], p['birth_precision']), iso(p['death_date'], p['death_precision'])
    p['w'], p['s'] = words(p['name']), ''.join(words(p['surname']))

def score(t, p):
    s = 0
    for k in 'bd':
        a, b = t[k], p[k]
        if a[0] and b[0]:
            if a == b: s += 3 if a[2] else 2
            elif a[0] == b[0]: s += 1.5
            elif abs(a[0] - b[0]) <= 2: s += .3
            elif a[1:] == b[1:] and a[2]: s += 1        # same day, year misread
            else: s -= 1.5
    both = set(t['w']) & set(p['w'])
    sur = max([alike(t['s'], p['s'])] + [1 for x in both if x in (p['s'], t['s'])]) if t['s'] and p['s'] else 0
    s += 2 if sur > .95 else 1.2 if sur > .75 else -1
    given = max([1 if x == y else .8 if alike(x, y) > .75 else .5 if x[0] == y[0] and 1 in (len(x), len(y)) else 0
                 for x in t['w'] if x != t['s'] for y in p['w'] if y != p['s']] or [0])
    s += 2 * given if given else -1
    if t['plot'] and plot_code(p['plot']) == t['plot']: s += .7
    return s

index = defaultdict(set)
for j, p in enumerate(ours):
    for k in [('s', p['s'][:3]), ('b', p['b'][0]), ('d', p['d'][0])] + [('w', x) for x in p['w']]: index[k].add(j)

status, person = {}, {}
first = {}
for i, t in enumerate(rows):
    name = re.sub(r'\s+', ' ', t['raw']).strip()
    if name in FRAGMENTS: status[i], person[i] = 'fragment', FRAGMENTS[name]
    elif t['b'][0] or t['d'][0]:
        k = (tuple(t['w']), t['b'], t['d'])
        if k in first: status[i] = 'repeat'; person[i] = first[k]   # resolved below
        else: first[k] = i
pairs = []
for i, t in enumerate(rows):
    if i in status: continue
    cand = set()
    for k in [('s', t['s'][:3]), ('b', t['b'][0]), ('d', t['d'][0])] + [('w', x) for x in t['w']]:
        if k[1]: cand |= index[k]
    for j in cand:
        x = score(t, ours[j])
        if x >= MIN_SCORE: pairs.append((-x, i, j))
used = set()
for x, i, j in sorted(pairs):
    if i in status or j in used: continue
    status[i] = 'added' if ours[j]['sources'] == SOURCE else 'matched'
    person[i] = ours[j]['person_id']; used.add(j)

open_rows = {(u['page'], u['name_as_listed']): u for u in read('curation/trustees_unresolved.csv')}
for i, t in enumerate(rows):
    if i in status: continue
    k = (t['page'], f"{t['last']} {t['rest']}")
    if k not in open_rows: sys.exit(f'unaccounted for: page {t["page"]}, {t["raw"]}')
    status[i], person[i] = 'unresolved', ''
for i, s in status.items():
    if s == 'repeat': person[i] = person[person[i]]

# Plots are compared person by person: a record folded into another in
# curation/duplicates.csv speaks for the one that is kept.
keep = {}
for d in read('curation/duplicates.csv'):
    if d['verdict'] == 'same person':
        for x in (d['a_id'], d['b_id']):
            if x != d['keep']: keep[x] = d['keep']
by_id = {p['person_id']: p for p in ours}
plots = defaultdict(set)    # every plot any record of this person carries
for pid, p in by_id.items():
    if re.match(r'^[A-Z]{1,2}[-=]\d', p['plot']): plots[keep.get(pid, pid)].add(plot_code(p['plot']))
# Two rows that are one person here: the list holds them twice, under a
# maiden and a married name or with and without a detail. The later row is a
# repeat, unless it is the one that disagrees about the plot.
rows_of = defaultdict(list)
for i, s in status.items():
    if s in ('matched', 'added'): rows_of[keep.get(person[i], person[i])].append(i)
for pid, ii in rows_of.items():
    ii.sort(key=lambda i: (not (rows[i]['plot'] and plots[pid] and rows[i]['plot'] not in plots[pid]), i))
    for i in ii[1:]: status[i] = 'repeat'

out, tally = [], Counter()
for i, t in enumerate(rows):
    pid = keep.get(person[i], person[i]); mine = plots[pid]
    state = ''
    if status[i] in ('matched', 'added'):
        state = ('agree' if t['plot'] in mine else 'conflict') if mine and t['plot'] \
            else 'theirs-only' if t['plot'] else 'ours-only' if mine else 'neither'
    tally[status[i]] += 1; tally['plot ' + state] += 1
    out.append([i + 1, t['page'], status[i], pid, t['marker'], 'yes' if t['plot'] or t['place'] else 'no', state, t['plot'] if state in ('conflict', 'theirs-only') else ''])
with open('data/trustees_reconciliation.csv', 'w', encoding='utf-8', newline='') as f:
    w = csv.writer(f); w.writerow(['row', 'page', 'status', 'person_id', 'marker_unexplained', 'has_plot', 'plot_state', 'trustees_plot']); w.writerows(out)
print(dict(tally)); print('marker', Counter(r[4] for r in out), 'N without a plot', sum(r[4] == 'N' and r[5] == 'no' for r in out), 'without a plot', sum(r[5] == 'no' for r in out))
named = {r[3] for r in out}
alone = [p for pid, p in by_id.items() if keep.get(pid, pid) == pid and pid not in named]
print('our Lakeview people not on their list:', len(alone))
if '-v' in sys.argv:
    for p in alone: print('  ', p['person_id'], p['name'], p['birth_date'], p['death_date'], p['plot'], p['sources'])
    for r, t in zip(out, rows):
        if r[6] in ('conflict', 'theirs-only') or r[2] not in ('matched',): print(r, t['raw'], plots[r[3]])
