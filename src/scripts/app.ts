import Globe from 'globe.gl';
import { CanvasTexture } from 'three';
import { createDaylight, type Light } from './daylight';

// ---------------------------------------------------------------- types
type Feature = { properties: { id: string; iso3: string; name: string; pilot: boolean }; geometry: any };
/** A woman from women/<country>.json. `area` is the map feature she belongs to. */
type Woman = {
  id: string; area: string; name: string; desc: string | null;
  born: number | null; died: number | null; img: string | null; sl: number; lat: number; lng: number;
};
type WomenIndex = {
  meta: { cap: number; note: string };
  countries: Record<string, { total: number; shown: number }>;
  points: Record<string, number[]>; // flat [lat, lng, lat, lng, …], same order as the detail file
};
type Story = {
  id: string; title: { en: string; 'fa-AF'?: string }; sample: boolean;
  narrator: { display_name: string; anonymous: boolean };
  location: { area: 'ENG' | 'AFG'; region?: string; point: [number, number]; precision: string };
  language: string; media: { type: 'video' | 'audio' | 'text'; voice_altered?: boolean }[];
  topics: string[]; html: string;
};
type Laws = {
  meta: { source: string; url: string; licence: string };
  questions: { id: string; area: string; text: string }[];
  countries: Record<string, { score: number; year: string; areas: Record<string, number>; answers: Record<string, number> }>;
};

// ---------------------------------------------------------------- constants
const VIEWS = {
  world: { lat: 38, lng: 35, altitude: 2.3 },
  ENG: { lat: 52.7, lng: -1.4, altitude: 0.32 },
  AFG: { lat: 33.9, lng: 66.0, altitude: 0.42 },
} as const;
const PILOT_NAMES: Record<string, string> = { ENG: 'England', AFG: 'Afghanistan' };
const isPilot = (id: string) => id === 'ENG' || id === 'AFG';
// Heights above the surface, in globe radii. Selected countries rise to `raised`;
// dots, markers and outlines always sit just above their country's surface.
const ALT = { world: 0.006, raised: 0.03, dots: 0.004, markers: 0.01 };
const RAISE_MS = 700;

/** Site-relative URL: the site may live under a subpath (e.g. GitHub Pages /mapamundi/). */
const asset = (path: string) => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${path}`;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (n: number) => n.toLocaleString('en-GB');

/** red (0) → gold (50) → teal (100) */
function lawColor(score: number, alpha = 0.6) {
  const stops = [[232, 54, 95], [255, 195, 111], [94, 230, 200]];
  const t = Math.max(0, Math.min(1, score / 100)) * 2;
  const [a, b] = t <= 1 ? [stops[0], stops[1]] : [stops[1], stops[2]];
  const f = t <= 1 ? t : t - 1;
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * f));
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

// ---------------------------------------------------------------- data
const [countries, provinces, laws, womenIndex, stories] = await Promise.all([
  fetch(asset('data/countries.geojson')).then(r => r.json()),
  fetch(asset('data/provinces.geojson')).then(r => r.json()),
  fetch(asset('data/laws.json')).then(r => r.json()) as Promise<Laws>,
  fetch(asset('data/women/index.json')).then(r => r.json()) as Promise<WomenIndex>,
  fetch(asset('data/stories.json')).then(r => r.json()) as Promise<Story[]>,
]);
// Per-country details are loaded the first time a country is selected.
const womenDetails = new Map<string, Promise<Woman[]>>();
function loadWomen(fid: string): Promise<Woman[]> {
  if (!womenDetails.has(fid)) {
    womenDetails.set(fid, fetch(asset(`data/women/${fid}.json`))
      .then(r => (r.ok ? r.json() : []))
      .then((list: Woman[]) => { list.forEach(w => (w.area = fid)); loaded.set(fid, list); return list; })
      .catch(() => []));
  }
  return womenDetails.get(fid)!;
}
const loaded = new Map<string, Woman[]>(); // same data, synchronously, once arrived
const womenTotal = (fid: string) => womenIndex.countries[fid]?.total ?? 0;
const questionById = Object.fromEntries(laws.questions.map(q => [q.id, q]));

const state = {
  laws: true, women: true, stories: true, spinning: true,
  bright: false, // Day or Now: the surface is light, so overlays need more contrast
  hover: null as Feature | null,
  near: null as Woman | null,
  selected: [] as string[], // up to two country ids; two means "compare"
  lowering: [] as string[], // just deselected: keep their dots up until the country has sunk
};
const isSelected = (id: string) => state.selected.includes(id);
/** Height of a country's top surface, for the things drawn on it. */
const surface = (id: string) => (isSelected(id) || state.lowering.includes(id) ? ALT.raised : ALT.world);

const features: Feature[] = countries.features;
const featureById = new Map(features.map(f => [f.properties.id, f]));

/** Rough visual centre and size of a country (largest polygon's outer ring). */
function geo(f: Feature) {
  const polys: number[][][][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const ring = polys.map(p => p[0]).sort((a, b) => b.length - a.length)[0];
  const lngs = ring.map(p => p[0]), lats = ring.map(p => p[1]);
  const span = Math.max(Math.max(...lngs) - Math.min(...lngs), Math.max(...lats) - Math.min(...lats));
  return {
    lat: (Math.max(...lats) + Math.min(...lats)) / 2,
    lng: (Math.max(...lngs) + Math.min(...lngs)) / 2,
    altitude: Math.min(1.4, Math.max(0.3, span / 40)),
  };
}
const viewOf = (id: string) => (isPilot(id) ? VIEWS[id as 'ENG' | 'AFG'] : geo(featureById.get(id)!));
const nameOf = (id: string) => PILOT_NAMES[id] ?? featureById.get(id)?.properties.name ?? id;

// ---------------------------------------------------------------- globe
const el = $('#globe');
const panel = $('#panel');
const globe = new Globe(el, { animateIn: true })
  .backgroundImageUrl(asset('textures/night-sky.png'))
  .showAtmosphere(true)
  .atmosphereColor('#ff9ccb')
  .atmosphereAltitude(0.22)
  .pointOfView(VIEWS.world);

// Surface: night lights, daylight, or the Earth lit as it is right now (see daylight.ts).
const daylight = createDaylight({ renderer: globe.renderer(), getCoords: globe.getCoords.bind(globe), asset });
globe.globeMaterial(daylight.material);
const lightButtons = document.querySelectorAll<HTMLButtonElement>('[data-light]');
let overlaysReady = false; // set once the country and dot layers exist
function setLight(light: Light) {
  daylight.setLight(light);
  state.bright = light !== 'night';
  if (overlaysReady) {
    globe.polygonsData(globe.polygonsData()); // re-evaluate colours
    renderWomen();
  }
  lightButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.light === light)));
  try { localStorage.setItem('light', light); } catch {}
}
lightButtons.forEach(b => (b.onclick = () => setLight(b.dataset.light as Light)));
{
  let saved: string | null = null;
  try { saved = localStorage.getItem('light'); } catch {}
  setLight(saved === 'now' || saved === 'day' ? saved : 'night');
}

const controls = globe.controls() as any;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.5;
controls.enableDamping = true;
el.addEventListener('pointerdown', () => setSpin(false));

/**
 * Aim the camera so the target isn't hidden behind the panel: on phones the panel is a
 * bottom sheet (aim a little south), on wider screens it sits on the right (aim a little east).
 */
function fly(v: { lat: number; lng: number; altitude: number }, ms: number) {
  if (panel.hidden) return void globe.pointOfView(v, ms);
  const phone = window.innerWidth <= 760;
  globe.pointOfView(phone ? { ...v, lat: v.lat - 16 * v.altitude } : { ...v, lng: v.lng + 7 * v.altitude }, ms);
}

function setSpin(on: boolean) {
  state.spinning = on;
  controls.autoRotate = on;
}

new ResizeObserver(() => globe.width(el.clientWidth).height(el.clientHeight)).observe(el);

// Countries: coloured by legal equality. Selected ones rise up and turn pink.
const lawScore = (f: Feature) => laws.countries[f.properties.iso3]?.score;
globe
  .polygonsData(features)
  .polygonGeoJsonGeometry((f: any) => f.geometry)
  // Pilot areas don't lift on hover, or they'd cover their own dots.
  .polygonAltitude((f: any) => {
    const id = f.properties.id;
    if (isSelected(id)) return ALT.raised;
    return ALT.world + (f === state.hover ? 0.012 : 0);
  })
  .polygonCapColor((f: any) => {
    if (isSelected(f.properties.id)) return 'rgba(255,111,168,0.62)';
    const s = lawScore(f);
    const hot = f === state.hover;
    // On the daylight map the colours need to be much more opaque to read at all.
    if (state.laws && s !== undefined) return lawColor(s, state.bright ? (hot ? 0.85 : 0.62) : hot ? 0.6 : 0.32);
    return hot ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.02)';
  })
  .polygonSideColor((f: any) => (isSelected(f.properties.id) ? 'rgba(255,111,168,0.45)' : 'rgba(0,0,0,0)'))
  .polygonStrokeColor((f: any) =>
    isSelected(f.properties.id) ? 'rgba(255,220,235,0.95)' : state.bright ? 'rgba(20,20,30,0.35)' : 'rgba(255,255,255,0.12)')
  .polygonsTransitionDuration(RAISE_MS)
  .polygonLabel((f: any) => countryTooltip(f))
  .onPolygonHover((f: any) => hoverCountry(f))
  .onPolygonClick((f: any, e: MouseEvent) => clickCountry(f.properties.id, e));

// The dots sit on top of their country and are hit first by the 3D picking, so a hover or
// click on a dot is treated as one on the country underneath (unless it's a selected
// country's dot, see womanAt).
function countryTooltip(f: Feature) {
    if (state.near) return '';
    const s = lawScore(f);
    const id = f.properties.id;
    const sel = state.selected;
    const hint = isSelected(id)
      ? 'Selected'
      : sel.length === 1
        ? `Click to compare with ${esc(nameOf(sel[0]))}`
        : sel.length === 2
          ? `Click to compare with ${esc(nameOf(sel[1]))}`
          : 'Click to explore';
    const n = womenTotal(id);
    return `<div class="globe-tooltip"><b>${esc(f.properties.name)}</b>${s !== undefined ? `<br>Legal equality: ${s}%` : ''}${n ? `<br>${fmt(n)} women on Wikidata` : ''}<br><span style="color:#ff6fa8">${hint}</span></div>`;
}
function hoverCountry(f: Feature | null) {
  if (f === state.hover) return;
  state.hover = f;
  el.style.cursor = f ? 'pointer' : '';
  globe.polygonsData(globe.polygonsData()); // re-evaluate accessors
}
function clickCountry(id: string, e: MouseEvent) {
  const w = womanAt(e);
  if (w) openWoman(w);
  else select(id);
}

// Afghanistan's provinces as thin outlines on top of the raised country.
const provincePaths = provinces.features.flatMap((f: any) => {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  return polys.map((p: number[][][]) => ({ coords: p[0], name: f.properties.name }));
});
function renderProvinces() {
  globe
    .pathsData(provincePaths)
    .pathPoints('coords')
    .pathPointLat((p: number[]) => p[1])
    .pathPointLng((p: number[]) => p[0])
    .pathPointAlt(surface('AFG') + 0.001)
    .pathColor(() => (isSelected('AFG') ? 'rgba(255,235,245,0.6)' : 'rgba(255,235,245,0.25)'))
    .pathStroke(null as any)
    .pathTransitionDuration(0);
}

// The thread: drawn only between two countries being compared.
function renderArc() {
  if (state.selected.length !== 2) return void globe.arcsData([]);
  const [a, b] = state.selected.map(viewOf);
  globe.arcsData([{ startLat: a.lat, startLng: a.lng, endLat: b.lat, endLng: b.lng }]);
}
globe
  .arcStartAltitude(ALT.raised)
  .arcEndAltitude(ALT.raised)
  .arcColor(() => ['#ff6fa8', '#ffc36f'])
  .arcAltitudeAutoScale(0.35)
  .arcStroke(0.3)
  .arcDashLength(0.35)
  .arcDashGap(0.15)
  .arcDashAnimateTime(3000);

// Women: one particle per woman, at her place of birth, one particle set per country.
// Unselected countries show small, dim dots; a selected country's dots are bright.
const glow = (alpha: number) => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(255,225,170,${alpha})`);
  grad.addColorStop(0.45, `rgba(255,195,111,${alpha})`);
  grad.addColorStop(0.6, `rgba(255,195,111,${alpha * 0.35})`);
  grad.addColorStop(1, 'rgba(255,195,111,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
};
const brightDot = glow(1);
const dimDot = glow(0.55);
/** For the daylight map: a solid gold dot with a dark rim, so it stands out on land and sea. */
const ringed = (core: number) => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(40,20,0,0.75)';
  g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  g.fillStyle = `rgba(255,205,120,${core})`;
  g.beginPath(); g.arc(32, 32, 21, 0, Math.PI * 2); g.fill();
  g.fillStyle = `rgba(255,240,200,${core})`;
  g.beginPath(); g.arc(32, 32, 9, 0, Math.PI * 2); g.fill();
  return new CanvasTexture(c);
};
const brightDotDay = ringed(1);
const dimDotDay = ringed(0.95);
type Dot = { lat: number; lng: number; area: string };
const dotSets: (Dot[] & { area: string })[] = Object.entries(womenIndex.points).map(([area, flat]) => {
  const set = [] as unknown as Dot[] & { area: string };
  for (let i = 0; i < flat.length; i += 2) set.push({ lat: flat[i], lng: flat[i + 1], area });
  set.area = area;
  return set;
});
function renderWomen() {
  globe
    .particlesData(state.women ? dotSets : [])
    .particleLat('lat')
    .particleLng('lng')
    .particleAltitude((d: any) => surface(d.area) + ALT.dots)
    .particlesSize((set: any) => (isSelected(set.area) ? (state.bright ? 8 : 7) : state.bright ? 4 : 3))
    .particlesTexture((set: any) =>
      state.bright ? (isSelected(set.area) ? brightDotDay : dimDotDay) : isSelected(set.area) ? brightDot : dimDot)
    .particlesSizeAttenuation(false)
    .particlesColor(() => '#ffc36f')
    // A selected country's dots show the woman's own tooltip instead (see pointermove).
    .particleLabel((d: any) => (isSelected(d.area) ? '' : countryTooltip(featureById.get(d.area)!)))
    .onParticleHover((d: any) => hoverCountry(d ? featureById.get(d.area) ?? null : null))
    .onParticleClick((d: any, e: MouseEvent) => clickCountry(d.area, e));
}

/**
 * Three.js picks the raised country before the tiny dots on it, so dots are picked in
 * screen space instead: the nearest woman within 8 px of the pointer.
 * Only dots in *selected* countries are clickable, so the first click on a country
 * always selects it, however many dots cover it.
 */
function womanAt(e: { clientX: number; clientY: number }): Woman | null {
  if (!state.women || globe.pointOfView().altitude > 1.2) return null;
  const women = state.selected.flatMap(id => loaded.get(id) ?? []);
  if (!women.length) return null;
  const r = el.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  // Skip women on the far side of the globe: beyond the horizon seen from the camera.
  const pov = globe.pointOfView();
  const horizon = 1 / (1 + pov.altitude); // cosine of the horizon angle
  const rad = Math.PI / 180;
  const [cLat, cLng] = [pov.lat * rad, pov.lng * rad];
  let best: Woman | null = null, bestD = 8 * 8;
  for (const w of women) {
    const cos = Math.sin(cLat) * Math.sin(w.lat * rad) + Math.cos(cLat) * Math.cos(w.lat * rad) * Math.cos(w.lng * rad - cLng);
    if (cos < horizon) continue;
    const c = globe.getScreenCoords(w.lat, w.lng, surface(w.area) + ALT.dots);
    if (!c) continue;
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) { bestD = d; best = w; }
  }
  return best;
}

const tip = document.createElement('div');
tip.className = 'globe-tooltip woman-tip';
tip.hidden = true;
document.body.appendChild(tip);
let moveQueued = false;
el.addEventListener('pointermove', e => {
  if (moveQueued) return;
  moveQueued = true;
  requestAnimationFrame(() => {
    moveQueued = false;
    const w = womanAt(e);
    if (w !== state.near) {
      state.near = w;
      globe.polygonsData(globe.polygonsData()); // hide/show the country tooltip
    }
    tip.hidden = !w;
    el.style.cursor = w || state.hover ? 'pointer' : '';
    if (w) {
      tip.innerHTML = `<b>${esc(w.name)}</b>${w.born !== null ? ` (${lifespan(w)})` : ''}${w.desc ? `<br><span class="muted">${esc(w.desc)}</span>` : ''}`;
      tip.style.left = `${e.clientX + 14}px`;
      tip.style.top = `${e.clientY + 14}px`;
    }
  });
});
el.addEventListener('pointerleave', () => (tip.hidden = true));
globe.onGlobeClick((_: unknown, e: MouseEvent) => {
  const w = womanAt(e);
  if (w) openWoman(w);
});
(globe as any).lineHoverPrecision(0.5);
if (import.meta.env.DEV) (window as any).__globe = globe; // handy for debugging in the console

// Stories: glowing HTML markers + pulsing rings.
function renderStories() {
  const data = state.stories ? stories : [];
  globe
    .htmlElementsData(data)
    .htmlLat((s: any) => s.location.point[1])
    .htmlLng((s: any) => s.location.point[0])
    .htmlAltitude((s: any) => surface(s.location.area) + ALT.markers)
    .htmlTransitionDuration(0)
    .htmlElement((s: any) => {
      // The globe repositions the outer element every frame via its inline transform, so it
      // must have no CSS transition (that makes markers trail behind the rotation). The
      // visible dot is a child, free to animate on hover.
      const holder = document.createElement('div');
      holder.className = 'story-anchor';
      const m = document.createElement('div');
      m.className = 'story-marker';
      m.title = s.title.en;
      m.onclick = e => { e.stopPropagation(); openStory(s); };
      holder.appendChild(m);
      return holder;
    })
    .ringsData(data)
    .ringLat((s: any) => s.location.point[1])
    .ringLng((s: any) => s.location.point[0])
    .ringAltitude((s: any) => surface(s.location.area) + 0.002)
    .ringColor(() => (t: number) => `rgba(255,111,168,${1 - t})`)
    .ringMaxRadius(1.6)
    .ringPropagationSpeed(1.2)
    .ringRepeatPeriod(1600);
}

function renderLayers() {
  globe.polygonsData(globe.polygonsData()); // re-evaluate colours and heights
  renderWomen();
  renderStories();
  renderProvinces();
  renderArc();
}

renderLayers();
overlaysReady = true;

// ---------------------------------------------------------------- selection
// Click a country to select it (pink, raised). Click a second to compare the two.
// A third replaces the oldest. Chips in the top bar remove one; the panel's × clears all.
function setSelection(ids: string[]) {
  const before = state.selected;
  state.selected = ids.slice(-2);
  // Countries sink over RAISE_MS; keep their dots up until then so they aren't buried.
  const lowered = before.filter(id => !state.selected.includes(id));
  state.lowering = lowered;
  if (lowered.length) setTimeout(() => {
    if (state.lowering === lowered) { state.lowering = []; renderLayers(); }
  }, RAISE_MS);
  state.selected.forEach(loadWomen);
  renderLayers();
  renderSelectionBar();
}

function select(id: string) {
  if (!isSelected(id)) setSelection([...state.selected, id]);
  showSelection();
}

function deselect(id: string) {
  setSelection(state.selected.filter(s => s !== id));
  showSelection();
}

function showSelection() {
  const [a, b] = state.selected;
  if (!a) return backToWorld();
  if (!b) return openArea(a);
  openCompare(a, b);
}

function backToWorld() {
  if (state.selected.length) setSelection([]);
  closePanel();
  setSpin(true);
  globe.pointOfView(VIEWS.world, 1800);
}

const selectionBar = $('#selection');
function renderSelectionBar() {
  const sel = state.selected;
  selectionBar.hidden = !sel.length;
  selectionBar.innerHTML =
    sel.map(id => `<span class="sel-chip"><i></i>${esc(nameOf(id))}<button data-deselect="${id}" aria-label="Remove ${esc(nameOf(id))}">×</button></span>`).join('<span class="sel-vs">vs</span>') +
    (sel.length === 1 ? '<span class="sel-hint">Click another country to compare</span>' : '');
}
selectionBar.addEventListener('click', e => {
  const id = (e.target as HTMLElement).closest('button')?.dataset.deselect;
  if (id) deselect(id);
});

// The intro is only for the first moments: once closed or once a country is opened, it stays gone.
$('#intro-close').onclick = () => $('#intro').classList.add('gone');

document.querySelectorAll<HTMLElement>('[data-select]').forEach(b => (b.onclick = () => {
  setSelection(b.dataset.select!.split(','));
  showSelection();
}));

document.querySelectorAll<HTMLInputElement>('[data-layer]').forEach(input => {
  input.onchange = () => {
    const layer = input.dataset.layer as 'laws' | 'women' | 'stories';
    state[layer] = input.checked;
    if (layer === 'laws') { globe.polygonsData(globe.polygonsData()); $('#legend').hidden = !input.checked; }
    if (layer === 'women') renderWomen();
    if (layer === 'stories') renderStories();
  };
});

// ---------------------------------------------------------------- panel
const body = $('#panel-body');
$('#panel-close').onclick = backToWorld;
document.addEventListener('keydown', e => e.key === 'Escape' && !panel.hidden && backToWorld());

function showPanel(html: string) {
  body.innerHTML = html;
  panel.hidden = false;
  panel.scrollTop = 0;
  document.body.classList.add('panel-open');
  $('#intro').classList.add('gone');
}
function closePanel() {
  panel.hidden = true;
  document.body.classList.remove('panel-open');
}

const lifespan = (w: Woman) => {
  const y = (n: number | null) => (n === null ? '' : n < 0 ? `${-n} BCE` : `${n}`);
  return w.died !== null ? `${y(w.born)}–${y(w.died)}` : w.born !== null ? `born ${y(w.born)}` : '';
};
const commonsThumb = (file: string, w = 120) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${w}`;

const pct = (v: number) => `${Math.round(v * 100)}% credit`;
/** What a partial World Bank score means, for the questions where it is easy to misread. */
const PART_NOTES: Record<string, string> = {
  GD_WBL_PAR_LAW_MATLEAVE: 'Full credit needs at least 14 weeks of paid leave; shorter leave gets a share (12 weeks = 86%).',
  GD_WBL_PAR_LAW_PATLEAVE: 'Credit grows with the number of paid weeks reserved for fathers.',
  GD_WBL_PAR_LAW_MATBENE: 'Half credit means employers and the government share the cost.',
  GD_WBL_PEN_LAW_PENSAGEEQ: 'Partial credit while a gap in retirement ages is being phased out.',
};
const partNote = (id: string) => (PART_NOTES[id] ? `<small class="part-note">${esc(PART_NOTES[id])}</small>` : '');
const BASIS = 'The World Bank scores the laws that apply in each country’s main business city (for the United States, New York City), so state or regional laws elsewhere may differ.';

function lawsSection(iso3: string, label: string) {
  const c = laws.countries[iso3];
  if (!c) return `<h3>Laws</h3><p class="note">No World Bank data for ${esc(label)}.</p>`;
  const areas = Object.entries(c.areas).sort((a, b) => a[1] - b[1]);
  const gaps = Object.entries(c.answers)
    .filter(([, v]) => v < 1)
    .map(([id, v]) => ({ ...questionById[id], v }))
    .filter(q => q.text);
  const gapItems = gaps
    .map(q => q.v > 0
      // Partial credit: keep the statement as written and say how much credit it got.
      ? `<li class="partial"><span class="area-tag">${esc(q.area)} · partly (${pct(q.v)})</span>${esc(q.text)}${partNote(q.id)}</li>`
      : `<li><span class="area-tag">${esc(q.area)}</span>${esc(q.text.replace(/^The law /, 'The law does not ').replace(/^There is /, 'There is no ').replace(/^A woman can /, 'A woman cannot '))}</li>`)
    .join('');
  const shown = 6;
  const gapList = gaps.length
    ? `<ul class="gaps">${gapItems.split('</li>').slice(0, shown).join('</li>')}</li></ul>` +
      (gaps.length > shown ? `<details><summary>Show all ${gaps.length}</summary><ul class="gaps">${gapItems.split('</li>').slice(shown).join('</li>')}</ul></details>` : '')
    : '<p class="note">The World Bank found no legal gaps in the areas it measures.</p>';
  return `
    <h3>Laws · World Bank ${esc(c.year)}</h3>
    <div class="big-stat"><b style="color:${lawColor(c.score, 1)}">${c.score}%</b><span class="muted">legal equality score</span></div>
    <p class="note">${iso3 === 'GBR' && label !== 'United Kingdom' ? `Figures for ${esc(label)} are the World Bank’s for the whole United Kingdom. ` : ''}${BASIS}</p>
    <div class="areas">${areas.map(([a, s]) => `<div class="area"><span>${esc(a)}</span><div class="area-bar"><i style="width:${s}%;background:${lawColor(s, 1)}"></i></div><span>${Math.round(s)}</span></div>`).join('')}</div>
    <h3>What the law does not guarantee (${gaps.length})</h3>
    ${gapList}`;
}

function personRow(w: Woman) {
  const avatar = w.img
    ? `<img class="avatar" loading="lazy" alt="" src="${commonsThumb(w.img, 80)}">`
    : `<span class="avatar">${esc(w.name[0])}</span>`;
  return `<li><button data-woman="${w.id}">${avatar}<span class="who"><b>${esc(w.name)}</b><small>${esc([lifespan(w), w.desc].filter(Boolean).join(' · '))}</small></span></button></li>`;
}

function openArea(id: string) {
  setSpin(false);
  const f = featureById.get(id)!;
  const name = nameOf(id);
  const iso3 = f.properties.iso3;
  const total = womenTotal(id);
  const shown = womenIndex.countries[id]?.shown ?? 0;
  const areaStories = stories.filter(s => s.location.area === id);

  showPanel(`
    ${isPilot(id) ? '<div class="kicker">Pilot area · first stories</div>' : ''}
    <h2>${esc(name)}</h2>
    <div class="stats-row">
      <div class="stat"><b>${laws.countries[iso3]?.score ?? '–'}${laws.countries[iso3] ? '%' : ''}</b><span>legal equality</span></div>
      <div class="stat"><b>${fmt(total)}</b><span>women on Wikidata born here</span></div>
    </div>

    ${areaStories.length ? `
    <h3>Stories (${areaStories.length})</h3>
    <ul class="story-list">${areaStories.map(s => `<li><button data-story="${s.id}"><b>${esc(s.title.en)}</b>${s.sample ? '<span class="sample-badge">Sample</span>' : ''}<small>${esc(s.location.region ?? '')} · ${esc(s.media.map(m => m.type).join(', '))}</small></button></li>`).join('')}</ul>` : ''}

    ${lawsSection(iso3, name)}

    <h3>Notable women born here</h3>
    ${total ? `
    <p class="note">From Wikidata, placed by place of birth.${total > shown ? ` Showing the ${fmt(shown)} with articles in the most Wikipedia languages, of ${fmt(total)}.` : ''} Missing someone? <a href="https://www.wikidata.org/wiki/Wikidata:Introduction" target="_blank" rel="noopener">Add her to Wikidata</a> and she appears here on the next update.</p>
    <input class="search" type="search" placeholder="Search ${fmt(shown)} women…" id="women-search">
    <ul class="people" id="women-list"><li class="note">Loading…</li></ul>` : '<p class="note">No women born here have a mapped birthplace on Wikidata yet.</p>'}
  `);
  fly(viewOf(id), 1800);
  if (!total) return;

  const token = body.innerHTML; // ignore the result if the panel changed meanwhile
  loadWomen(id).then(list => {
    const ul = document.getElementById('women-list');
    if (!ul || body.innerHTML !== token) return;
    const render = (q = '') => {
      const needle = q.trim().toLowerCase();
      const hits = needle ? list.filter(w => (w.name + ' ' + (w.desc ?? '')).toLowerCase().includes(needle)) : list;
      ul.innerHTML = hits.slice(0, 40).map(personRow).join('') + (hits.length > 40 ? `<li class="note">…and ${fmt(hits.length - 40)} more. Search to narrow down.</li>` : '');
    };
    render();
    $<HTMLInputElement>('#women-search').oninput = e => render((e.target as HTMLInputElement).value);
  });
}

/** Side-by-side comparison of two selected countries. */
function openCompare(a: string, b: string) {
  setSpin(false);
  const ids = [a, b];
  const names = ids.map(nameOf);
  const iso = ids.map(id => featureById.get(id)!.properties.iso3);
  const law = iso.map(i => laws.countries[i]);
  const womenCount = ids.map(id => fmt(womenTotal(id)));
  const storyCount = ids.map(id => (isPilot(id) ? String(stories.filter(s => s.location.area === id).length) : '–'));
  const head = `<div class="cmp-row cmp-head"><span></span><b>${esc(names[0])}</b><b>${esc(names[1])}</b></div>`;
  const row = (label: string, vals: string[]) => `<div class="cmp-row"><span>${label}</span><b>${vals[0]}</b><b>${vals[1]}</b></div>`;

  const areaNames = [...new Set(law.flatMap(l => (l ? Object.keys(l.areas) : [])))];
  const areaRows = areaNames
    .map(area => {
      const v = law.map(l => l?.areas[area]);
      const bar = (x: number | undefined, i: number) =>
        `<div class="dual"><small>${esc(names[i])}</small><div class="area-bar"><i style="width:${x ?? 0}%;background:${x === undefined ? 'transparent' : lawColor(x, 1)}"></i></div><span>${x === undefined ? '–' : Math.round(x)}</span></div>`;
      return `<div class="cmp-area"><div class="cmp-area-name">${esc(area)}</div>${bar(v[0], 0)}${bar(v[1], 1)}</div>`;
    })
    .join('');

  const diffs = law[0] && law[1]
    ? laws.questions.filter(q => (law[0]!.answers[q.id] ?? null) !== (law[1]!.answers[q.id] ?? null))
    : [];
  const mark = (v: number | undefined) => (v === undefined ? '–' : v >= 1 ? '<span class="yes">Yes</span>' : v > 0 ? `<span class="part">Partly (${Math.round(v * 100)}%)</span>` : '<span class="no">No</span>');
  const diffList = diffs.length
    ? `<ul class="diffs">${diffs.map(q => `<li><span class="area-tag">${esc(q.area)}</span>${esc(q.text)}${[law[0]!.answers[q.id], law[1]!.answers[q.id]].some(v => v !== undefined && v > 0 && v < 1) ? partNote(q.id) : ''}<div class="diff-marks">${esc(names[0])}: ${mark(law[0]!.answers[q.id])} · ${esc(names[1])}: ${mark(law[1]!.answers[q.id])}</div></li>`).join('')}</ul>`
    : '<p class="note">Their laws match on every question the World Bank asks.</p>';

  showPanel(`
    <div class="kicker">Comparing</div>
    <h2>${esc(names[0])} <span class="muted">&amp;</span> ${esc(names[1])}</h2>
    <div class="cmp">
      ${head}
      ${row('Legal equality', law.map(l => (l ? `<i class="v" style="color:${lawColor(l.score, 1)}">${l.score}%</i>` : '–')))}
      ${row('Women on Wikidata', womenCount)}
      ${row('Stories', storyCount)}
    </div>
    <p class="note">Women on Wikidata = all women born there with a mapped birthplace.${iso.includes('GBR') ? ' World Bank figures for England, Scotland, Wales and Northern Ireland are for the whole United Kingdom.' : ''} ${BASIS} “Partly” shows the share of credit the World Bank gives.</p>
    <h3>Laws by area</h3>
    <div class="cmp-areas">${areaRows}</div>
    <h3>Where the law differs (${diffs.length})</h3>
    ${diffList}
  `);

  // Frame both countries: aim at the midpoint, back off by how far apart they are.
  const [p, q] = ids.map(viewOf);
  const rad = Math.PI / 180;
  const v = [p, q].map(o => [Math.cos(o.lat * rad) * Math.cos(o.lng * rad), Math.cos(o.lat * rad) * Math.sin(o.lng * rad), Math.sin(o.lat * rad)]);
  const m = [0, 1, 2].map(i => v[0][i] + v[1][i]);
  const dist = Math.acos(Math.max(-1, Math.min(1, v[0][0] * v[1][0] + v[0][1] * v[1][1] + v[0][2] * v[1][2])));
  fly({
    lat: Math.atan2(m[2], Math.hypot(m[0], m[1])) / rad,
    lng: Math.atan2(m[1], m[0]) / rad,
    // Narrow (portrait) screens see less of the globe sideways, so pull back further.
    altitude: Math.min(3.2, Math.max(0.6, dist * 1.9 * (window.innerWidth < window.innerHeight ? 1.7 : 1))),
  }, 1800);
}

/** Occupations, Persian name and Wikipedia links come live from Wikidata when a card opens. */
async function wikidataExtras(id: string) {
  const api = 'https://www.wikidata.org/w/api.php?format=json&origin=*&action=wbgetentities';
  const j = await fetch(`${api}&ids=${id}&props=labels|claims|sitelinks&languages=fa`).then(r => r.json());
  const e = j.entities?.[id] ?? {};
  const occIds: string[] = (e.claims?.P106 ?? []).map((c: any) => c.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0, 4);
  let occ: string[] = [];
  if (occIds.length) {
    const o = await fetch(`${api}&ids=${occIds.join('|')}&props=labels&languages=en`).then(r => r.json());
    occ = occIds.map(q => o.entities?.[q]?.labels?.en?.value).filter(Boolean);
  }
  return {
    nameFa: e.labels?.fa?.value as string | undefined,
    occ,
    enwiki: e.sitelinks?.enwiki?.title as string | undefined,
    fawiki: e.sitelinks?.fawiki?.title as string | undefined,
  };
}

async function openWoman(w: Woman) {
  setSpin(false);
  showPanel(`
    <div class="kicker"><button class="ghost" data-back="${w.area}">← Back</button></div>
    <h2>${esc(w.name)}</h2>
    <p class="muted" dir="rtl" lang="fa" id="name-fa" hidden></p>
    <p class="muted">${esc([lifespan(w), nameOf(w.area)].filter(Boolean).join(' · '))}</p>
    ${w.img ? `<img class="portrait" alt="${esc(w.name)}" src="${commonsThumb(w.img, 480)}">` : ''}
    <div class="tags" id="occ"></div>
    <div class="summary" id="summary">${esc(w.desc ?? '')}</div>
    <div class="links" id="links">
      <a href="https://www.wikidata.org/wiki/${w.id}" target="_blank" rel="noopener">Improve on Wikidata</a>
    </div>
    ${w.img ? `<p class="note" style="margin-top:14px">Image: <a href="https://commons.wikimedia.org/wiki/File:${encodeURIComponent(w.img)}" target="_blank" rel="noopener">Wikimedia Commons</a> (see file page for author and licence)</p>` : ''}
  `);
  fly({ lat: w.lat, lng: w.lng, altitude: Math.min(globe.pointOfView().altitude, 0.4) }, 1200);

  const token = body.innerHTML;
  const still = () => body.innerHTML === token || document.getElementById('summary')?.dataset.for === w.id;
  try {
    const x = await wikidataExtras(w.id);
    if (!still()) return;
    const summary = document.getElementById('summary')!;
    summary.dataset.for = w.id;
    if (x.nameFa && x.nameFa !== w.name) Object.assign(document.getElementById('name-fa')!, { hidden: false, textContent: x.nameFa });
    document.getElementById('occ')!.innerHTML = x.occ.map(o => `<span class="tag">${esc(o)}</span>`).join('');
    const lang = x.enwiki ? 'en' : x.fawiki ? 'fa' : null;
    const title = x.enwiki ?? x.fawiki;
    document.getElementById('links')!.insertAdjacentHTML('afterbegin', title
      ? `<a href="https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}" target="_blank" rel="noopener">Read on Wikipedia</a>`
      : '<span class="muted">No Wikipedia article in English or Persian yet</span>');
    if (!title) return;
    const r = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
    if (!r.ok || summary.dataset.for !== w.id || !summary.isConnected) return;
    const j = await r.json();
    if (j.extract) {
      if (lang === 'fa') Object.assign(summary, { dir: 'rtl', lang: 'fa' });
      summary.innerHTML = `<p>${esc(j.extract)}</p><p class="note">Summary from Wikipedia (CC BY-SA 4.0)</p>`;
    }
  } catch { /* offline: keep the Wikidata description */ }
}

function openStory(s: Story) {
  setSpin(false);
  const [lng, lat] = s.location.point;
  const m = s.media[0];
  const mediaLabel = m ? { video: 'Video interview', audio: 'Audio story', text: 'Written testimony' }[m.type] : 'Story';
  showPanel(`
    <div class="kicker"><button class="ghost" data-back="${s.location.area}">← Back</button></div>
    <h2>${esc(s.title.en)}${s.sample ? '<span class="sample-badge">Sample</span>' : ''}</h2>
    <p class="muted">${esc(s.narrator.display_name)} · ${esc(s.location.region ?? PILOT_NAMES[s.location.area])}${s.narrator.anonymous ? ' · location shown by region only' : ''}</p>
    <div class="media-placeholder ${m?.type ?? ''}"><div><b>${mediaLabel}</b>${s.sample ? 'Recording to come' : ''}${m?.voice_altered ? '<br>Voice altered to protect the narrator' : ''}</div></div>
    <div class="tags">${s.topics.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <div>${s.html}</div>
  `);
  fly({ lat, lng, altitude: 0.3 }, 1200);
}

body.addEventListener('click', e => {
  const t = (e.target as HTMLElement).closest('button') as HTMLElement | null;
  if (!t) return;
  if (t.dataset.woman) {
    const w = [...loaded.values()].flat().find(x => x.id === t.dataset.woman);
    if (w) openWoman(w);
  }
  if (t.dataset.story) openStory(stories.find(s => s.id === t.dataset.story)!);
  // Back returns to what's selected, or selects the card's own country if nothing is.
  if (t.dataset.back) state.selected.length ? showSelection() : select(t.dataset.back);
});

$('#loading').classList.add('done');
