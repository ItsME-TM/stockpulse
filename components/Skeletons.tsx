// Placeholders shaped like the real page, shown by the loading.tsx files while data loads.

export function SkeletonTitle({ withText = true }: { withText?: boolean }) {
  return (
    <div className="space-y-2">
      <div className="skeleton h-7 w-48" />
      {withText && <div className="skeleton h-4 w-full max-w-xl" />}
    </div>
  );
}

export function SkeletonCards({ count = 3, height = 'h-28' }: { count?: number; height?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={`skeleton ${height}`} />
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 8 }: { rows?: number }) {
  return (
    <div className="card space-y-3">
      <div className="skeleton h-5 w-full" />
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-4">
          <div className="skeleton h-9 w-40 shrink-0" />
          <div className="skeleton h-4 flex-1" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonList({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="card space-y-2">
          <div className="skeleton h-4 w-3/4" />
          <div className="skeleton h-3 w-full" />
          <div className="skeleton h-3 w-5/6" />
        </div>
      ))}
    </div>
  );
}

// role="status" so screen readers announce that the page is loading.
export function LoadingFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6" role="status" aria-label="Loading">
      {children}
    </div>
  );
}
