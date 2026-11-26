// Placeholder shown while the Portfolio page loads.
import { LoadingFrame, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <div className="skeleton h-24" />
      <SkeletonTable rows={6} />
    </LoadingFrame>
  );
}
