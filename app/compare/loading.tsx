// Placeholder shown while the Compare page loads.
import { LoadingFrame, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <div className="skeleton h-16" />
      <SkeletonTable rows={11} />
    </LoadingFrame>
  );
}
