// Plot labels. One plot is written C-31, C=38 and C-031 across the sources;
// the app uses the cemetery trustees' own form, three digits. data/ keeps
// each file as written, and the build and the search boxes convert here.
// A label that is not a section and a number (Columbarium) is left alone.

export function plotCode(s) {
  const m = /^([A-Z]{1,2})[-=]\s*(\d{1,3})$/i.exec((s || '').trim());
  return m ? `${m[1].toUpperCase()}-${m[2].padStart(3, '0')}` : (s || '').trim();
}

/** The same, for plot labels inside a sentence the project wrote. */
export const plotCodesIn = (text) => (text || '').replace(/\b(?:NE|[CENS])-\d{1,2}\b(?!-?\d)/g, plotCode);

// Where the trustees' list gives a different plot, `plots` holds every reading
// with who gives it. Neither is chosen, so nothing may show `plot` alone.
export const plotCodes = (p) => p.plots ? p.plots.map(r => r.plot) : p.plot ? [p.plot] : [];
export const plotWords = (p) => plotCodes(p).join(' or ') + (p.plots ? ' (disputed)' : '');

/** Does the text typed name this person's plot, in either form? */
export const plotIs = (p, q) => plotCodes(p).some(c => c.toLowerCase() === plotCode(q).toLowerCase());
/** Both written forms, for a search index: C-031 C-31. */
export const plotSearch = (c) => c ? `${c} ${c.replace(/-0+(\d)/, '-$1')}` : '';

// A person known only from the trustees' burial list. Every list that shows
// one says so.
export const TRUSTEES = 'lakeview-trustees';
export const fromTrustees = (p) => (p.src || '').split(';').includes(TRUSTEES);
export const trusteesTag = (p) => fromTrustees(p) ? '<span class="tag">trustees’ list</span>' : '';
