// Card: how the score weights and confidence were tuned from past results (Accuracy page).
import { formatNumber } from '@/lib/db/queries';
import { Calibration, DEFAULT_WEIGHTS, MIN_MODEL_CASES, MIN_SAMPLES } from '@/lib/scoring/calibration';

function percent(value: number): string {
  return `${formatNumber(value * 100, 0)}%`;
}

const PARTS: { key: keyof Calibration['weights']; label: string }[] = [
  { key: 'technical', label: 'Chart trend' },
  { key: 'news', label: 'Company news' },
  { key: 'market', label: 'Market mood (+ foreign flow)' },
  { key: 'facts', label: 'Company facts' },
];

// How the app tunes its own signals from what actually happened after past ones.
export function CalibrationCard({ calibration, updatedAt }: { calibration: Calibration; updatedAt: string | null }) {
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">How the signals tune themselves</h2>
        <p className="text-sm muted">
          After each evaluation the app checks which score parts added most to predicting the next 5 days and gives them a bit more weight, but only if that worked at least as well as the default weights on newer signals it had not learned from (at most
          half learned, each part kept between 10% and 60%; company facts value, profit growth, quality, director and big-holder moves and unusual trading). It also checks whether confidence matched reality and adjusts new signals.
          Needs at least {MIN_SAMPLES} separate cases (daily signals on one stock overlap, so a week of them counts as one) before it changes anything.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Part of the score</th>
                <th className="table-cell text-right">Weight now</th>
                <th className="table-cell text-right">Default</th>
              </tr>
            </thead>
            <tbody>
              {PARTS.map((part) => (
                <tr key={part.key} className="row-hover">
                  <td className="table-cell">{part.label}</td>
                  <td className="table-cell text-right font-medium">{percent(calibration.weights[part.key])}</td>
                  <td className="table-cell text-right muted">{percent(DEFAULT_WEIGHTS[part.key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Confidence shown</th>
                <th className="table-cell text-right">Actually right</th>
                <th className="table-cell text-right">Cases</th>
              </tr>
            </thead>
            <tbody>
              {calibration.confidenceMap.length === 0 && (
                <tr>
                  <td className="table-cell muted" colSpan={3}>
                    No scored signals yet.
                  </td>
                </tr>
              )}
              {calibration.confidenceMap.map((bucket) => (
                <tr key={bucket.from} className="row-hover">
                  <td className="table-cell">
                    {percent(bucket.from)}-{percent(bucket.to)} (avg {percent(bucket.predicted)})
                  </td>
                  <td className="table-cell text-right font-medium">{percent(bucket.actual)}</td>
                  <td className="table-cell text-right">{bucket.cases}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <ThresholdLine calibration={calibration} />
      <NudgeTable calibration={calibration} />
      {calibration.notes.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {calibration.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <p className="text-xs muted">
        {calibration.samples} scored signals{updatedAt ? ` · updated ${updatedAt.slice(0, 10)}` : ''} · runs with Evaluate after each close.
      </p>
    </section>
  );
}

function rate(value: number | null): string {
  return value === null ? '-' : percent(value);
}

// Formula alone vs formula + AI nudge, per OpenRouter model (best first).
function NudgeTable({ calibration }: { calibration: Calibration }) {
  const nudge = calibration.nudge;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">
        AI nudge: x{nudge.scale} now
        <span className="ml-2 font-normal muted">
          formula alone right {rate(nudge.formulaHitRate)}, with the nudge {rate(nudge.finalHitRate)} ({nudge.cases} cases)
        </span>
      </h3>
      <div className="table-scroll">
        <table className="w-full">
          <thead>
            <tr className="text-xs muted">
              <th className="table-cell">Model</th>
              <th className="table-cell text-right">Formula alone</th>
              <th className="table-cell text-right">With AI nudge</th>
              <th className="table-cell text-right">Nudge size</th>
              <th className="table-cell text-right">Cases</th>
            </tr>
          </thead>
          <tbody>
            {nudge.models.length === 0 && (
              <tr>
                <td className="table-cell muted" colSpan={5}>
                  No scored AI signals yet.
                </td>
              </tr>
            )}
            {nudge.models.map((stats) => (
              <tr key={stats.model} className="row-hover">
                <td className="table-cell">
                  {stats.model}
                  {nudge.preferredModels.includes(stats.model) && <span className="ml-1 text-xs text-up">tried first</span>}
                  {nudge.avoidModels.includes(stats.model) && <span className="ml-1 text-xs text-down">skipped</span>}
                </td>
                <td className="table-cell text-right">{percent(stats.formulaHitRate)}</td>
                <td className="table-cell text-right font-medium">{percent(stats.finalHitRate)}</td>
                <td className="table-cell text-right">x{stats.scale}</td>
                <td className="table-cell text-right">{stats.cases}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs muted">Models are ranked once they have {MIN_MODEL_CASES} separate cases; each gets its own nudge size from {MIN_SAMPLES}.</p>
    </div>
  );
}

// The BUY / SELL score levels now in use and the evidence behind them.
function ThresholdLine({ calibration }: { calibration: Calibration }) {
  const levels = calibration.thresholds;
  return (
    <p className="text-sm">
      <span className="font-semibold">Signal levels:</span> BUY from +{levels.buy} (STRONG +{levels.strongBuy}), SELL from -{levels.sell} (STRONG -
      {levels.strongSell}).{' '}
      <span className="muted">
        Past BUYs at this level beat the ASPI {rate(levels.buyHitRate)} of the time ({levels.buyCases} cases); SELLs lagged it {rate(levels.sellHitRate)} (
        {levels.sellCases} cases). A level moves (between 10 and 40) when signals just past it did not beat the market often enough.
      </span>
    </p>
  );
}
