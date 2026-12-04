# Provider Acceleration dashboard (prototype)

Static site, no build step. Plain HTML and ES modules.

- `index.html`, `styles.css`, `js/` the app
- `data/sample-snapshot.json` frozen snapshot (Dec 3, 2026, 5:28 PM PST) used as fallback and by the Sample toggle
- `tools/make_sample.py` rebuilds the snapshot from the raw pulls in `../data/`
- `tools/check.py URL [shot-prefix]` Playwright check that live mode fetches from openrouter.ai

Live mode calls `https://openrouter.ai/api/v1/models`, `/providers` and `/models/{id}/endpoints` straight from the browser (OpenRouter sends `access-control-allow-origin: *`).
Run locally: `python3 -m http.server 8765` in this folder.

Tiers, priorities, price index and the price cocktail rule are EXAMPLE logic from the playbook. Null API fields (TTFT, throughput) are shown as GAP.
