/**
 * Shared Wikidata plumbing for the data scripts: the QLever endpoint, cached TSV queries,
 * value parsers, and placing a birthplace on the map's countries (UK nations, Crimea).
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { CACHE, cached, readJSON, OUT } from './lib.ts';

export const ENDPOINT = 'https://qlever.dev/api/wikidata';
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const UA = 'mappa-non-fallax/0.1 (open-data research prototype)';

export const PREFIXES = `
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX p: <http://www.wikidata.org/prop/>
PREFIX psv: <http://www.wikidata.org/prop/statement/value/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>`;

/** Women: female, and trans women (Wikidata models them as a separate value of P21). */
export const WOMEN = 'VALUES ?sex { wd:Q6581072 wd:Q1052281 }';
export const MEN = ['Q6581097', 'Q2449503']; // male, trans man
export const WOMEN_IDS = ['Q6581072', 'Q1052281'];

/**
 * Run a query and parse QLever's TSV (much smaller than JSON for 100k+ rows).
 * Raw results are cached for a day in scripts/.cache (set REFRESH=1 to force a new fetch).
 */
export async function tsv(query: string, label: string): Promise<Record<string, string>[]> {
  const parse = (text: string) => {
    const lines = text.split('\n').filter(Boolean);
    const head = lines[0].split('\t').map(h => h.replace(/^\?/, ''));
    return lines.slice(1).map(l => Object.fromEntries(l.split('\t').map((v, i) => [head[i], v])));
  };
  // The query's hash is part of the name, so changing a query never reads an old answer.
  const hash = createHash('sha1').update(query).digest('hex').slice(0, 8);
  const cacheFile = join(CACHE, `wd-${label.replace(/\W+/g, '-')}-${hash}.tsv`);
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
    const text = await res.text();
    // An error mid-stream (a timeout while sending rows) arrives as a 200 with a note appended.
    const broken = res.ok && text.includes('An error has occurred while exporting');
    if (res.ok && !broken) {
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(cacheFile, text);
      const rows = parse(text);
      console.log(`  ${label}: ${rows.length} rows in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return rows;
    }
    const body = text;
    if (attempt >= (broken ? 3 : 20) || !(broken || [429, 500, 502, 503, 504].includes(res.status))) {
      throw new Error(`${label}: ${res.status}\n${body.slice(0, 400)}`);
    }
    // QLever says how long to wait ("Please retry in 180s").
    const asked = Number(body.match(/retry in (\d+)s/)?.[1]);
    const wait = asked ? asked + 5 : res.status === 429 ? 30 : 5 * attempt;
    console.log(`  ${label}: ${broken ? 'cut off' : res.status}, retrying in ${wait}s`);
    await new Promise(r => setTimeout(r, wait * 1000));
  }
}

// ---------- TSV value helpers ----------
export const lit = (v?: string) => {
  if (!v) return null;
  const m = v.match(/^"((?:[^"\\]|\\.)*)"/);
  return m ? m[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? ' ' : c === 't' ? ' ' : c)) : null;
};
export const qid = (v?: string) => v?.match(/entity\/(Q\d+)>/)?.[1] ?? null;
export const num = (v?: string) => Number(lit(v) ?? v?.match(/^"?(-?\d+)/)?.[1] ?? NaN);
export const point = (v?: string) => {
  const m = v?.match(/POINT\(([-\d.eE]+) ([-\d.eE]+)\)/i);
  return m ? [+m[1], +m[2]] : null;
};
export const year = (v?: string) => {
  const m = (lit(v) ?? v)?.match(/^(-?)0*(\d+)-/); // dates come unquoted: 1775-12-16T00:00:00Z
  return m ? Number(m[1] + m[2]) : null;
};

// ---------- life dates ----------
/** A Wikidata date: its year and precision (7 century, 8 decade, 9 year, 10 month, 11 day). */
export type WDate = { year: number; prec: number };
export const wdate = (t?: string, p?: string): WDate | null => {
  const y = year(t);
  if (y === null) return null;
  const prec = num(p);
  return { year: y, prec: Number.isFinite(prec) ? prec : 9 };
};
/**
 * Occupations that put a woman in the modern era. A birth year in the first centuries AD next to
 * one of these is a typo on Wikidata ("American actress", born 16), not an ancient actress.
 */
const MODERN = /\b(actress|actor|singer|film|television|tv|youtuber|rapper|pop|model|journalist|photographer|footballer|soccer|tennis|basketball|volleyball|handball|swimmer|cyclist|sprinter|athlete|racing driver|astronaut|blogger|influencer|businesswoman|engineer|cricketer|golfer|skier|skater|boxer|wrestler)\b/i;
const OLDEST = 122; // the longest documented human life
/**
 * Birth and death years to show, from every best-ranked value Wikidata gives (most precise wins).
 * Wikidata writes "19th century" as 1801 or 1900 and "20th century" as 1999 or 2000, so taking
 * those as exact years invents 198-year lives and deaths before births. Dates vaguer than a year
 * become the middle of their century or decade, marked as circa. Then the obvious errors go:
 * a death before birth or a life over 122 years drops the vaguer date (both if equally precise),
 * a birth after this year is dropped, and so is a birth before 500 AD for a modern occupation.
 */
export function lifeYears(borns: WDate[], dieds: WDate[], desc: string | null, now = new Date().getFullYear()) {
  const best = (ds: WDate[]) => ds.reduce<WDate | null>((a, d) => (!a || d.prec > a.prec ? d : a), null);
  const fix = (d: WDate | null) => {
    if (!d) return null;
    if (d.prec >= 9) return { year: d.year, prec: d.prec, circa: false };
    if (d.prec === 8) return { year: Math.trunc(d.year / 10) * 10 + 5, prec: 8, circa: true };
    // century (or vaguer): 1801, 1850 and 1900 are all the 19th century; -350 and -400 the 4th BCE
    const c = d.year > 0 ? Math.floor((d.year - 1) / 100) : -Math.ceil(-d.year / 100);
    return { year: c * 100 + 50, prec: 7, circa: true };
  };
  let b = fix(best(borns)), d = fix(best(dieds));
  if (b && b.year > now) b = null;
  if (d && d.year > now) d = null;
  if (b && b.year > 0 && b.year < 500 && desc && MODERN.test(desc)) b = null;
  if (b && d && (d.year < b.year || d.year - b.year > OLDEST)) {
    if (b.prec > d.prec) d = null;
    else if (d.prec > b.prec) b = null;
    else b = d = null;
  }
  return { born: b?.year ?? null, died: d?.year ?? null, circa: b?.circa ? (d?.circa ? 'both' : 'born') : d?.circa ? 'died' : null };
}

export const file = (v?: string) => {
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
export function ukNation(x: number, y: number): string | null {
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
export const featureIds = new Set<string>(countries.features.map((f: any) => f.properties.id));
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
export const inCrimea = (x: number, y: number) =>
  [[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].some(([dx, dy]) => inGeom(x + dx, y + dy, CRIMEA));

/** Map feature for a birthplace: ISO code, except the UK which is split by nation. */
export function featureFor(iso: string, lng: number, lat: number) {
  if ((iso === 'RUS' || iso === 'UKR') && inCrimea(lng, lat)) return 'UKR';
  const fid = iso === 'GBR' ? ukNation(lng, lat) : featureIds.has(iso) ? iso : null;
  const b = fid && bboxes.get(fid);
  return b && lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3] ? fid : null;
}

