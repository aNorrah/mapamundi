/**
 * Laws over time: the World Bank's Women, Business and the Law index ("WBL 1.0") for every
 * year since 1970, with each of its 35 questions and the law each answer rests on.
 * Source: the World Bank's historical panel (CC BY 4.0), https://wbl.worldbank.org/en/data/download-data
 *
 * Years are the years the laws were in force: the World Bank's "report year" minus one (the
 * 2024 report measures laws as of 2023), as on data.worldbank.org. The 1.0 series has no 2025
 * report, so 2024 repeats 2023 and is flagged as carried forward.
 *
 * This is an older, simpler index than the 2025 legal framework in laws.json (8 areas, not 10),
 * so its scores differ. The map and timeline use this series for every year, so colours stay
 * comparable; the country panel shows the 2025 framework separately.
 *
 *  laws-index.json   – { meta, from, to, carried, areas, questions, countries: { ISO3: [index per year] } }
 *  laws/<ISO3>.json  – { index: [...], areas: { area: [...] }, answers: { q: [[year, score, basis], …] } }
 *                      answers are runs: one entry each time the answer or its legal basis changed.
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { cached, writeJSON, OUT } from './lib.ts';

const BASE = 'https://wbl.worldbank.org/content/dam/sites/wbl/documents';
const PANEL = `${BASE}/2024/WBL2024-1-0-Historical-Panel-Data.xlsx`; // report years 1971–2024, with legal basis
const LATEST = `${BASE}/2026/2026-02-26-WBL-2026-1-0-Scores-Values_F.xlsx`; // report year 2026, scores only
const AREAS = ['Mobility', 'Workplace', 'Pay', 'Marriage', 'Parenthood', 'Entrepreneurship', 'Assets', 'Pension'];
const ISO_FIX: Record<string, string> = { XKX: 'XKS' }; // Kosovo: World Bank code → map code

// ---------- a small .xlsx reader (only what these files need) ----------
type Row = Record<string, string>;
const unxml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
function readXlsx(path: string): Record<string, Row[]> {
  const files = unzipSync(readFileSync(path));
  const text = (name: string) => strFromU8(files[name]);
  const shared = files['xl/sharedStrings.xml']
    ? [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')))
    : [];
  const rels = Object.fromEntries([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship [^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)].map(m => [m[1], m[2]]));
  const out: Record<string, Row[]> = {};
  for (const m of text('xl/workbook.xml').matchAll(/<sheet [^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"/g)) {
    const target = 'xl/' + rels[m[2]].replace(/^\/?xl\//, '');
    out[unxml(m[1])] = [...text(target).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(r => {
      const row: Row = {};
      for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const [, col, attrs, inner = ''] = c;
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        if (/t="s"/.test(attrs) && v !== undefined) row[col] = shared[+v];
        else if (/t="inlineStr"/.test(attrs)) row[col] = unxml([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join(''));
        else if (v !== undefined) row[col] = unxml(v);
      }
      return row;
    });
  }
  return out;
}
/** Header row → { column letter: title }, and title → column, for a sheet. */
const headerOf = (rows: Row[]) => rows[0];
const colOf = (head: Row, title: (t: string) => boolean) => Object.keys(head).find(k => title(head[k].trim()));
/** Question wording varies slightly between files ("100 percent" vs "100%"…): compare loosely. */
const norm = (t: string) => t.toLowerCase().replace(/percent/g, '%').replace(/[^a-z0-9%]+/g, ' ').trim().slice(0, 48);
const questionCol = (head: Row, text: string) => colOf(head, t => norm(t) === norm(text));

console.log('Laws over time (World Bank WBL 1.0 panel)');
const panel = readXlsx(await cached(PANEL, 'wbl-1-0-panel-2024.xlsx'));
const latest = readXlsx(await cached(LATEST, 'wbl-1-0-2026.xlsx'));
const mainName = Object.keys(panel).find(n => /panel/i.test(n))!;
const latestName = Object.keys(latest).find(n => /1\.0/.test(n) && !/about/i.test(n))!;

// Questions, in the main sheet's order: the columns ending in "?" under each area heading.
const head = headerOf(panel[mainName]);
const cols = Object.keys(head);
const questions: { area: string; text: string; col: string }[] = [];
let area = '';
for (const col of cols) {
  const t = head[col].trim();
  const a = AREAS.find(x => x.toUpperCase() === t);
  if (a) area = a;
  else if (area && t.endsWith('?')) questions.push({ area, text: t, col });
}
if (questions.length !== 35) throw new Error(`expected 35 questions, found ${questions.length}`);
const areaCol = Object.fromEntries(AREAS.map(a => [a, colOf(head, t => t === a.toUpperCase())!]));
const indexCol = colOf(head, t => t === 'WBL INDEX')!;
const isoCol = colOf(head, t => t === 'ISO Code')!, yearCol = colOf(head, t => t === 'Report Year')!;

// Legal basis per question, from each area's own sheet: "<question>?", "Score", "Legal Basis…".
type Key = string; // `${iso}|${reportYear}`
const basis = new Map<Key, Record<number, string>>();
const score = new Map<Key, Record<number, number>>();
for (const a of AREAS) {
  const rows = panel[a];
  if (!rows) throw new Error(`missing sheet ${a}`);
  const h = headerOf(rows), hc = Object.keys(h);
  const iso = colOf(h, t => t === 'ISO Code')!, yr = colOf(h, t => t === 'Report Year')!;
  const qs = questions.map((q, qi) => ({ q, qi })).filter(({ q }) => q.area === a).map(({ q, qi }) => {
    const at = hc.findIndex(c => h[c].trim() === q.text);
    if (at < 0) throw new Error(`"${q.text}" not found in ${a}`);
    const after = hc.slice(at + 1);
    const scoreCol = after.find(c => h[c].trim() === 'Score')!;
    const next = after.findIndex(c => h[c].trim().endsWith('?'));
    const basisCols = (next < 0 ? after : after.slice(0, next)).filter(c => /^Legal Basis/i.test(h[c].trim()));
    return { qi, scoreCol, basisCols };
  });
  for (const r of rows.slice(1)) {
    const k = `${r[iso]}|${r[yr]}`;
    const b = basis.get(k) ?? basis.set(k, {}).get(k)!;
    const s = score.get(k) ?? score.set(k, {}).get(k)!;
    for (const { qi, scoreCol, basisCols } of qs) {
      s[qi] = Number(r[scoreCol]);
      b[qi] = [...new Set(basisCols.map(c => r[c]?.trim()).filter(Boolean))].join('; ');
    }
  }
}

// Every row of both files as { year, index, areas, scores, basis }.
type Year = { year: number; index: number; areas: number[]; scores: number[]; basis: (string | null)[]; carried?: boolean };
const byIso = new Map<string, Map<number, Year>>();
const yes = (v: string | undefined) => (v === 'Yes' ? 1 : v === 'No' ? 0 : Number(v));
function add(iso: string, reportYear: number, row: Row, h: Row, withBasis: boolean) {
  const year = reportYear - 1;
  const ic = colOf(h, t => /^WBL( 1\.0)? INDEX$/.test(t))!;
  const k = `${iso}|${reportYear}`;
  const y: Year = {
    year,
    index: Number(row[ic]),
    areas: AREAS.map(a => Number(row[colOf(h, t => t === a.toUpperCase())!])),
    scores: questions.map((q, qi) => {
      const v = (withBasis ? score.get(k)?.[qi] : undefined) ?? yes(row[questionCol(h, q.text) ?? q.col]);
      if (!Number.isFinite(v)) throw new Error(`no answer for "${q.text}" (${iso} ${reportYear})`);
      return v;
    }),
    basis: questions.map((_, qi) => (withBasis ? basis.get(k)?.[qi] ?? null : null)),
  };
  const iso3 = ISO_FIX[iso] ?? iso;
  (byIso.get(iso3) ?? byIso.set(iso3, new Map()).get(iso3)!).set(year, y);
}
for (const r of panel[mainName].slice(1)) if (r[isoCol] && r[yearCol]) add(r[isoCol], Number(r[yearCol]), r, head, true);
const lh = headerOf(latest[latestName]);
// The 2026 file words some questions differently ("100%", "men and women") but keeps the same
// column layout. Check the layout matches, then read its answers by column.
for (const a of AREAS) if (lh[areaCol[a]]?.trim() !== a.toUpperCase()) throw new Error(`2026 file layout differs at ${a}`);
for (const q of questions) if (!lh[q.col]?.trim().endsWith('?')) throw new Error(`2026 file has no question in column ${q.col}`);
const lIso = colOf(lh, t => t === 'ISO Code')!, lYear = colOf(lh, t => t === 'Report Year')!;
for (const r of latest[latestName].slice(1)) if (r[lIso] && r[lYear]) add(r[lIso], Number(r[lYear]), r, lh, false);

const years = [...byIso.values()].flatMap(m => [...m.keys()]);
const FROM = Math.min(...years), TO = Math.max(...years);
const carried: number[] = [];
for (let y = FROM; y <= TO; y++) if (![...byIso.values()].some(m => m.has(y))) carried.push(y);

// ---------- write ----------
const dir = join(OUT, 'laws');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const indexOut: Record<string, (number | null)[]> = {};
process.env.QUIET = '1';
for (const [iso, m] of byIso) {
  // Fill the unpublished year(s) from the year before, so the series has no holes.
  for (let y = FROM; y <= TO; y++) if (!m.has(y) && m.has(y - 1)) m.set(y, { ...m.get(y - 1)!, year: y, carried: true });
  const list = Array.from({ length: TO - FROM + 1 }, (_, i) => m.get(FROM + i) ?? null);
  indexOut[iso] = list.map(y => (y ? y.index : null));
  // Answers as runs: a new entry whenever the score or its legal basis changes. The 2026 file
  // has no legal basis, so an unchanged answer there keeps the basis it had.
  const answers: Record<number, [number, number, string | null][]> = {};
  questions.forEach((_, qi) => {
    const runs: [number, number, string | null][] = [];
    for (const y of list) {
      if (!y) continue;
      const s = y.scores[qi], prev = runs.at(-1);
      const b = y.basis[qi] ?? (prev && prev[1] === s ? prev[2] : null);
      if (!prev || prev[1] !== s || prev[2] !== b) runs.push([y.year, s, b]);
    }
    answers[qi] = runs;
  });
  writeJSON(`laws/${iso}.json`, {
    index: indexOut[iso],
    areas: Object.fromEntries(AREAS.map((a, ai) => [a, list.map(y => (y ? y.areas[ai] : null))])),
    answers,
  });
}
delete process.env.QUIET;

writeJSON('laws-index.json', {
  meta: {
    source: 'World Bank, Women, Business and the Law 1.0 (historical panel 1971–2024 and 2026 update)',
    url: 'https://wbl.worldbank.org/en/data/download-data',
    licence: 'CC BY 4.0',
    note: 'Year = year the laws were in force (report year − 1). Eight areas, 35 questions, 0–100.',
  },
  from: FROM,
  to: TO,
  carried,
  areas: AREAS,
  questions: questions.map(({ area, text }) => ({ area, text })),
  countries: indexOut,
});
const g = byIso.get('GBR')!, a = byIso.get('AFG')!;
console.log(`  ${byIso.size} economies, ${FROM}–${TO}${carried.length ? ` (${carried.join(', ')} carried forward)` : ''}; GBR ${g.get(FROM)?.index} → ${g.get(TO)?.index}, AFG ${a.get(FROM)?.index} → ${a.get(TO)?.index}`);
