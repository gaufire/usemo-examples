# Starter 03: Quality-Gated Product Photos (Zero-Dependency Python 3)

Generate a quality-gated product photo via `POST /api/v1/generate` using Python 3 standard library only (`urllib.request`, zero `pip install` required), then poll `GET /api/v1/jobs/{job_id}` and download the resulting PNG without leaking `X-API-Key` to the media host.

## Credit Cost & Quality Gate

- **Cost:** `4 cr` (~$0.10) per quality-gated image (25 images on the Free tier `100 cr`).
- **Failed renders:** `$0` charged automatically when realism, anatomy, or text-legibility gates reject a render.

## Run (Zero `pip install`)

```bash
export USEMO_API_KEY="usemo_..."

# 1. Safe dry-run (checks GET /api/v1/whoami and prints request + X-Idempotency-Key; $0 spent)
python3 examples/03-product-photos-python/generate_product_photo.py --dry-run

# 2. Generate and download PNG (4 cr; $0 on gate fail)
python3 examples/03-product-photos-python/generate_product_photo.py \
  --prompt "Matte ceramic pour-over coffee dripper on a brushed walnut counter, soft morning window light from the left, subtle wood grain texture, 50mm studio product photograph" \
  --aspect-ratio 1:1 \
  --out ./product-photo.png
```

## Reliability Patterns Shown

- Pre-flights `GET /api/v1/whoami` to inspect workspace and remaining credits.
- Sends a unique `X-Idempotency-Key` (`uuid.uuid4()`) on `POST /api/v1/generate`.
- Polls `GET /api/v1/jobs/{job_id}` in a bounded loop and prints a resume instruction on timeout instead of resubmitting.
- Calls `GET /api/v1/assets/{asset_id}` to mint a fresh signed URL and downloads without sending `X-API-Key` to the CDN host.

## Reference

- Canonical Agent Job Router: [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
