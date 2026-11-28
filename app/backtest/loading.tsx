// Placeholder shown while the Backtest page replays the rule over the price history.
import { LoadingFrame, SkeletonCards, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonCards count={4} height="h-28" />
      <SkeletonTable rows={6} />
    </LoadingFrame>
  );
}
