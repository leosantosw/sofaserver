<div align="center">

<img src="web/public/logo.png" alt="tracker-indexer" width="96" height="96">

# tracker-indexer

**Indexes torrent trackers, matches every title against TMDB and serves a
movie and TV show catalog ready for any app — a TV app, for example.**

**English** · [Português](README.pt-BR.md)

[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)
![Fastify](https://img.shields.io/badge/fastify-5-000000?logo=fastify&logoColor=white)
![React](https://img.shields.io/badge/panel-react-61DAFB?logo=react&logoColor=black)

</div>

## Features

- **Incremental indexing** of trackers through JSON APIs or HTML, with
  throttling, retries and cancellation.
- **Release classifier:** tells movies from shows and extracts title, year,
  season, resolution, audio and HDR.
- **TMDB enrichment:** posters, overviews, genres, ratings and trailers, with
  conservative automatic matching and manual matching from the panel.
- **REST API for any client:** lean lists, full details, search, categories,
  compression and ETags, documented with Swagger.
- **Debrid (TorBox):** hands out a direct video link without exposing the
  account token.
- **Web panel:** add and configure trackers, schedule updates, follow every run
  with a live log and keep secrets encrypted.
- **No external database:** runs on Node's built-in SQLite.

## How the pieces fit together

tracker-indexer is the server. The app that shows the catalog on the TV is
**[Sofáflix](https://github.com/leosantosw/sofaflix)**, made for LG TVs (webOS).

```mermaid
flowchart LR
  trackers["Trackers"] -->|torrents| server["<b>tracker-indexer</b>"]
  tmdb["TMDB"] -->|posters and overviews| server
  server <-->|video link| debrid["TorBox"]
  server -->|catalog over the API| app["<b>Sofáflix</b><br>LG TV"]
  debrid -->|video| app
```

| Project | Role | Runs on |
|---|---|---|
| **tracker-indexer** (this one) | builds the catalog, keeps the keys and gets the video link | your computer or a server |
| [Sofáflix](https://github.com/leosantosw/sofaflix) | shows the catalog and plays the video | the LG TV, or the browser |

The app needs this server; the server works on its own, with any client that
uses the [API](docs/api.md).

## Getting started

Requires **Node.js 22+**.

```bash
git clone https://github.com/leosantosw/tracker-indexer.git
cd tracker-indexer
npm install
npm run build             # builds the panel

cp .env.example .env
npm run keygen            # paste the generated SECRETS_KEY into .env

npm run serve             # API on :3000/api, panel on :3000/admin
```

Then open the panel at **<http://localhost:3000/admin>** (it is in Portuguese):

1. **First visit:** create the panel token.
2. ***Configurações → TMDB*:** paste the `TMDB_API_KEY`, free at
   [themoviedb.org](https://www.themoviedb.org/settings/api), for posters and overviews.
3. ***Configurações → Debrid*:** paste your TorBox token. Without it the catalog
   works, but nothing plays.
4. ***Configurações → Acesso*:** generate the `API_TOKEN`. Without it the API does
   not answer any app.
5. ***Trackers*:** choose the ones you want and run *Atualizar catálogo* (update the catalog).

The API is documented at **<http://localhost:3000/api/docs>**.

### Watching on the TV

With the catalog ready, install [Sofáflix](https://github.com/leosantosw/sofaflix#começando)
and fill in its `.env`:

```bash
VITE_API_URL=http://192.168.0.10:3000   # this server's IP on your network, not localhost
VITE_API_TOKEN=                         # the API_TOKEN from step 4
```

The trackers it ships with are Brazilian, so the catalog and the panel are in
Brazilian Portuguese. Every environment variable is optional; see the
[configuration guide](docs/configuration.md).

### Commands

| Command | What it does |
|---|---|
| `npm run serve` | starts the API, its docs and the panel |
| `npm run sync` | updates the catalog from the command line |
| `npm run enrich` | fetches only posters and ratings from TMDB |
| `npm run check-source <tracker>` | tests a tracker's first page without saving anything |
| `npm test` / `npm run test:web` | backend and panel tests |

## Documentation

| Guide | Contents |
|---|---|
| [Configuration](docs/configuration.md) | environment variables and access |
| [API](docs/api.md) | routes, payloads, categories, search, debrid and errors |
| [Panel](docs/panel.md) | trackers, scheduling, secrets, logs and the admin API |
| [Architecture](docs/architecture.md) | sync, enrichment, classifier, layout and how to add a tracker |

## Contributing

Issues and pull requests are welcome. Before opening a PR, run `npm test` and
`npm run test:web`. For a new tracker, include the output of
`npm run check-source`. Code conventions live in [AGENTS.md](AGENTS.md).

## Disclaimer

This project indexes **public metadata** about torrents. It does not host or
distribute any file. Respect copyright and the terms of the indexed sites;
whoever runs the server is responsible for how it is used.

This product uses the TMDB API but is not endorsed or certified by TMDB.

## License

[GPL-3.0](LICENSE) © leosantosw
