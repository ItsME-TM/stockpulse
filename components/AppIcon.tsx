// The app icon artwork, drawn once and rendered at different sizes by app/icon.tsx and app/apple-icon.tsx.
const BRAND_BLUE = '#0b5cad';
const LINE_WHITE = '#ffffff';
const ARROW_ORANGE = '#e8890c';

export default function AppIcon({ size }: { size: number }) {
  return (
    <div style={{ width: size, height: size, display: 'flex', background: BRAND_BLUE }}>
      <svg width={size} height={size} viewBox="0 0 100 100">
        <polyline points="16,68 36,48 52,60 82,28" fill="none" stroke={LINE_WHITE} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
        <polygon points="86,22 86,44 66,26" fill={ARROW_ORANGE} />
      </svg>
    </div>
  );
}
