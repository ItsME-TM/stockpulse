// The layout stays mounted between pages, so its animations only run once. A template is re-created on every
// navigation, which replays the page-enter animation each time a tab is opened.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
