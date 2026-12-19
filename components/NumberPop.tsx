// Big headline numbers pop in digit by digit when a page opens (portfolio value, a stock's price, index values).
// CSS only, so it works in server components and adds nothing to load. Screen readers hear the whole number once;
// people who turn animations off see it straight away (the reduced-motion rule in globals.css).
const STEP_MS = 28; // delay between one character and the next
const MAX_STEPS = 12; // long numbers: the last characters arrive together, so the whole number lands in about 0.8 s

export default function NumberPop({ value }: { value: string }) {
  const chars = Array.from(value);
  return (
    <>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="number-pop">
        {chars.map((char, index) =>
          // A space stays plain text, so a long number can still wrap there on a narrow phone.
          char === ' ' ? (
            ' '
          ) : (
            <span key={index} style={{ animationDelay: `${Math.min(index, MAX_STEPS) * STEP_MS}ms` }}>
              {char}
            </span>
          ),
        )}
      </span>
    </>
  );
}
