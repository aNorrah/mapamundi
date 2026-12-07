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
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CACHE, cached, readJSON, writeJSON, OUT } from './lib.ts';

const ENDPOINT = 'https://qlever.dev/api/wikidata';
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const CAP = 1000; // countries with fewer well-documented women than this get everyone
/** Women kept per country per era (by birth year), so the past isn't crowded out. */
const ERAS: [string, number, number][] = [['before 1800', -Infinity, 1800], ['1800s', 1800, 1900], ['1900–1949', 1900, 1950], ['1950 on', 1950, Infinity]];
const ERA_CAP = 500;
const UNKNOWN_CAP = 100; // no birth year: kept, but only shown when the whole timeline is selected
/** When a death year is missing: assume alive if born since 1926, else a lifespan of 80 years. */
export const deathOrEstimate = (born: number, died: number | null) => died ?? (born >= 1926 ? new Date().getFullYear() : born + 80);
const UA = 'mapamundi-prototype/0.1 (open-data research prototype)';

const PREFIXES = `
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>`;

/** Women born in a place with a country and coordinates. `extra` narrows it down. */
const detailQuery = (extra: string) => `${PREFIXES}
SELECT ?p ?c ?sl ?iso ?name ?desc ?born ?died ?img WHERE {
  ?p wdt:P21 wd:Q6581072; wdt:P19 ?b; wikibase:sitelinks ?sl.
  ?p wdt:P31 wd:Q5.
  ?b wdt:P17 ?country; wdt:P625 ?c.
  ?country wdt:P298 ?iso.
  ${extra}
  OPTIONAL { ?p rdfs:label ?name FILTER(LANG(?name)="en") }
  OPTIONAL { ?p schema:description ?desc FILTER(LANG(?desc)="en") }
  OPTIONAL { ?p wdt:P569 ?born }
  OPTIONAL { ?p wdt:P570 ?died }
  OPTIONAL { ?p wdt:P18 ?img }
}`;

const countQuery = `${PREFIXES}
SELECT ?iso (COUNT(DISTINCT ?p) AS ?n) (COUNT(DISTINCT ?p3) AS ?n3) WHERE {
  ?p wdt:P21 wd:Q6581072; wdt:P19 ?b; wikibase:sitelinks ?sl.
  ?p wdt:P31 wd:Q5.
  ?b wdt:P17 ?country; wdt:P625 ?c.
  ?country wdt:P298 ?iso.
  BIND(IF(?sl >= 3, ?p, ?unbound) AS ?p3)
}
GROUP BY ?iso`;

const ukQuery = `${PREFIXES}
SELECT ?p ?c WHERE {
  ?p wdt:P21 wd:Q6581072; wdt:P19 ?b.
  ?p wdt:P31 wd:Q5.
  ?b wdt:P17 wd:Q145; wdt:P625 ?c.
}`;

/**
 * Run a query and parse QLever's TSV (much smaller than JSON for 100k+ rows).
 * Raw results are cached for a day in scripts/.cache (set REFRESH=1 to force a new fetch).
 */
async function tsv(query: string, label: string): Promise<Record<string, string>[]> {
  const parse = (text: string) => {
    const lines = text.split('\n').filter(Boolean);
    const head = lines[0].split('\t').map(h => h.replace(/^\?/, ''));
    return lines.slice(1).map(l => Object.fromEntries(l.split('\t').map((v, i) => [head[i], v])));
  };
  const cacheFile = join(CACHE, `women-${label.replace(/\W+/g, '-')}.tsv`);
  if (!process.env.REFRESH && existsSync(cacheFile) && Date.now() - statSync(cacheFile).mtimeMs < 86_400_000) {
    const rows = parse(readFileSync(cacheFile, 'utf8'));
    console.log(`  ${label}: ${rows.length} rows (cached)`);
    return rows;
  }
  for (let attempt = 1; ; attempt++) {
    const t0 = Date.now();
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'text/tab-separated-values', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query }),
    });
    if (res.ok) {
      const text = await res.text();
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(cacheFile, text);
      const rows = parse(text);
      console.log(`  ${label}: ${rows.length} rows in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return rows;
    }
    const body = await res.text();
    if (attempt >= 20 || ![429, 500, 502, 503, 504].includes(res.status)) {
      throw new Error(`${label}: ${res.status}\n${body.slice(0, 400)}`);
    }
    // QLever says how long to wait ("Please retry in 180s").
    const asked = Number(body.match(/retry in (\d+)s/)?.[1]);
    const wait = asked ? asked + 5 : res.status === 429 ? 30 : 5 * attempt;
    console.log(`  ${label}: ${res.status}, retrying in ${wait}s`);
    await new Promise(r => setTimeout(r, wait * 1000));
  }
}

// ---------- TSV value helpers ----------
const lit = (v?: string) => {
  if (!v) return null;
  const m = v.match(/^"((?:[^"\\]|\\.)*)"/);
  return m ? m[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? ' ' : c === 't' ? ' ' : c)) : null;
};
const qid = (v?: string) => v?.match(/entity\/(Q\d+)>/)?.[1] ?? null;
const num = (v?: string) => Number(lit(v) ?? v?.match(/^"?(-?\d+)/)?.[1] ?? NaN);
const point = (v?: string) => {
  const m = v?.match(/POINT\(([-\d.eE]+) ([-\d.eE]+)\)/i);
  return m ? [+m[1], +m[2]] : null;
};
const year = (v?: string) => {
  const m = (lit(v) ?? v)?.match(/^(-?)0*(\d+)-/); // dates come unquoted: 1775-12-16T00:00:00Z
  return m ? Number(m[1] + m[2]) : null;
};
const file = (v?: string) => {
  const m = v?.match(/Special:FilePath\/([^>]+)>/);
  return m ? decodeURIComponent(m[1]) : null;
};

// ---------- point in polygon, for splitting the UK ----------
type Ring = number[][];
const inRing = (x: number, y: number, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inGeom = (x: number, y: number, g: any) => {
  const polys: Ring[][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some(h => inRing(x, y, h)));
};
const units = readJSON(await cached(`${NE}/ne_50m_admin_0_map_units.geojson`, 'ne_50m_admin_0_map_units.geojson'));
const UK = ['ENG', 'SCT', 'WLS', 'NIR'].map(id => ({ id, g: units.features.find((f: any) => f.properties.GU_A3 === id).geometry }));
/** Which UK nation a point is in, allowing ~5 km slack for coastal towns; null if none. */
function ukNation(x: number, y: number): string | null {
  for (const d of [0, 0.05]) {
    for (const [dx, dy] of d ? [[d, 0], [-d, 0], [0, d], [0, -d]] : [[0, 0]]) {
      const hit = UK.find(u => inGeom(x + dx, y + dy, u.g));
      if (hit) return hit.id;
    }
  }
  return null;
}

// ---------- map features ----------
const countries = readJSON(join(OUT, 'countries.geojson'));
const featureIds = new Set<string>(countries.features.map((f: any) => f.properties.id));
// Bounding box per country (+1°): birthplaces outside it are on islands or territories the
// simplified map doesn't draw (Madeira, Caribbean Netherlands…), so their dots would float at sea.
const bboxes = new Map<string, number[]>();
for (const f of countries.features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const b = [180, 90, -180, -90];
  for (const p of polys) for (const [x, y] of p[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  bboxes.set(f.properties.id, [b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1]);
}
// Crimea is Ukraine on this map (see build-shapes.ts). Wikidata often gives Crimean places
// Russia as their country too, so anyone born inside it is placed in Ukraine (~10 km slack).
const CRIMEA = readJSON(join(OUT, 'crimea.geojson')).geometry;
const inCrimea = (x: number, y: number) =>
  [[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].some(([dx, dy]) => inGeom(x + dx, y + dy, CRIMEA));

/** Map feature for a birthplace: ISO code, except the UK which is split by nation. */
function featureFor(iso: string, lng: number, lat: number) {
  if ((iso === 'RUS' || iso === 'UKR') && inCrimea(lng, lat)) return 'UKR';
  const fid = iso === 'GBR' ? ukNation(lng, lat) : featureIds.has(iso) ? iso : null;
  const b = fid && bboxes.get(fid);
  return b && lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3] ? fid : null;
}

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

const byFeature = new Map<string, any[]>();
const seen = new Set<string>();
for (const r of rows) {
  const id = qid(r.p), c = point(r.c), iso = lit(r.iso);
  if (!id || !c || !iso || seen.has(id)) continue; // first birthplace coordinate wins
  const fid = featureFor(iso, c[0], c[1]);
  if (!fid) continue;
  seen.add(id);
  const list = byFeature.get(fid) ?? byFeature.set(fid, []).get(fid)!;
  list.push({
    id,
    name: lit(r.name) ?? id,
    desc: lit(r.desc),
    born: year(r.born),
    died: year(r.died),
    img: file(r.img),
    sl: num(r.sl),
    lat: Math.round(c[1] * 1000) / 1000,
    lng: Math.round(c[0] * 1000) / 1000,
  });
}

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
let noYear = 0;
for (const r of wellKnown) {
  const id = qid(r.p);
  if (!id || counted.has(id)) continue;
  counted.add(id);
  const born = year(r.born);
  if (born === null || born < FROM) { noYear++; continue; }
  const end = Math.min(NOW, deathOrEstimate(born, year(r.died)));
  for (let i = Math.floor((born - FROM) / STEP); i <= Math.floor((end - FROM) / STEP); i++) alive[i]++;
}
writeJSON('timeline.json', {
  meta: { source: 'Wikidata (CC0)', note: 'Women with articles in 3+ Wikipedia languages and a mapped birthplace, counted in every decade they were alive. Missing death years: alive if born since 1926, else 80 years.', women: counted.size, withoutBirthYear: noYear },
  from: FROM, step: STEP, alive,
});
console.log(`  ${byFeature.size} countries, ${shown} women shown; ENG ${index.countries.ENG?.shown}/${index.countries.ENG?.total}, AFG ${index.countries.AFG?.shown}/${index.countries.AFG?.total}`);
