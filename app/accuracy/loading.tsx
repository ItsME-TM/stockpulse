// Placeholder shown while the Accuracy page loads.
import { LoadingFrame, SkeletonCards, SkeletonTable, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonCards count={3} />
      <SkeletonTable rows={5} />
    </LoadingFrame>
  );
}
