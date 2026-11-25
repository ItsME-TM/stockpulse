import { RuleCheck, RULE_DEFINITIONS } from '@/lib/rules/rules';
import { addRule, deleteRule } from '@/app/risk/actions';
import SubmitButton from '@/components/SubmitButton';

// Your own investing rules, checked against today's portfolio.
export function RulesPanel({ checks }: { checks: RuleCheck[] }) {
  const broken = checks.filter((check) => check.breaches.length > 0).length;
  return (
    <section id="rules" className="card space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-semibold">Your rules</h2>
        <p className="text-sm muted">
          Limits you set while calm, checked every day. Broken rules appear here, in the evening Telegram digest and with /rules. The app
          only reminds you; it never trades.
        </p>
      </div>

      {checks.length === 0 && <p className="text-sm muted">No rules yet. A good start: no stock above 20%, review anything 15% below what you paid.</p>}
      {checks.length > 0 && (
        <p className="text-sm">
          {broken === 0 ? `All ${checks.length} rules kept.` : `${broken} of ${checks.length} rules broken right now.`}
        </p>
      )}
      <ul className="space-y-2">
        {checks.map((check) => {
          const kept = check.breaches.length === 0;
          return (
            <li key={check.rule.id} className="border-t pt-2 text-sm" style={{ borderColor: 'var(--line)' }}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-semibold ${kept ? 'bg-blue-100 text-blue-900' : 'bg-orange-100 text-orange-900'}`}>
                    {kept ? 'Kept' : 'Broken'}
                  </span>
                  {check.description}
                  {check.rule.note && <span className="text-xs muted"> · {check.rule.note}</span>}
                </div>
                <form action={deleteRule}>
                  <input type="hidden" name="id" value={check.rule.id} />
                  <SubmitButton pendingLabel="Removing..." ariaLabel={`Remove rule: ${check.description}`} confirmMessage={`Remove the rule "${check.description}"?`}>
                    Remove
                  </SubmitButton>
                </form>
              </div>
              {!kept && (
                <ul className="mt-1 list-disc pl-5 text-xs">
                  {check.breaches.map((breach) => (
                    <li key={breach.subject + breach.message}>{breach.message}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      <form action={addRule} className="grid gap-2 border-t pt-3 sm:grid-cols-[2fr_1fr_1fr]" style={{ borderColor: 'var(--line)' }}>
        <select name="kind" className="input" defaultValue="max_stock_pct">
          {RULE_DEFINITIONS.map((definition) => (
            <option key={definition.kind} value={definition.kind}>
              {definition.label}
              {definition.suggested !== null ? ` (often ${definition.suggested}${definition.unit === '%' ? '%' : ''})` : ''}
            </option>
          ))}
        </select>
        <input name="threshold" type="number" step="any" min="0" className="input" placeholder="X" required />
        <input name="symbol" className="input" placeholder="Symbol (price, P/E, P/BV, yield alerts)" />
        <input name="note" className="input sm:col-span-2" placeholder="Why this rule? (optional)" />
        <SubmitButton variant="primary" pendingLabel="Adding...">
          Add rule
        </SubmitButton>
      </form>
    </section>
  );
}
