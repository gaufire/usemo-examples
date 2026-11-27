import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { UseMoClient, UseMoError } from '@usemo.com/sdk';

interface CliArgs {
  url: string;
  ask: string;
  planOnly: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    url: process.env.USEMO_BRAND_URL?.trim() || '',
    ask: '30-second product explainer grounded in our website offering, audience, and tone',
    planOnly: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--plan-only') args.planOnly = true;
    else if (token === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (token === '--ask' && argv[i + 1]) args.ask = argv[++i];
  }
  return args;
}

function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function pollJobById(
  client: UseMoClient,
  jobId: string,
  maxWaitSec = 360,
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
  const targetUrl = args.url || (args.dryRun ? 'https://example.com' : '');
  if (!isValidHttpsUrl(targetUrl)) {
    console.error('Provide a website URL via --url https://your-site.com (or USEMO_BRAND_URL).');
    process.exit(2);
  }

  const client = new UseMoClient({
    apiKey,
    baseUrl: process.env.USEMO_API_BASE || 'https://api.usemo.com',
  });

  // 1. Pre-flight workspace & credit check
  const whoami = await client.run('account whoami');
  const workspaceName = whoami.workspace?.name || whoami.workspace_id || 'unknown';
  const credits = whoami.billing?.credits_remaining ?? whoami.credits_remaining ?? 'unknown';
  console.log(`Workspace: ${workspaceName} | Credits remaining: ${credits}`);
  console.log('Cost note: Context extraction + 100 cr video render ($0 charged on gate failure).');

  const learnKey = randomUUID();
  const videoKey = randomUUID();

  if (args.dryRun) {
    const learnPreview = await client.run(
      'brand learn',
      { url: targetUrl, idempotency_key: learnKey },
      { dryRun: true },
    );
    const videoPreview = await client.run(
      'videos create',
      { ask: args.ask, async_plan: true, idempotency_key: videoKey },
      { dryRun: true },
    );
    console.log('\nDry-run preview ($0 spent):', JSON.stringify({ learnPreview, videoPreview }, null, 2));
    return;
  }

  // 2. Ground Brand Hub from website URL
  console.log(`Learning brand context from ${targetUrl} (X-Idempotency-Key=${learnKey})...`);
  const learnResult = await client.run('brand learn', {
    url: targetUrl,
    idempotency_key: learnKey,
  });
  const learnJobId = learnResult.job_id || learnResult.job?.job_id;
  if (learnJobId) {
    await pollJobById(client, String(learnJobId), 180, 4);
  }

  // 3. Read grounded brand profile
  const brandProfile = await client.run('brand get');
  console.log('Grounded brand profile loaded:', JSON.stringify(brandProfile, null, 2).slice(0, 600));

  // Optional: plan storyboard only before spending render credits
  if (args.planOnly) {
    const plan = await client.run('videos plan', { ask: args.ask });
    console.log('\nGrounded storyboard plan (no render credits spent):', JSON.stringify(plan, null, 2));
    return;
  }

  // 4. Create brand-checked video with async planning + X-Idempotency-Key
  console.log(`Submitting POST /api/v1/video/create with X-Idempotency-Key=${videoKey}...`);
  const created = await client.run('videos create', {
    ask: args.ask,
    async_plan: true,
    idempotency_key: videoKey,
  });

  if (created.shippable === false) {
    console.log(
      'Grounding gate marked this brief not shippable ($0 render credits spent). Refine the brief or brand profile:',
      JSON.stringify(created, null, 2),
    );
    return;
  }

  const videoJobId = created.job_id || created.job?.job_id;
  if (!videoJobId) {
    throw new Error(`No job_id returned by /video/create: ${JSON.stringify(created)}`);
  }

  // 5. Poll GET /api/v1/jobs/{job_id} and refresh signed asset URL
  const job = await pollJobById(client, String(videoJobId));
  const assetId =
    job.asset_ids?.[0] || job.result_assets?.[0]?.id || job.result_assets?.[0]?.asset_id || null;
  const asset = assetId ? await client.run('assets get', { asset_id: assetId }) : null;

  console.log(
    '\nCompleted brand-grounded video:',
    JSON.stringify(
      {
        source_url: targetUrl,
        job_id: videoJobId,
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
    console.error(JSON.stringify(error.toJSON(), null, 2));
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
});
