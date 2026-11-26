// Placeholder shown while the Risk page loads.
import { LoadingFrame, SkeletonCards, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonCards count={4} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="skeleton h-48" />
        <div className="skeleton h-48" />
      </div>
      <SkeletonTable rows={5} />
    </LoadingFrame>
  );
}
