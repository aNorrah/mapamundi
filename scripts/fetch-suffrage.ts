/**
 * When women won the vote: the Lexical Index of Electoral Democracy (Skaaning, Gerring and
 * Bartusevičius), as published by Our World in Data (CC BY 4.0).
 *
 * The measure is strict: whether ALL women may vote in national elections. A country that let
 * some women vote first (by age, property, race) counts only from the year that ended. It
 * doesn't consider whether elections were actually held, or informal barriers.
 *
 *  suffrage.json – { meta, countries: { id: [[from, to|null], …] } }: the years in which women
 *                  had the vote. More than one span means the right was taken away and returned.
 *
 * The UK's nations share the UK's figures. Former USSR, Yugoslav and Czechoslovak states carry
 * the federation's values before independence (OWID's imputation).
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { OUT, cached, readJSON, writeJSON } from './lib.ts';

const URL = 'https://ourworldindata.org/grapher/universal-suffrage-women-lexical.csv?useColumnShortNames=true';
const file = await cached(URL, 'suffrage-lexical.csv');
const lines = readFileSync(file, 'utf8').trim().split('\n');

const ids = new Set<string>(readJSON(join(OUT, 'countries.geojson')).features.map((f: any) => f.properties.id));
const byCode = new Map<string, Map<number, boolean>>();
let firstYear = Infinity, last = 0;
for (const l of lines.slice(1)) {
  const cols = l.split(','); // entity names with commas are quoted, but sit before the columns we use
  const code = cols[cols.length - 3], year = Number(cols[cols.length - 2]), val = cols[cols.length - 1];
  if (!code || !Number.isFinite(year)) continue;
  firstYear = Math.min(firstYear, year);
  last = Math.max(last, year);
  const m = byCode.get(code) ?? byCode.set(code, new Map()).get(code)!;
  m.set(year, val === 'Yes');
}

const alias: Record<string, string> = { OWID_KOS: 'XKS' };
const countries: Record<string, [number, number | null][]> = {};
for (const [code, years] of byCode) {
  const spans: [number, number | null][] = [];
  const sorted = [...years.entries()].sort((a, b) => a[0] - b[0]);
  for (const [y, yes] of sorted) {
    const open = spans.at(-1);
    if (yes && (!open || open[1] !== null)) spans.push([y, null]);
    if (!yes && open && open[1] === null) open[1] = y - 1;
  }
  const id = alias[code] ?? code;
  if (code === 'GBR') for (const n of ['ENG', 'SCT', 'WLS', 'NIR']) countries[n] = spans;
  if (ids.has(id)) countries[id] = spans;
}
// "never" is recorded as an empty list, so the app can say so rather than "no data".
writeJSON('suffrage.json', {
  meta: {
    source: 'Lexical Index of Electoral Democracy (Skaaning et al.), via Our World in Data',
    url: 'https://ourworldindata.org/grapher/universal-suffrage-women-lexical',
    license: 'CC BY 4.0',
    firstYear,
    lastYear: last,
    note: 'Years in which all women had the legal right to vote in national elections. Does not consider whether elections were held, or informal barriers.',
  },
  countries,
});
const first = (id: string) => countries[id]?.[0]?.[0] ?? 'never';
console.log(`Suffrage: ${Object.keys(countries).length} countries; NZL ${first('NZL')}, ENG ${first('ENG')}, CHE ${first('CHE')}, USA ${first('USA')}, SAU ${first('SAU')}, AFG ${JSON.stringify(countries.AFG)}`);
