// Job: retention, frees space by clearing old article text (summaries are kept).
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';

const RETENTION_DAYS = 90;
const ROW_BATCH = 1000;

// Retention (plan section 6): null out article text after 90 days to stay inside the free 500 MB.
// Summaries and analyses are small and kept forever.
const handler = createJobRoute('cleanup', async () => {
  const db = getServiceClient();
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const { data: old } = await db.from('news_articles').select('id').lt('fetched_at', cutoff).not('body_text', 'is', null).limit(ROW_BATCH);
  const ids = (old ?? []).map((row) => row.id);
  if (ids.length > 0) {
    const { error } = await db.from('news_articles').update({ body_text: null }).in('id', ids);
    throwIfWriteFailed(error, 'Clearing old article text');
  }

  return { processed: ids.length, remaining: ids.length === ROW_BATCH ? 1 : 0 };
});

export { handler as GET, handler as POST };
