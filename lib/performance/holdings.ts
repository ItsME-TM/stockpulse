// How a recorded trade changes a holding. Pure.
// Average cost includes fees, the way a broker contract note shows the real cost per share.

export interface HoldingState {
  quantity: number;
  avgCost: number;
}

export interface TradeInput {
  kind: 'buy' | 'sell';
  quantity: number;
  price: number;
  fees: number;
}

export class TradeError extends Error {}

// Returns the holding after the trade, or null when everything was sold.
export function applyTrade(holding: HoldingState | null, trade: TradeInput): HoldingState | null {
  const currentQuantity = holding?.quantity ?? 0;
  const currentCost = currentQuantity * (holding?.avgCost ?? 0);

  if (trade.kind === 'buy') {
    const quantity = currentQuantity + trade.quantity;
    return { quantity, avgCost: (currentCost + trade.quantity * trade.price + trade.fees) / quantity };
  }

  if (trade.quantity > currentQuantity) throw new TradeError(`You hold ${currentQuantity} shares, so you cannot sell ${trade.quantity}.`);
  const quantity = currentQuantity - trade.quantity;
  if (quantity === 0) return null;
  return { quantity, avgCost: holding?.avgCost ?? 0 }; // selling does not change the cost of the shares you keep
}

// A split / bonus / scrip / consolidation: the shares change, the money invested doesn't, so the average cost moves.
// sharesAdded is negative for a consolidation.
export function applyShareChange(holding: HoldingState | null, sharesAdded: number): HoldingState | null {
  if (!holding) return null;
  const quantity = holding.quantity + sharesAdded;
  if (quantity <= 0) return null;
  return { quantity, avgCost: (holding.quantity * holding.avgCost) / quantity };
}

// Undo a trade (when a wrongly entered one is deleted).
export function reverseTrade(holding: HoldingState | null, trade: TradeInput): HoldingState | null {
  const currentQuantity = holding?.quantity ?? 0;

  if (trade.kind === 'sell') {
    const quantity = currentQuantity + trade.quantity;
    return { quantity, avgCost: holding?.avgCost ?? trade.price };
  }

  if (trade.quantity > currentQuantity) throw new TradeError('Those shares were already sold; delete the sell first.');
  const quantity = currentQuantity - trade.quantity;
  if (quantity === 0) return null;
  const remainingCost = currentQuantity * (holding?.avgCost ?? 0) - (trade.quantity * trade.price + trade.fees);
  return { quantity, avgCost: Math.max(0, remainingCost / quantity) };
}
