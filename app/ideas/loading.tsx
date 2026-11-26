// Placeholder shown while the Ideas page loads.
import { LoadingFrame, SkeletonCards, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonCards count={4} height="h-40" />
      <SkeletonTable rows={6} />
    </LoadingFrame>
  );
}
