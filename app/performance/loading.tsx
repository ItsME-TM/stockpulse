// Placeholder shown while the Performance page loads.
import { LoadingFrame, SkeletonCards, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonCards count={3} />
      <div className="skeleton h-72" />
      <SkeletonTable rows={5} />
    </LoadingFrame>
  );
}
