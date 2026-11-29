import { randomUUID } from 'node:crypto';
import { UseMoClient, UseMoError } from '@usemo.com/sdk';

interface TalkingHeadRequestBody {
  face_image_url?: string;
  lines?: string[];
  voice_id?: string;
  aspect_ratio?: '16:9' | '9:16' | '1:1';
  dryRun?: boolean;
  idempotency_key?: string;
}

function getClient(): UseMoClient {
  const apiKey = process.env.USEMO_API_KEY;
  if (!apiKey) {
    throw new UseMoError(
      'authentication_required',
      'USEMO_API_KEY is not set on the server. Create a key at https://app.usemo.com/settings.',
    );
  }
  return new UseMoClient({
    apiKey,
    baseUrl: process.env.USEMO_API_BASE || 'https://api.usemo.com',
  });
}

function isValidHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.hostname.endsWith('.example');
  } catch {
    return false;
  }
}

/**
 * POST /api/talking-head
 *
 * Pre-flights GET /api/v1/whoami, quotes via POST /api/v1/video/talking-head/quote
 * when dryRun is true, or submits an idempotent POST /api/v1/video/talking-head job.
 * Credit note: 150 cr per 15 seconds of speech, rounded up; the quote is the most a render
 * charges; $0 charged when quality gates reject.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const client = getClient();
    const body = (await request.json()) as TalkingHeadRequestBody;

    const lines = Array.isArray(body.lines)
      ? body.lines.map((line) => String(line).trim()).filter(Boolean)
      : [];
    if (lines.length < 1 || lines.length > 6) {
      return Response.json(
        { error: 'Provide between 1 and 6 spoken lines in `lines`.' },
        { status: 400 },
      );
    }

    // No voice_id: the API matches a voice to the face.
    const voiceId = body.voice_id || undefined;
    const aspectRatio = body.aspect_ratio || '16:9';

    // 1. Always verify active workspace and credit posture before spending credits.
    const whoami = await client.run('account whoami');

    // 2. Always quote first on dry-run so callers can inspect the speech length and credits at $0.
    const quotePayload: Record<string, unknown> = {
      lines,
      ...(voiceId ? { voice_id: voiceId } : {}),
      aspect_ratio: aspectRatio,
      ...(isValidHttpsUrl(body.face_image_url) ? { face_image_url: body.face_image_url } : {}),
    };

    if (body.dryRun) {
      const quote = await client.request('POST', '/api/v1/video/talking-head/quote', {
        body: quotePayload,
      });
      return Response.json({
        dry_run: true,
        workspace: whoami.workspace ?? null,
        billing: whoami.billing ?? null,
        quote,
        note: 'No credits spent. Re-send with dryRun: false and a consented adult HTTPS face_image_url to render (150 cr per 15 seconds of speech, never more than the quote; $0 on gate fail).',
      });
    }

    if (!isValidHttpsUrl(body.face_image_url)) {
      return Response.json(
        {
          error:
            'Provide a real, consented adult portrait HTTPS URL in `face_image_url`. Never invent placeholder CDN URLs.',
        },
        { status: 400 },
      );
    }

    // 3. Submit with a deterministic X-Idempotency-Key (UUIDv4, honored for 24h).
    const idempotencyKey =
      typeof body.idempotency_key === 'string' && body.idempotency_key.trim()
        ? body.idempotency_key.trim()
        : randomUUID();

    const submission = await client.request('POST', '/api/v1/video/talking-head', {
      idempotencyKey,
      body: {
        face_image_url: body.face_image_url,
        lines,
        ...(voiceId ? { voice_id: voiceId } : {}),
        aspect_ratio: aspectRatio,
      },
    });

    const jobId = submission.job_id || submission.job?.job_id;
    return Response.json(
      {
        job_id: jobId,
        status: submission.status || 'queued',
        idempotency_key: idempotencyKey,
        poll_path: jobId ? `/api/talking-head?job_id=${encodeURIComponent(String(jobId))}` : null,
        workspace: whoami.workspace ?? null,
        billing: whoami.billing ?? null,
        credit_policy: 'Failed quality-gate renders are refunded automatically at $0.',
      },
      { status: 202 },
    );
  } catch (error) {
    if (error instanceof UseMoError) {
      const status = typeof error.details?.status === 'number' ? error.details.status : 500;
      return Response.json(error.toJSON(), { status });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : 'Unexpected server error.' },
      { status: 500 },
    );
  }
}

/**
 * GET /api/talking-head?job_id=<uuid>
 *
 * Polls GET /api/v1/jobs/{job_id}. When completed and asset_id is present,
 * refreshes a signed download URL via GET /api/v1/assets/{asset_id}.
 */
export async function GET(request: Request): Promise<Response> {
  try {
    const client = getClient();
    const { searchParams } = new URL(request.url);
    const jobId = searchParams.get('job_id')?.trim();
    if (!jobId) {
      return Response.json({ error: 'Query parameter `job_id` is required.' }, { status: 400 });
    }

    const job = await client.run('jobs get', { job_id: jobId });
    const assetId =
      job.asset_ids?.[0] || job.result_assets?.[0]?.id || job.result_assets?.[0]?.asset_id || null;

    let refreshedAsset: Record<string, unknown> | null = null;
    if (job.status === 'completed' && typeof assetId === 'string' && assetId) {
      refreshedAsset = await client.run('assets get', { asset_id: assetId });
    }

    return Response.json({
      job_id: jobId,
      status: job.status,
      asset_id: assetId,
      result_urls: job.result_urls ?? [],
      refreshed_asset: refreshedAsset,
      error: job.error ?? null,
    });
  } catch (error) {
    if (error instanceof UseMoError) {
      const status = typeof error.details?.status === 'number' ? error.details.status : 500;
      return Response.json(error.toJSON(), { status });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : 'Unexpected server error.' },
      { status: 500 },
    );
  }
}
