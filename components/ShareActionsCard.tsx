// Card: splits, consolidations, bonus / scrip issues and rights issues for one stock.
// Record one from its announcement (CSE's data doesn't carry the ratio), apply it to your holding, and see what
// each choice in a rights issue does to your money.
import SubmitButton from '@/components/SubmitButton';
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { actionSentence, AUTOMATIC_KINDS, KIND_LABELS, PossibleSplit, rightsCalculator, ShareActionKind } from '@/lib/actions/actions';
import { SavedShareAction } from '@/lib/actions/load';
import { addShareAction, applyShareActionToHolding, deleteShareAction } from '@/app/stocks/[symbol]/actions';

const EXAMPLE_SHARES = 1000; // the rights calculator's example when you don't hold the stock

export interface AnnouncedIssue {
  kind: string; // corporate_events kind: rights | scrip
  announcedOn: string | null;
  url: string | null;
}

interface ShareActionsCardProps {
  symbol: string;
  stockId: number;
  actions: SavedShareAction[];
  heldQuantity: number | null;
  lastClose: number | null;
  appliedIds: Set<number>;
  userId: string | null;
  today: string;
  possibleSplits: PossibleSplit[];
  announced: AnnouncedIssue[];
}

function HiddenFields({ symbol, stockId, id }: { symbol: string; stockId: number; id?: number }) {
  return (
    <>
      <input type="hidden" name="symbol" value={symbol} />
      <input type="hidden" name="stock_id" value={stockId} />
      {id !== undefined && <input type="hidden" name="id" value={id} />}
    </>
  );
}

function RightsTable({ action, heldQuantity, price }: { action: SavedShareAction; heldQuantity: number | null; price: number }) {
  const shares = heldQuantity ?? EXAMPLE_SHARES;
  const result = rightsCalculator({ sharesHeld: shares, price, newShares: action.newShares, perHeld: action.perHeld, issuePrice: action.issuePrice ?? 0 });
  return (
    <div className="space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
      <p className="text-sm">
        {heldQuantity === null ? `For ${formatNumber(EXAMPLE_SHARES, 0)} shares (you don't hold this stock)` : `Your ${formatNumber(shares, 0)} shares`}: you
        can buy {formatNumber(result.entitledShares, 0)} new shares at Rs {formatNumber(action.issuePrice, 2)}, {formatNumber(result.discountPct, 0)}% below
        today&apos;s Rs {formatNumber(price, 2)}. After the issue the price should be about <strong>Rs {formatNumber(result.terp, 2)}</strong>, so each right
        is worth about Rs {formatNumber(result.rightValue, 2)}.
      </p>
      <div className="table-scroll">
        <table className="w-full">
          <thead>
            <tr className="text-xs muted">
              <th className="table-cell">Choice</th>
              <th className="table-cell text-right">Cash</th>
              <th className="table-cell text-right">Shares after</th>
              <th className="table-cell text-right">vs today</th>
            </tr>
          </thead>
          <tbody>
            {result.choices.map((choice) => (
              <tr key={choice.key} className="row-hover">
                <td className="table-cell">
                  <div className="font-medium">{choice.label}</div>
                  <div className="text-xs muted">{choice.text}</div>
                </td>
                <td className="table-cell text-right">{choice.cashRs === 0 ? '-' : formatRupeesShort(choice.cashRs)}</td>
                <td className="table-cell text-right">{formatNumber(choice.sharesAfter, 0)}</td>
                <td className={`table-cell text-right ${choice.vsTodayRs < -1 ? 'text-down' : ''}`}>{formatRupeesShort(choice.vsTodayRs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs muted">
        In theory, taking up or selling the rights keeps your wealth the same; doing nothing loses value. Taking them up needs cash and puts
        more money into this one stock. Rights usually trade on the CSE for a short time: check the dates in the circular.
      </p>
    </div>
  );
}

function ActionRow({ action, props }: { action: SavedShareAction; props: ShareActionsCardProps }) {
  const canApply = props.heldQuantity !== null && AUTOMATIC_KINDS.includes(action.kind) && !props.appliedIds.has(action.id);
  const applied = props.appliedIds.has(action.id);
  const showRights = action.kind === 'rights' && action.exDate > props.today && props.lastClose !== null && action.issuePrice !== null;
  return (
    <li className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{actionSentence(action)}</span>
        {action.url && (
          <a href={action.url} target="_blank" rel="noreferrer" className="underline muted">
            announcement
          </a>
        )}
        {applied && <span className="rounded-full tone-up px-2 py-0.5 text-xs">Applied to your holding</span>}
        {canApply && (
          <form action={applyShareActionToHolding}>
            <HiddenFields symbol={props.symbol} stockId={props.stockId} id={action.id} />
            <SubmitButton variant="primary" pendingLabel="Applying..." confirmMessage={`Update your ${props.symbol} holding for: ${actionSentence(action)}?`}>
              Apply to my holding
            </SubmitButton>
          </form>
        )}
        {props.userId !== null && action.createdBy === props.userId && (
          <form action={deleteShareAction}>
            <HiddenFields symbol={props.symbol} stockId={props.stockId} id={action.id} />
            <SubmitButton pendingLabel="Deleting..." confirmMessage="Delete this share action? Prices before it are no longer adjusted.">
              Delete
            </SubmitButton>
          </form>
        )}
      </div>
      {action.note && <p className="text-xs muted">{action.note}</p>}
      {showRights && <RightsTable action={action} heldQuantity={props.heldQuantity} price={props.lastClose as number} />}
    </li>
  );
}

const FORM_KINDS: ShareActionKind[] = ['rights', 'bonus', 'scrip', 'split', 'consolidation'];

function AddForm({ symbol, stockId }: { symbol: string; stockId: number }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm muted">Record a split, bonus, scrip or rights issue</summary>
      <form action={addShareAction} className="mt-3 grid gap-2 sm:grid-cols-3">
        <HiddenFields symbol={symbol} stockId={stockId} />
        <select name="kind" className="input" defaultValue="rights" aria-label="Kind">
          {FORM_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </option>
          ))}
        </select>
        <input name="new_shares" type="number" step="any" min="0" className="input" placeholder="New shares (e.g. 1)" required />
        <input name="per_held" type="number" step="any" min="0" className="input" placeholder="For every ... held (e.g. 10)" required />
        <label className="text-xs muted sm:col-span-1">
          Ex-date (XD / XR / split date)
          <input name="ex_date" type="date" className="input mt-1" required />
        </label>
        <input name="issue_price" type="number" step="any" min="0" className="input self-end" placeholder="Rights: price per new share (Rs)" />
        <input name="url" type="url" className="input self-end" placeholder="Announcement link (optional)" />
        <input name="note" className="input sm:col-span-3" placeholder="Note (optional), e.g. rights trading 10-17 Dec" />
        <p className="text-xs muted sm:col-span-3">
          Ratios as the circular says them: a 5-for-1 split = 5 new for every 1 held; a 1-for-10 consolidation = 1 for every 10; a bonus of 1
          for every 10 held = 1 and 10.
        </p>
        <div className="sm:col-span-3">
          <SubmitButton variant="primary" pendingLabel="Saving...">
            Save
          </SubmitButton>
        </div>
      </form>
    </details>
  );
}

export function ShareActionsCard(props: ShareActionsCardProps) {
  const { actions, possibleSplits, announced } = props;
  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Splits, bonus and rights issues</h2>

      {possibleSplits.map((split) => (
        <p key={split.date} className="rounded-xl tone-warn px-3 py-2 text-sm">
          The price moved {formatNumber(split.changePct, 0)}% on {split.date}, which looks like a{' '}
          {split.kind === 'split' ? `${split.newShares}-for-1 split` : `1-for-${split.perHeld} consolidation`}. If the announcements confirm it, record it
          below so the chart, signals and your holding stay right.
        </p>
      ))}

      {announced.map((issue) => (
        <p key={`${issue.kind}-${issue.announcedOn}`} className="text-sm">
          CSE announcement: {issue.kind === 'rights' ? 'rights issue' : 'scrip dividend'}
          {issue.announcedOn ? ` (${issue.announcedOn})` : ''}.{' '}
          {issue.url && (
            <a href={issue.url} target="_blank" rel="noreferrer" className="underline">
              Read the notice
            </a>
          )}{' '}
          <span className="muted">The ratio and price are only in the notice: record them below to see the numbers.</span>
        </p>
      ))}

      {actions.length > 0 ? (
        <ul className="space-y-3">
          {[...actions].reverse().map((action) => (
            <ActionRow key={action.id} action={action} props={props} />
          ))}
        </ul>
      ) : (
        <p className="text-sm muted">None recorded for {props.symbol}.</p>
      )}

      <AddForm symbol={props.symbol} stockId={props.stockId} />
    </section>
  );
}
