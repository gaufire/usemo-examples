import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { UseMoClient, UseMoError } from '@usemo.com/sdk';

type SwapMode = 'gif' | 'meme';

interface CliArgs {
  mode: SwapMode;
  sourceFaceUrl: string;
  targetUrl: string;
  memeName?: string;
  consentConfirmed: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    mode: 'gif',
    sourceFaceUrl: process.env.USEMO_SOURCE_FACE_URL?.trim() || '',
    targetUrl: process.env.USEMO_TARGET_MEDIA_URL?.trim() || '',
    memeName: undefined,
    consentConfirmed: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--consent-confirmed') args.consentConfirmed = true;
    else if (token === '--mode' && argv[i + 1]) {
      const value = argv[++i];
      if (value !== 'gif' && value !== 'meme') {
        throw new Error(`Invalid --mode "${value}". Use "gif" (25 cr) or "meme" (1.5 cr).`);
      }
      args.mode = value;
    } else if (token === '--source-face-url' && argv[i + 1]) args.sourceFaceUrl = argv[++i];
    else if (token === '--target-url' && argv[i + 1]) args.targetUrl = argv[++i];
    else if (token === '--meme-name' && argv[i + 1]) args.memeName = argv[++i];
  }
  return args;
}

function isRealHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.hostname.endsWith('.example');
  } catch {
    return false;
  }
}

async function pollJobById(
  client: UseMoClient,
  jobId: string,
  maxWaitSec = 240,
  intervalSec = 5,
): Promise<Record<string, any>> {
  const deadline = Date.now() + maxWaitSec * 1000;
  while (Date.now() < deadline) {
    const job = await client.run('jobs get', { job_id: jobId });
    console.log(`  [job ${jobId}] status=${job.status}`);
    if (job.status === 'completed') return job;
    if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'canceled') {
      throw new Error(`Job ${jobId} ended with status=${job.status} ($0 charged on gate failure).`);
    }
    await delay(intervalSec * 1000);
  }
  throw new Error(
    `Timed out waiting for job ${jobId}. Remote job is still running; resume polling GET /api/v1/jobs/${jobId} instead of resubmitting.`,
  );
}

async function main(): Promise<void> {
  const apiKey = process.env.USEMO_API_KEY?.trim();
  if (!apiKey) {
    console.error('Set USEMO_API_KEY (create a key at https://app.usemo.com/settings).');
    process.exit(1);
  }

  const args = parseArgs(process.argv.slice(2));
  const client = new UseMoClient({
    apiKey,
    baseUrl: process.env.USEMO_API_BASE || 'https://api.usemo.com',
  });

  // 1. Pre-flight workspace & credit check
  const whoami = await client.run('account whoami');
  const workspaceName = whoami.workspace?.name || whoami.workspace_id || 'unknown';
  const credits = whoami.billing?.credits_remaining ?? whoami.credits_remaining ?? 'unknown';
  console.log(`Workspace: ${workspaceName} | Credits remaining: ${credits}`);
  console.log(
    args.mode === 'gif'
      ? 'Cost note: Consented GIF face swap costs 25 cr (~$0.63); $0 on gate failure.'
      : 'Cost note: Consented meme face swap costs 1.5 cr (~$0.04); $0 on gate failure.',
  );

  // 2. Fail closed unless adult likeness authorization is explicitly confirmed.
  // On the REST API, omitting `consent_confirmed: true` returns HTTP 422 fail-closed.
  if (!args.consentConfirmed) {
    console.error(
      'Consent refusal: pass --consent-confirmed only after obtaining explicit permission from the depicted adult. ' +
        'Requests without consent_confirmed: true are rejected fail-closed with HTTP 422 ($0 charged).',
    );
    process.exit(2);
  }

  const idempotencyKey = randomUUID();
  const command = args.mode === 'gif' ? 'videos gif-face-swap' : 'images meme-face-swap';

  const previewSource = args.sourceFaceUrl || 'https://example.com/consented-adult-face.jpg';
  const previewTarget =
    args.targetUrl ||
    (args.mode === 'gif'
      ? 'https://example.com/reaction.gif'
      : 'https://example.com/meme-template.jpg');

  const payload: Record<string, unknown> =
    args.mode === 'gif'
      ? {
          source_face_url: previewSource,
          gif_url: previewTarget,
          consent_confirmed: true,
          idempotency_key: idempotencyKey,
        }
      : {
          source_face_url: previewSource,
          meme_template_url: previewTarget,
          consent_confirmed: true,
          caption: Boolean(args.memeName),
          ...(args.memeName ? { meme_name: args.memeName } : {}),
          idempotency_key: idempotencyKey,
        };

  if (args.dryRun) {
    const preview = await client.run(command, payload, { dryRun: true });
    console.log('\nDry-run preview ($0 spent):', JSON.stringify(preview, null, 2));
    console.log(
      'Policy reminder: Omitting consent_confirmed: true returns HTTP 422 from UseMo API.',
    );
    return;
  }

  if (!isRealHttpsUrl(args.sourceFaceUrl) || !isRealHttpsUrl(args.targetUrl)) {
    console.error(
      'Provide real HTTPS URLs for both --source-face-url and --target-url. Never invent placeholder CDN URLs.',
    );
    process.exit(2);
  }

  // 3. Submit idempotent consented swap request
  console.log(`Submitting ${command} with consent_confirmed=true and X-Idempotency-Key=${idempotencyKey}...`);
  const receipt = await client.run(command, payload);
  const jobId = receipt.job_id || receipt.job?.job_id;
  if (!jobId) {
    throw new Error(`No job_id returned by ${command}: ${JSON.stringify(receipt)}`);
  }

  // 4. Poll GET /api/v1/jobs/{job_id} and refresh signed asset URL via GET /api/v1/assets/{asset_id}
  const job = await pollJobById(client, String(jobId));
  const assetId =
    job.asset_ids?.[0] || job.result_assets?.[0]?.id || job.result_assets?.[0]?.asset_id || null;
  const asset = assetId ? await client.run('assets get', { asset_id: assetId }) : null;

  console.log(
    '\nCompleted consented face swap:',
    JSON.stringify(
      {
        mode: args.mode,
        job_id: jobId,
        asset_id: assetId,
        download_url: asset?.url || asset?.download_url || job.result_urls?.[0] || null,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  if (error instanceof UseMoError) {
    if (error.details?.status === 422) {
      console.error('UseMo rejected this request with HTTP 422 (missing/invalid consent or policy check).');
    }
    console.error(JSON.stringify(error.toJSON(), null, 2));
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
});
