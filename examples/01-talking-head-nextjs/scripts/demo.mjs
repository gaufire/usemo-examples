#!/usr/bin/env node
/**
 * Standalone talking-head video starter (Node 20+ ESM, zero npm dependencies).
 *
 * Workflow:
 * 1. GET  /api/v1/whoami                    (verify workspace + credit balance)
 * 2. POST /api/v1/video/talking-head/quote  (estimated speech seconds & binding credit quote)
 * 3. POST /api/v1/video/talking-head        (submit with X-Idempotency-Key)
 * 4. GET  /api/v1/jobs/{job_id}             (bounded polling to terminal state)
 * 5. GET  /api/v1/assets/{asset_id}         (mint fresh signed URL; never invent CDN URLs)
 *
 * Credit cost: 150 cr per 15 seconds of speech, rounded up ($0 on automated quality-gate failure).
 */

import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const API_BASE = (process.env.USEMO_API_BASE || 'https://api.usemo.com').replace(/\/+$/, '');
const API_KEY = process.env.USEMO_API_KEY?.trim();

function parseArgs(argv) {
  const args = {
    dryRun: false,
    faceImageUrl: process.env.USEMO_FACE_IMAGE_URL || '',
    voiceId: '',
    aspectRatio: '16:9',
    lines: [
      'Here is a quick status update on our Q4 release.',
      'Every render passes automated identity and lip-sync checks before shipping.',
    ],
    pollIntervalSec: 5,
    maxWaitSec: 300,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--face-image-url' && argv[i + 1]) args.faceImageUrl = argv[++i];
    else if (token === '--voice-id' && argv[i + 1]) args.voiceId = argv[++i];
    else if (token === '--aspect-ratio' && argv[i + 1]) args.aspectRatio = argv[++i];
    else if (token === '--line' && argv[i + 1]) {
      if (args.customLines !== true) {
        args.lines = [];
        args.customLines = true;
      }
      args.lines.push(argv[++i]);
    } else if (token === '--help' || token === '-h') {
      console.log(`Usage:
  node scripts/demo.mjs --dry-run
  node scripts/demo.mjs --face-image-url https://your-host/presenter.jpg [--voice-id <voice>] [--aspect-ratio 16:9] [--line "Line 1"]`);
      process.exit(0);
    }
  }
  return args;
}

async function apiRequest(method, path, { body, idempotencyKey } = {}) {
  const headers = {
    Accept: 'application/json',
    'X-API-Key': API_KEY,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['X-Idempotency-Key'] = idempotencyKey;

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} on ${method} ${path}: ${JSON.stringify(data)}`);
  }
  return data;
}

function isRealHttpsUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.hostname.endsWith('.example');
  } catch {
    return false;
  }
}

async function main() {
  if (!API_KEY) {
    console.error('Set USEMO_API_KEY (create a key at https://app.usemo.com/settings).');
    process.exit(1);
  }

  const args = parseArgs(process.argv.slice(2));

  // 1. Pre-flight whoami check
  const whoami = await apiRequest('GET', '/api/v1/whoami');
  const workspaceName = whoami.workspace?.name || whoami.workspace_id || 'unknown';
  const credits = whoami.billing?.credits_remaining ?? whoami.credits_remaining ?? 'unknown';
  console.log(`Workspace: ${workspaceName} | Credits remaining: ${credits}`);
  console.log(
    'Cost note: 150 cr per 15 seconds of speech (~$3.75 per 150 cr); the quote is the most you pay; $0 charged on gate failure.',
  );

  // 2. Quote first via POST /api/v1/video/talking-head/quote
  const quotePayload = {
    lines: args.lines,
    ...(args.voiceId ? { voice_id: args.voiceId } : {}),
    aspect_ratio: args.aspectRatio,
    ...(isRealHttpsUrl(args.faceImageUrl) ? { face_image_url: args.faceImageUrl } : {}),
  };
  const quote = await apiRequest('POST', '/api/v1/video/talking-head/quote', { body: quotePayload });
  console.log('Quote response:', JSON.stringify(quote, null, 2));

  const idempotencyKey = randomUUID();
  if (args.dryRun) {
    console.log('\nDry run complete ($0 spent). Generated X-Idempotency-Key:', idempotencyKey);
    console.log('Pass --face-image-url <https-url> without --dry-run to submit a paid render.');
    return;
  }

  if (!isRealHttpsUrl(args.faceImageUrl)) {
    console.error(
      'Missing --face-image-url (or USEMO_FACE_IMAGE_URL). Supply a real, consented adult portrait HTTPS URL.',
    );
    process.exit(2);
  }

  // 3. Submit idempotent talking-head render
  const submitBody = {
    face_image_url: args.faceImageUrl,
    lines: args.lines,
    ...(args.voiceId ? { voice_id: args.voiceId } : {}),
    aspect_ratio: args.aspectRatio,
  };
  console.log(`Submitting talking-head job with X-Idempotency-Key=${idempotencyKey}...`);
  const submission = await apiRequest('POST', '/api/v1/video/talking-head', {
    body: submitBody,
    idempotencyKey,
  });

  const jobId = submission.job_id || submission.job?.job_id;
  if (!jobId) {
    throw new Error(`No job_id returned by API: ${JSON.stringify(submission)}`);
  }
  console.log(`Queued job_id=${jobId}. Polling GET /api/v1/jobs/${jobId}...`);

  // 4. Bounded async polling by job_id
  const deadline = Date.now() + args.maxWaitSec * 1000;
  let job;
  while (Date.now() < deadline) {
    job = await apiRequest('GET', `/api/v1/jobs/${encodeURIComponent(jobId)}`);
    console.log(`  status=${job.status}`);
    if (job.status === 'completed') break;
    if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'canceled') {
      throw new Error(
        `Job ${jobId} ended with status=${job.status} ($0 charged on gate failure): ${JSON.stringify(job.error || job)}`,
      );
    }
    await delay(args.pollIntervalSec * 1000);
  }

  if (!job || job.status !== 'completed') {
    console.log(
      `Job ${jobId} is still running. Do NOT resubmit blindly; resume polling GET /api/v1/jobs/${jobId}.`,
    );
    process.exit(3);
  }

  // 5. Refresh signed URL from asset_id (never invent CDN URLs)
  const assetId = job.asset_ids?.[0] || job.result_assets?.[0]?.id || job.result_assets?.[0]?.asset_id;
  if (assetId) {
    const asset = await apiRequest('GET', `/api/v1/assets/${encodeURIComponent(assetId)}`);
    console.log('Completed asset:', JSON.stringify({ asset_id: assetId, asset }, null, 2));
  } else {
    console.log('Completed job:', JSON.stringify({ job_id: jobId, result_urls: job.result_urls || [] }, null, 2));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
