# Mappa Non Fallax

**Live:** https://anorrah.github.io/mapamundi/

An independent open-data prototype of a globe of women's knowledge.

The idea is inspired by watching an interview with Sandi Toksvig, where she spoke of the Mappa Mundi project https://www.lcfi.ac.uk/research/project/mappa-mundi, but this is not that project and is not affiliated with it or endorsed by it. The different name is deliberate, so the two aren't confused... and to sneak in a few puns.

A spinning globe of women's knowledge. Laws and notable women cover every country. See [SPEC.md](SPEC.md) for the full plan.

## Run it

```bash
npm install
npm run dev          # http://localhost:4321
npm run test:ux      # phone layout checks, in your installed Chrome
```

## Deploy

```bash
npm run deploy       # builds and pushes dist/ to the gh-pages branch
```

The site's address comes from the git remote (or `GITHUB_REPOSITORY` in GitHub Actions): a repo
`owner/name` is built for `https://owner.github.io/name/`. A fork or copy needs no edits; set `SITE`
and `BASE` to override. In the copy's GitHub settings, set Pages to serve the `gh-pages` branch.

## Refresh the data

```bash
npm run data         # everything below → public/data/
```

`.github/workflows/refresh-data.yml` runs this every Monday, commits any changed data and
redeploys. It can also be started by hand from the Actions tab ("Run workflow").

| Script | Source | Output |
|---|---|---|
| `scripts/build-shapes.ts` | Natural Earth | `countries.geojson` (England as its own shape), `provinces.geojson` (Afghanistan) |
| `scripts/fetch-laws.ts` | World Bank WBL API | `laws.json` (the 2025 measure: 50 questions, 10 areas) |
| `scripts/fetch-laws-history.ts` | World Bank WBL 1.0 panel | `laws-index.json`, `laws/<country>.json` (every year since 1970) |
| `scripts/fetch-suffrage.ts` | Lexical Index via Our World in Data | `suffrage.json` (the years all women could vote) |
| `scripts/fetch-women.ts` | Wikidata via QLever | `women/index.json` (dots + totals) and `women/<country>.json` (details, loaded when a country is selected), `timeline.json` |
| `scripts/fetch-gaps.ts` | Wikidata via QLever | `gap.json` (women and men by decade of birth, women who can't be placed), `help/<country>.json` (well-known women with no article in the country's language) |

Wikidata results are cached for a day in `scripts/.cache`; `REFRESH=1` forces a new fetch. QLever
rations query time per client, so a full run can spend a while waiting.

## Shareable links

The view is kept in the address: `#c=ENG,AFG&t=1800,1900&law=1985&lang=fa` (countries, timeline
years, law year, language; `w=Q…` for an open woman, `s=…` for a story). Copy the address to share
exactly what you're looking at.

## Languages

English, Dari and Pashto (right to left), switched in the top bar. Strings live in
`src/scripts/i18n.ts`, keyed by their English text. The Dari and Pashto are a first draft and need
review by native speakers.

## Add a story

Add a Markdown file to `src/content/stories/`. The schema in `src/content.config.ts` blocks unsafe entries; for example, an anonymous narrator can't have a city-level location. All current stories are **samples** (placeholders).

## Licence

The code is licensed under the [GNU Affero General Public License v3.0](LICENSE). The data in
`public/data` keeps the licences of its sources (see the site's credits page): Wikidata CC0, World
Bank and Our World in Data CC BY 4.0, Natural Earth and NASA public domain. Fonts are bundled from
npm (Fontsource) under the SIL Open Font License, so no visitor request goes to Google Fonts.

