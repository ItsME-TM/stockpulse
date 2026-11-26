'use server';

// Wealth form actions: add / remove FDs, T-bills and other assets, save the target % in shares.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { ASSET_KINDS } from '@/lib/wealth/wealth';

const PAGE = '/wealth';
const MAX_RATE_PCT = 50;

async function requireUser() {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  return { client, user };
}

function backWith(message: string): never {
  revalidatePath(PAGE);
  revalidatePath('/performance');
  redirect(`${PAGE}?message=${encodeURIComponent(message)}`);
}

function optionalNumber(formData: FormData, field: string): number | null {
  const text = String(formData.get(field) ?? '').replace(/,/g, '').trim();
  if (text === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function optionalDate(formData: FormData, field: string): string | null {
  return String(formData.get(field) ?? '').trim() || null;
}

export async function addAsset(formData: FormData) {
  const { client, user } = await requireUser();
  const kind = String(formData.get('kind') ?? '');
  if (!ASSET_KINDS.some((item) => item.kind === kind)) backWith('Pick what kind of holding it is.');
  const name = String(formData.get('name') ?? '').trim();
  if (!name) backWith('Enter a name, for example "NSB 12-month FD".');
  const amount = optionalNumber(formData, 'amount');
  if (amount === null || amount <= 0) backWith('Enter the amount as a positive number.');
  const ratePct = optionalNumber(formData, 'rate_pct');
  if (ratePct !== null && (ratePct < 0 || ratePct > MAX_RATE_PCT)) backWith(`The interest rate must be from 0 to ${MAX_RATE_PCT}%.`);
  const startDate = optionalDate(formData, 'start_date');
  const maturityDate = optionalDate(formData, 'maturity_date');
  if (startDate && maturityDate && maturityDate < startDate) backWith('The maturity date must be after the start date.');

  const { error } = await client.from('other_assets').insert({
    user_id: user.id,
    kind,
    name,
    amount,
    rate_pct: ratePct,
    start_date: startDate,
    maturity_date: maturityDate,
    notes: String(formData.get('notes') ?? '').trim() || null,
  });
  backWith(error ? `Saving failed: ${error.message}` : `${name} added.`);
}

export async function removeAsset(formData: FormData) {
  const { client } = await requireUser();
  const { error } = await client.from('other_assets').delete().eq('id', Number(formData.get('id')));
  backWith(error ? `Deleting failed: ${error.message}` : 'Removed.');
}

export async function saveAllocation(formData: FormData) {
  const { client, user } = await requireUser();
  const target = optionalNumber(formData, 'target_equity_pct');
  if (target !== null && (target < 0 || target > 100)) backWith('The share target must be from 0 to 100%.');
  const { error } = await client.from('user_settings').upsert({ user_id: user.id, target_equity_pct: target, updated_at: new Date().toISOString() });
  backWith(error ? `Saving failed: ${error.message}` : target === null ? 'Target cleared.' : `Target saved: ${target}% in shares.`);
}
