# Starter 05: Website URL to Brand-Grounded Video (TypeScript + `@usemo.com/sdk@0.1.1`)

Extract brand context (offer, audience, tone) from a website URL via `POST /api/v1/context/sources/website`, inspect the profile via `GET /api/v1/context/profile`, and create a brand-grounded video via `POST /api/v1/video/create` using `@usemo.com/sdk@0.1.1`.

## Credit Cost & Quality Gate

- **Cost:** Context extraction + `150 cr` (~$3.75) for the video render; `$0` charged automatically on quality-gate failures.
- **Storyboard grounding:** Use `--plan-only` (`POST /api/v1/video/storyboard`) to inspect the grounded storyboard before spending render credits. If a synchronous plan returns `shippable: false`, no render credits are spent; refine the brief or brand context first.

## Setup & Run

```bash
cd examples/05-url-to-video-ts
npm install
export USEMO_API_KEY="usemo_..."

# 1. Safe dry-run: checks whoami and previews both brand-learn and video-create payloads ($0 spent)
npm run start -- --url https://your-company.example --dry-run

# 2. Ground Brand Hub from URL and generate storyboard plan only (no render spend)
npm run start -- --url https://your-company.example --plan-only

# 3. Full URL-to-video run (learns website -> reads brand context -> renders grounded video)
npm run start -- \
  --url https://your-company.example \
  --ask "30-second product overview for operations teams highlighting our core workflow"
```

## Reliability Patterns Shown

- Calls `client.run('account whoami')` first to check workspace and remaining credits.
- Sends separate UUIDv4 `idempotency_key` values for brand ingestion and video creation.
- Polls `GET /api/v1/jobs/{job_id}` until terminal status for both async steps.
- Handles `shippable: false` grounding blocks explicitly and resolves signed asset URLs via `GET /api/v1/assets/{asset_id}`.

## Reference

- Canonical Agent Job Router: [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
