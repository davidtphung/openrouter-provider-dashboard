# Provider Acceleration dashboard (prototype)

By David T Phung for the OpenRouter Scaled Partner Development Manager role. Not affiliated with or endorsed by OpenRouter.

Pages:
- `index.html` live provider dashboard
- `agent.html` Provider Scout: a browser agent that pulls live OpenRouter data, runs the playbook's plays (Model Gap, Early Warning, Quality Clearance, Cache Uplift), weights them by weekly requests from the crawler, and writes this week's call list. Optional Q&A through OpenRouter with the visitor's own key, held in memory only
- `playbook.html` the Provider Acceleration Playbook

Static site, no build step. Plain HTML and ES modules.

- `index.html`, `styles.css`, `js/` the app
- `data/sample-snapshot.json` frozen snapshot (Dec 3, 2026, 5:28 PM PST) used as fallback and by the Sample toggle
- `tools/make_sample.py` rebuilds the snapshot from the raw pulls in `../data/`
- `tools/crawl.py` server-side crawler (stdlib only). Writes `data/latest-usage.json` and dated `data/history/*.json`
- `.github/workflows/crawl.yml` runs the crawler every 6 hours and on demand, commits the snapshots
- `js/growth.js` the Growth and overlooked tab
- `tools/shots.py URL OUTDIR` mobile (390x844) and desktop (1440x900) screenshots plus overflow and tap target checks
- `tools/check.py URL [shot-prefix]` Playwright check that live mode fetches from openrouter.ai

Live mode calls `https://openrouter.ai/api/v1/models`, `/providers` and `/models/{id}/endpoints` straight from the browser (OpenRouter sends `access-control-allow-origin: *`).
Run locally: `python3 -m http.server 8765` in this folder.

Tiers, priorities, price index and the price cocktail rule are EXAMPLE logic from the playbook. Null API fields (TTFT, throughput) are shown as GAP.

Usage data (tokens, week over week change, request counts, p50 speed, top apps, task spend) comes from the crawler, which reads the public rankings page. The browser reads it from raw.githubusercontent.com first, then from the same origin. Growth between snapshots stays GAP until history has 2 or more snapshots.
