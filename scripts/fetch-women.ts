/**
 * Notable women for every country, from Wikidata (CC0), placed by place of birth.
 *
 * Wikidata has ~900k women with a mapped birthplace, far too many to draw. So for each
 * country on the map we keep the best-documented women (most Wikipedia language editions),
 * up to ERA_CAP per era. A single cap would be almost all modern women (most notable women
 * on Wikidata were born after 1950), leaving the timeline's past empty for the wrong reason.
 * The full total is recorded separately so the panel can say "X on Wikidata".
 *
 * timeline.json counts every woman with articles in 3+ languages alive in each decade:
 * the real shape of who Wikidata remembers, drawn behind the timeline slider.
 *
 * Uses the QLever Wikidata endpoint (same data as query.wikidata.org, much faster for
 * bulk queries). QLever rations query time per client, so queries retry with backoff.
 *
 *  women/index.json  – { meta, countries: { id: { total, shown } }, points: { id: [lat, lng, born, died, …] } }
 *  women/<id>.json   – details for that country, in the same order as its points
 *
 * Country = the birthplace's country (P17 → ISO 3166 alpha-3). The UK is split into England,
 * Scotland, Wales and Northern Ireland by point-in-polygon, to match the map.
 */
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeJSON, OUT } from './lib.ts';
import { ENDPOINT, PREFIXES, WOMEN, tsv, lit, qid, num, point, file, ukNation, featureFor, wdate, lifeYears, type WDate } from './wikidata.ts';

const CAP = 1000; // countries with fewer well-documented women than this get everyone
/** Women kept per country per era (by birth year), so the past isn't crowded out. */
const ERAS: [string, number, number][] = [['before 1800', -Infinity, 1800], ['1800s', 1800, 1900], ['1900–1949', 1900, 1950], ['1950 on', 1950, Infinity]];
const ERA_CAP = 500;
const UNKNOWN_CAP = 100; // no birth year: kept, but only shown when the whole timeline is selected
/** When a death year is missing: assume alive if born since 1926, else a lifespan of 80 years. */
export const deathOrEstimate = (born: number, died: number | null) => died ?? (born >= 1926 ? new Date().getFullYear() : born + 80);

/** Women born in a place with a country and coordinates. `extra` narrows it down. */
const detailQuery = (extra: string) => `${PREFIXES}
SELECT ?p ?c ?sl ?iso ?name ?mul ?desc ?born ?bornPrec ?died ?diedPrec ?img WHERE {
  ${WOMEN}
  ?p wdt:P21 ?sex; wdt:P19 ?b; wikibase:sitelinks ?sl.
  ?p wdt:P31 wd:Q5.
  ?b wdt:P17 ?country; wdt:P625 ?c.
  ?country wdt:P298 ?iso.
  ${extra}
  OPTIONAL { ?p rdfs:label ?name FILTER(LANG(?name)="en") }
  OPTIONAL { ?p rdfs:label ?mul FILTER(LANG(?mul)="mul") }
  OPTIONAL { ?p schema:description ?desc FILTER(LANG(?desc)="en") }
  OPTIONAL { ?p wdt:P569 ?born OPTIONAL { ?p p:P569/psv:P569 ?bv. ?bv wikibase:timeValue ?born; wikibase:timePrecision ?bornPrec } }
  OPTIONAL { ?p wdt:P570 ?died OPTIONAL { ?p p:P570/psv:P570 ?dv. ?dv wikibase:timeValue ?died; wikibase:timePrecision ?diedPrec } }
  OPTIONAL { ?p wdt:P18 ?img }
}`;

const countQuery = `${PREFIXES}
SELECT ?iso (COUNT(DISTINCT ?p) AS ?n) (COUNT(DISTINCT ?p3) AS ?n3) WHERE {
  ${WOMEN}
  ?p wdt:P21 ?sex; wdt:P19 ?b; wikibase:sitelinks ?sl.
  ?p wdt:P31 wd:Q5.
  ?b wdt:P17 ?country; wdt:P625 ?c.
  ?country wdt:P298 ?iso.
  BIND(IF(?sl >= 3, ?p, ?unbound) AS ?p3)
}
GROUP BY ?iso`;

const ukQuery = `${PREFIXES}
SELECT ?p ?c WHERE {
  ${WOMEN}
  ?p wdt:P21 ?sex; wdt:P19 ?b.
  ?p wdt:P31 wd:Q5.
  ?b wdt:P17 wd:Q145; wdt:P625 ?c.
}`;

// ---------- 1. totals ----------
console.log('Women (Wikidata via QLever)');
const counts = await tsv(countQuery, 'counts per country');
const totals: Record<string, number> = {};
const enough = new Set<string>(); // countries with ≥ CAP women at sitelinks ≥ 3
for (const r of counts) {
  const iso = lit(r.iso)!;
  totals[iso] = num(r.n);
  if (num(r.n3) >= CAP) enough.add(iso);
}
// The UK total is split by nation.
const ukTotals: Record<string, number> = {};
const seenUk = new Set<string>();
for (const r of await tsv(ukQuery, 'UK women for nation totals')) {
  const id = qid(r.p), c = point(r.c);
  if (!id || !c || seenUk.has(id)) continue;
  seenUk.add(id);
  const n = ukNation(c[0], c[1]);
  if (n) ukTotals[n] = (ukTotals[n] ?? 0) + 1;
}
delete totals.GBR;
Object.assign(totals, ukTotals);

// ---------- 2. details: well-documented everywhere, plus everyone in smaller countries ----------
const small = [...new Set(counts.map(r => lit(r.iso)!))].filter(iso => !enough.has(iso) && iso !== 'GBR');
const wellKnown = await tsv(detailQuery('FILTER(?sl >= 3)'), 'women with ≥3 Wikipedia languages');
const rows = [
  ...wellKnown,
  ...(await tsv(detailQuery(`FILTER(?sl < 3) FILTER(?iso IN (${small.map(i => `"${i}"`).join(',')}))`), 'remaining women in smaller countries')),
];

/**
 * A woman has one row per combination of birthplace, date and label, so gather her dates from
 * all her rows before choosing them (see lifeYears); the first birthplace that maps still wins.
 */
type Dates = { borns: WDate[]; dieds: WDate[] };
const datesOf = (rs: Record<string, string>[]) => {
  const out = new Map<string, Dates>();
  for (const r of rs) {
    const id = qid(r.p);
    if (!id) continue;
    const d = out.get(id) ?? out.set(id, { borns: [], dieds: [] }).get(id)!;
    const b = wdate(r.born, r.bornPrec), x = wdate(r.died, r.diedPrec);
    if (b) d.borns.push(b);
    if (x) d.dieds.push(x);
  }
  return out;
};
const dates = datesOf(rows);

const byFeature = new Map<string, any[]>();
const seen = new Set<string>();
let fixedDates = 0;
for (const r of rows) {
  const id = qid(r.p), c = point(r.c), iso = lit(r.iso);
  if (!id || !c || !iso || seen.has(id)) continue; // first birthplace coordinate wins
  const fid = featureFor(iso, c[0], c[1]);
  if (!fid) continue;
  seen.add(id);
  const desc = lit(r.desc), { borns, dieds } = dates.get(id)!;
  const life = lifeYears(borns, dieds, desc);
  if ((borns.length && life.born === null) || (dieds.length && life.died === null)) fixedDates++;
  const list = byFeature.get(fid) ?? byFeature.set(fid, []).get(fid)!;
  list.push({
    id,
    name: lit(r.name) ?? lit(r.mul) ?? id,
    desc,
    born: life.born,
    died: life.died,
    ...(life.circa && { circa: life.circa }),
    img: file(r.img),
    sl: num(r.sl),
    lat: Math.round(c[1] * 1000) / 1000,
    lng: Math.round(c[0] * 1000) / 1000,
  });
}
console.log(`  ${fixedDates} women had an impossible birth or death year dropped`);

// ---------- 3. write ----------
const dir = join(OUT, 'women');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const index: any = {
  meta: {
    source: 'Wikidata (CC0), placed by place of birth',
    endpoint: ENDPOINT,
    fetched: new Date().toISOString().slice(0, 10),
    eraCap: ERA_CAP,
    eras: ERAS.map(e => e[0]),
    note: `Per country and era of birth (${ERAS.map(e => e[0]).join(', ')}): up to ${ERA_CAP} women with articles in the most Wikipedia languages. "total" counts all women on Wikidata born there.`,
  },
  countries: {},
  points: {},
};
let shown = 0;
for (const [fid, list] of byFeature) {
  list.sort((a, b) => b.sl - a.sl);
  const keep = [
    ...ERAS.flatMap(([, from, to]) => list.filter(w => w.born !== null && w.born >= from && w.born < to).slice(0, ERA_CAP)),
    ...list.filter(w => w.born === null).slice(0, UNKNOWN_CAP),
  ].sort((a, b) => b.sl - a.sl);
  shown += keep.length;
  index.countries[fid] = { total: Math.max(totals[fid] ?? 0, keep.length), shown: keep.length };
  index.points[fid] = keep.flatMap(w => [w.lat, w.lng, w.born, w.died]);
  writeJSON(`women/${fid}.json`, keep);
}
writeJSON('women/index.json', index);

// ---------- 4. timeline: how many well-documented women were alive in each decade ----------
const FROM = -2500, STEP = 10, NOW = new Date().getFullYear();
const alive = new Array(Math.ceil((NOW - FROM) / STEP) + 1).fill(0);
const counted = new Set<string>();
const wellKnownDates = datesOf(wellKnown);
let noYear = 0;
for (const r of wellKnown) {
  const id = qid(r.p);
  if (!id || counted.has(id)) continue;
  counted.add(id);
  const { borns, dieds } = wellKnownDates.get(id)!;
  const { born, died } = lifeYears(borns, dieds, lit(r.desc));
  if (born === null || born < FROM) { noYear++; continue; }
  const end = Math.min(NOW, deathOrEstimate(born, died));
  for (let i = Math.floor((born - FROM) / STEP); i <= Math.floor((end - FROM) / STEP); i++) alive[i]++;
}
writeJSON('timeline.json', {
  meta: { source: 'Wikidata (CC0)', note: 'Women with articles in 3+ Wikipedia languages and a mapped birthplace, counted in every decade they were alive. Missing death years: alive if born since 1926, else 80 years.', women: counted.size, withoutBirthYear: noYear },
  from: FROM, step: STEP, alive,
});
console.log(`  ${byFeature.size} countries, ${shown} women shown; ENG ${index.countries.ENG?.shown}/${index.countries.ENG?.total}, AFG ${index.countries.AFG?.shown}/${index.countries.AFG?.total}`);
