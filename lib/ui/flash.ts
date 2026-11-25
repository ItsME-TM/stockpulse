// Feedback messages after a form action arrive as ?message=... in the URL. Pure.

export type FlashTone = 'success' | 'problem';

// The actions write their messages in plain words; a problem always says what went wrong in one of these ways.
const PROBLEM_WORDS = /\b(error|fail|failed|could not|cannot|unknown|not found|must|enter|pick|set |already|no price|first)\b/i;

export function guessTone(message: string): FlashTone {
  return PROBLEM_WORDS.test(message) ? 'problem' : 'success';
}

// Query keys that only carry a one-time message; removed from the address bar once shown.
export const FLASH_PARAMS = ['message', 'error', 'imported', 'saved'];
