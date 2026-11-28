// Card (stock page): "I bought / I sold" right where you look at the stock. Saves the trade the same way as the
// Performance page and the bot (holding, average cost, performance and journal all update), then comes back here.
import Link from 'next/link';
import SubmitButton from '@/components/SubmitButton';
import { formatNumber } from '@/lib/db/queries';
import { recordTrade } from '@/app/performance/actions';
import { TYPICAL_FEE_RATE } from '@/lib/risk/pretrade';

export type TradeSide = 'buy' | 'sell';

interface TradeFormProps {
  symbol: string;
  returnTo: string; // the stock page path, without ?query or #hash
  lastClose: number | null;
  heldQuantity: number | null;
  today: string;
  side: TradeSide;
  open: boolean; // opened by a Buy / Sell link from the Portfolio page
}

const FEE_PERCENT_DIGITS = 2;

function priceText(price: number | null): string {
  if (price === null) return '';
  return String(Math.round(price * 100) / 100);
}

export function TradeForm({ symbol, returnTo, lastClose, heldQuantity, today, side, open }: TradeFormProps) {
  const shortSymbol = symbol.split('.')[0];
  const feePercent = formatNumber(TYPICAL_FEE_RATE * 100, FEE_PERCENT_DIGITS);
  return (
    <details id="trade" className="card scroll-mt-20" open={open}>
      <summary className="cursor-pointer font-semibold">
        Record a trade{heldQuantity !== null ? ` (you hold ${formatNumber(heldQuantity, 0)})` : ''}
      </summary>
      <form action={recordTrade} className="mt-3 grid gap-2 sm:grid-cols-3">
        <input type="hidden" name="symbol" value={symbol} />
        <input type="hidden" name="return_to" value={returnTo} />
        <input type="hidden" name="fees_auto" value="1" />
        <select name="kind" className="input" defaultValue={side} aria-label="Bought or sold">
          <option value="buy">I bought</option>
          <option value="sell">I sold</option>
        </select>
        <input name="quantity" type="number" step="1" min="1" className="input" placeholder="Shares" defaultValue={side === 'sell' && heldQuantity !== null ? heldQuantity : undefined} required aria-label="Shares" />
        <input name="price" type="number" step="any" min="0" className="input" placeholder="Price per share (Rs)" defaultValue={priceText(lastClose)} required aria-label="Price per share" />
        <label className="text-xs muted">
          Date
          <input name="trade_date" type="date" className="input mt-1" defaultValue={today} max={today} />
        </label>
        <label className="text-xs muted">
          Fees (Rs)
          <input name="fees" type="number" step="any" min="0" className="input mt-1" placeholder={`Blank = usual ${feePercent}%`} />
        </label>
        <label className="text-xs muted">
          Stop price (buys, optional)
          <input name="stop_price" type="number" step="any" min="0" className="input mt-1" placeholder="Price that proves you wrong" />
        </label>
        <input name="target_price" type="number" step="any" min="0" className="input" placeholder="Target price (optional)" aria-label="Target price" />
        <input name="notes" className="input sm:col-span-2" placeholder="Why? (kept in your decision journal)" aria-label="Your reason" />
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <SubmitButton variant="primary" pendingLabel="Saving...">
            Save trade
          </SubmitButton>
          <Link href={`/risk?symbol=${encodeURIComponent(shortSymbol)}#check`} className="text-sm underline muted">
            Check a buy first (fees, weight, your rules)
          </Link>
        </div>
        <p className="text-xs muted sm:col-span-3">
          Updates your holding and average cost (fees included), the Performance page and the journal. Use the exact fees from your contract
          note if you have it. Dividends: record them on the Performance page.
        </p>
      </form>
    </details>
  );
}
