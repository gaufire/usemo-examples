# Starter 01: Talking-Head Video (Next.js App Router + Node 20)

Scripted multi-shot talking-head video (`POST /api/v1/video/talking-head`) with quote dry-run (`POST /api/v1/video/talking-head/quote`), `GET /api/v1/whoami` pre-flight check, `X-Idempotency-Key`, and server-side job polling (`GET /api/v1/jobs/{job_id}`).

## Credit Cost & Quality Gate

- **Estimated cost:** `150 cr` (~$3.75 per talking-head video; more than the Free tier's `100 cr`, so use Creator or higher). Always run `/video/talking-head/quote` first to inspect shot count and estimated cost.
- **Failed renders:** `$0` charged when automated identity or lip-sync quality gates reject a render.
- **Async behavior:** Video rendering runs asynchronously. Poll `GET /api/v1/jobs/{job_id}` until `completed`, `failed`, or `cancelled`.

## Files

- `app/api/talking-head/route.ts` - Next.js App Router `POST` (quote or submit) and `GET` (poll job + refresh asset URL) route handler. Keeps `USEMO_API_KEY` strictly server-side.
- `scripts/demo.mjs` - Standalone Node 20+ script (zero `npm install` required) to test `whoami`, quote, submission, and polling from your terminal.

## Quick Run (Standalone Demo, Zero Install)

```bash
export USEMO_API_KEY="usemo_..."

# 1. Safe dry-run: calls GET /api/v1/whoami and POST /api/v1/video/talking-head/quote ($0 spent)
node examples/01-talking-head-nextjs/scripts/demo.mjs --dry-run

# 2. Live paid render with your own consented adult face photo HTTPS URL
node examples/01-talking-head-nextjs/scripts/demo.mjs \
  --face-image-url "https://your-host.example/consented-presenter.jpg" \
  --voice-id onyx \
  --aspect-ratio 16:9
```

## Using the Next.js Route Handler

```bash
cd examples/01-talking-head-nextjs
npm install
export USEMO_API_KEY="usemo_..."
npm run dev
```

Quote dry-run:

```bash
curl -sS -X POST http://localhost:3000/api/talking-head \
  -H "Content-Type: application/json" \
  -d '{
    "dryRun": true,
    "lines": [
      "Welcome to our Q4 product update.",
      "Every render runs automated identity and lip-sync checks before delivery."
    ],
    "voice_id": "onyx",
    "aspect_ratio": "16:9"
  }'
```

Submit render (returns `job_id` and `idempotency_key`):

```bash
curl -sS -X POST http://localhost:3000/api/talking-head \
  -H "Content-Type: application/json" \
  -d '{
    "face_image_url": "https://your-host.example/consented-presenter.jpg",
    "lines": [
      "Welcome to our Q4 product update.",
      "Every render runs automated identity and lip-sync checks before delivery."
    ],
    "voice_id": "onyx",
    "aspect_ratio": "16:9"
  }'
```

Poll job status:

```bash
curl -sS "http://localhost:3000/api/talking-head?job_id=<JOB_ID>"
```

## Reference

- Canonical Agent Job Router: [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
