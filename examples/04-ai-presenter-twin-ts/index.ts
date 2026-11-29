import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { UseMoClient, UseMoError } from '@usemo.com/sdk';

interface CliArgs {
  twinId?: string;
  script: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  dryRun: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    twinId: process.env.USEMO_TWIN_ID?.trim() || undefined,
    script:
      'Welcome back. Today we are walking through three workflow updates that cut manual production steps while keeping every render quality-checked.',
    aspectRatio: '16:9',
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--twin-id' && argv[i + 1]) args.twinId = argv[++i];
    else if (token === '--script' && argv[i + 1]) args.script = argv[++i];
    else if (token === '--aspect-ratio' && argv[i + 1]) {
      const ratio = argv[++i];
      if (ratio !== '16:9' && ratio !== '9:16' && ratio !== '1:1') {
        throw new Error(`Invalid --aspect-ratio "${ratio}". Choose 16:9, 9:16, or 1:1.`);
      }
      args.aspectRatio = ratio;
    }
  }

  if (args.script.trim().length < 20) {
    throw new Error('Script must be at least 20 characters for POST /api/v1/video/script-to-video.');
  }
  return args;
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
  const client = new UseMoClient({
    apiKey,
    baseUrl: process.env.USEMO_API_BASE || 'https://api.usemo.com',
  });

  // 1. Pre-flight workspace & credit check
  const whoami = await client.run('account whoami');
  const workspaceName = whoami.workspace?.name || whoami.workspace_id || 'unknown';
  const credits = whoami.billing?.credits_remaining ?? whoami.credits_remaining ?? 'unknown';
  console.log(`Workspace: ${workspaceName} | Credits remaining: ${credits}`);
  console.log('Cost note: A digital twin video costs 150 cr (~$3.75); $0 charged on gate failure.');

  // 2. Verify enrolled, authorization-checked twins in this workspace
  const twinsResponse = await client.run('twins list', { status: 'ready', limit: 20 });
  const twins: Array<Record<string, any>> = Array.isArray(twinsResponse.twins)
    ? twinsResponse.twins
    : Array.isArray(twinsResponse.items)
      ? twinsResponse.items
      : [];

  console.log(`Ready consent-verified twins in workspace: ${twins.length}`);
  for (const twin of twins) {
    const id = twin.id || twin.twin_id;
    console.log(`  - ${id}: ${twin.name || 'Unnamed twin'} (status=${twin.status || 'ready'})`);
  }

  const selectedTwinId = args.twinId || twins[0]?.id || twins[0]?.twin_id;
  if (!selectedTwinId && !args.dryRun) {
    console.error(
      'No ready digital twin found. Enroll an adult presenter with documented consent in UseMo first, or pass --twin-id <uuid>.',
    );
    process.exit(2);
  }

  // 3. Prepare idempotent script-to-video payload
  const idempotencyKey = randomUUID();
  const payload: Record<string, unknown> = {
    script: args.script,
    aspect_ratio: args.aspectRatio,
    use_context: true,
    idempotency_key: idempotencyKey,
    ...(selectedTwinId ? { twin_id: selectedTwinId } : {}),
  };

  if (args.dryRun) {
    const preview = await client.run('videos script', payload, { dryRun: true });
    console.log('\nDry-run preview ($0 spent):', JSON.stringify(preview, null, 2));
    console.log(
      'Authorization note: Digital twin renders require verified adult enrollment consent; unauthorized twins fail closed with HTTP 422.',
    );
    return;
  }

  // 4. Submit idempotent twin spokesperson render
  console.log(`Submitting POST /api/v1/video/script-to-video with twin_id=${selectedTwinId} and X-Idempotency-Key=${idempotencyKey}...`);
  const receipt = await client.run('videos script', payload);
  const jobId = receipt.job_id || receipt.job?.job_id;
  if (!jobId) {
    throw new Error(`No job_id returned by script-to-video: ${JSON.stringify(receipt)}`);
  }

  // 5. Poll GET /api/v1/jobs/{job_id} and refresh signed URL via GET /api/v1/assets/{asset_id}
  const job = await pollJobById(client, String(jobId));
  const assetId =
    job.asset_ids?.[0] || job.result_assets?.[0]?.id || job.result_assets?.[0]?.asset_id || null;
  const asset = assetId ? await client.run('assets get', { asset_id: assetId }) : null;

  console.log(
    '\nCompleted twin video:',
    JSON.stringify(
      {
        job_id: jobId,
        twin_id: selectedTwinId,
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
