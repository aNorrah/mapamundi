# Mappa Non Fallax — Spec

A working demo of a "world seen through women's eyes" globe: a spinning globe that shows the legal limits women face in each country, notable women, and first-person stories. The goal is a **fundraising-grade proof of concept**: something a donor can click, built mostly from open data, cheap to run.

> Named *Mappa Non Fallax* ("the map that does not deceive") so it isn't mistaken for Sandi Toksvig's Mappa Mundi project, which inspired it and which it is not affiliated with.

---

## 1. Goals and non-goals

**Goals**
- **Pilot scope: England and Afghanistan only.** This was Sandi's request, and it matches the UK and Afghanistan pilots on the Cambridge fundraising page. The rest of the world appears on the globe but has no content yet ("coming soon"). Showing the contrast between the two countries is part of the story.
- A spinning globe that looks good straight away and invites clicking. **Looks win over scale:** this is a demo to sell the idea.
- Three kinds of knowledge on it: **Laws** (country data), **Women** (notable people), **Stories** (first-person testimonies).
- Show the knowledge gap the project exists to fix, not just fill it.
- Openly editable where that is safe, moderated where it is not.
- Two languages from day one, one of them right-to-left (English + Dari), to prove the multilingual design works.
- Hosting around £0–20 a month.

**Non-goals (prototype)**
- User accounts, comments, social features.
- AI-generated content. Every fact comes from a source; every story comes from a person.
- Native mobile apps (the web app works on phones).
- Collecting stories at scale. The prototype holds 10–30 curated sample stories.

---

## 2. Content model: three layers, three different editing rules

The key design decision: **not all content should be openly editable.**

| Layer | What | Source | Who can edit | Why |
|---|---|---|---|---|
| **Laws** | Per-country legal and economic restrictions on women | World Bank *Women, Business and the Law* (CC BY 4.0) | Nobody in the app; re-imported when the World Bank updates | It's authoritative data; editing it locally would make it less trustworthy |
| **Women** | Notable women, placed on the map | **Wikidata** (CC0) + Wikipedia summaries + Commons images | **Anyone, upstream on Wikidata/Wikipedia** | Every addition also fixes Wikipedia's gender gap instead of competing with it |
| **Gap** | Share of biographies that are about women, per country | Wikidata Human Gender Indicators / Humaniki | Derived automatically | Turns the project's thesis into something you can see |
| **Stories** | First-person video, audio and text testimonies | Our own content repository | **Anyone can submit; editors publish** | Consent, safety and accuracy need human review (especially for Afghanistan) |

### Why not just run an open wiki?
- For **notable women**, the open wiki already exists: Wikidata. Contributing there helps the wider internet; "Add a woman" in the app sends people to Wikidata or to *Women in Red* with guidance.
- For **stories**, open editing would be dangerous: anyone could change a testimony, invent one, or reveal a vulnerable person's location. Stories are **open to submit, moderated to publish**.
- **Later option:** if the project needs its own structured, community-edited data (things Wikipedia's notability rules exclude), use a hosted **Wikibase** (wikibase.cloud). It runs the same software as Wikidata, has free hosting, and supports SPARQL, edit history and moderation. Out of scope for the prototype.

---

## 3. Stack

| Concern | Choice | Notes |
|---|---|---|
| Site framework | **Astro** (static output) | Content collections give schema-checked Markdown stories; built-in i18n routing; ships little JavaScript |
| Globe | **Globe.gl** (three.js) | Picked for looks: night-Earth texture, raised 3D countries, animated arcs, pulsing rings, auto-rotation built in. Its limits (no street-level zoom, weaker with very large point counts) don't matter for a two-country pilot where stories are placed by region. See `demo/compare.html` |
| Scale-up path | MapLibre GL JS v5 (globe projection) + OpenFreeMap tiles | If the project goes global or needs city-level maps. All layers are stored as plain GeoJSON, so switching libraries means rewriting the map component only, not the data |
| Shapes | Natural Earth 1:50m **map units** (has England as a separate shape, unlike the plain country files) + Natural Earth admin-1 for Afghanistan's provinces | Public domain. Province outlines let stories be placed by region without exact locations |
| Interface | Svelte components as Astro islands | Side panel, layer toggles, cards |
| Search | **Pagefind** | Static search index generated at build time; no server |
| Story editing | **Decap CMS** (git-based) using its editorial workflow | Editors get a web interface; every edit is a git commit; drafts become pull requests to review |
| Story submissions | Form, then a GitHub issue (prototype) | Lands in a moderation queue. Later: Supabase table with an admin queue |
| Media | Short clips uploaded to **Cloudflare Stream** or unlisted YouTube; audio as MP3 files | Transcripts stored as text in the story file (searchable and translatable) |
| Data pipeline | Node/TypeScript scripts, run by a **nightly GitHub Action** | Fetch → clean up → write static JSON/GeoJSON to `public/data/` |
| Hosting | **Cloudflare Pages** | Free tier, global CDN, preview deploy for every pull request |

No backend server and no database for the prototype. Everything is static files plus a nightly rebuild.

---

## 4. Data pipeline

```
scripts/
  fetch-wbl.ts        World Bank WBL Excel/CSV  → data/laws.json         (keyed by ISO-3)
  fetch-women.ts      Wikidata SPARQL            → data/women.geojson
  fetch-gap.ts        Humaniki / WHGI            → data/gap.json
  build-countries.ts  Natural Earth + laws + gap → data/countries.geojson
```

**Wikidata query (outline):** women (`P31=Q5`, `P21=Q6581072`), placed by place of birth (`P19`) → coordinates (`P625`), plus image (`P18`), occupation (`P106`), dates, number of Wikipedia articles (sitelinks) and article titles in each language.
- Wikidata's query service times out after 60 seconds, so **query one country at a time** and combine the results.
- **Pilot:** fetch only women born in England (birthplace located in England, `P131*`/`P17`) and in Afghanistan (`P17=Q889`). England will return far more than Afghanistan; that imbalance is itself a finding to show. Filter England by sitelinks so it stays at a few thousand points or fewer.
- Note: the World Bank law data covers the **United Kingdom**, not England separately. The Laws panel for England says so.
- Wikipedia summaries are fetched only when someone clicks a woman (REST `page/summary`), not in bulk.
- Weakness to tell donors about: birthplace is a crude location, and women with no Wikipedia presence don't appear at all. That is exactly the gap Stories exists to fill.

---

## 5. Story schema

`src/content/stories/<id>.md`

```yaml
id: af-2026-007
title: { en: "...", fa-AF: "..." }
narrator:
  display_name: "Anonymous"        # or a real name, with consent
  anonymous: true
location:
  country: AFG
  region: "Herat"                   # optional
  point: [62.2, 34.3]               # deliberately approximate
  precision: region                 # country | region | city
language: fa-AF
media:
  - type: audio                     # video | audio | text
    src: ...
    voice_altered: true
    transcript: { fa-AF: "...", en: "..." }
topics: [education, work]
consent_ref: "C-0007"               # ID only; the consent records are kept outside the repo
license: CC BY-NC-ND 4.0
status: published                   # draft | review | published
recorded: 2026-11
```

**Safety rules, enforced by the schema and the build:**
- Locations are **coarsened by default**. The build refuses `precision: city` when `anonymous: true`.
- Uploaded media has its metadata stripped (EXIF/GPS).
- Consent records never go in the repository. The story only references them by ID.
- Testimonies have no individual edit history in public view (the repository can be private, with only the built site public).

---

## 6. Features (MVP)

1. **Globe**: rotates slowly on load and stops when touched. Night-Earth texture, star background, England and Afghanistan raised and lit, an animated arc linking them. Clicking either country flies the camera in.
2. **Layer toggles**: Laws (country colours by WBL score) · Women (points) · Stories (pulsing rings) · Gap (country colours by % female biographies).
3. **Country panel**: WBL score and the specific restrictions in plain language ("A wife cannot…"), top women from that country, stories, the gap figure.
4. **Woman card**: image, dates, Wikipedia summary, link to read more, **"Improve this on Wikidata"** link.
5. **Story view**: player plus transcript, language switch, content warning where needed.
6. **Search** across women, stories and countries.
7. **Contribute**:
   - *Add a woman* → guided steps on Wikidata / Women in Red.
   - *Share a story* → submission form → moderation queue.
8. **Languages**: English + Dari, including right-to-left layout.
9. **Credits page**: attribution for every source (required by the licences).

---

## 7. Licences and attribution

| Source | Licence | Obligation |
|---|---|---|
| Wikidata | CC0 | None (credit anyway) |
| Wikipedia text | CC BY-SA 4.0 | Attribute and link; excerpts carry the same licence |
| Commons images | Per file | Show author and licence on each card |
| World Bank WBL | CC BY 4.0 | Attribute |
| OpenStreetMap / OpenFreeMap | ODbL | Map attribution |
| Natural Earth | Public domain | None |
| Own stories | CC BY-NC-ND (suggested) | Narrator consent covers publication |

---

## 8. Build plan (one developer, ~6 weeks)

| Week | Deliverable |
|---|---|
| 1 | Astro + Globe.gl globe, auto-rotation, England and Afghanistan highlighted, fly-in on click, Laws layer from WBL |
| 2 | Wikidata pipeline for England + Afghanistan, Women layer, woman cards |
| 3 | Country panel, Gap layer, search |
| 4 | Story schema, Decap CMS, story player, submission form |
| 5 | i18n (EN + Dari, right-to-left), accessibility pass, mobile layout |
| 6 | Sample content (10–30 stories), credits, polish, demo script for donors |

**Running cost:** £0–20 a month (domain + optional Cloudflare Stream).

---

## 9. Status (6 Dec 2026)

**Built (roughly weeks 1–3 + part of 4):**
- Astro 7.4.1 site (pinned because the machine runs Node 22.22) with a Globe.gl globe: night Earth, auto-rotation, England and Afghanistan raised, London–Kabul arc, fly-in on click.
- Laws layer: every country coloured by World Bank legal-equality score; panel shows 10 area bars and the list of legal gaps.
- Women layer: 9,829 women born in England (≥5 Wikipedia languages) and 344 born in Afghanistan (all), as glowing dots. Clicking one opens a card with portrait, live Wikipedia summary and an "Improve on Wikidata" link. Searchable list per area.
- Stories layer: schema with safety rules + 6 clearly marked sample stories.
- Afghanistan province outlines; mobile layout (bottom sheet); credits page.
- Women for every country: 174 countries, the 1,000 best-documented women each (103,908 dots), with full totals per country (e.g. England 29,635, Afghanistan 454, Germany 154,300). Details load per country on selection; occupations, Persian names and Wikipedia links load live from Wikidata. Stories stay England + Afghanistan only.
- Select and compare: click a country to select it (pink, raised); click a second to compare. The arc appears only between the two compared countries, and the panel shows scores, area-by-area bars and the legal questions where they differ. Any country can be compared on laws; women and stories exist for the pilot areas only.

**Changed from the plan:** Wikidata is queried through QLever (seconds instead of WDQS's 60-second timeout). Plain TypeScript instead of Svelte. Women's dots are picked in screen space because three.js picks the raised country first.

**Not built yet:** Gap layer, Pagefind search, Decap CMS, story submission form, Dari/RTL interface, real media player, deployment.

## 10. Open questions

- Who are the editors who approve stories, and what consent process do they use?
- Which second language: Dari, Pashto or both?
- Should the Stories repository be private (recommended) with only the built site public?
- Does the Mappa Mundi team want to be involved or give permission before anyone sees this?
