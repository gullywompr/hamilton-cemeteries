// The record page, "Two lists of Lakeview": this record against the cemetery
// trustees' own burial list. The comparison is a worked example of what an
// absence claim rests on, so it states its own limits as plainly as its counts.
import { n, lifeSpan, fmtDate } from './derive.js';
import { esc } from './timeline.js';

const link = (p) => `<a href="#/person/${p.id}" data-person="${p.id}">${esc(p.name)}</a>`;

/** @param D needs trustees (trustees.json) and byId */
export function trusteesSection(D) {
  const T = D.trustees, at = (id) => D.byId.get(id);
  const theirs = T.both + T.added.length + T.unresolved.length;
  const C = T.coverage;
  return `
    <h2 data-k="Lakeview · ${n(T.ours)} people here, ${n(T.rows)} rows there">Two lists of one cemetery</h2>
    <p class="prose">In October 2026 the Lakeview Cemetery trustees published their own list of burials. Set against the Lakeview records gathered here from the Balch Library database and Find a Grave, <b>${n(T.both)} people are on both</b>. ${n(T.added.length)} were on the trustees’ list alone and have been added. ${n(T.onlyOurs.length)} are in this record and were not found on theirs.</p>
    ${overlapFigure(T, theirs)}
    <div class="callout"><p>Not being on a list is a fact about the list, and about the search. A first comparison by name and date reported 91 people missing from this record. Read one by one, 85 were already here, under a surname run into the next column, a title, or a “Jr”. ${n(T.added.length)} were new and ${n(T.unresolved.length)} are unsettled. Every “not recorded” on this site rests on a comparison like that one.</p></div>
    <p class="prose"><b>The two lists are not independent witnesses.</b> The trustees’ list has ${n(C.findagrave.on)} of the ${n(C.findagrave.n)} Lakeview people Find a Grave covers, and ${n(C.balchOnly.on)} of the ${n(C.balchOnly.n)} known here only from the Balch database. It and Find a Grave evidently share material, though which drew on which is not known. Their agreement therefore confirms less than it seems to.</p>

    <h3>Added from the trustees’ list</h3>
    <p class="prose small">Each card names the trustees’ list as its only source.</p>
    <ul class="era-list">${T.added.map(at).map(p => `<li>${link(p)} <span class="when">${p.withheld ? 'no death date; birth date not shown' : p.bd || p.dd ? esc(lifeSpan(p)) : 'no dates given'}, ${p.plot ? `plot ${esc(p.plot)}` : 'no plot number given'}, page ${p.tr.page}</span></li>`).join('')}</ul>
    <h3>On the trustees’ list, not settled</h3>
    <ul class="era-list">${T.unresolved.map(u => `<li>“${esc(u.name)}”, ${esc(u.birth)} to ${esc(u.death)} <span class="when">page ${u.page}</span><span class="basis">${esc(u.basis)} See ${link(at(u.id))}. Not added as a person.</span></li>`).join('')}</ul>

    <h3>${n(T.plots.conflict)} graves placed in two different plots</h3>
    <p class="prose">Where both lists give a plot they agree for ${n(T.plots.agree)} people and differ for ${n(T.plots.conflict)}. Both readings are kept and neither is chosen. In ${n(T.withFindAGrave)} of the ${n(T.plots.conflict)}, Find a Grave already gave the trustees’ reading, against the Balch database. ${n(T.plots.theirsOnly)} more people have a plot only on the trustees’ list, and ${n(T.plots.oursOnly)} only in this record.</p>
    <details class="more"><summary>The ${n(T.disputed.length)} disputed plots</summary>
    <table class="tbl"><thead><tr><th>person</th><th>one reading</th><th>the other</th><th class="n">their page</th></tr></thead><tbody>
      ${T.disputed.map(at).map(p => `<tr><td>${link(p)}</td>${p.plots.map(r => `<td><b>${esc(r.plot)}</b> <span class="muted">${esc(r.who.join(' and '))}</span></td>`).join('')}<td class="n">${p.tr.page}</td></tr>`).join('')}
    </tbody></table></details>

    <h3>In this record, not found on the trustees’ list</h3>
    <p class="prose">${n(T.onlyOurs.length)} people. This is an upper bound: some are second records of someone who is on the list, not yet confirmed as the same person, and the matching may still have missed a few. It does not mean they are not buried at Lakeview.</p>
    <details class="more"><summary>The ${n(T.onlyOurs.length)} people</summary><ul class="era-list">${T.onlyOurs.map(at).map(p => `<li>${link(p)} <span class="when">${p.withheld ? 'birth date not shown' : p.bd || p.dd ? esc(lifeSpan(p)) : 'no dates recorded'}</span></li>`).join('')}</ul></details>

    <h3>Marker (unexplained)</h3>
    <div class="callout absence"><p>The trustees’ list has a column headed Marker, holding Y or N, and no legend. <b>This project does not know what it means.</b> ${n(T.marker.N)} entries are marked N. It is tempting to read those as unmarked graves, and the list does not support it: ${n(T.marker.nNoPlot)} of the ${n(T.marker.N)} also have no plot, out of ${n(T.marker.noPlot)} entries without one. N may say no more than that the place is not known. Each card carries the value as printed.</p></div>

    <h3>How the lists were compared</h3>
    <p class="prose small">Each row was matched on surname, given names, birth, death and plot together, and every row left over was read by hand. The list’s ${n(T.rows)} rows are fewer people than that: ${n(T.fragments)} are halves of long surnames the PDF’s layout split off, and ${n(T.repeats)} repeat someone already listed, some under a maiden and a married name. This record counts ${n(T.ours)} Lakeview people from its own sources after the same folding. The lists also differ on some dates, which are not settled here. Plot numbers are written the trustees’ way, with three digits: C-031, where the older sources write C-31.</p>
    <div class="source"><span>SOURCE</span>Lakeview Cemetery trustees, burial list, ${fmtDate(T.published, 'day')} (lakeviewcemeteryhamilton.com), used with attribution; the list itself is not republished here · trustees_reconciliation.csv · trustees_unresolved.csv, ${fmtDate(T.unresolved[0].decided, 'day')}</div>`;
}

// One bar per list on a shared scale; the stretch in common is aligned.
function overlapFigure(T, theirs) {
  const W = 900, L = 150, R = 120, max = T.onlyOurs.length + T.both + (theirs - T.both);
  const w = (v) => v / max * (W - L - R), x0 = L + w(T.onlyOurs.length), x1 = x0 + w(T.both), rest = theirs - T.both;
  const text = (x, y, t, a = 'start', ink = 'var(--ink)', size = 14, bold = true) => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${a}" fill="${ink}"${bold ? ' font-weight="700"' : ''}>${t}</text>`;
  return `<div class="figure"><svg viewBox="0 0 ${W} 150" role="img" aria-label="${n(T.onlyOurs.length)} people only in this record, ${n(T.both)} on both lists, ${n(rest)} only on the trustees' list">
    ${text(L - 12, 44, 'this record', 'end', 'var(--ink-2)', 14, false)}${text(L - 12, 94, 'trustees’ list', 'end', 'var(--ink-2)', 14, false)}
    <rect x="${L}" y="26" width="${x0 - L}" height="28" fill="var(--mute)"/><rect x="${x0}" y="26" width="${x1 - x0}" height="28" fill="var(--s1)"/>
    <rect x="${x0}" y="76" width="${x1 - x0}" height="28" fill="var(--s1)"/><rect x="${x1}" y="76" width="${Math.max(2, w(rest))}" height="28" fill="var(--mute)"/>
    ${text((x0 + x1) / 2, 45, `${n(T.both)} on both`, 'middle')}${text((x0 + x1) / 2, 95, `${n(T.both)} on both`, 'middle')}
    ${text(L, 18, `${n(T.onlyOurs.length)} only here`)}${text(x1 + w(rest) + 8, 95, `${n(rest)} only there`, 'start', 'var(--ink)', 13)}
    ${text(L, 134, `${n(T.added.length)} of the ${n(rest)} are now in the record as added people; ${n(T.unresolved.length)} are unsettled.`, 'start', 'var(--ink-2)', 13, false)}
  </svg><div class="cap">People at Lakeview, by which list names them. <b>A measured comparison of two lists, not a count of graves.</b></div></div>`;
}
