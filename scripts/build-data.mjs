// Builds app/data/*.json from data/*.csv.
//
// data/ is read-only input. This script only reads it. Every output file is
// a straight reshaping of one or more CSVs; nothing is invented or
// estimated. The one merge is the owner's: records confirmed as the same
// person in curation/duplicates.csv become one person (section 1). Where a rule from APP_SPEC.md applies (timeline_usable,
// precision, disputed dates, the relationship filter) it is applied here
// and noted inline.

import { readCsv } from './csv.mjs';
import { plotCode, plotCodes, plotCodesIn, TRUSTEES } from '../app/src/plots.js';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const OUT = join(ROOT, 'app', 'data');
mkdirSync(OUT, { recursive: true });

const csv = (name) => readCsv(join(DATA, name));
const write = (name, obj) => {
  writeFileSync(join(OUT, name), JSON.stringify(obj));
  console.log(`  ${name.padEnd(28)} ${JSON.stringify(obj).length.toLocaleString()} bytes`);
};
const split = (s) => (s ? s.split(';').map(x => x.trim()).filter(Boolean) : []);
const int = (s) => (s === '' || s == null ? null : Number.parseInt(s, 10));
const YEAR_RE = /\b(1[6-9]\d\d|20\d\d)\b/g;

console.log('Building app/data from data/ …');

// ---------------------------------------------------------------------------
// 1. People — data/timeline_people.csv is the only person-level input (§2.1)
// ---------------------------------------------------------------------------
const peopleRows = csv('timeline_people.csv');
const CENSUS_YEARS = [1880, 1900, 1910, 1920, 1930, 1940, 1950];
const CEM = { Lakeview: 'L', Harmony: 'H', 'Pleasant Valley': 'P' };

// Relationship bases (§3.4): re-apply the filter when reading relationships_v2.
const relRows = csv('relationships_v2.csv').filter(r =>
  r.related_person_id !== '' && !r.date_check.startsWith('FAILS'));
const basisKey = (a, rel, b) => `${a}|${rel}|${b}`;
const basis = new Map();
for (const r of relRows) {
  basis.set(basisKey(r.person_id, r.relation, r.related_person_id), { conf: r.confidence, basis: plotCodesIn(r.basis), src: r.source_field });
}
function edgeBasis(pid, rel, oid) {
  // spouse: either direction; parent: pid child_of oid; child: oid child_of pid
  if (rel === 'spouse') return basis.get(basisKey(pid, 'spouse_of', oid)) || basis.get(basisKey(oid, 'spouse_of', pid)) || null;
  if (rel === 'parent') return basis.get(basisKey(pid, 'child_of', oid)) || basis.get(basisKey(oid, 'parent_of', pid)) || null;
  if (rel === 'child') return basis.get(basisKey(oid, 'child_of', pid)) || basis.get(basisKey(pid, 'parent_of', oid)) || null;
  return null;
}

// Disputed dates (§3.3): both readings travel with the person. We extract the
// years named in each reading so the timeline can treat the date as a range;
// the readings themselves are shown verbatim and neither is chosen.
const disputedRows = csv('disputed_dates.csv');
const disputedByPerson = new Map();
for (const r of disputedRows) {
  if (!disputedByPerson.has(r.person_id)) disputedByPerson.set(r.person_id, []);
  disputedByPerson.get(r.person_id).push(r);
}
function yearsIn(text) { return [...text.matchAll(YEAR_RE)].map(m => Number(m[1])); }
function altYears(pid) {
  const rows = (disputedByPerson.get(pid) || []).filter(r => r.status.startsWith('DISPUTED'));
  if (!rows.length) return null;
  const by = new Set(), dy = new Set();
  for (const r of rows) {
    const m = yearsIn(r.reading_modern); const d = yearsIn(r.reading_dar);
    if (m.length) { by.add(m[0]); dy.add(m[m.length - 1]); }
    if (d.length) { by.add(d[0]); dy.add(d[d.length - 1]); }
  }
  return { by: [...by].sort(), dy: [...dy].sort() };
}

// A death date left open on the stone, as the 1948-50 survey typed it:
// "1874 -", "1856 - 19", "19--", "d. May __, 193--", or a closing "d." with
// only one year on the stone (a full date followed by "d." is not open).
const stoneOpen = (s) => {
  const t = (s || '').trim();
  if (!t) return false;
  if (/(?:-|–)\s*(?:19[-_]*)?\s*$/.test(t) || /19--|__/.test(t)) return true;
  return /\bd\.\s*$/.test(t) && (t.match(/\b1[789]\d\d\b/g) || []).length < 2;
};
const records = peopleRows.map(r => {
  const census = CENSUS_YEARS
    .filter(y => r[`census_${y}_match`] || r[`census_${y}_occupation`])
    .map(y => ({ y, occ: r[`census_${y}_occupation`] || '', ind: r[`census_${y}_industry`] || '', cls: r[`census_${y}_class`] || '', match: r[`census_${y}_match`] || '', zone: r[`census_${y}_zone`] || '' }));
  const fam = [];
  for (const [rel, idKey, nameKey] of [['spouse', 'spouse_ids', 'spouse_names'], ['parent', 'parent_ids', 'parent_names'], ['child', 'child_ids', 'child_names']]) {
    const ids = split(r[idKey]), names = split(r[nameKey]);
    ids.forEach((id, k) => fam.push({ rel, id, name: names[k] || '', ...(edgeBasis(r.person_id, rel, id) || { conf: '', basis: '' }) }));
  }
  const p = {
    id: r.person_id, name: r.name, surname: r.surname, cem: CEM[r.cemetery], plot: plotCode(r.plot),
    bd: r.birth_date, bp: r.birth_precision, dd: r.death_date, dp: r.death_precision,
    by: int(r.birth_year), dy: int(r.death_year), age: int(r.age_at_death),
    use: r.timeline_usable, note: r.timeline_note, disp: r.date_disputed === 'yes',
    fam, cod: r.cause_of_death, occ: r.occupation, regParents: r.parents_named_in_register,
    birthplace: r.birthplace, regVerbatim: r.register_verbatim, stone: r.stone_1948, stoneOpen: stoneOpen(r.stone_1948),
    mil: r.military, vet: r.veteran === '1', src: r.sources, census,
  };
  if (p.disp) p.alt = altYears(p.id);
  return p;
});
{
  const ids = new Set(records.map(p => p.id));
  for (const p of records) for (const f of p.fam) if (!ids.has(f.id)) throw new Error(`dangling id ${f.id} on ${p.id}`);
}

// Duplicate records (curation/duplicates.csv, the owner's decisions of 29 Oct
// 2026). data/ keeps every record; here each confirmed group becomes one
// person: the record named in `keep` stands for them, the others are listed
// on it as `aka` and still found by search and by id. A blank field on the
// kept record takes the value from a folded copy of the same person; no field
// that both carry is changed. Pairs marked "not sure" stay two people, each
// naming the other as `maybe`. So do pairs marked "unresolved": a birth-only
// record whose birth date is, to the day, the death date of a same-named
// record, possibly a death entered as a birth; the owner left them open.
// Every count from here on is of people.
const dupRows = readCsv(join(ROOT, 'curation', 'duplicates.csv'));
const recById = new Map(records.map(p => [p.id, p]));
const KEEP = new Map();           // folded record id -> kept record id
const DECIDED = new Map();        // folded record id -> the day the owner confirmed it
// Every decision the app repeats carries the day it was made, from the file
// that records it; no page states a decision date of its own.
const decidedDay = (file, row) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(row.decided || '')) throw new Error(`${file}: no decision day for ${row.person_id || row.a_id}`); return row.decided; };
for (const d of dupRows) {
  if (d.verdict !== 'same person') continue;
  if (!recById.has(d.a_id) || !recById.has(d.b_id) || !recById.has(d.keep)) throw new Error(`duplicates.csv: unknown id in ${d.a_id}-${d.b_id}`);
  if (d.keep !== d.a_id && d.keep !== d.b_id && !KEEP.has(d.a_id) && !KEEP.has(d.b_id)) throw new Error(`duplicates.csv: keep ${d.keep} is in neither ${d.a_id} nor ${d.b_id}`);
  for (const x of [d.a_id, d.b_id]) if (x !== d.keep) {
    if (KEEP.has(x) && KEEP.get(x) !== d.keep) throw new Error(`duplicates.csv: ${x} kept as two different people`);
    KEEP.set(x, d.keep); DECIDED.set(x, decidedDay('duplicates.csv', d));
  }
}
for (const k of new Set(KEEP.values())) if (KEEP.has(k)) throw new Error(`duplicates.csv: kept record ${k} is itself folded`);
const canon = (id) => KEEP.get(id) || id;
const FOLDED = new Set(KEEP.keys());
const FILL = ['plot', 'cod', 'occ', 'regParents', 'birthplace', 'regVerbatim', 'stone', 'mil'];
const people = records.filter(p => !FOLDED.has(p.id)).map(p => ({ ...p, fam: p.fam.slice(), census: p.census.slice(), aka: [], maybe: [] }));
const personById = new Map(people.map(p => [p.id, p]));
for (const r of records) {
  if (!FOLDED.has(r.id)) continue;
  const p = personById.get(canon(r.id));
  p.aka.push({ id: r.id, name: r.name, src: r.src, bd: r.bd, dd: r.dd, plot: r.plot, stone: r.stone, decided: DECIDED.get(r.id) });
  for (const k of FILL) if (!p[k] && r[k]) p[k] = r[k];
  if (!p.stone && r.stone) p.stoneOpen = r.stoneOpen;
  if (!p.vet && r.vet) p.vet = true;
  for (const c of r.census) if (!p.census.some(x => x.y === c.y)) p.census.push(c);
  p.census.sort((a, b) => a.y - b.y);
  p.fam.push(...r.fam);
}
// Family links follow a folded record to its person; a link a person now has
// twice (once through each copy) is kept once, and a link to oneself is dropped.
for (const p of people) {
  const seen = new Set();
  p.fam = p.fam.map(f => ({ ...f, id: canon(f.id) })).filter(f => {
    const k = `${f.rel}|${f.id}`;
    if (f.id === p.id || seen.has(k)) return false;
    seen.add(k); return true;
  });
  for (const f of p.fam) { const q = personById.get(f.id); if (q) f.name = q.name; }
}
// Spouse links the owner removed (curation/removed_links.csv, 22 Dec 2026): the
// name matching in relationships_v2 had reached the wrong person. data/ keeps
// the link; here it is dropped from both people, and whatever was derived from
// it (a widowhood, a remarriage window) is dropped with it, below.
const removedLinks = new Set();
for (const r of readCsv(join(ROOT, 'curation', 'removed_links.csv'))) {
  decidedDay('removed_links.csv', { ...r, person_id: r.a_id });
  if (r.relation !== 'spouse') throw new Error(`removed_links.csv: relation ${r.relation}`);
  const a = personById.get(canon(r.a_id)), b = personById.get(canon(r.b_id));
  if (!a || !b) throw new Error(`removed_links.csv: unknown id in ${r.a_id}-${r.b_id}`);
  const before = a.fam.length + b.fam.length;
  for (const [x, y] of [[a, b], [b, a]]) x.fam = x.fam.filter(f => !(f.rel === 'spouse' && f.id === y.id));
  if (a.fam.length + b.fam.length === before) throw new Error(`removed_links.csv: ${r.a_id}-${r.b_id} are not linked`);
  removedLinks.add([a.id, b.id].sort().join('|'));
}
// Spouse links the owner added (curation/spouse_links.csv, 22 Dec 2026): the
// husband a source names, identified here. They count as resolved links, and
// the widowhood and remarriage window they imply are derived below, by the
// rules data/family_events.csv and data/marriage_windows.csv follow.
const addedLinks = readCsv(join(ROOT, 'curation', 'spouse_links.csv')).map(r => {
  const decided = decidedDay('spouse_links.csv', { ...r, person_id: r.a_id });
  const a = personById.get(canon(r.a_id)), b = personById.get(canon(r.b_id));
  if (!a || !b) throw new Error(`spouse_links.csv: unknown id in ${r.a_id}-${r.b_id}`);
  if (a.fam.some(f => f.id === b.id)) throw new Error(`spouse_links.csv: ${a.id}-${b.id} already linked`);
  for (const [x, y] of [[a, b], [b, a]]) x.fam.push({ rel: 'spouse', id: y.id, name: y.name, conf: 'confirmed by the owner', basis: `${r.basis}. Linked by the project's owner on ${decided}`, src: 'owner' });
  return [a, b];
});
const addedEvents = [], addedWindows = [];
for (const [a, b] of addedLinks) {
  const [first, last] = a.dd < b.dd ? [a, b] : [b, a];
  if (!first.dd || first.dy === last.dy) continue;
  addedEvents.push({ person_id: last.id, person_name: last.name, date: first.dd, precision: first.dp, event: 'widowed', about_person_id: first.id, about_person_name: first.name, note: `death of spouse ${first.name}`, confidence: 'derived from a spouse link the owner added' });
}
for (const h of new Set(addedLinks.flat())) {
  const sp = h.fam.filter(f => f.rel === 'spouse').map(f => personById.get(f.id)).sort((x, y) => x.dd.localeCompare(y.dd));
  if (sp.length !== 2) continue;
  addedWindows.push({ person_id: h.id, person_name: h.name, remarried_to_id: sp[1].id, remarried_to: sp[1].name, not_before: sp[0].dy, not_after: '', basis: `first spouse ${sp[0].name} died ${sp[0].dy}; no child date to bound the upper end` });
}
const isRemoved = (x, y) => removedLinks.has([canon(x), canon(y)].sort().join('|'));

// Marriages the owner adopted (curation/marriages.csv, 22 Dec 2026), each
// between two people already linked as spouses. `day` is a marriage record;
// `about` is a year worked out from "number of years married" in the 1900
// census, good to a year either way, and is never shown as an exact year.
const marriageRows = readCsv(join(ROOT, 'curation', 'marriages.csv')).map(r => {
  const a = personById.get(canon(r.a_id)), b = personById.get(canon(r.b_id));
  if (!a || !b) throw new Error(`marriages.csv: unknown id in ${r.a_id}-${r.b_id}`);
  if (!a.fam.some(f => f.rel === 'spouse' && f.id === b.id)) throw new Error(`marriages.csv: ${a.id} and ${b.id} are not linked as spouses`);
  if (!['index', 'certificate', 'census-1900'].includes(r.kind)) throw new Error(`marriages.csv: kind ${r.kind}`);
  if (!(r.precision === 'day' ? /^\d{4}-\d{2}-\d{2}$/ : r.precision === 'about' ? /^\d{4}$/ : /^$/).test(r.date) || (r.precision === 'about') !== (r.kind === 'census-1900')) throw new Error(`marriages.csv: ${r.a_id} date ${r.date}, precision ${r.precision}`);
  const y = Number(r.date.slice(0, 4));
  for (const p of [a, b]) if ((p.by !== null && y < p.by + 13) || (p.dy !== null && y > p.dy)) throw new Error(`marriages.csv: ${r.date} does not fit the life of ${p.id}`);
  return { a: a.id, b: b.id, a_name: a.name, b_name: b.name, date: r.date, precision: r.precision, place: r.place, kind: r.kind, as: r.recorded_as, record: `https://www.familysearch.org/ark:/61903/1:1:${r.ark}`, note: r.note, decided: decidedDay('marriages.csv', { ...r, person_id: r.a_id }) };
}).sort((x, y) => x.date.localeCompare(y.date));

for (const d of dupRows) {
  if (d.verdict !== 'not sure' && d.verdict !== 'unresolved') continue;
  const a = personById.get(canon(d.a_id)), b = personById.get(canon(d.b_id));
  if (!a || !b) throw new Error(`duplicates.csv: unknown id in ${d.a_id}-${d.b_id}`);
  if (a === b) continue;
  const why = d.verdict === 'unresolved' ? 'birth-is-death' : 'dates-agree';
  if (!a.maybe.some(m => m.id === b.id)) a.maybe.push({ id: b.id, name: b.name, why });
  if (!b.maybe.some(m => m.id === a.id)) b.maybe.push({ id: a.id, name: a.name, why });
}
for (const p of people) for (const f of p.fam) if (!personById.has(f.id)) throw new Error(`dangling id ${f.id} on ${p.id}`);

// Single records the owner left unresolved (curation/unresolved.csv): a
// birth-only record whose 1948 stone reading gives the same date as a death,
// with an age at death. No date is moved; the card says so.
const UNRESOLVED = { 'stone gives the birth date as a death': 'stone-gives-death' };
const unresolvedRows = readCsv(join(ROOT, 'curation', 'unresolved.csv'));
for (const u of unresolvedRows) {
  const p = personById.get(canon(u.person_id));
  if (!p) throw new Error(`unresolved.csv: unknown id ${u.person_id}`);
  if (!UNRESOLVED[u.issue]) throw new Error(`unresolved.csv: unknown issue "${u.issue}" on ${u.person_id}`);
  p.unresolved = UNRESOLVED[u.issue];
}

// Dates the owner corrected against a later record (curation/date_corrections.csv,
// from 30 Oct 2026). data/ keeps the date as recorded and the record-level
// population check above runs on it; the person carries the corrected date and
// what it replaced, so the card can say so. A birth or a death date may be
// corrected; the age goes in as the source states it.
const correctionRows = readCsv(join(ROOT, 'curation', 'date_corrections.csv'));
for (const c of correctionRows) {
  const p = personById.get(canon(c.person_id));
  if (!p) throw new Error(`date_corrections.csv: unknown id ${c.person_id}`);
  if (c.field === 'age_at_death') {
    if (String(p.age) !== c.recorded) throw new Error(`date_corrections.csv: ${c.person_id} has age ${p.age}, not ${c.recorded}`);
    (p.corrected ||= []).push({ field: 'age at death', recorded: c.recorded, basis: c.basis, source: c.source, decided: c.decided, now: c.corrected, nowP: '' });
    p.age = int(c.corrected);
    continue;
  }
  const birth = c.field === 'birth_date';
  if (!birth && c.field !== 'death_date') throw new Error(`date_corrections.csv: only birth_date, death_date and age_at_death are corrected, not ${c.field}`);
  const was = birth ? p.bd : p.dd;
  if (was !== c.recorded) throw new Error(`date_corrections.csv: ${c.person_id} has ${c.field} ${was}, not ${c.recorded}`);
  (p.corrected ||= []).push({ field: birth ? 'birth' : 'death', recorded: was, basis: c.basis, source: c.source, decided: c.decided, now: c.corrected, nowP: c.precision });
  if (birth) { p.bd = c.corrected; p.bp = c.precision; p.by = int(c.corrected.slice(0, 4)); }
  else { p.dd = c.corrected; p.dp = c.precision; p.dy = int(c.corrected.slice(0, 4)); }
  if (c.age_at_death !== '') p.age = int(c.age_at_death);
}

// Death certificates the owner linked to a person already in the record
// (curation/certificate_links.csv). The person appears once, on their card,
// with what the certificate documents; the certificate leaves the list of
// people with no record in these cemeteries.
const certLinkRows = readCsv(join(ROOT, 'curation', 'certificate_links.csv'));
for (const c of certLinkRows) {
  const p = personById.get(canon(c.person_id));
  if (!p) throw new Error(`certificate_links.csv: unknown id ${c.person_id}`);
  p.cert = { name: c.certificate_name, burial: c.burial_as_written, cause: c.cause_shown, record: `https://www.familysearch.org/ark:/61903/1:1:${c.ark}` };
}

// The 1870 census, Hamilton post office pages (curation/census_1870_links.csv,
// owner's decision of 31 Oct 2026). Kept apart from `census`, which holds the
// 1880-1950 transcriptions the acceptance counts are taken on. A `probable`
// link has the age only; a `strong` one also has a second tie, and the card
// says which. `with` names the others in the same household who are linked.
const c1870Rows = readCsv(join(ROOT, 'curation', 'census_1870_links.csv'));
for (const c of c1870Rows) {
  const p = personById.get(canon(c.person_id));
  if (!p) throw new Error(`census_1870_links.csv: unknown id ${c.person_id}`);
  if (!['strong', 'probable'].includes(c.verdict)) throw new Error(`census_1870_links.csv: verdict ${c.verdict} for ${c.person_id}`);
  p.c1870 = { name: c.census_name, age: int(c.census_age), image: int(c.image), verdict: c.verdict, decided: decidedDay('census_1870_links.csv', c), basis: plotCodesIn(c.basis).replace(/^New(, not in the first list)?\. /, '').replace(/\.$/, ''), hh: c.household_id, with: [] };
}
for (const c of c1870Rows) {
  const p = personById.get(canon(c.person_id));
  for (const o of c1870Rows) if (o !== c && o.household_id === c.household_id) {
    const q = personById.get(canon(o.person_id));
    p.c1870.with.push({ id: q.id, name: q.name, as: o.census_name, age: int(o.census_age) });
  }
}
if (c1870Rows.length !== 41) throw new Error(`census_1870_links.csv: ${c1870Rows.length} rows, expected 41`);

// The 1860 slave schedule, Loudoun (curation/slave_schedule_1860_links.csv,
// owner's decision of 31 Oct 2026). Each row was read on the page and matched
// on the free schedule. An `owner` holds the people on the line; a `hirer` is
// written "Emp" and hired someone another owner held. `people` is what the
// schedule gives, sex and age only, in page order; `alt` is the hire if the
// page's pairing of employer and owner is read the other way. Owners who are
// not buried here are never named.
// The 1850 schedule (curation/slave_schedule_1850_links.csv, same decision
// day) is read the same way; its pages record no hiring. A person found in
// both years carries both, as `ss` keyed by year.
const ssPeople = (s) => s ? s.split(';').map(x => { const [sex, age] = x.trim().split(' '); return { sex, age: int(age) }; }) : [];
function slaveSchedule(year, film, expect) {
  const file = `slave_schedule_${year}_links.csv`;
  const rows = readCsv(join(ROOT, 'curation', file));
  for (const s of rows) {
    const p = personById.get(canon(s.person_id));
    if (!p) throw new Error(`${file}: unknown id ${s.person_id}`);
    if (!['owner', 'hirer'].includes(s.role)) throw new Error(`${file}: role ${s.role} for ${s.person_id}`);
    if (!['strong', 'probable'].includes(s.verdict)) throw new Error(`${file}: verdict ${s.verdict} for ${s.person_id}`);
    (p.ss ??= {})[year] = { role: s.role, as: s.schedule_name, people: ssPeople(s.people), alt: ssPeople(s.other_reading), film, image: int(s.image), page: s.page ? int(s.page) : null, district: s.district, enumerated: s.enumerated, verdict: s.verdict, decided: decidedDay(file, s), basis: s.basis.replace(/\.$/, '') };
  }
  const owners = rows.filter(s => s.role === 'owner');
  const held = owners.reduce((n, s) => n + ssPeople(s.people).length, 0);
  if (owners.length !== expect.owners || held !== expect.held || rows.length !== expect.rows) throw new Error(`${file}: ${owners.length} owners holding ${held}, ${rows.length} rows; expected ${JSON.stringify(expect)}`);
  return { rows, owners, held };
}
const ss1860 = slaveSchedule(1860, '005171762', { owners: 3, held: 11, rows: 9 });
const ss1850 = slaveSchedule(1850, '004206479', { owners: 3, held: 10, rows: 3 });

// The cemetery trustees' own burial list (2 Oct 2026), row by row against our
// Lakeview records (scripts/trustees_reconcile.py; the list itself is not in
// this repository). It is a third source of equal standing, not ground truth.
// `tr` is what it says of a person already here: the page, and the Marker
// value exactly as printed, which nobody has explained. Where it gives a
// different plot, `plots` holds every reading and who gives it; neither is
// chosen, the same policy as a disputed date.
const trRows = csv('trustees_reconciliation.csv');
const mergedRow = new Map(csv('people_merged.csv').map(r => [r.person_id, r]));
const SRC_NAME = { balch: 'Balch Library database', fag: 'Find a Grave', tr: 'the trustees’ list' };
for (const r of trRows) {
  if (!['matched', 'added', 'repeat', 'fragment', 'unresolved'].includes(r.status)) throw new Error(`trustees_reconciliation.csv: row ${r.row} status ${r.status}`);
  if (r.status === 'unresolved') continue;
  const p = personById.get(r.person_id);
  if (!p || p.cem !== 'L') throw new Error(`trustees_reconciliation.csv: row ${r.row} names ${r.person_id}`);
  if (r.status !== 'matched' && r.status !== 'added') continue;
  if ((p.src === TRUSTEES) !== (r.status === 'added')) throw new Error(`trustees_reconciliation.csv: ${p.id} is ${r.status} but its source is ${p.src}`);
  if (p.tr) throw new Error(`trustees_reconciliation.csv: ${p.id} is matched twice`);
  p.tr = { page: int(r.page), marker: r.marker_unexplained };
  if (r.plot_state === 'theirs-only') p.tr.plot = plotCode(r.trustees_plot);
  if (r.plot_state !== 'conflict') continue;
  const by = new Map();
  const add = (plot, who) => { const c = plotCode(plot); if (!c) return; if (!by.has(c)) by.set(c, new Set()); by.get(c).add(who); };
  for (const id of [p.id, ...p.aka.map(a => a.id)]) { const m = mergedRow.get(id); if (m) { add(m.plot_balch, SRC_NAME.balch); add(m.plot_fag, SRC_NAME.fag); } }
  add(r.trustees_plot, SRC_NAME.tr);
  if (!by.has(p.plot) || by.size < 2) throw new Error(`trustees_reconciliation.csv: ${p.id} has no second plot reading`);
  p.plots = [...by].sort((a, b) => (b[0] === p.plot) - (a[0] === p.plot)).map(([plot, who]) => ({ plot, who: [...who] }));
}

// Possibly living (owner's decision, 29 Oct 2026). A person with no death
// date who was born within the last LIVING_SPAN years may still be alive, and
// a stone cut in advance names them. The app keeps them findable by name but
// does not publish their birth date, or the stone reading that carries it.
// Every count below is still taken on the full record (743 stones were read);
// only what is written out is withheld, and `withheld` marks it, so the card
// can say so. Withheld is not unknown. A record whose stone records a death
// (curation/unresolved.csv) is not withheld: the owner's decision of 29 Oct.
const LIVING_SPAN = 110, NOW_YEAR = new Date().getFullYear();
for (const p of people) if (!p.dd && !p.unresolved && p.by !== null && p.by > NOW_YEAR - LIVING_SPAN) p.withheld = true;
const published = (p) => !p.withheld ? p : {
  ...p, bd: '', bp: 'none', by: null, age: null, stoneHeld: !!p.stone, stone: '', stoneOpen: false,
  aka: p.aka.map(a => ({ ...a, bd: '', stone: '' })),
};
write('people.json', people.map(published));

// ---------------------------------------------------------------------------
// 2. Population, events, eras, layers
// ---------------------------------------------------------------------------
// Alive in each year: timeline_usable = yes and birth_year <= Y <= death_year
// (§4). Computed here so it counts people, not records. On the records it
// must reproduce data/timeline_population.csv exactly, or the rule has drifted.
const aliveIn = (list, y) => list.reduce((n, p) => n + (p.use === 'yes' && p.by <= y && y <= p.dy ? 1 : 0), 0);
const popFile = csv('timeline_population.csv').map(r => [int(r.year), int(r.people_alive_in_dataset)]);
for (const [y, n] of popFile) if (aliveIn(records, y) !== n) throw new Error(`population: ${y} is ${aliveIn(records, y)} on the records but ${n} in timeline_population.csv`);
write('population.json', popFile.map(([y]) => [y, aliveIn(people, y)]));

const events = csv('context_events.csv').map((r, i) => ({
  i, date: r.date, precision: r.precision, layer: r.layer, title: r.title, note: r.note,
  source: r.source, confidence: r.confidence, dated: r.date !== '',
}));
write('events.json', events);

const eras = csv('context_eras.csv').map(r => ({
  id: r.era_id, layer: r.layer, label: r.label, start: r.start_date, startP: r.start_precision,
  end: r.end_date, endP: r.end_precision, open: r.open_ended === 'yes', basis: r.basis,
  source: r.source, confidence: r.confidence, note: r.note,
}));
write('eras.json', eras);
write('layers.json', csv('context_layers.csv'));

// ---------------------------------------------------------------------------
// 3. Family layer
// ---------------------------------------------------------------------------
const byName = new Map();
for (const p of people) {
  const k = `${p.cem}|${p.name.toLowerCase()}`;
  if (!byName.has(k)) byName.set(k, []);
  byName.get(k).push(p);
}
function resolveClusterPerson(cem, text) {
  // "A. Morris Love (1883-1943, aged 60)" -> person in that cemetery with that name
  const m = text.match(/^(.*?)\s*\((\d{4})?-?(\d{4})?/);
  const name = (m ? m[1] : text).trim().toLowerCase();
  const cands = byName.get(`${CEM[cem]}|${name}`) || [];
  if (cands.length === 1) return cands[0].id;
  if (m && cands.length > 1) {
    const hit = cands.filter(c => String(c.dy) === m[3]);
    if (hit.length === 1) return hit[0].id;
  }
  return null;
}
// A life event dated by a withheld birth would publish that date: dropped.
const famEventRows = csv('family_events.csv').filter(e => !(e.event === 'widowed' && isRemoved(e.person_id, e.about_person_id))).filter(e => !(e.event === 'child_born' && personById.get(canon(e.about_person_id))?.withheld));
// One event entered through two copies of the same person is listed once, by
// the row that names the kept record (George Everhart, Elizabeth Trammell).
const famEvents = [...famEventRows.reduce((m, e) => {
  const k = [canon(e.person_id), e.event, canon(e.about_person_id), e.date].join('|');
  if (!m.has(k) || (FOLDED.has(m.get(k).about_person_id) && !FOLDED.has(e.about_person_id))) m.set(k, e);
  return m;
}, new Map()).values()];
// A plot label at Lakeview is shared by several surnames, so dying close
// together in one plot does not make people one family. A cluster the stones
// call a loss is shown only for members tied to another member by a surname
// or a resolved family link, and only while those members died within the
// ninety days the page states; a cluster left with fewer than two is dropped.
const LOSS_WINDOW = 90;
const toDay = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
const sameSurname = (a, b) => !!a.surname && a.surname.toLowerCase() === (b.surname || '').toLowerCase();
const linked = (a, b) => a.fam.some(f => f.id === b.id) || b.fam.some(f => f.id === a.id);
const lossesCem = csv('family_losses_cemetery.csv').map(r => {
  const c = {
    ...r, plot: plotCode(r.plot), n_lost: int(r.n_lost), span_days: int(r.span_days),
    people: r.people.split('|').map(s => s.trim()).map(t => ({ text: t, id: resolveClusterPerson(r.cemetery, t) })),
  };
  if (c.assessment !== 'apparent genuine loss cluster') return c;
  const who = c.people.map(x => x.id && personById.get(canon(x.id))).filter(Boolean);
  if (who.length !== c.people.length) throw new Error(`family_losses_cemetery: unresolved member in plot ${c.plot}`);
  const tied = who.filter(a => who.some(b => b !== a && (sameSurname(a, b) || linked(a, b))));
  const days = tied.map(p => toDay(p.dd)).sort((a, b) => a - b);
  if (tied.length < 2 || tied.some(p => p.dp !== 'day') || days[days.length - 1] - days[0] > LOSS_WINDOW) return null;
  const keep = new Set(tied.map(p => p.id));
  const people = c.people.filter(x => keep.has(canon(x.id)));
  const dd = tied.map(p => p.dd).sort();
  return { ...c, people, n_lost: people.length, span_days: days[days.length - 1] - days[0], first_death: dd[0], last_death: dd[dd.length - 1] };
}).filter(Boolean);
// Families across generations. A family here is people joined by parent and
// child links, with spouses, where at least two generations are buried in the
// three cemeteries. Two kinds of link count, and nothing else:
//   - the resolved links above (stones and the register, relationships_v2,
//     date check passed), and
//   - a parent and child enumerated in one household of one census
//     (data/census_<year>_matches.csv: Head or Wife, with a Son or Daughter),
//     where both are people here and the birth years allow it.
//   - a link the owner recorded in curation/family_links.csv, with its basis
//     (19 Nov 2026: the Janneys, from the 1860 census pilot; 24 Nov 2026:
//     Joseph and Josephine Janney, kind `stone`, from their shared headstone), and
//   - a probable link, by the owner's decision of 19 Nov 2026, always shown
//     as unconfirmed: same surname, same Lakeview plot, births 18 to 45 years
//     apart, the younger born before the elder died. A Lakeview plot is
//     shared by several surnames, so this is a guess, never a resolved link.
//     A guess is not rested on a disputed plot: the two must share a plot on
//     every reading, ours and the trustees'.
// None of these is added to anyone's `fam`; they live only on the family.
const genEdges = new Map(); // `${parent}>${child}` -> { src, basis }
const addGen = (pid, cid, src, basis) => {
  const a = personById.get(canon(pid)), b = personById.get(canon(cid));
  if (!a || !b || a === b) return false;
  const k = `${a.id}>${b.id}`;
  if (genEdges.has(k) || genEdges.has(`${b.id}>${a.id}`)) return false;
  genEdges.set(k, { src, basis });
  return true;
};
for (const p of people) for (const f of p.fam) {
  if (f.rel === 'parent') addGen(f.id, p.id, 'record', f.basis || 'resolved link');
  if (f.rel === 'child') addGen(p.id, f.id, 'record', f.basis || 'resolved link');
}
let censusGenLinks = 0;
for (const y of CENSUS_YEARS) {
  const hh = new Map();
  for (const r of csv(`census_${y}_matches.csv`)) {
    const h = r.hh || r.dwelling;
    if (!h) continue;
    const k = `${r.census_image}|${h}`;
    if (!hh.has(k)) hh.set(k, []);
    hh.get(k).push(r);
  }
  for (const [k, rows] of hh) {
    const heads = rows.filter(r => /^(head|wife)$/i.test(r.relation));
    const kids = rows.filter(r => /^(son|daughter)$/i.test(r.relation));
    for (const h of heads) for (const c of kids) {
      const a = personById.get(canon(h.person_id)), b = personById.get(canon(c.person_id));
      if (!a || !b || a.by === null || b.by === null) continue;
      const gap = b.by - a.by;
      if (gap < 13 || gap > 55) continue;
      if (a.dy !== null && b.by > a.dy + 1) continue;
      const [img, house] = k.split('|');
      if (addGen(a.id, b.id, 'census', `${y} census, image ${img}, household ${house}: ${c.census_name} (${c.relation}) with ${h.census_name} (${h.relation})`)) censusGenLinks++;
    }
  }
}
// The owner's recorded links (curation/family_links.csv).
const famLinkRows = readCsv(join(ROOT, 'curation', 'family_links.csv'));
const genSpouses = []; // [a, b, src, basis] beyond the resolved spouse links
const genNotes = new Map(); // person id -> [note]
for (const r of famLinkRows) {
  decidedDay('family_links.csv', { ...r, person_id: r.a_id });
  const a = personById.get(canon(r.a_id)), b = personById.get(canon(r.b_id));
  if (!a || !b) throw new Error(`family_links.csv: unknown id in ${r.a_id}-${r.b_id}`);
  if (!['census', 'stone', 'probable'].includes(r.kind)) throw new Error(`family_links.csv: kind ${r.kind}`);
  const basisText = plotCodesIn(r.basis) + (r.source ? ` ${r.source}` : '');
  if (r.relation === 'parent_of') { if (!addGen(a.id, b.id, r.kind, basisText)) throw new Error(`family_links.csv: ${r.a_id}>${r.b_id} already linked`); }
  else if (r.relation === 'spouse_of') genSpouses.push([a.id, b.id, r.kind, basisText]);
  else throw new Error(`family_links.csv: relation ${r.relation}`);
  // A note carries its own citation, in its own words.
  if (r.note) { if (!genNotes.has(b.id)) genNotes.set(b.id, []); genNotes.get(b.id).push(plotCodesIn(r.note)); }
}
// Probable links: same surname, same Lakeview plot, a plausible gap.
let probableGenLinks = 0;
{
  const byPlot = new Map();
  for (const p of people) {
    if (p.cem !== 'L' || !p.plot || !p.surname || p.by === null) continue;
    const k = `${p.plot}|${p.surname.toLowerCase()}`;
    if (!byPlot.has(k)) byPlot.set(k, []);
    byPlot.get(k).push(p);
  }
  // A child who already has a stated parent here gets no guessed one.
  const trusteesPlot = (p) => p.plots ? p.plots.find(r => r.who.includes(SRC_NAME.tr)).plot : p.plot;
  const statedChild = new Set([...genEdges.keys()].map(k => k.split('>')[1]));
  for (const [k, ms] of byPlot) for (const a of ms) for (const b of ms) {
    if (statedChild.has(b.id) || trusteesPlot(a) !== trusteesPlot(b)) continue;
    const gap = b.by - a.by;
    if (gap < 18 || gap > 45 || (a.dy !== null && b.by > a.dy + 1)) continue;
    if (addGen(a.id, b.id, 'probable', `same surname and same plot (${a.plots ? plotCodes(a).join(' or ') + ', the sources differ' : k.split('|')[0]}), born ${a.by} and ${b.by}: a guess, not a stated link`)) probableGenLinks++;
  }
}
const genFamilies = (() => {
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const join = (a, b) => { for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x); parent.set(find(a), find(b)); };
  for (const k of genEdges.keys()) { const [a, b] = k.split('>'); join(a, b); }
  for (const p of people) if (parent.has(p.id)) for (const f of p.fam) if (f.rel === 'spouse') join(p.id, f.id);
  for (const [a, b] of genSpouses) join(a, b);
  const groups = new Map();
  for (const x of parent.keys()) { const r = find(x); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(x); }
  const out = [];
  for (const ids of groups.values()) {
    const set = new Set(ids);
    const links = [...genEdges].filter(([k]) => set.has(k.split('>')[0])).map(([k, v]) => { const [p, c] = k.split('>'); return { p, c, ...v }; });
    const gen = new Map(ids.map(x => [x, 1]));
    for (let i = 0; i < ids.length; i++) for (const l of links) if (gen.get(l.c) < gen.get(l.p) + 1) gen.set(l.c, gen.get(l.p) + 1);
    // A parent with no parent of their own here sits one generation above
    // their eldest-placed child, not at the top: a mother who married into
    // the family belongs with her husband's generation, not her father-in-law's.
    const hasParent = new Set(links.map(l => l.c));
    for (let i = 0; i < ids.length; i++) for (const x of ids) {
      if (hasParent.has(x)) continue;
      const kids = links.filter(l => l.p === x).map(l => gen.get(l.c));
      if (kids.length && Math.min(...kids) - 1 > gen.get(x)) gen.set(x, Math.min(...kids) - 1);
    }
    const spousePairs = [];
    for (const x of ids) for (const f of personById.get(x).fam) if (f.rel === 'spouse' && set.has(f.id)) spousePairs.push([x, f.id]);
    const extraSpouses = genSpouses.filter(([a, b]) => set.has(a) && set.has(b));
    for (const [a, b] of [...spousePairs, ...extraSpouses]) { const g = Math.max(gen.get(a), gen.get(b)); gen.set(a, g); gen.set(b, g); }
    // A member is unconfirmed when every tie that places them in the family
    // is a probable one.
    const ties = new Map(ids.map(x => [x, new Set()]));
    for (const l of links) { ties.get(l.p).add(l.src); ties.get(l.c).add(l.src); }
    for (const [a, b] of spousePairs) { ties.get(a).add('record'); ties.get(b).add('record'); }
    for (const [a, b, src] of extraSpouses) { ties.get(a).add(src); ties.get(b).add(src); }
    const lo = Math.min(...gen.values());
    const ng = Math.max(...gen.values()) - lo + 1;
    if (ng < 2) continue;
    const members = ids.map(x => personById.get(x)).map(p => ({
      id: p.id, name: p.name, gen: gen.get(p.id) - lo + 1, cem: p.cem,
      by: p.withheld ? null : p.by, dy: p.dy,
      unconfirmed: [...ties.get(p.id)].every(t => t === 'probable'),
      notes: genNotes.get(p.id) || [],
    })).sort((a, b) => a.gen - b.gen || (a.by ?? 9999) - (b.by ?? 9999) || a.name.localeCompare(b.name));
    const surnames = new Map();
    for (const x of ids) { const s = personById.get(x).surname; if (s) surnames.set(s, (surnames.get(s) || 0) + 1); }
    const surname = [...surnames].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || '';
    const years = members.flatMap(m => [m.by, m.dy]).filter(v => v !== null);
    out.push({
      surname: surname.charAt(0) + surname.slice(1).toLowerCase(), n: members.length, ng,
      from: Math.min(...years), to: Math.max(...years),
      cems: [...new Set(members.map(m => m.cem))].sort(),
      members, links: links.map(l => ({ p: l.p, c: l.c, src: l.src, basis: l.basis })),
      spouses: extraSpouses.map(([a, b, src, basis]) => ({ a, b, src, basis })),
    });
  }
  return out.sort((a, b) => b.ng - a.ng || b.n - a.n || a.surname.localeCompare(b.surname) || a.from - b.from);
})();
console.log(`  families across generations: ${genFamilies.length} (${genFamilies.reduce((n, f) => n + f.n, 0)} people; ${censusGenLinks} census, ${famLinkRows.length} owner, ${probableGenLinks} probable links)`);

write('family.json', {
  events: famEvents.concat(addedEvents),
  generations: genFamilies,
  losses: csv('family_losses.csv').map(r => ({ ...r, n_lost: int(r.n_lost), span_days: int(r.span_days), people: r.people.split('|').map(s => s.trim()) })),
  lossesCemetery: lossesCem,
  births: csv('family_births.csv').map(r => ({ ...r, n_children_recorded: int(r.n_children_recorded), children: r.children.split('|').map(s => s.trim()) })),
  married: marriageRows,
  // A window needs two spouses; one whose first marriage was a removed link goes.
  marriages: csv('marriage_windows.csv').filter(r => new Set(personById.get(canon(r.person_id)).fam.filter(f => f.rel === 'spouse').map(f => f.id)).size > 1).concat(addedWindows).map(r => ({ ...r, not_before: int(r.not_before), not_after: int(r.not_after) })),
});

// ---------------------------------------------------------------------------
// 4. Quality and provenance files
// ---------------------------------------------------------------------------
write('disputed.json', disputedRows);
const byPerson = (rows) => {
  const m = {};
  for (const r of rows) { if (!r.person_id) continue; (m[r.person_id] ||= []).push(r); }
  return m;
};
write('findings.json', {
  verified: byPerson(csv('verified_findings.csv')),
  newspaper: byPerson(csv('newspaper_findings.csv')),
});
// People the original county death register (1865-1896) records as colored
// and as dying at Hamilton, read on the page on 30 Oct 2026. They are not
// rows in timeline_people.csv and never become people here: no card, no place
// on the timeline, no part of any count. Only rows whose colour was read on
// the image are kept; the index's own race field is not trusted (README).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const regDay = (s) => { const [d, m, y] = s.split(' ').length === 3 ? s.split(' ') : ['1', ...s.split(' ')]; return Date.UTC(+y, MONTHS.indexOf(m), +d); };
const registerNamed = readCsv(join(ROOT, 'research', 'fs_hamilton_deaths_1853_1896.csv'))
  .filter(r => /colou?red/i.test(r.verified_on_image) && !/NOT CONFIRMED|FIRST colour column/.test(r.verified_on_image))
  .map(r => ({
    name: r.name, sex: r.sex, death_date: r.death_date, age: r.age, parents: r.parents, spouse: r.spouse,
    page: r.verified_on_image, record: r.fs_ark, anchor: `reg-${r.fs_ark.split(':').pop()}`,
  }))
  .sort((a, b) => regDay(a.death_date) - regDay(b.death_date));
// Death certificates, 1913-1982, for Black people who died at Hamilton and
// match no record of the three cemeteries (research/, read on the image on
// 30 Oct 2026). Like registerNamed, they are not people in this record. The
// burial line and the cause go out as the certificate writes them. Informants
// and other kin named in the notes are not published: some may be living.
// A cause that names a third party is shortened to what happened.
const indexByArk = new Map(readFileSync(join(ROOT, 'research', 'fs_va_death_certificates_hamilton_index.psv'), 'utf8')
  .split(/\r?\n/).filter(l => l && !l.startsWith('#') && !l.startsWith('ark|')).map(l => l.split('|')).map(f => [f[0], { sex: f[2], age: f[6] }]));
// Sensitive details are withheld from the page by the owner's decision of
// 30 Oct 2026 (the certificates themselves are public and linked): the cause
// is cut to its plain kind. research/ keeps the full reading.
const CAUSE_SHORTENED = {
  'QVR7-7TJM': 'Embolism of brain',                        // Florence Allen, 1918
  'QVRW-Z1W9': 'Pernicious anemia, 8 months',              // Lydia Jane Boyd, 1927
  'QVYL-8KLT': 'Homicide (coroner)',                       // Samuel Dennis Grooms, 1948
  'QVR8-TTMV': 'Homicide (medical examiner)',              // Raymond Edward Tate, 1959
  'QVYG-YFJ7': 'Accidental asphyxiation (medical examiner)', // Regina L. Jackson, 1971
  'QVYP-8NJY': 'Drowning (medical examiner)',              // George Wright, Sr., 1982
};
const certGroup = (r) => r.burial_cemetery === 'Pleasant Valley' ? 'pv'
  : r.burial_cemetery.startsWith('(town only') ? (r.death < '1922' ? 'town-before' : 'town')
  : r.burial_cemetery === '(at home)' ? 'home' : 'elsewhere';
const readTsv = (path) => {
  const [head, ...lines] = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split('\t'));
  return lines.map(f => Object.fromEntries(head.map((h, k) => [h, (f[k] ?? '').trim()])));
};
// The burial line as transcribed, less the transcriber's own labels.
const burialWords = (t) => t.replace(/^Burial[,;]\s*/, '').replace(/cemetery field:\s*/g, '').replace(/[.\s]+$/, '');
const certificates = readTsv(join(ROOT, 'research', 'fs_certificates_read.tsv')).map(r => ({
  name: r.name.replace(/\s*\(index: [^)]*\)/, ''), death: r.death,
  sex: indexByArk.get(r.ark)?.sex || '', age: indexByArk.get(r.ark)?.age ?? '',
  burial: burialWords(r.burial_place_as_written), group: certGroup(r),
  cause: CAUSE_SHORTENED[r.ark] || (/^\(not read\)$|not legible|^SENSITIVE/.test(r.cause_as_written) ? '' : r.cause_as_written),
  record: `https://www.familysearch.org/ark:/61903/1:1:${r.ark}`, anchor: `cert-${r.ark}`,
})).sort((a, b) => a.death.localeCompare(b.death));
const linkedArks = new Set(certLinkRows.map(c => c.ark).filter(a => certificates.some(c => c.record.endsWith(a))));
const certificatesAll = certificates.length;
certificates.splice(0, certificates.length, ...certificates.filter(c => !linkedArks.has(c.record.split(':').pop())));
if (certificatesAll !== 84 || certificates.length !== 84 - linkedArks.size) throw new Error(`certificates: ${certificatesAll} read, ${certificates.length} listed`);
// White people's certificates (research/fs_certificates_read_white.tsv): only
// those the certificate places in this town's ground are listed, buried at
// Lakeview or at "Hamilton" with no ground named. The rest were buried
// elsewhere and are not missing from these cemeteries. A cause marked
// SENSITIVE in the research file is withheld, by the owner's decision.
const POSSIBLE_RECORD = {}; // a certificate that may be a record here, not yet decided
const certificatesWhite = readTsv(join(ROOT, 'research', 'fs_certificates_read_white.tsv'))
  .filter(r => (r.burial_cemetery === 'Lakeview' || r.burial_cemetery.startsWith('(town only')) && !certLinkRows.some(c => c.ark === r.ark))
  .map(r => ({
    name: r.name.replace(/\s*\(index: [^)]*\)/, ''), death: r.death,
    age: indexByArk.get(r.ark)?.age ?? '',
    burial: burialWords(r.burial_place_as_written), group: r.burial_cemetery === 'Lakeview' ? 'lakeview' : 'town',
    cause: /^SENSITIVE/.test(r.cause_as_written) ? '' : r.cause_as_written,
    possible: POSSIBLE_RECORD[r.ark] || '',
    record: `https://www.familysearch.org/ark:/61903/1:1:${r.ark}`, anchor: `cert-${r.ark}`,
  })).sort((a, b) => a.death.localeCompare(b.death));
if (certificatesWhite.length !== 20) throw new Error(`white certificates: ${certificatesWhite.length} listed, expected 20`);
// Died at Hamilton, buried elsewhere (owner's request, 19 Nov 2026): every
// certificate read so far, Black and white, whose burial line names a place
// outside the three grounds. They are documented individuals, not records of
// these cemeteries, and are not counted anywhere else in the app. A surname
// shared with people buried here is shown as a surname only: it does not make
// them one family. Parents, spouses and informants are not published.
const surnameHere = new Map();
for (const p of people) { const s = (p.surname || '').toLowerCase(); if (s) surnameHere.set(s, (surnameHere.get(s) || 0) + 1); }
const certSurname = (name) => {
  const t = name.replace(/\s*\(index: [^)]*\)/, '').replace(/,?\s+(Jr|Sr|II|III)\.?$/i, '').trim().split(/\s+/);
  return (t[t.length - 1] || '').replace(/[.,]$/, '');
};
const certificatesElsewhere = ['fs_certificates_read.tsv', 'fs_certificates_read_white.tsv']
  .flatMap(f => readTsv(join(ROOT, 'research', f)))
  .filter(r => r.burial_cemetery.startsWith('(elsewhere') && !certLinkRows.some(c => c.ark === r.ark))
  .map(r => {
    const name = r.name.replace(/\s*\(index: [^)]*\)/, '');
    const surname = certSurname(r.name);
    return {
      name, surname, death: r.death, age: indexByArk.get(r.ark)?.age ?? '',
      place: r.burial_cemetery.replace(/^\(elsewhere:\s*/, '').replace(/\)$/, ''),
      burial: burialWords(r.burial_place_as_written),
      here: surnameHere.get(surname.toLowerCase()) || 0,
      record: `https://www.familysearch.org/ark:/61903/1:1:${r.ark}`, anchor: `away-${r.ark}`,
    };
  }).sort((a, b) => a.surname.localeCompare(b.surname) || a.death.localeCompare(b.death));
if (certificatesElsewhere.length !== 218) throw new Error(`buried elsewhere: ${certificatesElsewhere.length} listed, expected 218`);

// The 1870 census, the pages headed Hamilton post office (research/
// census_1870_hamilton.csv). Counted on the eight pages only: the twelve
// people of two households that run onto neighbouring post offices' pages are
// left out. Race is the index's column. `inRecord` counts those the owner
// linked to a person here (curation/census_1870_links.csv).
const c1870All = readCsv(join(ROOT, 'research', 'census_1870_hamilton.csv')).filter(r => !/off the Hamilton pages/.test(r.note));
const c1870Linked = new Set(c1870Rows.map(c => `${c.household_id}|${c.census_name}|${c.census_age}`));
const c1870Of = (rows) => ({ n: rows.length, inRecord: rows.filter(r => c1870Linked.has(`${r.household_id}|${r.name}|${r.age}`)).length });
const census1870 = {
  all: c1870Of(c1870All),
  white: c1870Of(c1870All.filter(r => r.race === 'White')),
  black: c1870Of(c1870All.filter(r => r.race === 'Black' || r.race === 'Mulatto')),
};
if (census1870.all.n !== 319 || census1870.black.n !== 112 || census1870.black.inRecord !== 1) throw new Error(`1870 census: ${JSON.stringify(census1870)}`);
// The slave schedule searches (research/slave_schedule_<year>_todo.tsv,
// written by research/list_1860_adults.py <year>): every adult here alive on
// census day was looked up by surname. A lower bound, never "the number".
const ssSummary = (year, s, searched, surnames) => {
  const todo = readFileSync(join(ROOT, 'research', `slave_schedule_${year}_todo.tsv`), 'utf8').trim().split('\n').slice(1).map(l => l.split('\t'));
  if (todo.length !== searched || new Set(todo.map(r => r[0].toLowerCase())).size !== surnames) throw new Error(`slave_schedule_${year}_todo.tsv: ${todo.length} people, expected ${searched}`);
  return { searched, surnames, owners: s.owners.map(r => canon(r.person_id)), held: s.held, hirers: s.rows.filter(r => r.role === 'hirer').map(r => canon(r.person_id)) };
};
// Enslaved people named in Hamilton-area records, 1854-1859: J. D. Heaton's
// will and estate inventory and the county death register, read on the image
// (research/enslaved_hamilton_1850_1860.csv; adopted by the project's owner
// in curation/enslaved_named_1854_1859.csv, 19 Nov 2026). Like registerNamed,
// they are not people in this record: no card, no place on the timeline, no
// part of any count. None of their holders is buried here. Flavius, probably
// entered twice (1857 and 1858), is one row.
const enslavedNamed = readCsv(join(ROOT, 'curation', 'enslaved_named_1854_1859.csv'));
{
  const k = (r) => r.record;
  const by = (t) => enslavedNamed.filter(r => k(r) === t).length;
  if (enslavedNamed.length !== 20 || by('will') !== 4 || by('inventory') !== 5 || by('register') !== 11)
    throw new Error(`enslaved_named_1854_1859.csv: ${enslavedNamed.length} rows, will ${by('will')}, inventory ${by('inventory')}, register ${by('register')}`);
}
const slaveSchedules = { 1860: ssSummary(1860, ss1860, 207, 101), 1850: ssSummary(1850, ss1850, 141, 72) };
write('leads.json', {
  census1870,
  slaveSchedules,
  enslavedNamed,
  lostStones: csv('lost_stones.csv'),
  candidates: csv('candidate_missing_burials.csv').map(r => ({ ...r, plot_suggested: plotCodesIn(r.plot_suggested), note: plotCodesIn(r.note) })),
  mentions: csv('newspaper_mentions.csv'),
  healthNews: csv('hamilton_health_news.csv'),
  registerNamed,
  certificates,
  certificatesLinked: linkedArks.size,
  certificatesWhite,
  certificatesElsewhere,
});

// ---------------------------------------------------------------------------
// 5. County context — these describe Loudoun County, not the 2,732 (§3.6)
// ---------------------------------------------------------------------------
write('context.json', {
  papers: csv('loudoun_papers.csv').map(r => ({ ...r, first_year: int(r.first_year), last_year: int(r.last_year), issues: int(r.issues) })),
  demography: csv('context_demography.csv').map(r => ({
    year: int(r.year), total: int(r.total), white: int(r.white), free_black: int(r.free_black), enslaved: int(r.enslaved),
    black_total: int(r.black_total), black_share_pct: r.black_share_pct === '' ? null : Number(r.black_share_pct), source: r.source, note: r.note,
  })),
  documentedVsCounty: csv('context_documented_vs_county.csv').map(r => ({
    decade: int(r.decade), lakeview: int(r.lakeview), harmony: int(r.harmony), pleasant_valley: int(r.pleasant_valley),
    documented_total: int(r.documented_total), pv_share_pct: Number(r.pv_share_pct),
    county_black_share_pct: r.county_black_share_pct === '' ? null : Number(r.county_black_share_pct),
    epistemic_status: r.epistemic_status, note: r.note,
  })),
  communities: csv('context_communities.csv').map(r => ({ ...r, lat: Number(r.lat), lon: Number(r.lon), km: Number(r.km_from_hamilton) })),
  cemeteryOfficial: csv('context_cemetery_official.csv').map(r => ({ ...r, lat: Number(r.lat), lon: Number(r.lon), county_grave_count: int(r.county_grave_count), project_record_count: int(r.project_record_count) })),
});

// ---------------------------------------------------------------------------
// 6. The county death register, aggregated by cause and year (§6.3).
//    This is loudoun_deaths.csv — county-wide decedents, NOT the people
//    buried here. It is a measured aggregate and is labelled as such in the app.
// ---------------------------------------------------------------------------
const deaths = csv('loudoun_deaths.csv');
// Exact spellings only, so the counts match the ones the event notes cite
// (183 consumption, 141 dysentery, 69 typhoid fever, 70 pneumonia, 18
// diptheria). Variant spellings ("typhoid", "bilious dysentery") are not
// folded in; they are listed in topCauses so nothing is hidden.
const CAUSE_GROUPS = [
  { key: 'consumption', label: 'Consumption', spellings: ['consumption'] },
  { key: 'dysentery', label: 'Dysentery', spellings: ['dysentery'] },
  { key: 'typhoid', label: 'Typhoid fever', spellings: ['typhoid fever'] },
  { key: 'pneumonia', label: 'Pneumonia', spellings: ['pneumonia'] },
  { key: 'diphtheria', label: 'Diptheria', spellings: ['diptheria'] },
  { key: 'scarlet', label: 'Scarlet fever', spellings: ['scarlet fever'] },
  { key: 'croup', label: 'Croup', spellings: ['croup'] },
  { key: 'whooping', label: 'Whooping cough', spellings: ['whooping cough'] },
].map(g => ({ ...g, match: (c) => g.spellings.includes(c) }));
const causeYears = {};
const causeTotals = {};
for (const g of CAUSE_GROUPS) { causeYears[g.key] = {}; causeTotals[g.key] = 0; }
const allCauses = {};
for (const d of deaths) {
  const c = d.cause.trim().toLowerCase();
  if (!c) continue;
  allCauses[c] = (allCauses[c] || 0) + 1;
  const y = (d.entry_date.match(/\d{4}/) || d.death_date.match(/\d{4}/) || [null])[0];
  for (const g of CAUSE_GROUPS) if (g.match(c)) {
    causeTotals[g.key]++;
    if (y) causeYears[g.key][y] = (causeYears[g.key][y] || 0) + 1;
  }
}
write('register.json', {
  rows: deaths.length,
  recordTypes: deaths.reduce((m, d) => (m[d.record_type] = (m[d.record_type] || 0) + 1, m), {}),
  matched: deaths.filter(d => d.matched_person_id).length,
  groups: CAUSE_GROUPS.map(g => {
    const yrs = Object.keys(causeYears[g.key]).map(Number).sort((a, b) => a - b);
    return { key: g.key, label: g.label, total: causeTotals[g.key], first: yrs[0] ?? null, last: yrs[yrs.length - 1] ?? null, byYear: causeYears[g.key] };
  }),
  topCauses: Object.entries(allCauses).sort((a, b) => b[1] - a[1]).slice(0, 20),
  matchedRows: deaths.filter(d => d.matched_person_id).map(d => ({ pid: d.matched_person_id, name: d.name, year: d.entry_date, cause: d.cause, verbatim: d.verbatim, ark: d.ark, basis: d.match_basis })),
});

// ---------------------------------------------------------------------------
// 7. Summary used for the acceptance self-check in the app's "record" view
// ---------------------------------------------------------------------------
const count = (arr, f) => arr.filter(f).length;
const recSummary = (list) => ({
  rows: list.length,
  usable: { yes: count(list, p => p.use === 'yes'), no: count(list, p => p.use === 'no'), deathOnly: count(list, p => p.use === 'death-only'), birthOnly: count(list, p => p.use === 'birth-only') },
  cemeteries: { L: count(list, p => p.cem === 'L'), H: count(list, p => p.cem === 'H'), P: count(list, p => p.cem === 'P') },
  cod: count(list, p => p.cod), stone: count(list, p => p.stone), disputed: count(list, p => p.disp),
  censusMatched: count(list, p => p.census.length), censusOccupation: count(list, p => p.census.some(c => c.occ)),
});
write('summary.json', {
  built: new Date().toISOString(),
  records: recSummary(records), folded: FOLDED.size, duplicatesDecided: [...new Set(dupRows.filter(d => d.verdict === 'same person').map(d => decidedDay('duplicates.csv', d)))].sort(), mergedPeople: count(people, p => p.aka.length), maybePairs: count(dupRows, d => d.verdict === 'not sure'), unresolvedPairs: count(dupRows, d => d.verdict === 'unresolved'), unresolvedRecords: unresolvedRows.length,
  people: people.length,
  usable: { yes: count(people, p => p.use === 'yes'), no: count(people, p => p.use === 'no'), deathOnly: count(people, p => p.use === 'death-only'), birthOnly: count(people, p => p.use === 'birth-only') },
  cemeteries: { L: count(people, p => p.cem === 'L'), H: count(people, p => p.cem === 'H'), P: count(people, p => p.cem === 'P') },
  stone: count(people, p => p.stone), cod: count(people, p => p.cod), disputed: count(people, p => p.disp),
  anyFamily: count(people, p => p.fam.length), censusMatched: count(people, p => p.census.length),
  censusOccupation: count(people, p => p.census.some(c => c.occ)), events: events.length, eras: eras.length,
  burialsPerDecade: people.reduce((m, p) => { if (p.dy) { const d = Math.floor(p.dy / 10) * 10; m[d] = (m[d] || 0) + 1; } return m; }, {}),
  pvFirstDeathYears: people.filter(p => p.cem === 'P' && p.dy).map(p => p.dy).sort((a, b) => a - b).slice(0, 6),
});
// ---------------------------------------------------------------------------
// 7b. The two lists of Lakeview, compared (the record page). Counted on
//     people: our records folded as above, their rows less the repeats.
// ---------------------------------------------------------------------------
{
  const status = (s) => trRows.filter(r => r.status === s);
  const lake = people.filter(p => p.cem === 'L' && p.src !== TRUSTEES);
  const listed = new Set(status('matched').map(r => r.person_id));
  const onList = (p) => listed.has(p.id);
  const srcOf = (p) => new Set([p.src, ...p.aka.map(a => a.src)].flatMap(split));
  const fag = lake.filter(p => srcOf(p).has('findagrave')), balchOnly = lake.filter(p => !srcOf(p).has('findagrave'));
  const entries = trRows.filter(r => r.status !== 'fragment');
  const disputed = lake.filter(p => p.plots).sort((a, b) => (a.surname || '').localeCompare(b.surname || '') || a.name.localeCompare(b.name));
  const unresolved = readCsv(join(ROOT, 'curation', 'trustees_unresolved.csv')).map(u => {
    const q = personById.get(canon(u.possible_id)); if (!q) throw new Error(`trustees_unresolved.csv: unknown id ${u.possible_id}`);
    return { page: int(u.page), name: u.name_as_listed, birth: u.birth_as_listed, death: u.death_as_listed, id: q.id, as: q.name, decided: decidedDay('trustees_unresolved.csv', { ...u, person_id: u.possible_id }), basis: u.basis };
  });
  if (unresolved.length !== status('unresolved').length) throw new Error('trustees_unresolved.csv and trustees_reconciliation.csv disagree');
  const plotState = (s) => trRows.filter(r => r.status === 'matched' && r.plot_state === s).length;
  write('trustees.json', {
    published: '2026-10-02', // the date in the PDF's own file name
    rows: trRows.length, fragments: status('fragment').length, repeats: status('repeat').length,
    ours: lake.length, both: listed.size,
    added: status('added').map(r => r.person_id), unresolved,
    onlyOurs: lake.filter(p => !onList(p)).map(p => p.id),
    plots: { agree: plotState('agree'), conflict: disputed.length, theirsOnly: plotState('theirs-only'), oursOnly: plotState('ours-only'), neither: plotState('neither') },
    disputed: disputed.map(p => p.id),
    withFindAGrave: disputed.filter(p => p.plots.some(r => r.who.includes(SRC_NAME.fag) && r.who.includes(SRC_NAME.tr))).length,
    coverage: { findagrave: { n: fag.length, on: count(fag, onList) }, balchOnly: { n: balchOnly.length, on: count(balchOnly, onList) } },
    marker: { Y: count(entries, r => r.marker_unexplained === 'Y'), N: count(entries, r => r.marker_unexplained === 'N'), blank: count(entries, r => !r.marker_unexplained),
      nNoPlot: count(entries, r => r.marker_unexplained === 'N' && r.has_plot === 'no'), noPlot: count(entries, r => r.has_plot === 'no') },
  });
}

// ---------------------------------------------------------------------------
// 8. Longevity: median age at death of adults (reached 20), Lakeview against
//    Pleasant Valley, by era and decade of death.
//
//    A port of scripts/longevity_gap.py, which stays as the independent
//    reference. Medians, n, gaps, the day-precision subset, coverage and the
//    one-sided Mann-Whitney p are computed here from timeline_people.csv. The
//    only number taken from the Python output is the bootstrap 95% interval
//    (its resampling RNG cannot be reproduced in JS); every other field is
//    checked against data/longevity_gap.json and the build fails if they
//    disagree, which means one implementation or the JSON is stale.
//
//    NOT life expectancy. Two burial populations, not two samples of the town.
// ---------------------------------------------------------------------------
{
  const I = (x) => { const v = Number.parseFloat(x); return Number.isFinite(v) ? Math.trunc(v) : null; };
  const median = (a) => { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const U = peopleRows.filter(r => !FOLDED.has(r.person_id) && r.timeline_usable === 'yes' && I(r.death_year) !== null && I(r.age_at_death) !== null);
  const adults = (cem, lo, hi, dayOnly = false, bothDay = false) => U.filter(r => r.cemetery === cem && I(r.death_year) >= lo && I(r.death_year) <= hi
    && I(r.age_at_death) >= 20 && (!dayOnly || r.death_precision === 'day')
    && (!bothDay || (r.death_precision === 'day' && r.birth_precision === 'day'))).map(r => I(r.age_at_death));

  // One-sided Mann-Whitney U (Lakeview greater), normal approximation with tie
  // and continuity correction: what scipy.stats.mannwhitneyu does with ties.
  const erfc = (x) => { // Numerical Recipes erfcc, fractional error below 1.2e-7
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  };
  const mannWhitneyGreater = (a, b) => {
    const all = a.map(v => [v, 0]).concat(b.map(v => [v, 1])).sort((x, y) => x[0] - y[0]);
    const n1 = a.length, n2 = b.length, N = n1 + n2;
    let r1 = 0, tie = 0;
    for (let i = 0; i < N;) {
      let j = i; while (j < N && all[j][0] === all[i][0]) j++;
      const rank = (i + 1 + j) / 2, t = j - i; tie += t * t * t - t;
      for (let k = i; k < j; k++) if (all[k][1] === 0) r1 += rank;
      i = j;
    }
    const u = r1 - n1 * (n1 + 1) / 2, mu = n1 * n2 / 2;
    const sd = Math.sqrt(n1 * n2 / 12 * ((N + 1) - tie / (N * (N - 1))));
    return 0.5 * erfc(((u - mu - 0.5) / sd) / Math.SQRT2);
  };

  const ref = JSON.parse(readFileSync(join(DATA, 'longevity_gap.json'), 'utf8'));
  const disagree = (what, a, b) => { throw new Error(`longevity: ${what} is ${a} here but ${b} in data/longevity_gap.json; rerun scripts/longevity_gap.py or fix the port`); };
  const same = (what, a, b) => { if (a !== b) disagree(what, a, b); };

  const eras = [];
  for (const [lo, hi] of [[1920, 1949], [1950, 1999], [2000, 2026]]) {
    const a = adults('Lakeview', lo, hi), b = adults('Pleasant Valley', lo, hi);
    if (b.length < 15) continue;
    const era = `${lo}-${hi}`, r = ref.eras.find(e => e.era === era) || disagree(`era ${era}`, 'present', 'absent');
    const p = mannWhitneyGreater(a, b);
    const row = { era, lo, hi, lakeview_n: a.length, lakeview_median: median(a), pv_n: b.length, pv_median: median(b), gap: median(a) - median(b), p, ci95: r.ci95, significant: p < 0.05 };
    for (const k of ['lakeview_n', 'lakeview_median', 'pv_n', 'pv_median', 'gap']) same(`${era} ${k}`, row[k], r[k]);
    if (Math.abs(p - r.p) > 1e-5 * r.p) disagree(`${era} p`, p, r.p);
    same(`${era} significance`, row.significant, r.significant_at_05);
    eras.push(row);
  }
  const decades = [];
  for (let d = 1920; d < 2030; d += 10) {
    const a = adults('Lakeview', d, d + 9), b = adults('Pleasant Valley', d, d + 9);
    if (b.length < 8) continue;
    const row = { decade: d, lakeview_n: a.length, lakeview_median: median(a), pv_n: b.length, pv_median: median(b), gap: median(a) - median(b) };
    const r = ref.decades.find(x => x.decade === `${d}s`) || disagree(`decade ${d}s`, 'present', 'absent');
    for (const k of ['lakeview_n', 'lakeview_median', 'pv_n', 'pv_median', 'gap']) same(`${d}s ${k}`, row[k], r[k]);
    decades.push(row);
  }
  same('decade count', decades.length, ref.decades.length);
  const dayPrecision = [];
  for (const [lo, hi] of [[1920, 1949], [1950, 1999], [2000, 2026]]) {
    const a = adults('Lakeview', lo, hi, true), b = adults('Pleasant Valley', lo, hi, true);
    if (b.length < 12) continue;
    const row = { era: `${lo}-${hi}`, lakeview_n: a.length, pv_n: b.length, gap: median(a) - median(b) };
    const r = ref.robustness_day_precision_only.find(x => x.era === row.era);
    for (const k of ['lakeview_n', 'pv_n', 'gap']) same(`day-precision ${row.era} ${k}`, row[k], r && r[k]);
    dayPrecision.push(row);
  }
  // Birth and death both dated to the day: what each gap is without the
  // Pleasant Valley adults who have a birth year only. The interval comes from
  // the reference output; an era is established when it excludes zero.
  const bothDay = [];
  for (const [lo, hi] of [[1920, 1949], [1950, 1999], [2000, 2026]]) {
    const a = adults('Lakeview', lo, hi, false, true), b = adults('Pleasant Valley', lo, hi, false, true);
    if (b.length < 8) continue;
    const era = `${lo}-${hi}`, r = ref.robustness_both_dates_day.find(x => x.era === era) || disagree(`both-dates ${era}`, 'present', 'absent');
    const row = { era, lo, hi, lakeview_n: a.length, lakeview_median: median(a), pv_n: b.length, pv_median: median(b), gap: median(a) - median(b), ci95: r.ci95 };
    for (const k of ['lakeview_n', 'lakeview_median', 'pv_n', 'pv_median', 'gap']) same(`both-dates ${era} ${k}`, row[k], r[k]);
    row.established = r.ci95[0] > 0 || r.ci95[1] < 0;
    bothDay.push(row);
  }
  same('both-dates era count', bothDay.length, ref.robustness_both_dates_day.length);
  const yo = U.filter(r => r.cemetery === 'Pleasant Valley' && I(r.death_year) >= 1920 && I(r.age_at_death) >= 20
    && r.birth_precision !== 'day' && I(r.birth_year) !== null).map(r => I(r.birth_year));
  const pvHeaping = { n: yo.length, ending_0_or_5: yo.filter(y => y % 5 === 0).length };
  for (const k of ['n', 'ending_0_or_5']) same(`pv heaping ${k}`, pvHeaping[k], ref.robustness_pv_birth_year_heaping[k]);
  pvHeaping.p = ref.robustness_pv_birth_year_heaping.p_above_chance;
  const coverage = {};
  for (const cem of ['Lakeview', 'Harmony', 'Pleasant Valley']) {
    const sub = peopleRows.filter(r => !FOLDED.has(r.person_id) && r.cemetery === cem);
    const ok = sub.filter(r => r.timeline_usable === 'yes' && I(r.age_at_death) !== null);
    coverage[cem] = { n: sub.length, usable: ok.length, pct: Math.round(1000 * ok.length / sub.length) / 10 };
    for (const k of ['n', 'usable', 'pct']) same(`coverage ${cem} ${k}`, coverage[cem][k], ref.robustness_coverage[cem][k]);
  }
  // Adults dated before the first era, left out of the comparison. Pleasant
  // Valley opened in 1922 but holds a few earlier dated deaths; the page says
  // so rather than letting the 1920 start look arbitrary.
  const start = eras[0].lo, pvAll = U.filter(r => r.cemetery === 'Pleasant Valley');
  const before = { start, lakeview_n: adults('Lakeview', 0, start - 1).length, pv_n: adults('Pleasant Valley', 0, start - 1).length,
    pv_earliest_death: Math.min(...pvAll.map(r => I(r.death_year))) };
  write('longevity.json', {
    measure: 'median age at death, adults who reached 20', not: 'life expectancy at birth',
    eras, decades, dayPrecision, bothDay, pvHeaping, coverage, before,
    reference: { script: 'scripts/longevity_gap.py', output: 'data/longevity_gap.json', agrees: true, ci: 'bootstrap, 4000 resamples, from the reference output' },
  });
}

// ---------------------------------------------------------------------------
// 9. Stones and spouses: how the 1948 survey names people, how long the one
//    who lived on outlived a spouse, and stones cut before the death.
//
//    All from people.json, so the numbers match the person cards. The survey
//    is Lakeview only and records names, dates, ages and relationships, never
//    verse or other wording; the page says both.
// ---------------------------------------------------------------------------
{
  const RX = { wifeOf: /\b(wife|consort|relict) of\b/i, husbandOf: /\bhusband of\b/i, childOf: /\b(son|dau\.?|daughter) of\b/i };
  const PERIODS = [{ label: 'before 1900', lo: 0, hi: 1899 }, { label: '1900 – 1924', lo: 1900, hi: 1924 }, { label: '1925 – 1948', lo: 1925, hi: 1948 }];
  const item = (p) => p.withheld ? { id: p.id, name: p.name, dy: null, age: null, text: '', withheld: true } : { id: p.id, name: p.name, dy: p.dy, age: p.age, text: p.stone };
  const read = people.filter(p => p.stone);
  const dated = read.filter(p => p.dy !== null && p.dy <= 1948 && p.age !== null);
  const periods = PERIODS.map(({ label, lo, hi }) => {
    const inP = dated.filter(p => p.dy >= lo && p.dy <= hi), adults = inP.filter(p => p.age >= 20), kids = inP.filter(p => p.age < 20);
    return { label, lo, hi, adults: adults.length, kids: kids.length,
      wifeOf: adults.filter(p => RX.wifeOf.test(p.stone)).length, husbandOf: adults.filter(p => RX.husbandOf.test(p.stone)).length,
      childOf: kids.filter(p => RX.childOf.test(p.stone)).length };
  });
  const byDy = (a, b) => a.dy - b.dy || a.name.localeCompare(b.name);
  const naming = {
    read: read.length, dated: dated.length,
    byCemetery: { L: count(read, p => p.cem === 'L'), H: count(read, p => p.cem === 'H'), P: count(read, p => p.cem === 'P') },
    periods,
    wifeOf: dated.filter(p => p.age >= 20 && RX.wifeOf.test(p.stone)).sort(byDy).map(item),
    husbandOf: dated.filter(p => p.age >= 20 && RX.husbandOf.test(p.stone)).sort(byDy).map(item),
    childOf: dated.filter(p => p.age < 20 && RX.childOf.test(p.stone)).sort(byDy).map(item),
    // Open death dates, by what the rest of the record says. The survey ran
    // 1948-50, so only a death after 1950 proves the name was cut first.
    openDate: {
      after: read.filter(p => p.stoneOpen && p.dy !== null && p.dy > 1950).sort(byDy).map(item),
      noDeath: read.filter(p => p.stoneOpen && p.dy === null).sort((a, b) => a.name.localeCompare(b.name)).map(item),
      neverCut: read.filter(p => p.stoneOpen && p.dy !== null && p.dy <= 1950).sort(byDy).map(item),
    },
  };
  // Widowhood: every resolved spouse link where both deaths have a year.
  // Years between the death years, so a date known only to the year is never
  // treated as known to the day. A disputed date makes the gap uncertain, so
  // those couples are counted and left out.
  const byId = new Map(people.map(p => [p.id, p]));
  // The same marriage can appear twice when both partners exist as two
  // records (one from each source) and the links cross between the copies.
  // The data is not merged here (that is the owner's call); a couple whose
  // two partners carry exactly the same birth and death dates, as written, as a
  // couple already counted is counted once, and the page says how many.
  const seen = new Set(), couples = [], sigs = new Set();
  let disputedOut = 0, missingYear = 0, sameCouple = 0;
  for (const p of people) for (const f of p.fam) {
    if (f.rel !== 'spouse') continue;
    const key = [p.id, f.id].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const q = byId.get(f.id);
    if (p.dy === null || q.dy === null) { missingYear++; continue; }
    if (p.disp || q.disp) { disputedOut++; continue; }
    const [first, last] = p.dy <= q.dy ? [p, q] : [q, p];
    const sig = [first, last].map(x => `${x.bd}/${x.dd}`).sort().join('|');
    if (first.bd && first.dd && last.bd && last.dd) { if (sigs.has(sig)) { sameCouple++; continue; } sigs.add(sig); }
    couples.push({ first: { id: first.id, name: first.name, dy: first.dy }, last: { id: last.id, name: last.name, dy: last.dy }, years: last.dy - first.dy });
  }
  couples.sort((a, b) => b.years - a.years || a.first.dy - b.first.dy);
  const yrs = couples.map(c => c.years).sort((a, b) => a - b), m = yrs.length >> 1;
  const BUCKETS = [[0, 0, 'same year'], [1, 4, '1 – 4 years'], [5, 9, '5 – 9'], [10, 19, '10 – 19'], [20, 29, '20 – 29'], [30, 99, '30 or more']];
  const widowhood = {
    linked: seen.size, couples: couples.length, missingYear, disputedOut, sameCouple,
    median: yrs.length % 2 ? yrs[m] : (yrs[m - 1] + yrs[m]) / 2,
    atLeast20: count(couples, c => c.years >= 20), atLeast30: count(couples, c => c.years >= 30),
    buckets: BUCKETS.map(([lo, hi, label]) => ({ label, lo, hi, n: count(couples, c => c.years >= lo && c.years <= hi) })),
    long: couples.filter(c => c.years >= 30),
  };
  write('stones.json', { naming, widowhood });
}

// ---------------------------------------------------------------------------
// 10. Deaths together: the one cross-household cluster the app marks.
//
//    A blind scan of every 1-3 month window, 1870-2020, finds nothing that
//    beats chance (private report, 29 Oct 2026). One window was tested
//    because a source names it in advance: the overlay dates the influenza
//    pandemic's peak in Virginia to October 1918. Deaths in October-December
//    1918 against the same months in the surrounding years (seven either
//    side, skipping 1917-1919), on people, with a known month, disputed dates
//    left out. The page names no cause: the record gives none.
// ---------------------------------------------------------------------------
{
  const ev = events.find(e => /Influenza pandemic peaks in Virginia/.test(e.title));
  if (!ev) throw new Error('clusters: the influenza event is missing from context_events.csv');
  const Y = Number(ev.date.slice(0, 4)), M0 = Number(ev.date.slice(5, 7)), MONTHS = [M0, M0 + 1, M0 + 2];
  const dated = people.filter(p => p.dd && (p.dp === 'day' || p.dp === 'month') && !p.disp && p.dd.length >= 7);
  const ym = (p) => [Number(p.dd.slice(0, 4)), Number(p.dd.slice(5, 7))];
  const inWin = (p, y) => { const [py, pm] = ym(p); return py === y && MONTHS.includes(pm); };
  const who = dated.filter(p => inWin(p, Y)).sort((a, b) => a.dd.localeCompare(b.dd));
  const others = [];
  for (let y = Y - 7; y <= Y + 7; y++) if (Math.abs(y - Y) > 1) others.push(dated.filter(p => inWin(p, y)).length);
  const expected = others.reduce((a, b) => a + b, 0) / others.length;
  // one-sided Poisson tail P(X >= observed)
  const poissonSf = (k, mu) => { let term = Math.exp(-mu), cdf = 0; for (let i = 0; i < k; i++) { cdf += term; term *= mu / (i + 1); } return 1 - cdf; };
  const young = (p) => p.age !== null && p.age >= 15 && p.age < 45;
  const autumns = dated.filter(p => { const [py, pm] = ym(p); return py >= Y - 7 && py <= Y + 7 && py !== Y && MONTHS.includes(pm) && p.age !== null; });
  // one-sided Fisher exact on [[a,b],[c,d]]: more young in the window than elsewhere
  const lf = (n) => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };
  const fisherGreater = (a, b, c, d) => {
    const r1 = a + b, r2 = c + d, c1 = a + c, N = r1 + r2;
    const pr = (x) => Math.exp(lf(r1) + lf(r2) + lf(c1) + lf(N - c1) - lf(N) - lf(x) - lf(r1 - x) - lf(c1 - x) - lf(r2 - c1 + x));
    let s = 0; for (let x = a; x <= Math.min(r1, c1); x++) s += pr(x); return s;
  };
  const wy = who.filter(p => p.age !== null), ya = count(wy, young), yb = count(autumns, young);
  const p = poissonSf(who.length, expected);
  write('clusters.json', [{
    id: 'influenza-1918', from: `${Y}-${String(M0).padStart(2, '0')}-01`, to: `${Y}-${String(M0 + 2).padStart(2, '0')}-31`,
    reason: ev.title, reasonDate: ev.date,
    observed: who.length, expected: Math.round(expected * 100) / 100, households: new Set(who.map(p => (p.surname || p.name.split(' ').pop()).toLowerCase())).size,
    p: Math.round(p * 1000) / 1000, pTested: Math.round(Math.min(1, 2 * p) * 1000) / 1000, tested: 2,
    young: ya, youngOf: wy.length, youngOther: yb, otherOf: autumns.length,
    pAge: Math.round(fisherGreater(ya, wy.length - ya, yb, autumns.length - yb) * 1000) / 1000,
    people: who.map(p => ({ id: p.id, name: p.name, dd: p.dd, age: p.age, cem: p.cem, plot: p.plot })),
  }]);
}

console.log('done.');
