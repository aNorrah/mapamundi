# Mappa Non Fallax

**Live:** https://anorrah.github.io/mapamundi/

*The map that does not deceive.* An independent open-data prototype of a globe of women's knowledge.

The idea is inspired by Sandi Toksvig's Mappa Mundi project, but this is not that project and is not affiliated with it or endorsed by it. The different name is deliberate, so the two aren't confused.

A spinning globe of women's knowledge. Laws and notable women cover every country; the first (sample) stories are from **England** and **Afghanistan**. See [SPEC.md](SPEC.md) for the full plan.

## Run it

```bash
npm install
npm run dev          # http://localhost:4321
```

## Deploy

```bash
npm run deploy       # builds and pushes dist/ to the gh-pages branch
```

## Refresh the data

```bash
npm run data         # shapes, World Bank laws, Wikidata women → public/data/
```

| Script | Source | Output |
|---|---|---|
| `scripts/build-shapes.ts` | Natural Earth | `countries.geojson` (England as its own shape), `provinces.geojson` (Afghanistan) |
| `scripts/fetch-laws.ts` | World Bank WBL API | `laws.json` (50 legal questions, 10 area scores, 195 economies) |
| `scripts/fetch-women.ts` | Wikidata via QLever | `women/index.json` (dots + totals for 174 countries) and `women/<country>.json` (details, loaded when a country is selected). Raw query results are cached for a day; `REFRESH=1` forces a new fetch. |

## Add a story

Add a Markdown file to `src/content/stories/`. The schema in `src/content.config.ts` blocks unsafe entries; for example, an anonymous narrator can't have a city-level location. All current stories are **samples** (placeholders).
