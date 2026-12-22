// Acceptance tests (APP_SPEC §9, as corrected by CLAUDE.md) against the
// built JSON in app/data. Run `npm run data` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readCsv } from '../scripts/csv.mjs';
import { marriedWhen, aliveCount, familyOf, aliveOn, dayOf, bounds } from '../app/src/derive.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../app/data/${f}`, import.meta.url), 'utf8'));
const people = load('people.json');
const byId = new Map(people.map(p => [p.id, p]));
const count = (f) => people.filter(f).length;

test('records: data/timeline_people.csv as it stands (CLAUDE.md acceptance values)', () => {
  const R = load('summary.json').records;
  assert.equal(R.rows, 2736); // 2,732, plus four from the trustees' list (15 Dec 2026)
  assert.deepEqual(R.usable, { yes: 2574, no: 64, deathOnly: 50, birthOnly: 48 });
  assert.deepEqual(R.cemeteries, { L: 2105, H: 263, P: 368 });
  assert.deepEqual([R.cod, R.stone, R.disputed, R.censusMatched, R.censusOccupation], [17, 744, 22, 374, 212]);
});

test('people: owner-confirmed duplicates counted once (curation/duplicates.csv)', () => {
  assert.equal(people.length, 2686);
  const S = load('summary.json');
  assert.deepEqual([S.folded, S.mergedPeople, S.maybePairs, S.unresolvedPairs, S.unresolvedRecords], [50, 50, 7, 10, 4]);
  assert.deepEqual(people.filter(p => p.unresolved === 'stone-gives-death').map(p => p.id).sort(), ['LV0082', 'LV0624', 'LV0823', 'LV0964']);
  { const p = people.find(x => x.id === 'LV0012'), q = people.find(x => x.id === 'LV1021');
    assert.ok(p.maybe.some(m => m.id === q.id && m.why === 'birth-is-death') && q.maybe.some(m => m.id === p.id && m.why === 'birth-is-death')); }
  assert.equal(people.length + S.folded, S.records.rows);
  assert.equal(people.reduce((n, p) => n + p.aka.length, 0), 50);
  assert.equal(count(p => p.use === 'yes'), 2524);
  assert.equal(count(p => p.use === 'no'), 64);
  assert.equal(count(p => p.use === 'death-only'), 50);
  assert.equal(count(p => p.use === 'birth-only'), 48);
  assert.equal(count(p => p.cem === 'L'), 2070);
  assert.equal(count(p => p.cem === 'H'), 254);
  assert.equal(count(p => p.cem === 'P'), 362);
  assert.equal(count(p => p.cod), 17);
  assert.equal(count(p => p.stone || p.stoneHeld), 744);
  assert.equal(count(p => p.disp), 22);
  assert.equal(count(p => p.census.length), 374);
  assert.equal(count(p => p.census.some(c => c.occ)), 212);
  assert.equal(count(p => p.fam.length), 394); // 22 Dec 2026: two people lost a wrong spouse link, two gained the right one
  // no folded record survives as a person, and no link points at one
  const folded = new Set(people.flatMap(p => p.aka.map(a => a.id)));
  assert.ok(people.every(p => !folded.has(p.id) && p.fam.every(f => !folded.has(f.id) && f.id !== p.id)));
  // the Trammell / Thompson couple: two pairs of records, one marriage
  const eliz = people.find(p => p.aka.some(a => a.id === 'PV0356') || p.id === 'PV0356');
  assert.equal(eliz.fam.filter(f => f.rel === 'spouse').length, 1);
  // Milbourn and Donaldson: folded on 29 Oct 2026, split on 15 Dec by the owner
  assert.ok(byId.get('LV0663') && byId.get('LV0327') && !byId.get('LV0327').aka.some(a => a.id === 'LV0663'));
  // "not sure" pairs stay two people and name each other
  const a = byId.get('LV0363'), b = byId.get('LV1150');
  assert.ok(a && b && a.maybe.some(m => m.id === 'LV1150') && b.maybe.some(m => m.id === 'LV0363'));
});

test('the site header states the people count', () => {
  const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, new RegExp(`Three cemeteries, ${people.length.toLocaleString('en-US')} people`));
});

test('no decision date is typed into the app: each comes from curation/', () => {
  const month = '(January|February|March|April|May|June|July|August|September|October|November|December)';
  for (const f of readdirSync(new URL('../app/src/', import.meta.url)).filter(f => f.endsWith('.js'))) {
    const src = readFileSync(new URL(`../app/src/${f}`, import.meta.url), 'utf8');
    assert.equal(src.match(new RegExp(`[0-9]{1,2} ${month} 202[0-9]`, 'g')), null, `${f} states a 202x date in its own words`);
  }
  for (const p of people) {
    for (const a of p.aka) assert.match(a.decided, /^\d{4}-\d{2}-\d{2}$/, `${p.id} aka ${a.id}`);
    if (p.c1870) assert.match(p.c1870.decided, /^\d{4}-\d{2}-\d{2}$/, `${p.id} 1870`);
    for (const s of Object.values(p.ss || {})) assert.match(s.decided, /^\d{4}-\d{2}-\d{2}$/, `${p.id} schedule`);
  }
});

test('the link preview states the same people count and its image ships', () => {
  const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const n = people.length.toLocaleString('en-US');
  const counts = [...html.matchAll(/([\d,]+) people/g)].map(m => m[1]);
  assert.ok(counts.length >= 4 && counts.every(c => c === n), `every people count in index.html is ${n}: ${counts}`);
  const image = /property="og:image" content="[^"]*\/([\w.-]+)"/.exec(html)[1];
  assert.ok(readFileSync(new URL(`../app/${image}`, import.meta.url)).length > 10000);
});

// The records' match with timeline_population.csv is checked in the build,
// which stops if any year differs; this test checks the curve on people.
test('living population by year, on people, matches APP_SPEC §13 for all 273 years', () => {
  // people, not records: the build checks the records against timeline_population.csv
  // 1900 was 1231 in APP_SPEC §13; HM0250's death certificate puts her birth in
  // 1900, not 1901 (curation/date_corrections.csv, owner's decision of 30 Oct 2026).
  const expect = { 1800: 11, 1850: 327, 1866: 598, 1900: 1233, 1927: 1430, 1950: 1258, 2000: 415 };
  for (const [y, n] of Object.entries(expect)) assert.equal(aliveCount(people, +y), n, `year ${y}`);
  const pop = load('population.json');
  assert.equal(pop.length, 273);
  for (const [y, n] of pop) assert.equal(aliveCount(people, y), n, `population file year ${y}`);
  const peak = pop.reduce((a, b) => (b[1] > a[1] ? b : a));
  assert.deepEqual(peak, [1927, 1430]);
});

test('family integrity: the C-52 Taylor plot', () => {
  const c52 = people.filter(p => p.cem === 'L' && p.plot === 'C-052' && /taylor/i.test(p.surname));
  assert.equal(c52.length, 6);
  const lewis = people.find(p => p.name === 'Lewis Taylor');
  const fam = familyOf(lewis, byId);
  assert.deepEqual(fam.spouses.map(s => s.person.name).sort(), ['Elizabeth Roberts Taylor', 'Ruth W. Bradfield Taylor']);
  assert.deepEqual(fam.children.map(s => s.person.name).sort(), ['Ella Gertrude Taylor', 'Willie N. Taylor']);
  for (const child of fam.children) {
    const parents = familyOf(child.person, byId).parents.map(x => x.person.name).sort();
    assert.deepEqual(parents, ['Elizabeth Roberts Taylor', 'Lewis Taylor']);
  }
  for (const s of fam.spouses) assert.ok(s.basis, 'every resolved edge carries a basis');
  const george = people.find(p => p.name === 'George Oscar Taylor');
  assert.equal(george.fam.length, 0, 'his stone does not say whose son he was');
  const willie = people.find(p => p.name === 'Willie N. Taylor');
  assert.equal(willie.cod, 'Diptheria', 'source spelling preserved');
});

test('every id in every *_ids field resolves', () => {
  for (const p of people) for (const f of p.fam) assert.ok(byId.has(f.id), `${p.id} -> ${f.id}`);
});

test('event overlay', () => {
  const ev = load('events.json');
  assert.equal(ev.length, 137, 'CLAUDE.md supersedes the spec: 133, plus four founding-era events added 29 Oct 2026');
  const layers = {};
  for (const e of ev) layers[e.layer] = (layers[e.layer] || 0) + 1;
  assert.deepEqual(layers, { national: 41, education: 26, regional: 21, medical: 22, economic: 17, local: 10 });
  assert.equal(ev.filter(e => e.confidence === 'disputed').length, 1);
  assert.ok(ev.filter(e => e.confidence === 'unverified').length >= 5);
  assert.ok(ev.filter(e => !e.dated).every(e => e.date === ''));
  const rail = ev.find(e => /Washington and Ohio Railroad reaches Hamilton/.test(e.title));
  assert.equal(rail.confidence, 'disputed');
  const off = load('context.json').cemeteryOfficial;
  assert.equal(off.length, 3);
  for (const c of off) assert.ok(c.county_grave_count < c.project_record_count, c.name);
});

test('possibly living: no birth date published without a death date inside 110 years', () => {
  const people = load('people.json'), now = new Date().getFullYear();
  const held = people.filter(p => p.withheld);
  assert.equal(held.length, 14); // 13, plus Oswald H. Ganley from the trustees' list
  for (const p of held) assert.ok(!p.bd && p.by === null && !p.dd && p.age === null, p.id);
  for (const p of held) assert.ok(!p.stone, `${p.id}: the stone reading carries the withheld date`);
  assert.equal(held.filter(p => p.stoneHeld).length, 2);
  // no published entry that refers to a withheld person repeats the birth date
  const raw = new Map(readCsv(fileURLToPath(new URL('../data/timeline_people.csv', import.meta.url))).map(r => [r.person_id, r]));
  const about = (o, id, hits = []) => {
    if (Array.isArray(o)) o.forEach(x => about(x, id, hits));
    else if (o && typeof o === 'object') { if (Object.values(o).includes(id)) hits.push(JSON.stringify(o)); Object.values(o).forEach(x => about(x, id, hits)); }
    return hits;
  };
  const out = ['people.json', 'family.json', 'stones.json'].map(load);
  for (const p of held) {
    const d = raw.get(p.id).birth_date;
    for (const s of about(out, p.id)) assert.ok(!s.includes(d), `${p.id}: ${d} is published in ${s.slice(0, 80)}`);
  }
  // a stone that records a death (curation/unresolved.csv) is not a living person
  for (const p of people) if (!p.dd && !p.unresolved && p.by !== null) assert.ok(p.by <= now - 110, `${p.id} born ${p.by} with no death date`);
  for (const p of people) for (const a of p.aka) if (!a.dd && a.bd) assert.ok(+a.bd.slice(0, 4) <= now - 110, a.id);
});

test('era bands', () => {
  const eras = load('eras.json');
  assert.equal(eras.length, 30);
  const layers = {};
  for (const e of eras) layers[e.layer] = (layers[e.layer] || 0) + 1;
  assert.deepEqual(layers, { documentation: 9, social: 7, education: 3, medical: 3, economic: 2, national: 6 });
  const open = eras.filter(e => e.open);
  assert.deepEqual(open.map(e => e.id).sort(), ['doc-modern-survey', 'med-antibiotic']);
  for (const e of open) assert.equal(e.end, '');
  assert.deepEqual(eras.filter(e => e.confidence !== 'verified').map(e => e.id), ['econ-rural-electrification']);
  const mr = eras.find(e => e.id === 'soc-massive-resistance'), df = eras.find(e => e.id === 'soc-disfranchisement');
  assert.ok(mr.start >= df.start && mr.end <= df.end, 'massive resistance nests inside disfranchisement');
  const sr = eras.find(e => e.id === 'nat-space-race'), cw = eras.find(e => e.id === 'nat-cold-war');
  assert.ok(sr.start >= cw.start && sr.end <= cw.end, 'the space race nests inside the cold war');
  for (const id of ['nat-korean-war', 'nat-vietnam-war']) {
    const w = eras.find(e => e.id === id);
    assert.ok(w.start >= cw.start && w.end <= cw.end, `${id} nests inside the cold war`);
  }
  assert.equal(new Set(eras.map(e => e.id)).size, 30);
  for (const e of eras) assert.ok(e.basis, e.id);
  const ctx = load('context.json');
  assert.equal(ctx.papers.length, 12);
  assert.equal(ctx.papers.reduce((s, p) => s + p.issues, 0), 5646);
  assert.equal(ctx.papers.find(p => p.code === 'TWEP').issues, 113);
  assert.equal(ctx.demography.length, 15);
  for (const d of ctx.demography.filter(d => d.year >= 1870)) {
    assert.equal(d.total, null); assert.equal(d.black_share_pct, null); assert.ok(d.black_total > 0);
  }
});

test('families across generations: every tie sourced, every guess marked', () => {
  const G = load('family.json').generations;
  // 289 families, 1,137 people and 860 guesses before 15 Dec 2026. Reading C=38
  // and C-075 as plots adds two guesses; not resting one on a disputed plot drops 18.
  // Removing the Ethel / Inez Brown link (22 Dec 2026) lets a guessed Brown family of three show.
  assert.equal(G.length, 285);
  assert.equal(G.reduce((s, f) => s + f.n, 0), 1123);
  const k = (src) => G.reduce((s, f) => s + f.links.filter(l => l.src === src).length + f.spouses.filter(x => x.src === src).length, 0);
  // 24 Nov 2026: the owner confirmed Joseph and Josephine Janney from their
  // shared headstone, so one guessed tie became a stated one.
  assert.deepEqual([k('census'), k('stone'), k('probable')], [96, 1, 845]);
  assert.ok(!G.find(f => f.members.some(m => m.id === 'LV0568')).members.find(m => m.id === 'LV0568').unconfirmed);
  const seen = new Set();
  for (const f of G) {
    assert.ok(f.ng >= 2 && f.links.length >= 1);
    const ids = new Set(f.members.map(m => m.id));
    for (const m of f.members) {
      const p = byId.get(m.id);
      assert.ok(p, `unknown member ${m.id}`);
      assert.ok(!seen.has(m.id), `${m.id} in two families`); seen.add(m.id);
      if (p.withheld) assert.equal(m.by, null, `withheld birth published for ${m.id}`);
    }
    for (const l of f.links) {
      assert.ok(ids.has(l.p) && ids.has(l.c));
      assert.ok(['record', 'census', 'probable'].includes(l.src));
      if (l.src === 'record') assert.ok(byId.get(l.c).fam.some(x => x.rel === 'parent' && x.id === l.p) || byId.get(l.p).fam.some(x => x.rel === 'child' && x.id === l.c));
      if (l.src === 'census') assert.match(l.basis, /^\d{4} census/);
      if (l.src === 'probable') { const a = byId.get(l.p), c = byId.get(l.c); assert.equal(a.cem, 'L'); assert.equal(a.plot, c.plot); assert.match(l.basis, /a guess, not a stated link/); }
    }
    // A member tied only by guesses is marked unconfirmed.
    for (const m of f.members) {
      const ties = [...f.links.filter(l => l.p === m.id || l.c === m.id).map(l => l.src), ...f.spouses.filter(x => x.a === m.id || x.b === m.id).map(x => x.src)];
      const spouseHere = byId.get(m.id).fam.some(x => x.rel === 'spouse' && ids.has(x.id));
      if (!spouseHere && ties.length && ties.every(t => t === 'probable')) assert.ok(m.unconfirmed, `${m.id} should be unconfirmed`);
    }
  }
  // The Janneys: father at Harmony, son at Lakeview, joined by the 1860 census.
  const j = G.find(f => f.members.some(m => m.id === 'LV0567'));
  assert.ok(j.members.some(m => m.id === 'HM0095'));
  assert.ok(j.links.some(l => l.p === 'HM0095' && l.c === 'LV0567' && l.src === 'census'));
  assert.ok(j.spouses.some(s => s.a === 'LV0567' && s.b === 'LV0568' && s.src === 'stone'));
  // No tie of this view enters a person's own family links.
  assert.equal(load('summary.json').anyFamily, 394);
});

test('died at Hamilton, buried elsewhere: certificates, not people here', () => {
  const E = load('leads.json').certificatesElsewhere;
  assert.equal(E.length, 218);
  for (const r of E) {
    assert.ok(!byId.has(r.anchor), 'not a person id');
    assert.match(r.record, /^https:\/\/www\.familysearch\.org\/ark:\/61903\/1:1:/);
    assert.ok(!('parents' in r) && !('spouse' in r) && !('informant' in r));
  }
  assert.deepEqual(E.filter(r => r.surname === 'Rogers').map(r => r.place), ['Leesburg', 'Leesburg', 'Leesburg', 'Union Cemetery, Leesburg']);
});

test('family layer', () => {
  const fam = load('family.json');
  assert.equal(fam.events.length, 333); // 336 in the CSV; two widowed were entered twice through duplicate records, one child_born is dated by a withheld birth, three widowed rest on removed links, three follow from added ones
  assert.equal(new Set(fam.events.map(e => e.person_id)).size, 188); // 190 in the CSV; Elizabeth Trammell's two records are one person, LV1021's one event is dated by a withheld birth, LV1016's rests on a removed link, LV2098's come from added ones
  const kinds = {};
  for (const e of fam.events) kinds[e.event] = (kinds[e.event] || 0) + 1;
  assert.deepEqual(kinds, { widowed: 114, child_died: 112, child_born: 106, died_in_childbirth: 1 });
  const canonId = (id) => byId.has(id) ? id : people.find(p => p.aka.some(a => a.id === id)).id;
  const keys = fam.events.filter(e => e.event === 'widowed').map(e => `${canonId(e.person_id)}|${canonId(e.about_person_id)}`);
  assert.equal(new Set(keys).size, keys.length, 'no one is widowed twice by one death');
  assert.equal(fam.losses.length, 44);
  assert.equal(fam.losses.filter(l => l.n_lost >= 3).length, 4);
  assert.equal(fam.losses.filter(l => l.span_days !== null && l.span_days <= 30).length, 26);
  assert.equal(fam.births.length, 58);
  assert.equal(fam.births.filter(b => b.source.startsWith('register')).length, 48);
  // The CSV's 42 rows: 36 called genuine, 6 duplicates. The app shows a genuine
  // cluster only for members tied by surname or family link, dying within 90 days.
  const shown = fam.lossesCemetery.filter(c => c.assessment === 'apparent genuine loss cluster');
  assert.equal(fam.lossesCemetery.length, 20);
  assert.equal(shown.length, 14);
  const P = new Map(load('people.json').map(p => [p.id, p]));
  for (const c of shown) {
    assert.ok(c.span_days <= 90 && c.n_lost === c.people.length && c.n_lost >= 2, c.plot);
    const who = c.people.map(x => P.get(x.id));
    for (const a of who) assert.ok(who.some(b => b !== a && (a.surname.toLowerCase() === b.surname.toLowerCase() || a.fam.some(f => f.id === b.id) || b.fam.some(f => f.id === a.id))), `${c.plot}: ${a.name} is tied to no other member`);
  }
  assert.ok(!shown.some(c => c.plot === 'N-052'), 'N-052 (2025) spans 171 days across three surnames');
  assert.equal(fam.lossesCemetery.filter(c => c.assessment.startsWith('likely DUPLICATE')).length, 6);
  // 8 in the CSV. Ida Clark's rested on a removed link; George Everhart's "second
  // wife" is his first, entered twice (LV0392, LV0708).
  assert.equal(fam.marriages.length, 7); // Marion B. Young's comes from the links the owner added
  assert.ok(!fam.marriages.some(m => ['PV0035', 'LV0405'].includes(m.person_id)));
  assert.equal(fam.marriages.filter(m => m.not_after === null).length, 6);
  const lewis = fam.marriages.find(m => m.person_name === 'Lewis Taylor');
  assert.deepEqual([lewis.not_before, lewis.not_after], [1857, 1860]);
});

test('marriages the owner adopted, and links the owner removed', () => {
  const { married } = load('family.json');
  assert.equal(married.length, 28);
  assert.equal(married.filter(m => m.precision === 'day').length, 9);
  for (const m of married) {
    assert.ok(byId.get(m.a).fam.some(f => f.rel === 'spouse' && f.id === m.b), `${m.a}-${m.b}`);
    assert.ok(byId.get(m.a).dd && byId.get(m.b).dd, 'a marriage date is shown only where both deaths are recorded');
    assert.match(m.record, /^https:\/\/www\.familysearch\.org\/ark:\/61903\/1:1:[A-Z0-9]{4}-[A-Z0-9]{3,4}$/);
    // a year worked out from the census is never given as a day or an exact year
    assert.equal(m.precision === 'about', m.kind === 'census-1900');
    assert.equal(marriedWhen(m).startsWith('about '), m.precision === 'about');
  }
  for (const [a, b] of [['LV1016', 'LV1017'], ['LV0164', 'LV0167'], ['PV0039', 'PV0035']]) {
    assert.ok(!byId.get(a).fam.some(f => f.id === b) && !byId.get(b).fam.some(f => f.id === a), `${a}-${b}`);
  }
  assert.deepEqual(byId.get('PV0035').fam.map(f => f.id), ['PV0040']);
  // the husbands the sources name, linked by the owner
  for (const [w, h] of [['LV1016', 'LV2098'], ['LV1017', 'LV2098'], ['LV0167', 'LV0169']]) for (const [x, y] of [[w, h], [h, w]]) assert.ok(byId.get(x).fam.some(f => f.rel === 'spouse' && f.id === y), `${x}-${y}`);
});

test('quality flags', () => {
  const disputed = load('disputed.json');
  const flagged = people.filter(p => p.disp);
  assert.equal(flagged.length, 22);
  for (const p of flagged) {
    assert.ok(disputed.some(d => d.person_id === p.id && d.status.startsWith('DISPUTED')), p.id);
    assert.ok(p.alt && (p.alt.by.length || p.alt.dy.length), `${p.id} has readings to show`);
  }
  const ramey = byId.get('PV0193');
  assert.equal(ramey.use, 'no');
  assert.equal(aliveOn(ramey, dayOf(1900, 1, 1)), 'unplaceable');
  // a disputed person is never 'certain' inside the disputed span
  const sag = byId.get('LV0812');
  assert.equal(aliveOn(sag, dayOf(1886, 1, 1)), 'possible');
  assert.equal(bounds(sag).b.p, 'disputed');
});

// ---------------------------------------------------------------------------
// Years lived (owner's brief, "APP_SPEC §11"): median age at death of adults
// who reached 20, Lakeview against Pleasant Valley.
// ---------------------------------------------------------------------------
test('longevity: era medians, n and gaps', () => {
  const L = load('longevity.json');
  const got = L.eras.map(e => [e.era, e.lakeview_median, e.lakeview_n, e.pv_median, e.pv_n, e.gap]);
  assert.deepEqual(got, [
    ['1920-1949', 69.0, 462, 56.0, 39, 13.0],
    ['1950-1999', 76.0, 746, 68.0, 188, 8.0],
    ['2000-2026', 79.0, 336, 75.0, 74, 4.0],
  ]);
  assert.equal(L.measure, 'median age at death, adults who reached 20');
  assert.equal(L.not, 'life expectancy at birth');
});

test('longevity: gap by decade, 1920s to 2010s, with Pleasant Valley n', () => {
  const L = load('longevity.json');
  assert.deepEqual(L.decades.map(d => d.decade), [1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010]);
  assert.deepEqual(L.decades.map(d => d.gap), [10.0, 12.0, 16.0, 11.0, 9.0, 10.0, 5.0, 4.0, 3.0, 6.0]);
  assert.deepEqual(L.decades.map(d => d.pv_n), [11, 15, 13, 25, 32, 37, 42, 52, 37, 31]);
});

test('longevity: 2000-2026 is not established, the earlier eras are', () => {
  const L = load('longevity.json');
  const [a, b, c] = L.eras;
  assert.ok(a.significant && b.significant);
  assert.equal(c.significant, false);
  assert.ok(Math.abs(c.p - 0.082) < 0.0005, `p ${c.p}`);
  assert.deepEqual(c.ci95, [-2.5, 8.0]);
  assert.ok(c.ci95[0] < 0 && c.ci95[1] > 0, 'interval crosses zero');
});

test('longevity: robustness matches the reference output', () => {
  const L = load('longevity.json');
  assert.deepEqual(L.dayPrecision.map(r => r.gap), [12.5, 8.0, 3.5]);
  assert.deepEqual(Object.values(L.coverage).map(c => c.pct), [95.1, 92.1, 88.7]);
  assert.equal(L.reference.agrees, true);
});

test('longevity: the rendered section keeps the rules', async () => {
  const { longevitySection } = await import('../app/src/record-longevity.js');
  const D = { longevity: load('longevity.json') };
  const sec = longevitySection(D.longevity);
  const text = sec.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(!/life expectancy/i.test(text.replace(/This is not life expectancy|Life expectancy at birth is a different measure/g, '')), 'never called life expectancy');
  assert.match(text, /This is not life expectancy/);
  assert.match(text, /two burial populations, not two samples of Hamilton/);
  assert.match(text, /Not established/);
  assert.doesNotMatch(text, /\b4(\.0)? years\b/, 'the 2000-2026 gap is not printed as a finding');
  for (const e of D.longevity.eras) for (const k of [e.lakeview_n, e.pv_n]) assert.match(text, new RegExp(`n=${k.toLocaleString('en-US')}(?!\\d)`), `n=${k} printed`);
  for (const d of D.longevity.decades) assert.match(sec, new RegExp(`n=${d.pv_n}(?!\\d)`), `${d.decade}s Pleasant Valley n printed`);
  assert.doesNotMatch(text, /\b(because|caused by|due to|rank|ranking of the (two )?grounds is)\b/i, 'no cause, no ranking');
  assert.match(sec, /class="source"/);
});

test('longevity: the page says why the comparison starts where it does', async () => {
  const L = load('longevity.json');
  assert.deepEqual(L.before, { start: 1920, lakeview_n: 246, pv_n: 2, pv_earliest_death: 1911 });
  const { longevitySection } = await import('../app/src/record-longevity.js');
  const text = longevitySection(L).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Why the comparison starts in 1920/);
  assert.match(text, /246 dated adult deaths at Lakeview and 2 at Pleasant Valley, the earliest in 1911, before the ground's 1922 opening/);
});

test('longevity: the 1920-1949 gap is shown to depend on year-only dates', async () => {
  const L = load('longevity.json');
  assert.deepEqual(L.bothDay.map(r => [r.era, r.lakeview_n, r.pv_n, r.gap, r.ci95, r.established]), [
    ['1920-1949', 282, 15, 12.0, [-3.0, 25.0], false],
    ['1950-1999', 550, 86, 8.0, [0.5, 11.0], true],
    ['2000-2026', 313, 48, 2.5, [-3.5, 9.0], false],
  ]);
  assert.deepEqual([L.pvHeaping.n, L.pvHeaping.ending_0_or_5], [151, 23]);
  assert.ok(L.pvHeaping.p > 0.05);
  const { longevitySection } = await import('../app/src/record-longevity.js');
  const text = longevitySection(L).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /The 1920 – 1949 gap depends on dates known only to the year\./);
  assert.match(text, /24 of Pleasant Valley's 39 adults in that era have no birth or death date to the day/);
  assert.match(text, /with 15 people left its interval runs from −3\.0 to 25\.0 and includes zero/);
  assert.match(text, /23 of 151 end in 0 or 5, fewer than the one in five/);
  // only the first era is flagged: 2000-2026 was never established, 1950-1999 holds
  assert.equal((text.match(/depends on dates known only to the year/g) || []).length, 1);
});

test('stones: how the 1948 survey names people, and the stones cut before the death', async () => {
  const { naming: N } = load('stones.json');
  assert.equal(N.read, 744);
  assert.deepEqual(N.byCemetery, { L: 744, H: 0, P: 0 });
  // 311 adults since Alice P. Milbourn was split from Donaldson (15 Dec 2026). 310, not 309, before that: LV0269 Laura L. Cox's stone gives no age; her death certificate
  // (curation/date_corrections.csv, 30 Oct 2026) gives 84, so she is now counted an adult.
  assert.deepEqual(N.periods.map(p => [p.adults, p.wifeOf, p.husbandOf, p.kids, p.childOf]), [[42, 14, 0, 33, 25], [219, 51, 0, 54, 27], [311, 38, 1, 22, 6]]);
  assert.deepEqual([N.wifeOf.length, N.husbandOf.length, N.childOf.length], [103, 1, 58]);
  const O = N.openDate;
  assert.deepEqual([O.after.length, O.noDeath.length, O.neverCut.length], [16, 4, 5]);
  assert.ok(O.after.every(s => s.dy > 1950) && O.noDeath.every(s => s.dy === null));
  // a full date followed by "d." is not an open date
  assert.ok(![...O.after, ...O.noDeath, ...O.neverCut].some(s => /Saunders/.test(s.text)));
  const { namingSection } = await import('../app/src/record-naming.js');
  const text = namingSection(N).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /On 103 adult stones a woman is named as someone's wife\. On one a man is named as someone's husband\./);
  assert.match(text, /has no field for sex and the app does not guess it from names/);
  assert.match(text, /Harmony and Pleasant Valley have no 1948 readings in this record/);
});

test('stones: the one who lived on', () => {
  const { widowhood: W } = load('stones.json');
  assert.deepEqual([W.linked, W.couples, W.missingYear, W.disputedOut, W.sameCouple], [126, 113, 10, 3, 0]);
  assert.equal(W.median, 14);
  assert.deepEqual([W.atLeast20, W.atLeast30, W.long.length], [35, 14, 14]);
  // the Trammell / Thompson marriage was two crossed pairs of records; merged, it appears once
  assert.equal(W.long.filter(c => /Trammel|Thompson/.test(c.first.name + c.last.name)).length, 1);
  assert.equal(W.buckets.reduce((s, b) => s + b.n, 0), W.couples);
  assert.ok(W.long.every(c => c.last.dy - c.first.dy === c.years && c.years >= 30));
});

test('deaths together: the 1918 influenza window, the one cluster the app marks', () => {
  const C = load('clusters.json');
  assert.equal(C.length, 1);
  const c = C[0];
  assert.deepEqual([c.from, c.to, c.reason], ['1918-10-01', '1918-12-31', 'Influenza pandemic peaks in Virginia']);
  // expected 3.25 -> 3.33 and p 0.018 -> 0.021 (30 Oct 2026): 44 death dates known only to the year
  // or month now carry the day from the death certificate, which adds to the baseline.
  assert.deepEqual([c.observed, c.expected, c.households, c.p, c.pTested], [8, 3.33, 7, 0.021, 0.042]);
  assert.deepEqual([c.young, c.youngOf, c.youngOther, c.otherOf, c.pAge], [5, 8, 8, 46, 0.015]);
  assert.deepEqual(c.people.map(p => p.age), [30, 66, 27, 9, 24, 17, 28, 67]);
  assert.ok(c.people.every(p => byId.has(p.id)));
});

test('1870 census: owner-adopted links (curation/census_1870_links.csv), kept apart from the 1880-1950 counts', () => {
  const linked = people.filter(p => p.c1870);
  assert.equal(linked.length, 41);
  assert.equal(linked.filter(p => p.c1870.verdict === 'strong').length, 31);
  assert.ok(linked.every(p => p.c1870.with.every(w => byId.has(w.id))));
  assert.equal(byId.get('LV0765').c1870.name, 'James B Pugh');
});

test('1850 and 1860 slave schedules: owner-adopted readings (curation/slave_schedule_<year>_links.csv), a lower bound', () => {
  const inYear = (y) => people.filter(p => p.ss?.[y]);
  const owners = (y) => inYear(y).filter(p => p.ss[y].role === 'owner');
  assert.deepEqual(owners(1860).map(p => p.id).sort(), ['HM0079', 'HM0158', 'LV0906']);
  assert.equal(owners(1860).reduce((n, p) => n + p.ss[1860].people.length, 0), 11);
  assert.equal(inYear(1860).filter(p => p.ss[1860].role === 'hirer').length, 6);
  assert.deepEqual(owners(1850).map(p => p.id).sort(), ['HM0079', 'LV0019', 'LV0448']);
  assert.equal(owners(1850).reduce((n, p) => n + p.ss[1850].people.length, 0), 10);
  assert.equal(inYear(1850).length, 3, 'the 1850 pages record no hiring');
  assert.ok(!byId.get('LV0570').ss, 'James H. Jones: identity not settled, not shown');
  assert.ok(!byId.get('HM0132').ss, 'James Muse (1850): not established, not shown');
  const L = load('leads.json').slaveSchedules;
  assert.deepEqual([L[1860].searched, L[1860].surnames, L[1860].held], [207, 101, 11]);
  assert.deepEqual([L[1850].searched, L[1850].surnames, L[1850].held], [141, 72, 10]);
});

test('the enslaved people named in the 1850s records are listed, never made people', () => {
  const E = load('leads.json').enslavedNamed;
  assert.equal(E.length, 20);
  assert.equal(E.filter(r => r.name === 'Flavius').length, 1, 'Flavius, probably entered twice, is one row');
  const names = new Set(people.map(p => p.name));
  for (const r of E) assert.ok(!names.has(r.name), `${r.name} must not be a person here`);
});

// The "Jump to…" menu finds each date by a row's title or plot. A reworded
// title would drop the jump from the menu without a word, so every jump is
// checked here against the built data.
test('every jump in the menu still finds its date, and the date its label names', async () => {
  const { buildJumps } = await import('../app/src/jumps.js');
  const { isoOf } = await import('../app/src/derive.js');
  const D = { population: load('population.json'), events: load('events.json'), family: load('family.json') };
  const jumps = buildJumps(D);
  assert.equal(jumps.length, 7);
  for (const j of jumps) assert.notEqual(j.day, null, `"${j.label}" no longer finds its row in the data`);
  const at = Object.fromEntries(jumps.map(j => [j.label, isoOf(j.day)]));
  // a year in the label is the year the jump lands in
  for (const [label, iso] of Object.entries(at)) {
    const y = /\b(1[789]\d\d|20\d\d)\b/.exec(label);
    if (y) assert.equal(iso.slice(0, 4), y[1], `"${label}" lands on ${iso}`);
  }
  assert.equal(at['1927, the peak'], '1927-07-01');                 // CLAUDE.md: 1927 is the peak
  assert.equal(at['The Burning Raid'].slice(0, 7), '1864-11');      // the raid began 28 November 1864
  assert.equal(at['Pleasant Valley opens'].slice(0, 4), '1922');    // CLAUDE.md: Pleasant Valley opened in 1922
  // a row reworded in data/ is reported, not skipped
  const reworded = { ...D, events: D.events.map(e => ({ ...e, title: e.title.replace('Burning Raid begins', 'The raid starts') })) };
  assert.equal(buildJumps(reworded).find(j => j.label === 'The Burning Raid').day, null);
});

// ---------------------------------------------------------------------------
// The Lakeview trustees' burial list (15 Dec 2026): a third source of equal
// standing, never merged into the others and never shown without its name.
// ---------------------------------------------------------------------------
test('trustees: the four people added carry the source, and no one else does', () => {
  const T = load('trustees.json');
  const theirs = people.filter(p => p.src.includes('trustees'));
  assert.deepEqual(theirs.map(p => p.id), ['LV2102', 'LV2103', 'LV2104', 'LV2105']);
  assert.deepEqual(T.added, theirs.map(p => p.id));
  for (const p of theirs) { assert.equal(p.src, 'lakeview-trustees'); assert.ok(p.tr.page > 0 && 'marker' in p.tr, p.id); }
  assert.ok(byId.get('LV2102').withheld, 'Oswald H. Ganley: no death date, so no birth date');
});

test('trustees: every row of the list is accounted for', () => {
  const T = load('trustees.json');
  assert.equal(T.rows, 2000);
  assert.equal(T.both + T.added.length + T.unresolved.length + T.fragments + T.repeats, T.rows);
  assert.deepEqual([T.both, T.added.length, T.unresolved.length, T.fragments, T.repeats], [1982, 4, 2, 5, 7]);
  assert.equal(T.both + T.onlyOurs.length, T.ours);
  assert.deepEqual([T.ours, T.onlyOurs.length], [2066, 84]);
  assert.deepEqual(T.marker, { Y: 1872, N: 112, blank: 11, nNoPlot: 89, noPlot: 96 });
});

test('trustees: a disputed plot keeps every reading and is never shown as one', async () => {
  const { plotWords, plotCode, plotIs } = await import('../app/src/plots.js');
  const D = people.filter(p => p.plots);
  assert.equal(D.length, 36);
  for (const p of D) {
    assert.ok(p.plots.length >= 2 && new Set(p.plots.map(r => r.plot)).size === p.plots.length, p.id);
    assert.ok(p.plots.some(r => r.who.includes('the trustees’ list')) && p.plots.every(r => r.who.length), p.id);
    assert.match(plotWords(p), / or .*\(disputed\)/);
  }
  assert.equal(load('trustees.json').withFindAGrave, 28);
  const q = byId.get('LV0001');
  assert.deepEqual(q.plots, [{ plot: 'N-065', who: ['Balch Library database'] }, { plot: 'NE-002', who: ['Find a Grave', 'the trustees’ list'] }]);
  // one plot, however it is written; a run-in marker is not a conflict
  assert.deepEqual(['C-31', 'C=38', 'C-031', 'NE-7', 'Columbarium'].map(plotCode), ['C-031', 'C-038', 'C-031', 'NE-007', 'Columbarium']);
  assert.ok(plotIs(q, 'n-65') && plotIs(q, 'NE-002') && !plotIs(q, 'N-064'));
  assert.ok(!byId.get('LV0253').plots, 'E-037Y is plot E-037 with the marker run into it');
  for (const p of people) if (p.plot) assert.equal(p.plot, plotCode(p.plot), p.id);
});

test('trustees: no guessed family link rests on a disputed plot', () => {
  const theirs = (p) => p.plots ? p.plots.find(r => r.who.includes('the trustees’ list')).plot : p.plot;
  for (const f of load('family.json').generations) for (const l of f.links) if (l.src === 'probable' && /same surname and same plot/.test(l.basis))
    assert.equal(theirs(byId.get(l.p)), theirs(byId.get(l.c)), `${l.p} > ${l.c}`);
});

test('trustees: the page claims neither independence nor a meaning for Marker, and the list is not shipped', async () => {
  const { trusteesSection } = await import('../app/src/record-trustees.js');
  const text = trusteesSection({ trustees: load('trustees.json'), byId }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /not independent witnesses/);
  assert.match(text, /does not know what it means/);
  assert.match(text, /upper bound/);
  assert.doesNotMatch(text, /undefined|NaN/);
  const head = readFileSync(new URL('../data/trustees_reconciliation.csv', import.meta.url), 'utf8').split(/\r?\n/)[0];
  assert.equal(head, 'row,page,status,person_id,marker_unexplained,has_plot,plot_state,trustees_plot', 'the link file names no one');
  const ignored = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8');
  assert.match(ignored, /^data\/trustees_list_parsed\.csv\r?$/m);
});

// The deploy runs this after the tests; on 15 Dec 2026 it failed there on a new
// module with no imports, which nothing here had caught.
test('deploy: the stamping step accepts every module, and stamps every import', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readdirSync } = await import('node:fs');
  const root = new URL('../', import.meta.url);
  execFileSync(process.execPath, ['scripts/stamp.mjs', 'test'], { cwd: root });
  for (const f of readdirSync(new URL('_site/src/', root)).filter(f => f.endsWith('.js')))
    assert.doesNotMatch(readFileSync(new URL(`_site/src/${f}`, root), 'utf8'), /^(?:import|export)\b.*from\s*['"]\.\/[\w-]+\.js['"]/m, f);
});
