/**
 * What's missing: the gaps in how Wikidata remembers women. Three measures, all Wikidata (CC0):
 *
 *  gap.json – the gender gap. Everyone on Wikidata with a birthplace in a country, counted by
 *             sex and decade of birth, so the app can say "of the people recorded as born here
 *             in the 1800s, 6% are women". Plus "unplaced": women whose citizenship is known
 *             but who have no birthplace with coordinates, so they can't be drawn on the map.
 *
 *  help/<id>.json – things anyone can fix: well-known women (articles in 5+ languages) born in
 *             the country who have no article in its own language's Wikipedia. A language counts
 *             as the country's when it's an official language and its Wikipedia already covers
 *             at least 15% of those women (so tiny or inactive wikis aren't listed).
 *
 * The UK is split into nations by birthplace coordinates, like the women on the map.
 */
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OUT, writeJSON } from './lib.ts';
import { PREFIXES, WOMEN, MEN, WOMEN_IDS, tsv, lit, qid, num, point, featureFor, ukNation, featureIds } from './wikidata.ts';

const FROM = -2500, STEP = 10;
const NOW = new Date().getFullYear();
const SIZE = Math.ceil((NOW - FROM) / STEP) + 1;

const sexQuery = (where: string, group: string) => `${PREFIXES}
SELECT ${group} ?sex ?dec (COUNT(DISTINCT ?p) AS ?n) WHERE {
  ?p wdt:P31 wd:Q5; wdt:P19 ?b.
  ${where}
  OPTIONAL { ?p wdt:P21 ?sex }
  OPTIONAL { ?p wdt:P569 ?born }
  BIND(FLOOR(YEAR(?born) / 10) * 10 AS ?dec)
}
GROUP BY ${group} ?sex ?dec`;

const unplacedQuery = `${PREFIXES}
SELECT ?iso (COUNT(DISTINCT ?p) AS ?n) WHERE {
  ${WOMEN}
  ?p wdt:P21 ?sex; wdt:P31 wd:Q5; wdt:P27 ?cit.
  ?cit wdt:P298 ?iso.
  MINUS { ?p wdt:P19 ?b. ?b wdt:P17 ?x; wdt:P625 ?c. }
}
GROUP BY ?iso`;

const noPlaceQuery = `${PREFIXES}
SELECT (COUNT(DISTINCT ?p) AS ?n) WHERE {
  ${WOMEN}
  ?p wdt:P21 ?sex; wdt:P31 wd:Q5.
  MINUS { ?p wdt:P19 ?b. ?b wdt:P625 ?c. }
  MINUS { ?p wdt:P27 ?cit. ?cit wdt:P298 ?iso. }
}`;

// Language codes like "fa-af" (Dari) or "zh-cn" aren't Wikipedias of their own: use "fa", "zh".
const wikiCode = 'BIND(IF(CONTAINS(?code0, "-"), STRBEFORE(?code0, "-"), ?code0) AS ?code)';

const wellKnownQuery = `${PREFIXES}
SELECT ?iso (COUNT(DISTINCT ?p) AS ?n) WHERE {
  ${WOMEN}
  ?p wdt:P21 ?sex; wdt:P31 wd:Q5; wdt:P19 ?b; wikibase:sitelinks ?sl.
  FILTER(?sl >= 5)
  ?b wdt:P17 ?country.
  ?country wdt:P298 ?iso.
}
GROUP BY ?iso`;

const missingQuery = `${PREFIXES}
SELECT ?iso ?code ?p ?sl ?c WHERE {
  ${WOMEN}
  ?p wdt:P21 ?sex; wdt:P31 wd:Q5; wdt:P19 ?b; wikibase:sitelinks ?sl.
  FILTER(?sl >= 5)
  ?b wdt:P17 ?country.
  OPTIONAL { ?b wdt:P625 ?c }
  ?country wdt:P298 ?iso; wdt:P37 ?lang.
  ?lang wdt:P424 ?code0.
  ${wikiCode}
  BIND(IRI(CONCAT("https://", ?code, ".wikipedia.org/")) AS ?wiki)
  MINUS { ?art schema:about ?p; schema:isPartOf ?wiki. }
}`;

/** Names (English label and article title) for a list of women, and names of languages. */
const namesQuery = (ids: string[]) => `${PREFIXES}
SELECT ?p ?name ?en WHERE {
  VALUES ?p { ${ids.map(i => `wd:${i}`).join(' ')} }
  OPTIONAL { ?p rdfs:label ?name FILTER(LANG(?name) = "en") }
  OPTIONAL { ?enart schema:about ?p; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?en }
}`;
const langNamesQuery = `${PREFIXES}
SELECT ?code ?lname WHERE {
  ?country wdt:P298 ?iso; wdt:P37 ?lang.
  ?lang wdt:P424 ?code0; rdfs:label ?lname FILTER(LANG(?lname) = "en")
  ${wikiCode}
}`;

console.log('Gaps (Wikidata via QLever)');

// ---------- 1. gender gap by decade of birth ----------
type Counts = { w: number[]; m: number[]; total: { w: number; m: number; other: number; unknown: number } };
const gap = new Map<string, Counts>();
const counts = (id: string) =>
  gap.get(id) ?? gap.set(id, { w: new Array(SIZE).fill(0), m: new Array(SIZE).fill(0), total: { w: 0, m: 0, other: 0, unknown: 0 } }).get(id)!;
function add(id: string, sexV: string | undefined, decV: string | undefined, n: number) {
  const c = counts(id);
  const s = qid(sexV);
  const kind = !s ? 'unknown' : WOMEN_IDS.includes(s) ? 'w' : MEN.includes(s) ? 'm' : 'other';
  c.total[kind] += n;
  const dec = decV ? Number(lit(decV) ?? decV) : NaN;
  if ((kind === 'w' || kind === 'm') && Number.isFinite(dec) && dec >= FROM && dec <= NOW) {
    c[kind][Math.floor((dec - FROM) / STEP)] += n;
  }
}
for (const r of await tsv(sexQuery('?b wdt:P17 ?country. ?country wdt:P298 ?iso.', '?iso'), 'people by country sex decade')) {
  const iso = lit(r.iso)!;
  if (iso === 'GBR') continue; // split by nation below
  const id = iso === 'XKX' ? 'XKS' : iso;
  if (featureIds.has(id)) add(id, r.sex, r.dec, num(r.n));
}
for (const r of await tsv(sexQuery('?b wdt:P17 wd:Q145; wdt:P625 ?c.', '?c'), 'UK people by place sex decade')) {
  const c = point(r.c);
  const nation = c && ukNation(c[0], c[1]);
  if (nation) add(nation, r.sex, r.dec, num(r.n));
}

// ---------- 2. women who can't be placed on the map ----------
const unplaced: Record<string, number> = {};
for (const r of await tsv(unplacedQuery, 'women without a mapped birthplace')) {
  const iso = lit(r.iso)!;
  unplaced[iso === 'XKX' ? 'XKS' : iso] = num(r.n);
}
const nowhere = num((await tsv(noPlaceQuery, 'women with no place at all'))[0]?.n);

const countries: Record<string, any> = {};
for (const [id, c] of gap) {
  const first = c.w.findIndex((n, i) => n || c.m[i]);
  if (first < 0) { countries[id] = { total: c.total }; continue; }
  let last = SIZE - 1;
  while (last > first && !c.w[last] && !c.m[last]) last--;
  countries[id] = { start: FROM + first * STEP, w: c.w.slice(first, last + 1), m: c.m.slice(first, last + 1), total: c.total };
}
writeJSON('gap.json', {
  meta: {
    source: 'Wikidata (CC0)',
    fetched: new Date().toISOString().slice(0, 10),
    step: STEP,
    note: 'Everyone on Wikidata with a place of birth in the country, by sex and decade of birth. Women includes trans women; men includes trans men. "unplaced" counts women with that citizenship but no birthplace with coordinates, so they are not on the map. UK citizenship is not split by nation.',
    nowhere,
  },
  countries,
  unplaced,
});

// ---------- 3. missing articles in the country's own language ----------
const wellKnown: Record<string, number> = {};
for (const r of await tsv(wellKnownQuery, 'well known women per country')) wellKnown[lit(r.iso)!] = num(r.n);

type Missing = { id: string; sl: number };
const missing = new Map<string, Map<string, Map<string, Missing>>>();
for (const r of await tsv(missingQuery, 'women missing from local wikipedia')) {
  const iso = lit(r.iso)!, code = lit(r.code)!, id = qid(r.p);
  if (!id || !code) continue;
  let fid = iso === 'XKX' ? 'XKS' : iso;
  if (iso === 'GBR') {
    const c = point(r.c);
    fid = (c && featureFor('GBR', c[0], c[1])) || 'GBR';
  }
  const langs = missing.get(fid) ?? missing.set(fid, new Map()).get(fid)!;
  const people = langs.get(code) ?? langs.set(code, new Map()).get(code)!;
  people.set(id, { id, sl: num(r.sl) });
}
// Name each Wikipedia by its own code ("fa" is Persian Wikipedia, even where the official
// language is listed as Dari), falling back to Wikidata's label for codes Intl doesn't know.
const wikidataNames: Record<string, string> = {};
for (const r of await tsv(langNamesQuery, 'official language names')) wikidataNames[lit(r.code)!] ??= lit(r.lname)!;
const intlNames = new Intl.DisplayNames(['en'], { type: 'language' });
const langName = new Proxy({} as Record<string, string>, {
  get: (_, code: string) => {
    try { const n = intlNames.of(code); if (n && n !== code) return n; } catch {}
    return wikidataNames[code];
  },
});

const dir = join(OUT, 'help');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let files = 0;
const helpFiles = new Map<string, any>();
for (const [fid, langs] of missing) {
  if (!featureIds.has(fid)) continue;
  const total = wellKnown[fid] ?? wellKnown[['ENG', 'SCT', 'WLS', 'NIR'].includes(fid) ? 'GBR' : fid];
  if (!total) continue;
  const out = [...langs.entries()]
    .map(([code, people]) => ({ code, name: langName[code] ?? code, missing: people.size, coverage: 1 - people.size / total, people: [...people.values()] }))
    .filter(l => l.coverage >= 0.15 && l.missing > 0)
    .sort((a, b) => b.missing - a.missing)
    .map(({ people, ...l }) => ({
      ...l,
      coverage: Math.round(l.coverage * 100) / 100,
      women: people.sort((a, b) => b.sl - a.sl).slice(0, 30).map(p => p.id),
    }));
  if (!out.length) continue;
  helpFiles.set(fid, { wellKnown: total, languages: out });
}
// Look up names for everyone listed, in batches.
const allIds = [...new Set([...helpFiles.values()].flatMap(h => h.languages.flatMap((l: any) => l.women)))] as string[];
const names: Record<string, [string, string | null]> = {};
for (let i = 0; i < allIds.length; i += 2000) {
  for (const r of await tsv(namesQuery(allIds.slice(i, i + 2000)), `names ${i / 2000 + 1}`)) {
    const id = qid(r.p)!;
    names[id] = [lit(r.name) ?? names[id]?.[0] ?? id, lit(r.en) ?? names[id]?.[1] ?? null];
  }
}
for (const [fid, h] of helpFiles) {
  for (const l of h.languages) l.women = l.women.map((id: string) => [id, ...(names[id] ?? [id, null])]);
  writeJSON(`help/${fid}.json`, h);
  files++;
}
const share = (id: string) => { const t = countries[id]?.total; return t ? `${Math.round((100 * t.w) / (t.w + t.m))}%` : '?'; };
console.log(`  ${Object.keys(countries).length} countries; women are ${share('ENG')} of ENG, ${share('AFG')} of AFG; ${files} help files; ${nowhere} women with no place at all`);
