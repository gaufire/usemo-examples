# Starter 06: Identity-Locked Corporate Headshots (Zero-Dependency Python 3)

Generate an identity-locked `corporate` headshot via `POST /api/v1/image/profile-pic` using Python 3 standard library only (`urllib.request`, zero `pip install` required), then poll `GET /api/v1/jobs/{job_id}`, mint a fresh signed download URL via `GET /api/v1/assets/{asset_id}`, and save the portrait locally.

## Credit Cost & Appropriate Use

- **Cost:** `5 cr` (~$0.13) per headshot (20 headshots on the Free tier `100 cr`).
- **Failed renders:** `$0` charged automatically when realism or identity quality gates reject a render.
- **Policy boundary:** Use only a consented adult photograph. AI-generated portraits are for professional profiles (LinkedIn, company team pages, speaker bios) and must not be used for government IDs, passports, or biometric verification.

## Run (Zero `pip install`)

```bash
export USEMO_API_KEY="usemo_..."

# 1. Safe dry-run (checks GET /api/v1/whoami and previews request + X-Idempotency-Key; $0 spent)
python3 examples/06-corporate-headshots-python/generate_headshot.py --dry-run

# 2. Live render using your own consented adult photo HTTPS URL (5 cr; $0 on gate fail)
python3 examples/06-corporate-headshots-python/generate_headshot.py \
  --photo-url "https://your-host.example/consented-selfie.jpg" \
  --style corporate \
  --out ./corporate-headshot.png
```

## Reliability Patterns Shown

- Pre-flights `GET /api/v1/whoami` to verify workspace and remaining credits.
- Refuses to invent or substitute a fake `photo_url` for live runs.
- Sends a unique `X-Idempotency-Key` (`uuid.uuid4()`) on `POST /api/v1/image/profile-pic`.
- Polls `GET /api/v1/jobs/{job_id}` in a bounded loop and downloads the portrait without sending `X-API-Key` to the media host.

## Reference

- Canonical Agent Job Router: [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
