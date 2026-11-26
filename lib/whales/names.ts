// Cleans shareholder names so the same investor matches however a report writes them (pure).
// "Seylan Bank PLC/Mr. W.D.D. Perera" -> key "WDD PERERA", held through "Seylan Bank PLC".

// Words that change between reports but not who the holder is.
const TITLE_WORDS = new Set(['MR', 'MRS', 'MS', 'MISS', 'DR', 'PROF', 'REV', 'SIR', 'HON', 'MESSRS', 'MADAM']);
const COMPANY_WORDS = new Set(['PLC', 'LTD', 'LIMITED', 'PVT', 'PRIVATE', 'INC']);

export interface SplitHolderName {
  owner: string; // the name after a margin / custody prefix, as written
  heldThrough: string | null; // "Seylan Bank PLC" in "Seylan Bank PLC/Mr. W.D.D. Perera"
}

// "A/C" (account) is not a margin prefix, so it is protected before looking for "/".
function protectAccountSlash(name: string): string {
  return name.replace(/\bA\s*\/\s*C\b/gi, 'A C');
}

// Margin accounts are printed as "<lender>/<owner>"; the owner is the one we follow.
export function splitHeldThrough(name: string): SplitHolderName {
  const protectedName = protectAccountSlash(name.trim());
  const slashAt = protectedName.lastIndexOf('/');
  if (slashAt <= 0 || slashAt === protectedName.length - 1) return { owner: protectedName, heldThrough: null };
  const lender = protectedName.slice(0, slashAt).trim();
  const owner = protectedName.slice(slashAt + 1).trim();
  if (!lender || !owner) return { owner: protectedName, heldThrough: null };
  return { owner, heldThrough: lender };
}

// "K D D PERERA" -> "KDD PERERA": initials are written "K.D.D.", "K. D. D." or "KDD" in different reports.
function joinInitials(words: string[]): string[] {
  const joined: string[] = [];
  let initials = '';
  for (const word of words) {
    if (word.length === 1) {
      initials += word;
      continue;
    }
    if (initials) joined.push(initials);
    initials = '';
    joined.push(word);
  }
  if (initials) joined.push(initials);
  return joined;
}

// The matching key for any name: upper case, no titles or "PLC/Ltd", no punctuation, initials joined.
export function nameKey(name: string): string {
  const words = protectAccountSlash(name)
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word && !TITLE_WORDS.has(word) && !COMPANY_WORDS.has(word));
  return joinInitials(words).join(' ');
}

// Key for a name printed in a top-20 list (the margin prefix is dropped, so the owner is what matches).
export function holderKey(name: string): string {
  return nameKey(splitHeldThrough(name).owner);
}
