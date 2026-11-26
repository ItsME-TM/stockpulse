// Tests: flash message tone (success vs problem).
import { describe, expect, it } from 'vitest';
import { guessTone } from '@/lib/ui/flash';

describe('flash message tone', () => {
  it('spots problems in the action messages', () => {
    for (const message of ['Saving failed: duplicate key', 'Unknown symbol.', 'Quantity and price must be positive numbers.', 'Enter the dividend you received in rupees.', 'Tracking has already started.', 'ratios failed: timeout', 'Add your holdings on the Portfolio page first.']) {
      expect(guessTone(message)).toBe('problem');
    }
  });

  it('treats confirmations as success', () => {
    for (const message of ['Rule added. It is checked every day and in the evening Telegram digest.', 'Trade deleted.', 'JKH.N0000 saved: 100 shares at Rs 18.5.', 'Report numbers saved', 'Telegram bot connected: send /help to it.']) {
      expect(guessTone(message)).toBe('success');
    }
  });
});
