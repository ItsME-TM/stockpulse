// Placeholder shown while the Whales page loads.
import { LoadingFrame, SkeletonCards, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonCards count={2} />
      <SkeletonTable rows={6} />
    </LoadingFrame>
  );
}
