// Which of your tracked investors a holder name, director dealing or announcement belongs to (pure).
import { nameKey } from './names';

export interface WhaleIdentity {
  id: number;
  name: string;
  aliases: string[];
}

// A one-word key is only safe when it is long and not a common surname ("PERERA" would match half the register).
const MIN_SINGLE_WORD_CHARS = 7;
const COMMON_SURNAMES = new Set([
  'PERERA', 'FERNANDO', 'SILVA', 'DESILVA', 'DIAS', 'PEIRIS', 'MENDIS', 'JAYASINGHE', 'WICKRAMASINGHE', 'GUNAWARDENA',
  'JAYAWARDENA', 'RAJAPAKSA', 'BANDARA', 'KUMARA', 'HERATH', 'DISSANAYAKE', 'RATNAYAKE', 'WIJESINGHE', 'SENANAYAKE', 'KARUNARATNE',
]);

export function isSafeKey(key: string): boolean {
  const words = key.split(' ').filter(Boolean);
  if (words.length >= 2) return true;
  if (words.length === 0) return false;
  return key.length >= MIN_SINGLE_WORD_CHARS && !COMMON_SURNAMES.has(key);
}

// The cleaned keys for a whale's name and every alias, without duplicates or keys too loose to be safe.
export function whaleKeys(whale: Pick<WhaleIdentity, 'name' | 'aliases'>): string[] {
  const keys = [whale.name, ...whale.aliases].map(nameKey).filter(isSafeKey);
  return Array.from(new Set(keys));
}

// Whole words only: "WDD PERERA" matches "WDD PERERA AND MRS A PERERA" but not "AWDD PERERAS".
export function keyContains(text: string, key: string): boolean {
  return ` ${text} `.includes(` ${key} `);
}

export function findWhaleForKey<T extends WhaleIdentity>(holderKeyValue: string, whales: T[]): T | null {
  for (const whale of whales) {
    if (whaleKeys(whale).some((key) => keyContains(holderKeyValue, key))) return whale;
  }
  return null;
}

// Free text (a director dealing's names, a related party, an announcement title) cleaned the same way first.
export function findWhaleInText<T extends WhaleIdentity>(text: string | null, whales: T[]): T | null {
  if (!text) return null;
  return findWhaleForKey(nameKey(text), whales);
}

// ilike patterns to pull candidate rows from the database; the exact whole-word check runs afterwards in code.
export function likePatterns(whales: Pick<WhaleIdentity, 'name' | 'aliases'>[]): string[] {
  const keys = whales.flatMap(whaleKeys);
  return Array.from(new Set(keys)).map((key) => `%${key}%`);
}

// Aliases typed in the form: one per line or comma-separated, blanks dropped.
export function parseAliases(text: string): string[] {
  const aliases = text
    .split(/[\n,]/)
    .map((alias) => alias.trim())
    .filter(Boolean);
  return Array.from(new Set(aliases));
}

// holder_key -> the name of the whale it belongs to, for the holders in a list that someone follows.
export function followedHolderKeys(holders: { holder_key: string }[], whales: WhaleIdentity[]): Map<string, string> {
  const followed = new Map<string, string>();
  for (const holder of holders) {
    const whale = findWhaleForKey(holder.holder_key, whales);
    if (whale) followed.set(holder.holder_key, whale.name);
  }
  return followed;
}

// "/whale perera" -> the first followed investor whose name or a variant contains the words typed.
export function findWhaleByQuery<T extends WhaleIdentity>(query: string, whales: T[]): T | null {
  const typed = nameKey(query);
  if (!typed) return null;
  for (const whale of whales) {
    const names = [whale.name, ...whale.aliases].map(nameKey);
    if (names.some((name) => name.includes(typed))) return whale;
  }
  return null;
}
