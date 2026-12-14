// Which of the bot's read-only commands feed a plain-word question, and which words may be stock symbols. Pure.

// Always included: enough to answer most questions about your money and today's market.
export const BASE_COMMANDS = ['portfolio', 'performance', 'market', 'risk', 'rules', 'calendar'];

// Extra read-only commands, when the question mentions their subject. Never buy, sell, dividend or undo.
const TOPIC_COMMANDS: { pattern: RegExp; command: string }[] = [
  { pattern: /dividend|income|\bxd\b/i, command: 'income' },
  { pattern: /result|profit|earning|quarter/i, command: 'results' },
  { pattern: /sector|industr/i, command: 'sectors' },
  { pattern: /oil|gold|gas|dollar|rupee|world|commodit/i, command: 'world' },
  { pattern: /idea|what (should|could|to) (i )?buy|opportunit/i, command: 'ideas' },
  { pattern: /wealth|net worth|\bfd\b|deposit|t-?bill|bond|saving/i, command: 'wealth' },
  { pattern: /goal|retire/i, command: 'goal' },
  { pattern: /director/i, command: 'directors' },
  { pattern: /whale|investor|big holder|shareholder/i, command: 'whales' },
  { pattern: /cheap|expensive|valu|p\/?e\b/i, command: 'value' },
  { pattern: /breadth|how many stocks|rose|fell/i, command: 'breadth' },
  { pattern: /unusual|volume|spike|pump/i, command: 'activity' },
  { pattern: /stress|what if|crash/i, command: 'stress' },
  { pattern: /group|conglomerate/i, command: 'groups' },
  { pattern: /accura|ai signal|follow(ing)? the ai/i, command: 'aitest' },
  { pattern: /working|broken|health|job/i, command: 'health' },
];

// Words that are never treated as stock symbols, even in capitals.
const COMMON_WORDS = new Set(
  (
    'I A AI MY ME THE AND OR IS IT TO OF IN ON AT BY DO DID DOES WHY HOW WHAT WHEN WHO WHICH ARE WAS WERE BE BEEN HAS HAVE HAD ' +
    'CAN WILL SHOULD COULD WOULD NOT NO YES ANY ALL SOME MORE LESS MOST THAN THEN THIS THAT THESE THOSE WITH FROM FOR ABOUT ' +
    'UP DOWN OUT OVER INTO TODAY WEEK MONTH YEAR LAST NEXT FALL FELL RISE ROSE DROP GO GOING BUY SELL HOLD KEEP GOOD BAD BEST ' +
    'STOCK SHARE PRICE MONEY CASH LOOK LOOKS DOING TELL SHOW GIVE MUCH MANY ONE TWO ' +
    'CSE ASPI PE XD FD USD LKR RS OK AGM EPS ROE SL IMF CBSL NAV DPS'
  ).split(' '),
);

// The commands whose answers go to the AI with this question. Pure, for tests.
export function contextCommands(question: string): string[] {
  const names = [...BASE_COMMANDS];
  for (const topic of TOPIC_COMMANDS) {
    if (topic.pattern.test(question) && !names.includes(topic.command)) names.push(topic.command);
  }
  return names;
}

// Words that may be stock symbols ("JKH", "hayl", "SAMP.N0000"), most likely first. Pure, for tests.
export function symbolCandidates(question: string): string[] {
  const words = question.match(/\b[A-Za-z]{2,5}(?:\.[A-Za-z]\d{4})?\b/g) ?? [];
  const usable = (word: string) => !COMMON_WORDS.has(word.split('.')[0].toUpperCase());
  // Symbols are usually typed in capitals. Lower-case words count only when nothing at all is
  // typed in capitals, so 'is the AI right about my CSE stocks?' doesn't look up RIGHT.
  const inCapitals = words.filter((word) => word === word.toUpperCase());
  const picked =
    inCapitals.length > 0
      ? inCapitals.filter(usable)
      : words.filter((word) => word.length >= 3 && usable(word));
  return Array.from(new Set(picked.map((word) => word.toUpperCase())));
}
