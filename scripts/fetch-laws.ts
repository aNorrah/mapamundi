/**
 * World Bank "Women, Business and the Law" – legal framework questions (CC BY 4.0).
 * Each question is yes (1) / no (0) per economy, sometimes partial. Each of 10 areas has a
 * 0–100 score; the overall score is their mean.
 *
 *  laws.json – { meta, questions[], countries: { ISO3: { score, year, answers } } }
 */
import { getJSON, writeJSON } from './lib.ts';

const API = 'https://api.worldbank.org/v2';

console.log('Laws (World Bank WBL)');
const [, indicators] = await getJSON<any[]>(`${API}/source/14/indicator?format=json&per_page=2000`);
const questions = indicators
  .filter((i: any) => /^GD_WBL_[A-Z]+_LAW_/.test(i.id))
  .map((i: any) => {
    // "WBL: Legal Framework, Work, The law allows women to get a job …"
    const [, area, ...rest] = i.name.replace(/^WBL:\s*/, '').split(', ');
    return { id: i.id, area, text: rest.join(', ') };
  });

const isAreaScore = (q: { text: string }) => q.text.startsWith('Score');
const countries: Record<string, { score: number; year: string; areas: Record<string, number>; answers: Record<string, number> }> = {};
for (const q of questions) {
  const [, rows] = await getJSON<any[]>(`${API}/country/all/indicator/${q.id}?format=json&source=14&per_page=20000&mrnev=1`);
  for (const r of rows ?? []) {
    if (!r.countryiso3code || r.value === null) continue; // skip regional aggregates
    const c = (countries[r.countryiso3code] ??= { score: 0, year: r.date, areas: {}, answers: {} });
    if (isAreaScore(q)) c.areas[q.area] = r.value; // 0–100 per area
    else c.answers[q.id] = r.value;               // 0–1 (partial credit possible)
  }
  process.stdout.write('.');
}
console.log();

for (const c of Object.values(countries)) {
  // Overall score = simple mean of the area scores (our summary, not an official WBL index).
  const vals = Object.values(c.areas);
  c.score = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}

writeJSON('laws.json', {
  meta: {
    source: 'World Bank, Women, Business and the Law (Legal Framework)',
    url: 'https://wbl.worldbank.org',
    licence: 'CC BY 4.0',
    fetched: new Date().toISOString().slice(0, 10),
  },
  questions: questions.filter((q: { text: string }) => !isAreaScore(q)),
  countries,
});
console.log(`  ${questions.length} questions, ${Object.keys(countries).length} economies; GBR ${countries.GBR?.score}%, AFG ${countries.AFG?.score}%`);
