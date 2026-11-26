'use server';

// Whales form actions: add a big investor to follow, change their name variants, stop following them.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { parseAliases, whaleKeys } from '@/lib/whales/match';

const PAGE = '/whales';
const MAX_NAME_CHARS = 120;
const MAX_ALIASES = 20;

async function requireUser() {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  return { client, user };
}

function backWith(message: string): never {
  revalidatePath(PAGE);
  redirect(`${PAGE}?message=${encodeURIComponent(message)}`);
}

interface WhaleFields {
  name: string;
  aliases: string[];
  notes: string | null;
}

// Checks the form; on a problem goes back to the page with the reason.
function readFields(formData: FormData): WhaleFields {
  const name = String(formData.get('name') ?? '').trim();
  if (!name) backWith('Enter a name, for example "Dhammika Perera".');
  if (name.length > MAX_NAME_CHARS) backWith(`Keep the name under ${MAX_NAME_CHARS} characters.`);
  const aliases = parseAliases(String(formData.get('aliases') ?? ''));
  if (aliases.length > MAX_ALIASES) backWith(`Up to ${MAX_ALIASES} name variants per investor.`);
  if (whaleKeys({ name, aliases }).length === 0) {
    backWith('That name is too short or too common to match safely. Add a full name or a company name as a variant.');
  }
  return { name, aliases, notes: String(formData.get('notes') ?? '').trim() || null };
}

export async function addWhale(formData: FormData) {
  const { client, user } = await requireUser();
  const fields = readFields(formData);
  const { error } = await client.from('whales').insert({ user_id: user.id, ...fields });
  backWith(error ? `Saving failed: ${error.message}` : `Now following ${fields.name}.`);
}

export async function updateWhale(formData: FormData) {
  const { client } = await requireUser();
  const fields = readFields(formData);
  const { error } = await client.from('whales').update(fields).eq('id', Number(formData.get('id')));
  backWith(error ? `Saving failed: ${error.message}` : `${fields.name} updated.`);
}

export async function deleteWhale(formData: FormData) {
  const { client } = await requireUser();
  const { error } = await client.from('whales').delete().eq('id', Number(formData.get('id')));
  backWith(error ? `Deleting failed: ${error.message}` : 'Stopped following.');
}
