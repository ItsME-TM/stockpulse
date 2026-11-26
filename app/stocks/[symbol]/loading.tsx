// Placeholder shown while a stock page loads.
import { LoadingFrame, SkeletonCards, SkeletonList, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <div className="skeleton h-56" />
      <div className="skeleton h-48" />
      <SkeletonCards count={3} />
      <SkeletonList count={3} />
    </LoadingFrame>
  );
}
