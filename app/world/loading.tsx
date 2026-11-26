// Placeholder shown while the World prices page loads.
import { LoadingFrame, SkeletonCards, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonCards count={6} height="h-56" />
      <div className="skeleton h-48" />
    </LoadingFrame>
  );
}
