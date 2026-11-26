// Placeholder shown while the Market page loads.
import { LoadingFrame, SkeletonCards, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <div className="skeleton h-32" />
      <SkeletonCards count={3} />
      <SkeletonTable rows={6} />
    </LoadingFrame>
  );
}
