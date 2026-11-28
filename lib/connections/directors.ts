// Company directors as CSE lists them, and a key to spot the same name on two boards. Pure.
// CSE writes "S.C.(Executive Director)" / "Ganegoda": initials with the role in brackets, then the surname.
// Its director id is per company appointment, so people are matched by initials + surname instead. Two people can share
// a common surname and two initials, so those names need three initials before they count as a match.

export interface CseDirector {
  cseId: number | null;
  name: string; // "S.C. Ganegoda"
  role: string | null; // "Executive Director", "Chairman"
  key: string; // "SC GANEGODA"
}

// Surnames shared by many unrelated people in Sri Lanka: a match on these needs 3+ initials.
const COMMON_SURNAMES = new Set([
  'PERERA', 'FERNANDO', 'DE SILVA', 'SILVA', 'DIAS', 'PEIRIS', 'MENDIS', 'JAYASINGHE', 'WICKRAMASINGHE', 'WICKREMASINGHE',
  'GUNAWARDENA', 'GUNAWARDANA', 'GUNASEKARA', 'GUNASEKERA', 'DISSANAYAKE', 'BANDARA', 'HERATH', 'KUMARA', 'JAYAWARDENA',
  'JAYAWARDANA', 'RATNAYAKE', 'RATHNAYAKE', 'SENANAYAKE', 'WEERASINGHE', 'WIJESINGHE', 'RAJAPAKSA', 'KARUNARATNE',
  'KARUNARATHNA', 'AMARASINGHE', 'SAMARASINGHE', 'RANASINGHE', 'WIJERATNE', 'FONSEKA', 'COORAY', 'SAMARAWEERA',
]);
const MIN_INITIALS = 2;
const MIN_INITIALS_COMMON = 3;

function clean(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

// "S.C.(Executive Director)" -> { initials: "S.C.", role: "Executive Director" }
function splitFirstName(firstName: string): { initials: string; role: string | null } {
  const text = clean(firstName);
  const open = text.indexOf('(');
  if (open === -1) return { initials: text, role: null };
  const close = text.lastIndexOf(')');
  const role = clean(text.slice(open + 1, close > open ? close : undefined));
  return { initials: clean(text.slice(0, open)), role: role || null };
}

// "S.C." / "S. C." / "S C" -> "SC". Letters only, so dots and spaces don't matter.
function initialLetters(initials: string): string {
  return initials.toUpperCase().replace(/[^A-Z]/g, '');
}

// One director entry -> name, role and matching key. `designation` is the topPosts title ("Chairman").
export function parseDirector(cseId: number | null, firstName: string, lastName: string, designation: string | null = null): CseDirector | null {
  const surname = clean(lastName);
  if (!surname) return null;
  const { initials, role } = splitFirstName(firstName);
  const letters = initialLetters(initials);
  const title = clean(designation);
  const roles = [title, role].filter((part): part is string => Boolean(part));
  return {
    cseId,
    name: initials ? `${initials} ${surname}` : surname,
    role: roles.length > 0 ? roles.join(', ') : null,
    key: `${letters} ${surname.toUpperCase()}`.trim(),
  };
}

// Is this key specific enough to say two boards share the same person?
export function isReliableKey(key: string): boolean {
  const space = key.indexOf(' ');
  if (space === -1) return false;
  const letters = key.slice(0, space);
  const surname = key.slice(space + 1);
  const needed = COMMON_SURNAMES.has(surname) ? MIN_INITIALS_COMMON : MIN_INITIALS;
  return letters.length >= needed;
}
