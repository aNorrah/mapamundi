import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE = join(ROOT, 'scripts', '.cache');
export const OUT = join(ROOT, 'public', 'data');

const UA = 'mapamundi-prototype/0.1 (open-data research prototype)';

export function readJSON<T = any>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeJSON(name: string, data: unknown) {
  mkdirSync(OUT, { recursive: true });
  const path = join(OUT, name);
  writeFileSync(path, JSON.stringify(data));
  if (!process.env.QUIET) console.log(`  wrote ${name} (${(JSON.stringify(data).length / 1024).toFixed(0)} KB)`);
}

/** Download once into scripts/.cache and reuse. */
export async function cached(url: string, file: string): Promise<string> {
  mkdirSync(CACHE, { recursive: true });
  const path = join(CACHE, file);
  if (!existsSync(path)) {
    console.log(`  downloading ${url}`);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return path;
}

export async function getJSON<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers || {}) } });
    if (res.ok) return res.json() as Promise<T>;
    if (attempt >= 4 || ![429, 500, 502, 503, 504].includes(res.status)) {
      throw new Error(`${res.status} ${url.slice(0, 200)}\n${(await res.text()).slice(0, 500)}`);
    }
    await new Promise(r => setTimeout(r, 2000 * attempt));
  }
}

// ---------- geometry helpers ----------
type Pos = number[];

function perpDist(p: Pos, a: Pos, b: Pos) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function douglasPeucker(pts: Pos[], tol: number): Pos[] {
  if (pts.length < 3) return pts;
  let max = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > max) { max = d; idx = i; }
  }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  return [...douglasPeucker(pts.slice(0, idx + 1), tol).slice(0, -1), ...douglasPeucker(pts.slice(idx), tol)];
}

const round = (p: Pos) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];

function simplifyRing(ring: Pos[], tol: number): Pos[] | null {
  const out = douglasPeucker(ring, tol).map(round);
  return out.length >= 4 ? out : null; // drop rings that collapse
}

/** Simplify a Polygon/MultiPolygon and round to ~100 m. Drops tiny islands. */
export function simplifyGeometry(geom: any, tol: number): any {
  const poly = (rings: Pos[][]) => {
    const outer = simplifyRing(rings[0], tol);
    if (!outer) return null;
    return [outer, ...rings.slice(1).map(r => simplifyRing(r, tol)).filter(Boolean)];
  };
  if (geom.type === 'Polygon') {
    const p = poly(geom.coordinates);
    return p ? { type: 'Polygon', coordinates: p } : null;
  }
  const polys = geom.coordinates.map(poly).filter(Boolean);
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}
