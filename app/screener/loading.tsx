// Placeholder shown while the Screener page loads.
import { LoadingFrame, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <div className="skeleton h-28" />
      <SkeletonTable rows={10} />
    </LoadingFrame>
  );
}
