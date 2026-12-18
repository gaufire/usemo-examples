#!/usr/bin/env python3
"""Starter 06: Identity-locked corporate headshots using Python 3 stdlib only (no pip).

Flow:
1. GET  /api/v1/whoami             (verify workspace and credit balance)
2. POST /api/v1/image/profile-pic  (submit with X-Idempotency-Key; 5 cr, $0 on gate fail)
3. GET  /api/v1/jobs/{job_id}      (bounded poll to terminal status)
4. GET  /api/v1/assets/{asset_id}  (mint fresh signed URL; never invent CDN URLs)
5. Download portrait PNG without sending X-API-Key to the CDN host
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any

DEFAULT_BASE = "https://api.usemo.com"


def api_request(
    base_url: str,
    api_key: str,
    method: str,
    path: str,
    payload: dict[str, Any] | None = None,
    idempotency_key: str | None = None,
    timeout: int = 60,
) -> dict[str, Any]:
    url = f"{base_url.rstrip('/')}{path}"
    headers = {
        "Accept": "application/json",
        "X-API-Key": api_key,
        "User-Agent": "usemo-examples-python/0.1.0",
    }
    data: bytes | None = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    if idempotency_key:
        headers["X-Idempotency-Key"] = idempotency_key

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code} on {method} {path}: {body}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Network error on {method} {path}: {exc.reason}") from exc


def is_real_https_url(value: str) -> bool:
    parsed = urllib.parse.urlparse(value.strip())
    return (
        parsed.scheme == "https"
        and bool(parsed.hostname)
        and not parsed.hostname.endswith(".example")
    )


def download_public_asset(signed_url: str, destination: Path, timeout: int = 120) -> Path:
    parsed = urllib.parse.urlparse(signed_url)
    if parsed.scheme != "https":
        raise ValueError("Refusing to download from a non-HTTPS asset URL.")

    # Never forward X-API-Key to media CDN hosts.
    req = urllib.request.Request(
        signed_url,
        headers={"User-Agent": "usemo-examples-python/0.1.0"},
        method="GET",
    )
    destination.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = destination.with_name(f".{destination.name}.{uuid.uuid4().hex}.part")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp, tmp_path.open("wb") as handle:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                handle.write(chunk)
        tmp_path.replace(destination)
        return destination
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate an identity-locked corporate headshot via UseMo (5 cr, $0 on gate fail)."
    )
    parser.add_argument(
        "--photo-url",
        default=os.environ.get("USEMO_PHOTO_URL", ""),
        help="Public HTTPS URL of a consented adult source face photo.",
    )
    parser.add_argument(
        "--style",
        default="corporate",
        choices=["corporate", "studio", "outdoor", "creative"],
        help="Headshot style preset (default: corporate).",
    )
    parser.add_argument(
        "--background",
        default=None,
        help="Optional background override (e.g. 'softly blurred modern glass office').",
    )
    parser.add_argument("--out", default="./corporate-headshot.png", help="Output PNG file path.")
    parser.add_argument("--poll-interval", type=int, default=4, help="Seconds between job polls.")
    parser.add_argument("--max-wait", type=int, default=180, help="Maximum seconds to wait.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Check whoami and print payload + X-Idempotency-Key without spending credits.",
    )
    return parser.parse_args()


def main() -> int:
    api_key = os.environ.get("USEMO_API_KEY", "").strip()
    if not api_key:
        print(
            "Set USEMO_API_KEY (create a key at https://app.usemo.com/settings).",
            file=sys.stderr,
        )
        return 1

    base_url = os.environ.get("USEMO_API_BASE", DEFAULT_BASE)
    args = parse_args()

    # 1. Pre-flight workspace & credit check
    who = api_request(base_url, api_key, "GET", "/api/v1/whoami")
    workspace = (who.get("workspace") or {}).get("name") or who.get("workspace_id") or "unknown"
    credits = (who.get("billing") or {}).get("credits_remaining", who.get("credits_remaining", "unknown"))
    print(f"Workspace: {workspace} | Credits remaining: {credits}")
    print("Cost note: Corporate headshot costs 5 cr (~$0.13; 30 headshots on Free 150 cr, plus one free pack on Free); $0 on gate fail.")

    idempotency_key = str(uuid.uuid4())
    payload: dict[str, Any] = {
        "photo_url": args.photo_url or "<YOUR_CONSENTED_ADULT_PHOTO_HTTPS_URL>",
        "style": args.style,
    }
    if args.background:
        payload["background"] = args.background

    if args.dry_run:
        print("\nDry run complete ($0 spent).")
        print(
            json.dumps(
                {
                    "method": "POST",
                    "path": "/api/v1/image/profile-pic",
                    "idempotency_key": idempotency_key,
                    "body": payload,
                },
                indent=2,
            )
        )
        print("Note: AI portraits are for professional profiles only, not government IDs or passports.")
        return 0

    if not is_real_https_url(args.photo_url):
        print(
            "Provide a real, consented adult photo HTTPS URL via --photo-url (or USEMO_PHOTO_URL). "
            "Never substitute invented URLs.",
            file=sys.stderr,
        )
        return 2

    # 2. Submit idempotent headshot generation job
    print(f"Submitting POST /api/v1/image/profile-pic (style={args.style}) with X-Idempotency-Key={idempotency_key}...")
    submission = api_request(
        base_url,
        api_key,
        "POST",
        "/api/v1/image/profile-pic",
        payload=payload,
        idempotency_key=idempotency_key,
    )
    job_id = submission.get("job_id") or (submission.get("job") or {}).get("job_id")
    if not job_id:
        raise RuntimeError(f"Missing job_id in response: {submission}")

    # 3. Poll GET /api/v1/jobs/{job_id} until terminal state
    print(f"Queued job_id={job_id}. Polling GET /api/v1/jobs/{job_id}...")
    deadline = time.monotonic() + args.max_wait
    job: dict[str, Any] = {}
    while time.monotonic() < deadline:
        job = api_request(base_url, api_key, "GET", f"/api/v1/jobs/{urllib.parse.quote(str(job_id))}")
        status = job.get("status")
        print(f"  status={status}")
        if status == "completed":
            break
        if status in {"failed", "cancelled", "canceled"}:
            print(
                f"Job {job_id} ended with status={status} ($0 charged on gate failure): {job.get('error')}",
                file=sys.stderr,
            )
            return 4
        time.sleep(args.poll_interval)
    else:
        print(
            f"Job {job_id} is still running. Do not resubmit blindly; resume polling GET /api/v1/jobs/{job_id}.",
            file=sys.stderr,
        )
        return 3

    # 4. Mint a fresh signed URL from asset_id (never invent CDN URLs)
    asset_ids = job.get("asset_ids") or []
    result_assets = job.get("result_assets") or []
    asset_id = asset_ids[0] if asset_ids else (result_assets[0].get("id") if result_assets else None)

    download_url: str | None = None
    if asset_id:
        asset = api_request(base_url, api_key, "GET", f"/api/v1/assets/{urllib.parse.quote(str(asset_id))}")
        download_url = asset.get("url") or asset.get("download_url")
        print(f"Persisted asset_id={asset_id}")

    if not download_url:
        urls = job.get("result_urls") or []
        download_url = urls[0] if urls else None

    if not download_url:
        raise RuntimeError(f"Job {job_id} completed without a downloadable URL: {job}")

    # 5. Download PNG without sending X-API-Key to CDN
    saved = download_public_asset(download_url, Path(args.out))
    print(f"Saved corporate headshot to {saved.resolve()}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as err:
        print(str(err), file=sys.stderr)
        raise SystemExit(1)
