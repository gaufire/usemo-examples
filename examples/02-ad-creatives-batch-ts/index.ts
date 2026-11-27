import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { UseMoClient, UseMoError } from '@usemo.com/sdk';

type CampaignMode = 'starter' | 'pack';
type AdFormat = 'instagram_square' | 'stories' | 'youtube' | 'linkedin';

interface CliArgs {
  mode: CampaignMode;
  hook: string;
  cta: string;
  visualContext: string;
  dryRun: boolean;
}

const MODE_FORMATS: Record<CampaignMode, { formats: AdFormat[]; estimatedCredits: number }> = {
  starter: {
    formats: ['instagram_square'],
    estimatedCredits: 40,
  },
  pack: {
    formats: ['instagram_square', 'stories', 'youtube', 'linkedin'],
    estimatedCredits: 160,
  },
};

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    mode: 'starter',
    hook: 'Ship quality-checked ad creatives without manual resizing',
    cta: 'Try free',
    visualContext: 'Operations lead reviewing campaign metrics on a laptop at a bright office desk, natural daylight',
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--mode' && argv[i + 1]) {
      const value = argv[++i];
      if (value !== 'starter' && value !== 'pack') {
        throw new Error(`Invalid --mode "${value}". Use "starter" (40 cr) or "pack" (160 cr).`);
      }
      args.mode = value;
    } else if (token === '--hook' && argv[i + 1]) args.hook = argv[++i];
    else if (token === '--cta' && argv[i + 1]) args.cta = argv[++i];
    else if (token === '--visual-context' && argv[i + 1]) args.visualContext = argv[++i];
  }
  return args;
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
  const preset = MODE_FORMATS[args.mode];
  const client = new UseMoClient({
    apiKey,
    baseUrl: process.env.USEMO_API_BASE || 'https://api.usemo.com',
  });

  // 1. Pre-flight workspace & credit check
  const whoami = await client.run('account whoami');
  const workspaceName = whoami.workspace?.name || whoami.workspace_id || 'unknown';
  const creditsRemaining = whoami.billing?.credits_remaining ?? whoami.credits_remaining;
  console.log(`Workspace: ${workspaceName} | Credits remaining: ${creditsRemaining ?? 'unknown'}`);
  console.log(
    `Mode: ${args.mode} (${preset.formats.join(', ')}) | Estimated cost: ${preset.estimatedCredits} cr ($0 on gate failure)`,
  );

  if (typeof creditsRemaining === 'number' && creditsRemaining < preset.estimatedCredits && !args.dryRun) {
    console.error(
      `Insufficient credits (${creditsRemaining} cr available, ${preset.estimatedCredits} cr needed). Use --mode starter (40 cr) or top up credits.`,
    );
    process.exit(2);
  }

  // 2. Build idempotent payload
  const idempotencyKey = randomUUID();
  const payload = {
    hook: args.hook,
    cta: args.cta,
    visual_context: args.visualContext,
    formats: preset.formats,
    idempotency_key: idempotencyKey,
  };

  if (args.dryRun) {
    const preview = await client.run('content ads-campaign', payload, { dryRun: true });
    console.log('\nDry-run preview ($0 spent):', JSON.stringify(preview, null, 2));
    return;
  }

  // 3. Dispatch campaign formats (each format gets its own async job_id)
  console.log(`Submitting ads-campaign with X-Idempotency-Key=${idempotencyKey}...`);
  const receipt = await client.run('content ads-campaign', payload);

  const jobEntries: Array<[string, string]> = [];
  if (receipt.jobs && typeof receipt.jobs === 'object') {
    for (const [format, jobObj] of Object.entries(receipt.jobs as Record<string, any>)) {
      const id = jobObj?.job_id || jobObj?.id;
      if (typeof id === 'string' && id) jobEntries.push([format, id]);
    }
  } else if (typeof receipt.job_id === 'string') {
    jobEntries.push([args.mode, receipt.job_id]);
  }

  if (jobEntries.length === 0) {
    throw new Error(`No job IDs found in ads-campaign response: ${JSON.stringify(receipt)}`);
  }

  // 4. Poll every dispatched format job by ID and refresh asset URL via GET /api/v1/assets/{asset_id}
  const results = await Promise.all(
    jobEntries.map(async ([format, jobId]) => {
      const job = await pollJobById(client, jobId);
      const assetId =
        job.asset_ids?.[0] || job.result_assets?.[0]?.id || job.result_assets?.[0]?.asset_id || null;
      const asset = assetId ? await client.run('assets get', { asset_id: assetId }) : null;
      return {
        format,
        job_id: jobId,
        asset_id: assetId,
        download_url: asset?.url || asset?.download_url || job.result_urls?.[0] || null,
      };
    }),
  );

  console.log('\nCompleted ad creatives:', JSON.stringify(results, null, 2));
}

main().catch((error) => {
  if (error instanceof UseMoError) {
    console.error(JSON.stringify(error.toJSON(), null, 2));
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
});
