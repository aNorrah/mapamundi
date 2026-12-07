/**
 * Country and province shapes for the globe (Natural Earth, public domain).
 *
 *  countries.geojson  – world at 1:110m, with the UK split into England / Scotland /
 *                       Wales / N. Ireland and Afghanistan at 1:50m (sharper outlines)
 *  provinces.geojson  – Afghanistan's 34 provinces (1:10m, simplified)
 */
import { cached, readJSON, writeJSON, simplifyGeometry } from './lib.ts';

const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const PILOT = new Set(['ENG', 'AFG']);

console.log('Shapes');
const world = readJSON(await cached(`${NE}/ne_110m_admin_0_countries.geojson`, 'ne_110m_admin_0_countries.geojson'));
const units = readJSON(await cached(`${NE}/ne_50m_admin_0_map_units.geojson`, 'ne_50m_admin_0_map_units.geojson'));
const admin1 = readJSON(await cached(`${NE}/ne_10m_admin_1_states_provinces.geojson`, 'ne_10m_admin_1_states_provinces.geojson'));

const features: any[] = [];

for (const f of world.features) {
  const p = f.properties;
  // France/Norway are -99 in ISO_A3; Kosovo has no ISO code, and Wikidata uses XKS for it.
  const iso3 = p.ADM0_A3 === 'KOS' ? 'XKS' : p.ISO_A3 !== '-99' ? p.ISO_A3 : p.ADM0_A3;
  if (iso3 === 'GBR' || iso3 === 'AFG' || iso3 === 'ATA') continue; // replaced below; Antarctica dropped
  features.push({
    type: 'Feature',
    // a2: the two-letter code, so the app can name countries in any language (Intl.DisplayNames).
    properties: { id: iso3, iso3, a2: iso3 === 'XKS' ? 'XK' : [p.ISO_A2, p.ISO_A2_EH].find(c => c && c !== '-99') ?? null, name: p.NAME, name_fa: p.NAME_FA ?? null, pilot: false },
    geometry: f.geometry,
  });
}

// Borders follow UN-recognised boundaries, not de facto control. Natural Earth's default
// file draws Crimea inside Russia; UN General Assembly resolution 68/262 recognises it as
// Ukraine, so its polygon moves back to Ukraine.
const inCrimea = (poly: number[][][]) => {
  const xs = poly[0].map(c => c[0]), ys = poly[0].map(c => c[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return cx > 32 && cx < 37 && cy > 44 && cy < 46.5;
};
const rus = features.find(f => f.properties.id === 'RUS')!;
const ukr = features.find(f => f.properties.id === 'UKR')!;
const crimea = rus.geometry.coordinates.filter(inCrimea);
if (crimea.length !== 1) throw new Error(`expected one Crimea polygon in Russia, found ${crimea.length}`);
rus.geometry.coordinates = rus.geometry.coordinates.filter((p: any) => !inCrimea(p));
const ukrPolys = ukr.geometry.type === 'Polygon' ? [ukr.geometry.coordinates] : ukr.geometry.coordinates;
ukr.geometry = { type: 'MultiPolygon', coordinates: [...ukrPolys, ...crimea] };
// Same rule for two breakaway areas Natural Earth draws as countries: Northern Cyprus is
// recognised only by Turkey, and Somaliland by no UN member. Kosovo stays separate: about
// half of UN members recognise it, and the World Bank reports it as its own economy.
for (const [part, parent] of [['CYN', 'CYP'], ['SOL', 'SOM']]) {
  const i = features.findIndex(f => f.properties.id === part);
  const into = features.find(f => f.properties.id === parent)!;
  if (i < 0 || !into) throw new Error(`missing ${part} or ${parent}`);
  const polys = (g: any) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
  into.geometry = { type: 'MultiPolygon', coordinates: [...polys(into.geometry), ...polys(features[i].geometry)] };
  features.splice(i, 1);
}
writeJSON('crimea.geojson', { type: 'Feature', properties: { name: 'Crimea' }, geometry: { type: 'Polygon', coordinates: crimea[0] } });

for (const f of units.features) {
  const p = f.properties;
  if (p.ADM0_A3 !== 'GBR' && p.ADM0_A3 !== 'AFG') continue;
  const id = p.GU_A3; // ENG, SCT, WLS, NIR, AFG
  features.push({
    type: 'Feature',
    properties: { id, iso3: p.ADM0_A3, a2: id === 'AFG' ? 'AF' : null, name: p.NAME, name_fa: p.NAME_FA ?? null, pilot: PILOT.has(id) },
    geometry: simplifyGeometry(f.geometry, 0.02),
  });
}

writeJSON('countries.geojson', { type: 'FeatureCollection', features });

const provinces = admin1.features
  .filter((f: any) => f.properties.adm0_a3 === 'AFG')
  .map((f: any) => ({
    type: 'Feature',
    properties: { id: f.properties.iso_3166_2, name: f.properties.name_en || f.properties.name, name_fa: f.properties.name_fa },
    geometry: simplifyGeometry(f.geometry, 0.01),
  }))
  .filter((f: any) => f.geometry);

writeJSON('provinces.geojson', { type: 'FeatureCollection', features: provinces });
console.log(`  ${features.length} countries/units, ${provinces.length} provinces`);
