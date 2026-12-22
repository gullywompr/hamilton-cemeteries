# Hamilton Cemeteries Timeline

## What this repository is

A dataset and a build specification. There is no application code yet — that
is what you are here to write.

The data documents **2,736 records of 2,686 people buried in the three cemeteries of Hamilton,
Virginia** — Lakeview, Harmony United Methodist, and Pleasant Valley — spanning
**1754 to 2026**. It was assembled over several weeks from cemetery records,
a 1948 DAR stone survey, the Loudoun County death register, seven US censuses
(1880–1950), and the local newspapers. Every row traces to a source.

## What the app is

A scrolling timeline over those people. The core interaction: **stop on a date
and see who was alive on that date**, with whatever the sources know about them
— age at that moment, spouse, family, and where the record reaches that far,
cause of death and the words on their stone.

Around that sit context layers: a county event overlay, a demographic layer, a
family layer, and the 1853 Yardley Taylor map.

## Read these first, in this order

1. **`APP_SPEC.md`** — the authoritative build specification. Data contract,
   correctness rules, derived computations, the layers, non-goals, and
   acceptance tests. Read it in full before writing anything.
2. **`STYLE.md`** — the visual language, decided and not open for
   reinterpretation. Palette, type, motion, and several rules that look
   stylistic but exist for honesty reasons (cite the source, show `n`, draw
   absence rather than omitting it).
3. **`README.md`** — the project log (long). `APP_SPEC.md` §10 lists the
   sections that bear directly on the build. Of those, *WHO IS NOT IN THIS
   DATASET* is the one that most changes how the app should talk.

`reference/film_timeline.html` and `reference/film_epidemics.html` are the two
films' renderers — single-file canvas, every style token declared at the top.
They are ground truth where `STYLE.md` is ambiguous.

`data/` is **read-only input**. Nothing in the app may write to it.

One exception, by the owner's decision: `data/longevity_gap.json` is written
by `scripts/longevity_gap.py`, the reference analysis behind the longevity
layer. It stays in `data/` and is committed; `scripts/build-data.mjs` reads it
and fails if its own numbers disagree. Only that script may write that file.
No other file in `data/` may be written by anything.

A second, one-off exception, by the owner's decision (30 Oct 2026): two rows
of `data/context_eras.csv` (`doc-state-register`, `soc-slavery`) were
corrected by hand. They said 0 of 1,403 register entries mark a Black
decedent; that is true of the DAR typescript, and the original register
does record them (README, *THE ORIGINAL LOUDOUN DEATH REGISTER*). The rule
above stands for everything else.

A third exception, by the owner's decision (15 Dec 2026): the Lakeview
trustees' burial list. Four people were appended to `timeline_people.csv`
(LV2102–LV2105, `sources = lakeview-trustees`), `timeline_population.csv` was
recomputed, and `data/trustees_reconciliation.csv` is written by
`scripts/trustees_reconcile.py` and nothing else. See *The trustees' list*
below.

---

## What this file deliberately does not specify

**Architecture, language, framework, build system, project layout and
component structure are not specified here and are not specified in
`APP_SPEC.md`.** Those decisions are yours to make with the owner. Do not treat
the absence of a recommendation as an oversight, and do not infer a stack from
the `.gitignore` — it is deliberately generic.

**The visual language is the one exception, and it is already decided.**
`STYLE.md` carries it — palette, type scale, motion and the rules that go with
them — extracted from two finished films the owner has already made. Follow it.
The app should look like it belongs to the same project. `STYLE.md` governs how
things look; it says nothing about how to build them, so everything above
remains open.

What follows are constraints on *what the app may claim*, not on how it is
built or how it looks. They are not style preferences. They come from what the
sources do and do not support, and a build that violates them is wrong
regardless of how good it looks.

---

## Non-negotiable rules

These are condensed from `APP_SPEC.md` §3 and §8. The spec is authoritative;
this is the short form so they are not missed.

**Precision is real data, not a formatting problem.** `birth_precision` and
`death_precision` (`day` | `month` | `year` | `none`) are authoritative. A date
known only to the year must never be rendered or computed as though it were
known to the day.

**Honour `timeline_usable`.** On the 2,736 records: `yes` 2,574 · `no` 64 ·
`death-only` 50 · `birth-only` 48. Counted as people (owner-confirmed
duplicates once each, `APP_SPEC.md` §13): `yes` **2,524** of 2,686. Only those
can enter a living-population computation. The other 162 are still people and
must remain findable.

**Disputed dates.** 22 people carry `date_disputed = yes`. The standing policy
is in `README.md`; follow it rather than silently picking one date.

**No invented people.** Nothing may appear as a person unless it is a row in
`data/timeline_people.csv`. No placeholders, no synthesised names, no
stand-ins for people believed to be missing.

**Absence of record ≠ zero occurrences, and the app may only assert the
weaker one.** The clearest case: these cemeteries document essentially no
Black burials before 1922. That is a fact about *records* — Pleasant Valley
had not opened, the typed copy of the register's 1853–66 pages names no Black
decedents (the original register does), and
Harmony's separate ground for its enslaved congregants was partly paved over
in the 1990s. The data supports "not recorded". It does not support "none".

**A user must always be able to tell which of three things they are looking
at:** a documented individual, a measured aggregate, or an absence of record.
These rest on different evidence and must not blur together.

**County context is context.** `context_demography.csv` and the death register
describe Loudoun County, not these 2,686 people. It is never a denominator and
must not be used to compute or imply a count of missing individuals.

**`confidence` is load-bearing** on the event overlay. See `APP_SPEC.md` §6.2.

**Do not build features the data cannot feed** (§3.5). Family links reach only
394 of the 2,686 people (399 of the 2,736 records) — a family view must degrade gracefully to "nothing recorded" for
about 85% of people and must never imply that silence means no family.

**Possibly living people (29 Oct 2026, owner's decision).** 14 people have no
death date and a birth within the last 110 years: most likely names cut in
advance on a shared stone. They stay findable by name, but the build
withholds their birth date (`withheld: true`) and the card says why. Never
publish a birth date for someone with no death date born inside that span,
unless their stone records a death (`curation/unresolved.csv`: Lovett and
Weaning, by the owner's decision).

**Plot clusters (29 Oct 2026, supersedes `APP_SPEC.md` §7.5 for display).**
A Lakeview plot label is shared by several surnames, so dying close together
in one plot does not make people one family. Of the CSV's 36 "genuine" plot
clusters the app shows **14**: only members tied to another by a surname or a
resolved family link, all within the 90 days the page states. The file still
has 42 rows; nothing in `data/` changed.

**Non-goals:** no editing data through the app; no burial location more precise
than the `plot` string; no scraping or live calls to Find a Grave, FamilySearch
or any genealogy service — all data ships here.

---

## Corrections to APP_SPEC.md

The spec was written before the census work finished. Three things in it are
now out of date or have been added since. **Prefer this file where they conflict.**

**1. Occupation (supersedes §3.5, first bullet).** The spec says occupation
exists for one person. That is true of the `occupation` column, which still has
exactly 1 populated row. It is no longer true of the dataset: seven censuses
were transcribed afterwards (4,925 person-rows), and `timeline_people.csv` now
carries `census_<year>_occupation` / `_industry` / `_class` / `_match` for
1880, 1900, 1910, 1920, 1930, 1940, 1950.

- **374** of the 2,686 people match at least one census (374 of the 2,736
  records: no match was lost when duplicates were folded).
- **212** have at least one recorded occupation.
- 8 people appear in four or more censuses, which gives a real working life
  across decades.

So occupation is now a genuine per-person field — but it reaches 7.9% of
people (7.8% of records). It can support a detail on a person, and it can support aggregate
views of the town's work. It still cannot support a primary filter or facet
over all 2,686 people, and the original reason for the rule stands: a filter over a
7.8% field silently misrepresents the other 92%.

**2. Acceptance test, event count (supersedes §9).** The spec expects 127 rows
in `context_events.csv`, split national 37, education 26, regional 21,
medical 22, economic 14, local 7. The file now has **137**: 133, plus four
founding-era events added at the owner's request on 29 Oct 2026 (the
Revolutionary War's start and the Treaty of Paris, the signing of the
Declaration of Independence, and the ratification of the Constitution). The
split is now **national 41, education 26, regional 21, medical 22, economic
17, local 10**. Both of the spec's figures are stale; the six layers are
unchanged.

`context_eras.csv` likewise has **30** rows, not the spec's 23. Seven were
added at the owner's request on 29 Oct 2026: the Great Depression
(`econ-great-depression`, 29 Oct 1929 to 1939, the end given to the year
only), World War I (`nat-world-war-i`, 28 Jul 1914 to the armistice, 11 Nov
1918), World War II (`nat-world-war-ii`, 1 Sep 1939 to 2 Sep 1945), the Cold
War (`nat-cold-war`, 12 Mar 1947 to 26 Dec 1991), the Korean War
(`nat-korean-war`, 25 Jun 1950 to the armistice, 27 Jul 1953), the Vietnam
War (`nat-vietnam-war`, 1 Nov 1955 to 30 Apr 1975) and the Space Race
(`nat-space-race`, 4 Oct 1957 to 17 Jul 1975). Korea, Vietnam and the Space
Race nest inside the Cold War. All but the Depression sit in a sixth layer,
`national`. The split is now **documentation 9, social 7, education 3,
medical 3, economic 2, national 6**. All seven are national context: the
project holds no local source on any of them, and the app attributes nothing
in the burial record to them. Where a note cites the `military` field, it
names the service the record holds, not a count of who served.

**3. The years-lived layer (§11).** Added to the spec on 29 Oct 2026, after
the rest of it was written. It compares the median age at death of adults on
Lakeview and Pleasant Valley, starting in 1920. Its rules (never "life
expectancy", `n` beside every median, "not established" where the interval
includes zero, no cause attributed) are honesty rules, the same kind as the
ones above.

## Acceptance tests — re-verified against the current data

Every other value in `APP_SPEC.md` §9 was re-checked and is correct. A build
disagreeing with any of these has a join or filter bug.

| check | value |
|---|---|
| `timeline_people.csv` rows | 2,736 |
| `timeline_usable` | yes 2,574 · no 64 · death-only 50 · birth-only 48 |
| cemeteries | Lakeview 2,105 · Harmony 263 · Pleasant Valley 368 |
| `cause_of_death` populated | 17 |
| `stone_1948` populated | 744 |
| `date_disputed = yes` | 22 |
| matched to ≥1 census | 374 |
| ≥1 census occupation | 212 |
| `context_events.csv` rows | 137 |
| `context_events.csv` layers | national 41 · education 26 · regional 21 · medical 22 · economic 17 · local 10 |
| `context_eras.csv` rows | 30 (documentation 9 · social 7 · education 3 · medical 3 · economic 2 · national 6) |
| years lived, 1920–1949 gap | 13.0 (Lakeview n=462, Pleasant Valley n=39) |
| years lived, 1950–1999 gap | 8.0 (n=746, n=188) |
| years lived, 2000–2026 | not established, p = 0.082 |
| from the trustees' list only | 4 |
| disputed plots | 36 |

**Living population** (`timeline_usable = yes`, `birth_year ≤ Y ≤ death_year`), counted on the records, as in `timeline_population.csv`:

| 1800 | 1850 | 1900 | **1927** | 1950 | 2000 |
|---|---|---|---|---|---|
| 11 | 334 | 1,267 | **1,455** | 1,270 | 415 |

1927 is the peak. Both the rise and the fall are real.

**Duplicate records (29 Oct 2026).** 50 records are the same person entered
twice; the owner confirmed each pair in `curation/duplicates.csv`. The app
counts people, so it shows **2,686 people**, and on people the curve reads
1800 **11** · 1850 **327** · 1900 **1,233** · 1927 **1,430** (still the peak) ·
1950 **1,258** · 2000 **415**. The record values above still hold for the CSV
and are still tested. The rules and the full people-level values are
`APP_SPEC.md` §13. Alice P. Milbourn and Alice Mary Donaldson were
folded as one until 15 Dec 2026, when the owner split them: two stones in
1948, two plots on the trustees' list. Do not merge or delete rows in `data/` to fix a duplicate:
record the decision in `curation/duplicates.csv`.

A date the owner corrects against a later record (30 Oct 2026) goes in
`curation/date_corrections.csv`, never into `data/`. The build applies it to
the person after the record-level population check, so
`timeline_population.csv` still holds; the people curve moves with it. Three so
far, all from death certificates: PV0142 Walter H. Levenberry, death 1952 to
2 Mar 1962; PV0097 Fannie J. Harvey, death 1940 to 15 Jul 1940; HM0250 Bertha M
Saesar, birth 1901 to 30 Jan 1900, which makes the 1900 people count one more
than it was. A certificate that is the same person as a record already here
is linked in `curation/certificate_links.csv` (four so far): the person appears
once, on the card, and the certificate leaves the list of the unrecorded.

Ten further pairs carry the verdict `unresolved` (29 Oct 2026, owner's
decision): a birth-only record whose birth date is, to the day, the death date
of a record with a closely matching name, possibly a death entered as a birth.
They stay two people, each card links to the other and says why; nothing is
folded and no date is moved. Five of the fourteen possibly-living people are on
the birth-only side of one of these pairs.

Four single records are likewise left `unresolved`, in
`curation/unresolved.csv`: birth-only records (Beales, Lovett, Saunders,
Weaning) whose 1948 stone reading gives the same date as a death, with an age
at death, and no second record exists. The card says so; no date is moved.
Lovett (1934) and Weaning (1938) fall inside the 110-year span but are not
withheld: the stone records their deaths.

---

## The trustees' list (15 Dec 2026, owner's decision)

The Lakeview trustees published their own burial list in October 2026. It is
a third source of equal standing, **not ground truth**. `APP_SPEC.md` §15 has
the figures and how they were reached.

- **The list is not republished.** This repository is public, so
  `data/trustees_list_parsed.csv` and the four first-pass comparison files are
  gitignored. Never commit them. Permission has not yet been given.
- **Everything from it says so.** Four people have it as their only source.
  Any new view that lists people must be able to show that (`trusteesTag`,
  `app/src/plots.js`).
- **Disputed plots: 36.** Both readings are shown and neither is chosen. Never
  show `p.plot` alone; use `plotWords` or `plotCodes`. No guessed family link
  may rest on a disputed plot.
- **Marker is unexplained.** Carry it as printed. Never read N as "unmarked".
- **It is not independent of Find a Grave.** Do not present their agreement as
  confirmation.
- **Do not add "the 91".** The first-pass `missing_from_my_data.csv` lists 91
  people; 85 were already here. Its counts (91, 192, 56, 1,909) are superseded.

## Marriages and removed links (22 Dec 2026, owner's decision)

- **`curation/marriages.csv`**: 28 marriages the owner adopted, 9 to the day and
  19 "about" a year. The "about" years are worked out from "number of years
  married" in the 1900 census, good to a year either way. Never show one as an
  exact year (`marriedWhen`, `app/src/derive.js`). A couple with no date is "not
  found", never "not married".
- **`curation/removed_links.csv`**: three spouse links that had reached the wrong
  person. `data/` keeps them; the build drops them and what was derived from them.
- **`curation/spouse_links.csv`**: the three right ones (Mary and Charlotte Young
  with Marion Benjamin Young, Inez Brown with James L. Brown). They count as
  resolved links, and the build derives their widowhoods and remarriage window.
- Six further candidates were not adopted: Baldwin, Gill, Jackson, Landon Jones,
  Saunders, and John F. Laycock with Mary Roberts. Do not add them.
- The raw search files on the local branch `marriage-records` carry birth dates
  of unrelated people who may be living. Never push that branch.
- `APP_SPEC.md` §16 has the figures.

## Long searches and batch runs (24 Nov 2026, owner's decision)

Any search or batch job expected to run more than about 10 minutes (record
searches in the owner's browser above all) is built this way, every time:

1. **Pilot first.** Run a small batch, measure the time per item, and read
   what it found. If the pilot suggests the job will find nothing useful,
   report that and ask before going on, even after the owner has said to run
   it. Give estimates only from the measured rate, never a guess.
2. **Save as it goes.** Each item's result is written to disk the moment it
   finishes, and a restart resumes from what is saved. Nothing is held only in
   page or process memory.
3. **Stop rules in the script.** The run works in batches of about 10 and,
   after each, checks itself and halts with a reason when it is finding
   nothing useful, when items take far longer than the measured rate, or when
   nothing has been saved for several minutes.
4. **Watch it without being asked.** A watcher on the saved results (outside
   the browser) wakes Claude after each batch and on any stop or stall, and
   Claude reports to the owner unprompted. The owner should never need to ask
   how far along it is.

The reason: on 24 Nov 2026 a county-register search ran all day and found no
Loudoun record. Its pilot had already shown that, and nothing stopped it.

## A note on tone

The material includes slavery, a Confederate raid that burned the county,
epidemics that killed children four at a time in a single household, and a
colour line that held in this town for fifty years. The data is specific
enough to show all of it.

The honesty rules above exist because this is a real town and these are real
people, many with descendants still living there. Where the record is silent,
say so. Where it is uncertain, show the uncertainty. Never fill a gap with a
plausible guess.
