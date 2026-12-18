// Card: upcoming dividends, AGMs and other events for your stocks.
import { formatNumber } from '@/lib/db/queries';
import { CalendarData } from '@/lib/events/load';

const MAX_ITEMS = 12;

// Dividends, payments and AGMs coming up for your held and watched stocks (from CSE announcements).
export function ComingUpCard({ calendar }: { calendar: CalendarData }) {
  const items = calendar.upcoming.slice(0, MAX_ITEMS);
  return (
    <section className="card space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Coming up</h2>
        {calendar.yearlyDividendIncome > 0 && (
          <span className="text-xs muted">Dividends announced in the last 12 months, for the shares you hold now: about Rs {formatNumber(calendar.yearlyDividendIncome, 0)}</span>
        )}
      </div>
      {items.length === 0 && (
        <p className="text-sm muted">Nothing announced yet for your stocks. The events job checks CSE announcements every morning.</p>
      )}
      <ul className="space-y-1.5 text-sm">
        {items.map((item) => (
          <li key={`${item.announcementId}-${item.date}-${item.text}`} className="flex gap-3">
            <span className="w-24 shrink-0 font-medium">{item.date}</span>
            <span className="min-w-0">
              {item.text}
              {item.url && (
                <>
                  {' '}
                  <a href={item.url} target="_blank" rel="noreferrer" className="text-xs underline muted">
                    notice
                  </a>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs muted">XD = ex-dividend date: you must own the shares before this day (at the close of the day before) to get the dividend.</p>
    </section>
  );
}
