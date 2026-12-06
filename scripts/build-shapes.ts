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
  const iso3 = p.ISO_A3 !== '-99' ? p.ISO_A3 : p.ADM0_A3; // France/Norway are -99 in ISO_A3
  if (iso3 === 'GBR' || iso3 === 'AFG' || iso3 === 'ATA') continue; // replaced below; Antarctica dropped
  features.push({
    type: 'Feature',
    properties: { id: iso3, iso3, name: p.NAME, name_fa: p.NAME_FA ?? null, pilot: false },
    geometry: f.geometry,
  });
}

for (const f of units.features) {
  const p = f.properties;
  if (p.ADM0_A3 !== 'GBR' && p.ADM0_A3 !== 'AFG') continue;
  const id = p.GU_A3; // ENG, SCT, WLS, NIR, AFG
  features.push({
    type: 'Feature',
    properties: { id, iso3: p.ADM0_A3, name: p.NAME, name_fa: p.NAME_FA ?? null, pilot: PILOT.has(id) },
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
