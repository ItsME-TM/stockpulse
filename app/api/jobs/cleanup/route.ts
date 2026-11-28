// Job: retention, frees space by clearing old article text (summaries are kept) and deleting old job-run logs.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';

const RETENTION_DAYS = 90;
const JOB_RUN_RETENTION_DAYS = 180; // the Admin page shows the last 30 runs; older ones are only noise
const ROW_BATCH = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Retention (plan section 6): null out article text after 90 days to stay inside the free 500 MB.
// Summaries and analyses are small and kept forever.
const handler = createJobRoute('cleanup', async () => {
  const db = getServiceClient();
  const cutoff = new Date(Date.now() - RETENTION_DAYS * DAY_MS).toISOString();

  const { data: old } = await db.from('news_articles').select('id').lt('fetched_at', cutoff).not('body_text', 'is', null).limit(ROW_BATCH);
  const ids = (old ?? []).map((row) => row.id);
  if (ids.length > 0) {
    const { error } = await db.from('news_articles').update({ body_text: null }).in('id', ids);
    throwIfWriteFailed(error, 'Clearing old article text');
  }

  const jobRunCutoff = new Date(Date.now() - JOB_RUN_RETENTION_DAYS * DAY_MS).toISOString();
  const { error: runsError, count: runsDeleted } = await db.from('job_runs').delete({ count: 'exact' }).lt('started_at', jobRunCutoff);
  throwIfWriteFailed(runsError, 'Deleting old job runs');

  return { processed: ids.length, remaining: ids.length === ROW_BATCH ? 1 : 0, note: `${ids.length} article texts cleared; ${runsDeleted ?? 0} old job runs deleted` };
});

export { handler as GET, handler as POST };
