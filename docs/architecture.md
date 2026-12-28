# Architecture

How the catalog is built: sync, enrichment, classifier and trackers.

## How the sync works

The tracker's API has a single endpoint:

```
GET /service/search?q=<term>&after=<cursor>  ->  { torrents: [...], next: <id|null> }
```

Three consequences shape the job:

- **`q` is required** (at least 3 characters) and there is no "most recent"
  route. Coverage comes from the list of terms in `src/sources/trackers/torrentsCsv.js`,
  which is also the pt-br slice. The search ANDs the terms together, so a
  compound term is a subset of the simple one — `dublado 1080p` never returns
  anything that `dublado` doesn't already have.
- **Results come sorted by seeders, never by date.** Sorting by date is our
  database's job.
- **The `id` in the response is the seeders rank, not an insertion key.** It
  changes when the tracker's database is rebuilt, so it works as a cursor within
  a run and nothing more.

Each run pages through every term to the end. It looks wasteful, but it isn't:
since results are sorted by seeders, **a new torrent with few seeders starts at the end
of the list** — stopping early would mean never reaching exactly that one.

Duplicates are not a problem: the `(source, source_id)` key makes the upsert
idempotent, and `created_at` is never overwritten. Measured against the real service: 1st run
1286 items, 2nd run 0 new, no duplicates.

A source can set `stopAfterQuietPages: N` to give up on a term after
N consecutive pages with nothing new. It is worth it where each request is expensive — a
private tracker with a daily limit — and not here.

### When a tracker goes silent

A site that changes address or layout usually doesn't fail: it answers with a page that has
no titles, which looks like the end of the list. Two warnings cover this, both in the log and
in the run's warnings on the panel:

- **Empty first page** (HTML trackers): raised in the same run.
- **Nothing new for `quietAfterDays`** (7 by default): raised at the end of the tracker's scan,
  counted from its newest `item.created_at`. `torrents-csv` uses 30 because gaps of over
  20 days are normal there. A tracker with no torrents yet is never reported.

### Per-tracker rules

A source can declare rules that apply **only to its own catalog** — what
cleans up one tracker doesn't touch the others:

```js
rules: { requireYear: true, dedupe: 'seeders' },
```

| Rule | What it does |
|---|---|
| `requireYear` | deletes items without a year — without it there is no way to match against an external catalog |
| `dedupe: 'seeders'` | for the same work, only the most seeded copy is kept |

Next to the rules, a tracker can keep only some **resolutions** (`resolutions`, set in the panel
under *Regras* (rules) → *Resoluções* (resolutions)). The values are `2160p`, `1080p`, `720p`,
`480p` and `other`, which covers a bare `HD` tag and names with no resolution. `null`, the default,
keeps every resolution. The sync skips copies outside the list, the tracker check marks them as
*FORA* (filtered), and at the end of the run the copies already stored that fall outside the list
are deleted, like the other rules. It exists for trackers whose 2160p copies are huge Blu-ray
remuxes a TV client can't play.

A tracker can also cap the **size** of what it keeps (`maxSizeGb`, set in the panel under
*Regras* → *Tamanho máximo* (maximum size)). It has one limit per kind, in GB: `movie` for a
movie, `episode` per episode (a range like `S01E01-E03` is divided by its episodes) and `season`
per season of a pack (`S01-S03` is divided by three). A `null` limit, or `maxSizeGb: null`, keeps
everything of that kind, and a copy with no known size always stays. The sync, the tracker check
and the end-of-run cleanup treat it like `resolutions`. It exists because a resolution filter can't
catch a 70 GB 1080p remux.

A duplicate is the same `(type, title, year, season, episode)`, so a series
episode doesn't run over another episode, and a remake doesn't run over the original (`Cinderela` from
1950 and from 2015 coexist). A tie in seeders goes to the oldest item, so the
choice doesn't flip-flop between runs.

The rules run **at the end of the run**: duplicates arrive through different pages and terms,
and they can only be seen with the whole database at hand. As a side
effect, they also clean up whatever came in before the rule existed.

On the way in, whatever can already be known is blocked before being written: an item without a year doesn't
get in, and neither does a copy that would lose the dedup to one already stored. Without this,
what the end of the run deletes would come back as "new" in the next run — inflating the log
and keeping `stopAfterQuietPages` from ever seeing a quiet page.

On `torrents-csv`, with both enabled, **1286 items go down to 995** (−196 without a year,
−95 duplicates, 22.6%).

**Dedup picks by seeders, not by quality.** A 720p with 7 seeders beats
a 1080p with 3 — that is what happened with `Ainda Estou Aqui` and `Divertida Mente`
in the current database. If the desired criterion is resolution, the ordering lives in
`DEDUPE_BY_SEEDERS`, in `db/repo.js`.

## Enrichment (TMDB)

The catalog's second step: it matches each work against [TMDB](https://themoviedb.org)
and stores the cover, synopsis and rating. It runs at the end of `sync` and also on its own, with
`npm run enrich`.

**The unit is the work, not the torrent.** The four releases of *Divertida Mente* (Inside Out)
are a single lookup and point to the same `work` row:

```
item                                        work
──────────────────────────────────────      ───────────────────────────────
Divertida Mente (2015) 720p BluRay   ─┐
Divertida Mente (2015) 1080p BluRay  ─┼──→  movie | Divertida Mente | 2015
Divertida Mente (2015) 720p          ─┘     tmdb_id 150540, rating 7.9
```

### Series

A series work is `(series, title)`, **without a year**: the year in the torrent name is the
season's year (*Prison Break* shows up with 2005, 2006, 2008 and 2009), and with it one
series would become four works. All episodes and packs point to the same
`work` row — the series, which is what `/search/tv` returns.

Each torrent stores its coverage in `season`/`season_end` and
`episode`/`episode_end`, read by `lib/classifier/series.js`:

| Name | Coverage |
|---|---|
| `S03E05` · `3x05` · `Cap.305` | season 3, episode 5 |
| `S01E01-02` · `01º AO 02º EPISÓDIO` | season 1, episodes 1 to 2 |
| `S02` · `2ª Temporada Completa` | all of season 2 |
| `S01-S03` · `1ª a 3ª Temporada` | seasons 1 to 3 |

Without a year, the match uses the exact title (in Portuguese, the original, or without the
franchise prefix: `Star Wars: Andor` → `Andor`). A single candidate is accepted. When there are
namesakes, the torrents break the tie: the series must have the highest season
seen and must have aired each season in the torrent's year (±1, or the exact premiere
year). That is what tells the two *Ghosts* apart: `S04 (2022)` is the British one, `S04 (2024)`
the American one. After that, the 2× popularity margin applies.

`requireYear` applies only to movies: episodes without a year are common and don't prevent a match.

### Seeds: active, sleeping, removed

The seed check looks for seeds of what is **not cached** on the debrid. Torrents from
private trackers are never sent to public trackers, so they are left out.

| Phase | Checked | In the public API? |
|---|---|---|
| `active` | every week | yes |
| `sleeping`, after 4 weekly checks in a row without seeds | 1, 3, 6 and 12 months after falling asleep | no |
| `removed`, when the 12-month check also fails | never | no |

- **The torrent stays in `item`.** `seed_check` only holds its phase, and `IS_AWAKE`
  (`db/works.js`) hides the rest. Waking up is one row changing, and the original date is kept.
- **A seed or a cached copy wakes it up** at once. Cached torrents never fall asleep.
- **`removed` deletes the items but keeps the hash**, so the next sync doesn't bring it back.
- **Repeating the check on the same day counts once.** A miss only counts 6 days after the last.
- **A check may not count.** With no tracker list, fewer than 10 trackers answering, or more than
  40% of the living torrents losing their seeds at once, no miss is recorded; seeds found still are.
  It is tried again after 6 hours.
- **Trackers that invent seeds are ignored:** each one is asked about random hashes first.
- **DHT is not checked.** A torrent seeded only there looks seedless.

### Why there is no `work_id`

`item` and `work` are linked by the match key, `(type, title, year)` for movies and
`(type, title)` for series, not by a foreign key. The rule is written once, in `itemOf`
(`db/works.js`), and every query reuses it. What this buys:

- **The torrent doesn't wait for the work.** The sync writes items on their own; the works
  are registered afterwards and TMDB fills them in later, or never.
- **The link follows the name.** When a torrent is read again and its title or year comes out
  different, it moves to the right work by itself. A stored id would keep pointing to the old one.
- **Items can be deleted freely.** The work stays as a TMDB cache and is found again when the
  release comes back.

Works that turn out to be the same TMDB title under different names are grouped by `lead_id`.

A query that joins the two tables by hand must leave the year out for series; joining on
`year` drops every episode whose name carries one.

### Why it is a separate step

- **After the tracker rules.** They delete ~23% of the catalog; looking things up
  before would spend almost a quarter of the calls on items that are about to go away.
- **Failing doesn't bring the sync down.** At that point the tracker data is already written.
  A torrent that disappears doesn't come back; a cover comes back on the next run.
- **Reprocessable.** Changed the match rule or want to refresh the ratings? Run
  `enrich` without scanning any tracker.

### The match rule

A wrong cover is worse than no cover, so when in doubt the item stays unenriched.

| Situation | Decision |
|---|---|
| Has a year | accepts the result whose year matches ±1; among several, the most popular |
| No year, exact and unique title | accepts |
| No year, exact title with a tie | accepts only if the 1st is 2× more popular than the 2nd |
| Collection (`Trilogia`, `Saga`…) | doesn't even look it up — there is no corresponding work |
| Nothing is convincing | stays `ambiguous`, without a cover |

The ±1 exists because TMDB stores the original premiere and the Brazilian release
usually uses the local premiere, which comes later. The year does **not** go into the query: TMDB's
filter is exact and would cut out precisely this case.

### What makes it cheap to always run

Failure is recorded too. The `status` is what keeps it from asking about
`Hexalogia Star Wars` on every run, forever:

| `status` | Meaning | Looked up again? |
|---|---|---|
| `ok` | matched | yes, every `TMDB_STALE_DAYS` (ratings change) |
| `not_found` | TMDB doesn't know it | yes, every `TMDB_RETRY_DAYS` (recent release not yet registered) |
| `ambiguous` | found candidates, none trustworthy | yes, every `TMDB_RETRY_DAYS` |
| `skipped` | collection, never looked up | no |
| `pending` | created by the sync, hasn't gone through TMDB yet | yes, on the next run with a key |

### How many requests it costs

| Case | Calls |
|---|---|
| Work that matched | **2** — the search, plus the details call the trailer and the logo come from |
| Work that didn't match | **1** — just the search |
| Collection | **0** — the regex cuts it before any request |
| Genre dictionary | **2 per run**, not per work |

Almost everything comes in a single response: cover, backdrop, genres, date, rating and synopsis
come from the same search. **The trailer and the logo are the exception** — the search returns
no video and no logo at all. Both come from one details call (`append_to_response=videos,images`),
made after the match (a work that didn't match doesn't pay) and **only once per work**:
`trailer_checked` and `logo_checked` mark what has already been looked up, found or not, and
rating revalidation never pays the second call again. A work missing either flag pays the call
once more; adding `logo_path` resets `checked_at`, so the next enrich fetches the logo of every
work already in the database. A failure there
returns `null` instead of invalidating a match that already worked.

On the first run there are ~983 works (~2 min at 8 rps, or ~3.5 min counting the
trailers). After that, only the new ones.

`npm run stats` shows the distribution by `status`.

The `TMDB_MIN_VOTES` floor solves the classic case: without it, a rating of 10 from
1 vote beat *Interestelar* (Interstellar) with 41 thousand.

### Images and trailer

There are three images, all with a direct URL on TMDB's CDN — no key and no
limit:

| Field | What | Listing | Detail |
|---|---|---|---|
| `poster` | vertical cover | `w342` | `w342` |
| `backdrop` | horizontal, for background and banner | `w1280` | `w1280` |
| `logo` | the title drawn as a transparent PNG | `w500` | `w500` |

The listing uses the same sizes as the detail, sharp on a 1080p TV: the focused title fills
the whole background. The images weigh much more than the JSON, so load the covers as they come
into view.

The database stores only the path (`/abc.jpg`); the DTO builds the URL, with the
`SIZES` table in `api/public/dto.js`. Changing a size is one line, with no reprocessing
at all. `backdrop` is null more often than
`poster` — 803 versus 871 in the current database.

The `trailer` is a YouTube link, built from the video id. Among the
dozens of videos TMDB returns (clip, behind the scenes, featurette), the choice is made
by score: a trailer is worth more than a teaser, dubbed more than subtitled, and
official breaks ties. Nothing below a teaser will do.

The `logo` is picked the same way: Portuguese beats English, English beats a logo with no
language, PNG beats SVG, and TMDB's vote average breaks ties. A logo in any other language
is ignored, since it would show a title the viewer can't read; the client falls back to the text
`title`.

**Don't download the images.** Hosting them would be ~50 MB at `w342` for the 871 works,
with the cost of maintaining and serving them — and TMDB's CDN does it for free and faster.

### Genre

`genres` comes from TMDB, in the `TMDB_LANGUAGE` language. The search returns only numeric
ids, so enrich loads the genre dictionary **once per
run and per type** — that is two requests for the whole run, not one per work.

In the database it is a `TEXT` column (`"Terror, Thriller"`), the same convention as `audio`
and `hdr` in `item`. With no genre filter in the API, one column is enough and avoids a join
table. In the response it becomes an array.

## Classifier

`src/lib/classifier/` takes the raw name and decides whether it goes into the catalog, as well as
extracting the metadata and normalizing the title.

```js
classify('Procurando Nemo 2003 Dublado 720p BRrip x264')
// {
//   rejected: false,
//   title: 'Procurando Nemo',
//   canonical: 'Procurando Nemo (2003) 720p BRRip x264',
//   year: 2003, type: 'movie', season: null, episode: null,
//   resolution: '720p', source: 'BRRip', videoCodec: 'x264',
//   container: null, audio: [], hdr: []
// }
```

**The filter is an allowlist, not a blocklist.** Instead of enumerating what we don't
want (exe, zip, rar, games, software), it is enough to require a movie marker:
resolution, source, codec, container, audio or season. Whatever has none
of them is not a movie — and that knocks out Windows, Corel and FIFA on its own, with no list.

The only exception that needs an explicit block is cinema captures
(CAM, TS, TC, SCR): they *do* have the markers (`1080p TC`), but the quality is useless.

Measured on the real database: 1522 raw items → 1286 accepted, with **zero** software,
games or archives getting through.

### Files

| File | Responsibility |
|---|---|
| `index.js` | chain of classifiers |
| `normalize.js` | HTML entities, accents, dictionary lookup |
| `tags.js` | marker dictionaries (resolution, source, codec, audio, HDR) |
| `title.js` | title cleanup and extraction |
| `release.js` | builds the result |
| `filter.js` | accepts or rejects |

Adding a classifier means creating the file and adding one line to
`index.js`. Contract:

```js
{ name, classify(text, raw, result) }  // -> fields to merge; `rejected` stops the chain
```

### Title normalization

The stored `name` is the normalized title; the original stays in `raw_name` — that way
the database can be reprocessed without syncing again.

```
www.UIndex.org  -  The Warning Live (2025) 2160p 4K WEB 5.1-WORLD
  -> The Warning Live From Auditorio Nacional CDMX (2025) 2160p WEB

[Darkmahou.io] One Piece - 1168 [1080p HEVC][PT-BR].mkv
  -> One Piece E1168 1080p HEVC
```

The title ends at the first release marker, except when it is a plain word such as `completo` or
`season` with only an article before it: there it belongs to the title (`Um Completo Desconhecido`).

## redes-torrents

The second tracker, with the opposite format to the first: **an HTML catalog, no API**.

| | torrents-csv | redes-torrents |
|---|---|---|
| Format | JSON | HTML |
| Scan | by search term | by page (`/pagina/N/`) |
| Recent listing | doesn't exist | exists, newest first |
| Magnet | comes in the search | only on the title's page |
| seeders | yes | **not published** |
| infohash | hex | **base32** |

Three consequences:

**`stopAfterQuietPages` finally pays off.** Since the site lists from newest
to oldest, once it hits a page with nothing new it can stop. On
torrents-csv this would be wrong — it sorts by seeders, and a new torrent starts at the
end of the list.

**Each title costs its own request:** 1 listing + 20 details = 21
requests for 20 items. With `rps: 1`, a scan of the first 10 pages
takes ~4 min. It is the opposite of torrents-csv, where one response brings the whole page
ready to use.

**Without seeders, `dedupe: 'seeders'` can't be enabled** — there is nothing to
break the tie with. Since rules are declared per tracker, this doesn't affect
torrents-csv.

### The name trick

The magnet's `dn=` carries the release markers **before** the name, and the classifier
cuts the title at the first marker — the result would be a title like
`WEB-DL 1080P MKV`. That is why the clean name, which the listing publishes in
`data-title`, goes in front:

```
"Aposta de Alto Risco" + ". " + "SITE.COM-.WEB-DL.1080P.-.Aposta+de+Alto+Risco.2026..."
  -> title: "Aposta de Alto Risco", year: 2026, 1080p, WEB-DL, x264
```

This way there is no need to scrape any metadata from the HTML: just the magnet and the size.

### Fragility and courtesy

Extraction is done with CSS selectors (cheerio), declared in the tracker itself using the
`defineHtmlSource` template. If the site's template changes, the source starts indexing zero — that is why it **warns in the log** when a page yields
cards but no magnet. It is also the symptom of a Cloudflare challenge: HTTP
200, large HTML, zero useful content.

The site sits behind Cloudflare in CDN mode, with no JS challenge: Node's `fetch`
gets straight through. Even so, `rps: 1`, a browser User-Agent and no
parallel requests — `robots.txt` allows general crawlers, but doesn't declare a
`crawl-delay`.

It carries movies and series. To tell which is which, it uses the site's `data-tipo` plus the
presence of "Temporada" (season) in the title. The site publishes **one torrent per episode** (or
per range of episodes), and the episode name comes from the link's context, together with the
post's title.

## hdr-torrents

Same family as redes-torrents: an HTML catalog, newest first, 20 cards per page and one
request per title. Two differences:

- a series page has **one magnet per episode**, and the row around it says which episode it is
  (`01º E 02º EPISÓDIO`), so that text goes into the name before the classifier reads it;
- the size is **one per page**, not per magnet: every episode of a series gets the same,
  approximate size. Pages without it leave the size empty, and the size limit lets them through.

## amigos-share-club (private)

A private tracker read through its official API (`/api/v1/torrents`), the same one Prowlarr
and Jackett use. It comes **disabled**; the panel's *Adicionar tracker* asks for the API key,
stored encrypted like any other secret (so `SECRETS_KEY` is required). The key is generated on
the site, in *Configurações → Integrações*, goes in the `Authorization` header and is only
sent to the tracker's own address. It could also upload torrents; nothing here does that.

**Scan.** Newest first, one term per category: `filmes` (4) and `series` (3), with anime
already inside them. The tracker's `content` picks which ones run. 100 per page, the next one by
the `cursor` of the previous answer. *Apenas freeleech* (`freeleechOnly`) adds `freeleech=1`.
The site allows 30 requests per minute, hence `rps: 0.5`.

**One request per page.** The listing already carries the infohash, the IMDb id, the size and
the release title, so no torrent needs a request of its own, and the seeders of known torrents
are refreshed while they are within the pages scanned.

**Download.** The `.torrent` link is signed, so it is not stored: playing an uncached torrent
reads `/api/v1/torrents/{id}`, checks the freeleech there and follows the `download_url`.

**IMDb.** The id is stored in `item.imdb_id` and the enrichment tries it first:
`/3/find/{imdb}` on the TMDB, in the work's type. Only when the TMDB does not know that id does it
fall back to the search by title.

## Adding a tracker

Create the file and add one line to `src/sources/index.js`:

```js
module.exports = {
  name: 'meu-tracker',
  site: 'https://meu-tracker.com',   // the panel opens this address
  access: 'public',                // 'public' or 'private': the tag the panel shows
  rps: 2,
  terms: ['dublado'],                     // scan by search...
  pages: 10,                              // ...or by page, one or the other
  stopAfterQuietPages: 3,                 // optional: expensive requests
  quietAfterDays: 30,                     // optional: days without a new torrent before warning (7)
  rules: { requireYear: true },           // optional: see "Per-tracker rules"

  create({ getJson, getText }) {
    return {
      async fetchPage({ term, cursor, log, isKnown }) {
        // -> { items, nextCursor }
      },
      toItem(raw) {
        // -> { sourceId, infohash, name, sizeBytes, createdUnix, seeders, leechers, imdbId? }
      },
    };
  },
};
```

A source declares `terms` (scans by search) or `pages` (scans by page). The
`fetchPage` is `async` and can make as many requests as it needs before
returning — that is how redes-torrents fetched each title's magnet without
changing the contract.

In the `defineHtmlSource` template, a title's page can have a single magnet
(`detail.fields.magnet`, as in redes-torrents) or one per quality
(`detail.magnets: 'a[href^="magnet:"]'`, as in comando1): in that case each
magnet becomes an item, with the size read from the text next to the link.

The rest of the application doesn't change.

## Structure

```
src/
├─ index.js                  CLI
├─ config.js                 env with defaults
├─ settings/                 effective config: code + env + panel
│  ├─ index.js               cached store, invalidated on every write
│  ├─ merge.js               merges defaults, env and what was saved
│  ├─ secrets.js             encrypted secrets: open, apply, write
│  └─ errors.js
├─ api/
│  ├─ server.js              builds the app: /api, /api/debrid, /api/admin and /admin
│  ├─ auth.js                required token (panel and API)
│  ├─ public/                read API
│  │  ├─ index.js            /health, /stats and the catalogs
│  │  ├─ catalog.js          movie and series routes
│  │  ├─ dto.js              database row -> payload
│  │  ├─ schemas.js          JSON schemas (validation + serialization + Swagger)
│  │  └─ docs.js             Swagger UI at /api/docs
│  ├─ debrid/                client routes: request, check and remove; viewer.js finds the viewer's address
│  │  ├─ index.js            auth, no-store and errors with code
│  │  └─ schemas.js          hash validation + Swagger
│  └─ admin/                 panel API
│     ├─ index.js            wires up feed, runner, auth and routes
│     ├─ schemas.js          validation for the panel routes
│     └─ routes/             jobs, settings, sources, events (SSE), ui (serves web/dist)
├─ debrid/                  debrid providers
│  ├─ index.js               registry and creation from config
│  ├─ cacheStatus.js         live cache answer for the detail, kept in memory for a while
│  ├─ errors.js              DebridError: HTTP + stable code
│  └─ torbox/
│     ├─ index.js            resolve, status, remove
│     ├─ api.js              HTTP calls to TorBox
│     └─ files.js            which file is the video; TorBox status -> ours
├─ extras/                  episodes and cast of a season, cast of a movie, from TMDB, kept in memory
├─ segments/                intro and credits of an episode
│  ├─ index.js               kept answer or a new lookup
│  ├─ theIntroDb.js          HTTP call to TheIntroDB
│  └─ pick.js                which mark is valid (pure functions)
├─ seeds/                   weekly look for seeds in public trackers
│  ├─ index.js               one check: targets, lists, scan, validity and new states
│  ├─ lifecycle.js           active -> sleeping -> removed, and when to check again (pure functions)
│  ├─ trackerLists.js        downloads the public tracker lists; falls back to the last good copy
│  ├─ scan.js                asks the trackers, skipping what already has a seed
│  ├─ udpTracker.js          scrape over UDP (BEP 15)
│  ├─ httpTracker.js         scrape over HTTP (BEP 48)
│  ├─ bencode.js             reads the HTTP answer
│  ├─ publicAddress.js       refuses private and reserved addresses
│  └─ weekly.js              triggers the job once a week
├─ job/
│  ├─ checkSource.js         checks a tracker's 1st page, without writing
│  ├─ pipeline.js            sync + enrich + cache check, used by the CLI and the panel
│  ├─ cacheCheck.js          asks the debrid which stored torrents are cached, in batches
│  ├─ runner.js              one job at a time, with cancellation
│  ├─ summary.js             log texts: summary per tracker, for TMDB and at the end of the run
│  ├─ scheduler.js           triggers the update at the time saved in the panel
│  ├─ schedule.js            next run and description (pure functions)
│  ├─ sync.js                pagination and stop criterion
│  └─ enrich.js              matches each work against TMDB
├─ db/
│  ├─ index.js               connection, schema, migrations and transaction
│  ├─ repo.js                facade over the tables
│  ├─ items.js               item table: writes, rules and cleanup per tracker
│  ├─ works.js               work table: work, enrichment and API reads
│  ├─ debridCache.js         debrid_cache table: cached or not per provider and infohash, overwritten
│  ├─ seeds.js               seed_check table: phase and next check per infohash, overwritten
│  ├─ episodeSegments.js     episode_segments table: intro and credits per episode, overwritten
│  ├─ settings.js            setting table: what was saved in the panel
│  └─ state.js               app_state table: operational state, one row per key, overwritten
├─ lib/
│  ├─ classifier/            see above
│  ├─ http.js                fetch with throttle, retry and cancellation
│  ├─ feed.js                live log and status, in memory only
│  ├─ logger.js              lines with level and origin; aligned terminal format
│  ├─ duration.js            human-readable duration: <1s, 1,8s, 42s, 1m05s
│  ├─ infohash.js            hex/base32 -> hex, magnet
│  └─ secrets.js             AES-256-GCM and key generation
├─ sources/
│  ├─ index.js               registry
│  ├─ content.js             movies, series or both, per tracker
│  ├─ resolution.js          which resolutions a tracker keeps
│  ├─ sizeLimit.js           the largest movie, episode or season a tracker keeps
│  ├─ trackers/              one file per tracker (torrentsCsv, redesTorrents, comando, torrentDosFilmes)
│  ├─ html/                  template for HTML trackers (defineHtmlSource, selectors, post title)
│  └─ tmdb/                  search and match: candidate, movie, series, extras, trailer, logo
```

The panel lives outside `src/`, in its own app:

```
web/                         React + Vite + TypeScript + Tailwind v4 + shadcn/ui
├─ src/
│  ├─ app.tsx                providers: theme, TanStack Query, tooltips, toasts
│  ├─ router.tsx             routes under /admin, each page loaded on demand
│  ├─ layout/                header, job pill, progress bar
│  ├─ components/ui/         shadcn components (generated by the CLI, adjusted to the theme)
│  ├─ components/app/        panel pieces reused across screens
│  ├─ features/              one folder per topic: dashboard, activity, trackers,
│  │                         unmatched, settings, access, live (SSE), jobs
│  ├─ hooks/                 generic hooks
│  └─ lib/                   API client, zod schemas, formatting, texts, stores
└─ dist/                     build served by Fastify (not in git)
```

## Known limitations

- **Migrations are a list, not a framework.** `CREATE TABLE IF NOT EXISTS` doesn't
  alter an existing table, so a new column goes in through the `MIGRATIONS` array in
  `db/index.js`: each entry runs at most once, and `PRAGMA table_info` is what
  decides. An entry can carry `reset: 'UPDATE work SET
  checked_at = 0'` to invalidate the cache and let the next `enrich` fill in
  the column — that is how `release_date` was added. There is no rollback and no versioned
  ordering; for a big change, deleting the database and resyncing is still
  the way to go.
- **Orphaned `work` rows are not cleaned up.** When the tracker rules or *Apagar
  resultados* (Delete results) remove items, the work stays in the table. It disappears from the routes and
  counts (`/api/stats` and the panel only count works with at least one torrent),
  but it stays in the database as a cache: if the release comes back, the cover is already
  there, with no new TMDB lookup.
- **Without `TMDB_API_KEY`, the showcase comes back empty.** The works exist from the sync on,
  as `pending`, but the default listing only shows what matched on TMDB: use
  `all=true` to see the rest, and the detail (`/api/movies/:id`) always works.
- **All copies come in the detail, without pagination.** Today the maximum observed is 3
  per work; if a series tracker brings in hundreds of episodes, this changes.
- **Tracker rules really delete.** `requireYear`, `dedupe`, `resolutions` and `maxSizeGb` do a
  `DELETE`; the item comes back on the next sync if it still exists on the tracker, but its
  `created_at` starts over.
- **`updated_at` advances on every sync**, even when nothing changed in the item — it
  marks "last time it was seen", not "last time it changed".
- **Coverage limited to the terms.** A dubbed release that doesn't match any
  of the 11 terms is invisible to the job.
