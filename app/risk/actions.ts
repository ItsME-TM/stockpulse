'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { resolveStock } from '@/lib/portfolio/stocks';
import { getRuleDefinition } from '@/lib/rules/rules';

const PAGE = '/risk';

function backWith(message: string): never {
  revalidatePath(PAGE);
  redirect(`${PAGE}?message=${encodeURIComponent(message)}#rules`);
}

export async function addRule(formData: FormData) {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  const definition = getRuleDefinition(String(formData.get('kind') ?? ''));
  if (!definition) backWith('Pick a rule.');
  const threshold = Number(String(formData.get('threshold') ?? '').replace(/,/g, ''));
  if (!Number.isFinite(threshold) || threshold <= 0) backWith('Enter a positive number for the rule.');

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
