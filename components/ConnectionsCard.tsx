// Card (stock page): how this company is tied to other listed companies, as a map (the company in the middle, each
// kind of link in a box around it, every linked stock clickable) and as a list with the full reasons. On phones the map
// sits in a box that scrolls sideways, with a full-screen view, and the list folds into a tree under it.
import Link from 'next/link';
import { LinkGroup, LinkKind } from '@/lib/connections/connections';
import { ConnectionsFullView } from './ConnectionsFullView';

// Map geometry, in SVG units (the drawing scales to the card's width).
const WIDTH = 760;
const PAD = 12;
const BOX_WIDTH = 236;
const CENTER_WIDTH = 170;
const CENTER_HEIGHT = 64;
const HEADER_HEIGHT = 30;
const ROW_HEIGHT = 26;
const PILL_HEIGHT = 22;
const BOX_BOTTOM = 8;
const BOX_GAP = 16;
const MIN_HEIGHT = 140;
const MAP_LINKS_PER_KIND = 5;
const SHORT_CHARS = 18;
const NAME_CHARS = 24;
const LIST_LINKS_PER_KIND = 8;
// On phones the map keeps a readable size and the box scrolls sideways.
const PHONE_MAP_CLASS = 'block w-[680px] max-w-none';

interface PlacedBox {
  group: LinkGroup;
  side: 'left' | 'right';
  x: number;
  y: number;
  height: number;
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function boxHeight(group: LinkGroup): number {
  return HEADER_HEIGHT + Math.min(group.links.length, MAP_LINKS_PER_KIND) * ROW_HEIGHT + BOX_BOTTOM;
}

// Each kind goes to whichever side is shorter so far, then each side is centred vertically.
function placeBoxes(groups: LinkGroup[]): { boxes: PlacedBox[]; height: number } {
  const sides: Record<'left' | 'right', LinkGroup[]> = { left: [], right: [] };
  const used = { left: 0, right: 0 };
  for (const group of groups) {
    const side = used.left <= used.right ? 'left' : 'right';
    sides[side].push(group);
    used[side] += boxHeight(group) + BOX_GAP;
  }
  const height = Math.max(MIN_HEIGHT, used.left, used.right) + PAD * 2;
  const boxes: PlacedBox[] = [];
  for (const side of ['left', 'right'] as const) {
    let y = (height - (used[side] - BOX_GAP)) / 2;
    const x = side === 'left' ? PAD : WIDTH - PAD - BOX_WIDTH;
    for (const group of sides[side]) {
      const boxHeightNow = boxHeight(group);
      boxes.push({ group, side, x, y, height: boxHeightNow });
      y += boxHeightNow + BOX_GAP;
    }
  }
  return { boxes, height };
}

function stockHref(symbol: string): string {
  return `/stocks/${encodeURIComponent(symbol)}`;
}

interface ConnectionMapProps {
  symbol: string;
  name: string;
  groups: LinkGroup[];
  className: string; // where and how big: desktop card, sideways-scroll box on phones, or the full view
}

function ConnectionMap({ symbol, name, groups, className }: ConnectionMapProps) {
  const { boxes, height } = placeBoxes(groups);
  const centerX = (WIDTH - CENTER_WIDTH) / 2;
  const centerY = (height - CENTER_HEIGHT) / 2;
  const middle = height / 2;
  const summary = groups.map((group) => `${group.label}: ${group.links.length}`).join(', ');
  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className={className} role="img" aria-label={`${shortSymbol(symbol)} connections. ${summary}`}>
      {boxes.map((box) => {
        const fromX = box.side === 'left' ? centerX : centerX + CENTER_WIDTH;
        const toX = box.side === 'left' ? box.x + BOX_WIDTH : box.x;
        const toY = box.y + HEADER_HEIGHT / 2;
        const bend = (fromX + toX) / 2;
        return <path key={`line-${box.group.kind}`} className="conn-line" d={`M ${fromX} ${middle} C ${bend} ${middle}, ${bend} ${toY}, ${toX} ${toY}`} />;
      })}

      <g>
        <rect className="conn-center" x={centerX} y={centerY} width={CENTER_WIDTH} height={CENTER_HEIGHT} rx={12} />
        <text className="conn-title" x={WIDTH / 2} y={centerY + 27} textAnchor="middle">
          {shortSymbol(symbol)}
        </text>
        <text className="conn-muted" x={WIDTH / 2} y={centerY + 46} textAnchor="middle">
          {clip(name, NAME_CHARS)}
        </text>
      </g>

      {boxes.map((box) => (
        <g key={box.group.kind}>
          <rect className="conn-box" x={box.x} y={box.y} width={BOX_WIDTH} height={box.height} rx={12} />
          <text className="conn-heading" x={box.x + 12} y={box.y + 19}>
            {box.group.label} ({box.group.links.length})
          </text>
          {box.group.links.slice(0, MAP_LINKS_PER_KIND).map((link, index) => {
            const pillY = box.y + HEADER_HEIGHT + index * ROW_HEIGHT;
            return (
              <a key={link.stockId} href={stockHref(link.symbol)} className="conn-link" aria-label={`${shortSymbol(link.symbol)}: ${link.reason}`}>
                <title>{`${link.name}: ${link.reason}`}</title>
                <rect className="conn-pill" x={box.x + 8} y={pillY} width={BOX_WIDTH - 16} height={PILL_HEIGHT} rx={6} />
                <text className="conn-text" x={box.x + 16} y={pillY + 15}>
                  {shortSymbol(link.symbol)}
                </text>
                <text className="conn-muted" x={box.x + BOX_WIDTH - 16} y={pillY + 15} textAnchor="end">
                  {clip(link.short, SHORT_CHARS)}
                </text>
              </a>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

const KIND_NOTES: Partial<Record<LinkKind, string>> = {
  directors: 'Same initials and surname on both boards (CSE lists boards per company, so this is a name match).',
  owners: 'Both companies have this holder at 5% or more in their newest top-20 lists. Funds that own a piece of most companies are left out.',
  moves: 'Correlation of daily price changes on days both traded, over about a year: 1 = always together.',
};

// Phones: the desktop map in a box you drag sideways, plus a full-screen view you can drag and zoom.
function PhoneMap({ symbol, name, groups }: { symbol: string; name: string; groups: LinkGroup[] }) {
  const { height } = placeBoxes(groups);
  return (
    <div className="space-y-2 md:hidden">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs muted">Drag the map sideways, or open the full view.</p>
        <ConnectionsFullView title={`${shortSymbol(symbol)} connections`} mapWidth={WIDTH} mapHeight={height}>
          <ConnectionMap symbol={symbol} name={name} groups={groups} className="block h-full w-full" />
        </ConnectionsFullView>
      </div>
      <div className="conn-scroll">
        <ConnectionMap symbol={symbol} name={name} groups={groups} className={PHONE_MAP_CLASS} />
      </div>
    </div>
  );
}

// Phone list: the company on top, a line running down to one branch per kind of link, each linked stock a tappable row
// with its reason.
function ConnectionTree({ symbol, name, groups }: { symbol: string; name: string; groups: LinkGroup[] }) {
  return (
    <details className="md:hidden">
      <summary className="cursor-pointer text-sm font-semibold">Every link with its reason</summary>
      <div className="conn-node mt-3">
        <p className="text-lg font-bold">{shortSymbol(symbol)}</p>
        <p className="text-xs muted">{name}</p>
      </div>
      <ul className="ml-5">
        {groups.map((group) => (
          <li key={group.kind} className="conn-branch">
            <div className="conn-branch-box">
              <h3 className="text-sm font-semibold">
                {group.label} ({group.links.length})
              </h3>
              <ul className="mt-2 space-y-1.5">
                {group.links.slice(0, LIST_LINKS_PER_KIND).map((link) => (
                  <li key={link.stockId}>
                    <Link href={stockHref(link.symbol)} className="conn-row">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold">{shortSymbol(link.symbol)}</span>
                        <span className="text-xs muted">{link.short}</span>
                      </span>
                      <span className="block text-xs muted">{link.reason}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {KIND_NOTES[group.kind] && <p className="mt-2 text-xs muted">{KIND_NOTES[group.kind]}</p>}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

interface ConnectionsCardProps {
  symbol: string;
  name: string;
  groups: LinkGroup[];
  businessSummary: string | null;
}

export function ConnectionsCard({ symbol, name, groups, businessSummary }: ConnectionsCardProps) {
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Connections</h2>
        <p className="text-sm muted">
          How {shortSymbol(symbol)} is tied to other listed companies: group, boards, owners, peers and prices. Tied companies often move, and suffer,
          together.
        </p>
        {businessSummary && <p className="mt-2 text-sm">What it does: {businessSummary}</p>}
      </div>

      {groups.length === 0 ? (
        <p className="text-sm muted">
          No links on file yet. Boards are read by the sector sync (Admin → Sync sectors); group and owner links need the top-20 shareholder lists.
        </p>
      ) : (
        <>
          <ConnectionMap symbol={symbol} name={name} groups={groups} className="mx-auto hidden w-full max-w-4xl md:block" />
          <PhoneMap symbol={symbol} name={name} groups={groups} />
          <ConnectionTree symbol={symbol} name={name} groups={groups} />
          <div className="hidden gap-4 md:grid md:grid-cols-2">
            {groups.map((group) => (
              <div key={group.kind} className="space-y-1">
                <h3 className="text-sm font-semibold">{group.label}</h3>
                <ul className="space-y-1 text-sm">
                  {group.links.slice(0, LIST_LINKS_PER_KIND).map((link) => (
                    <li key={link.stockId}>
                      <Link href={stockHref(link.symbol)} className="font-medium underline">
                        {shortSymbol(link.symbol)}
                      </Link>{' '}
                      <span className="muted">{link.reason}</span>
                    </li>
                  ))}
                </ul>
                {KIND_NOTES[group.kind] && <p className="text-xs muted">{KIND_NOTES[group.kind]}</p>}
              </div>
            ))}
          </div>
        </>
      )}
      <p className="text-xs muted">From public filings (CSE company profiles, top-20 shareholder lists) and prices. Facts only, not a judgement of anyone.</p>
    </section>
  );
}
