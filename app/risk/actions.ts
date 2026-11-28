'use server';

// Risk form actions: save target weights (for rebalancing), add and delete your investing rules.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { resolveStock } from '@/lib/portfolio/stocks';
import { getRuleDefinition } from '@/lib/rules/rules';

const PAGE = '/risk';

const TARGET_FIELD_PREFIX = 'target_';
const MAX_TARGET_PCT = 100;

function backWith(message: string, section = 'rules'): never {
  revalidatePath(PAGE);
  redirect(`${PAGE}?message=${encodeURIComponent(message)}#${section}`);
}

// One field per holding: target_<stockId>. Blank clears the target.
export async function saveTargets(formData: FormData) {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  const updates: { stockId: number; targetPct: number | null }[] = [];
  for (const [field, value] of formData.entries()) {
    if (!field.startsWith(TARGET_FIELD_PREFIX)) continue;
    const stockId = Number(field.slice(TARGET_FIELD_PREFIX.length));
    const text = String(value).trim();
    const targetPct = text === '' ? null : Number(text);
    if (targetPct !== null && (!Number.isFinite(targetPct) || targetPct < 0 || targetPct > MAX_TARGET_PCT)) {
      backWith('Each target must be a number from 0 to 100.', 'rebalance');
    }
    updates.push({ stockId, targetPct });
  }
  const total = updates.reduce((sum, update) => sum + (update.targetPct ?? 0), 0);
  if (total > MAX_TARGET_PCT) backWith(`Targets add up to ${Math.round(total)}%: they must not go over 100%.`, 'rebalance');

  for (const update of updates) {
    const { error } = await client.from('holdings').update({ target_pct: update.targetPct }).eq('user_id', user.id).eq('stock_id', update.stockId);
    if (error) backWith(`Saving failed: ${error.message}`, 'rebalance');
  }
  backWith('Targets saved. The plan below shows what to buy or sell to reach them.', 'rebalance');
}

export async function addRule(formData: FormData) {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  const definition = getRuleDefinition(String(formData.get('kind') ?? ''));
  if (!definition) backWith('Pick a rule.');
  const threshold = Number(String(formData.get('threshold') ?? '').replace(/,/g, ''));
  if (!Number.isFinite(threshold) || threshold <= 0) backWith('Enter a positive number for the rule.');
  if (definition.allowedValues && !definition.allowedValues.includes(threshold)) {
    backWith(`For this rule X must be one of ${definition.allowedValues.join(', ')}.`);
  }

  let stockId: number | null = null;
  if (definition.needsStock) {
    const stock = await resolveStock(String(formData.get('symbol') ?? ''));
    if (!stock) backWith('This rule needs a stock symbol, for example JKH.');
    stockId = stock.id;
  }
  const note = String(formData.get('note') ?? '').trim() || null;
  const { error } = await client.from('user_rules').insert({ user_id: user.id, kind: definition.kind, threshold, stock_id: stockId, note });
  backWith(error ? `Saving failed: ${error.message}` : 'Rule added. It is checked every day and in the evening Telegram digest.');
}

export async function deleteRule(formData: FormData) {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  const { error } = await client.from('user_rules').delete().eq('id', Number(formData.get('id')));
  backWith(error ? `Deleting failed: ${error.message}` : 'Rule removed.');
}
