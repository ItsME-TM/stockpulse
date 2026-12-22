// Splits the AI's advice into what to do, why, and when to consider selling, so each gets its own line. Pure.
// The AI is asked to write it in that order (lib/llm/prompts); older or untidy advice simply stays under "Do".

export interface ActionParts {
  action: string;
  why: string | null;
  sellIf: string | null;
}

// "Consider selling (only) if the price ...", without conditions attached to other advice such as "Sell half now if ...".
const SELL_IF = /^(?:consider selling|think about selling|sell)(?: only| it| your shares| some shares)*,? if (.+?)\.?$/i;
const WHY = /^why:\s*(.+)$/i;
// "You hold 40 shares bought near Rs 82.44 (about +9% now).": the message already shows this from the app's own numbers.
const POSITION = /^you (?:currently |now )?(?:hold|own|have) [\d,]+ shares\b/i;
const ADVICE_WORDS = /\b(?:keep|keeping|sell|selling|add|adding|buy|buying|reduce|reducing|wait|avoid|stay|but|so)\b/i;

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function splitAction(text: string): ActionParts {
  // A sentence ends at . ! or ? followed by a capital letter, so "Rs. 88.90" stays whole.
  const sentences = text.trim().split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
  const advice: string[] = [];
  const position: string[] = [];
  let why: string | null = null;
  let sellIf: string | null = null;
  for (const sentence of sentences) {
    const sellMatch: RegExpMatchArray | null = sellIf === null ? sentence.match(SELL_IF) : null;
    const whyMatch: RegExpMatchArray | null = why === null ? sentence.match(WHY) : null;
    if (sellMatch) sellIf = `${sellMatch[1]}.`;
    else if (whyMatch) why = capitalise(whyMatch[1]);
    else if (POSITION.test(sentence) && !ADVICE_WORDS.test(sentence)) position.push(sentence);
    else advice.push(sentence);
  }
  // Nothing but the position and a condition: show the advice as it was written rather than an empty line.
  if (advice.length === 0) return { action: text.trim(), why: null, sellIf: null };
  return { action: advice.join(' '), why, sellIf };
}
