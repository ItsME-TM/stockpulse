// Placeholder shown while the News page loads.
import { LoadingFrame, SkeletonList, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <div className="skeleton h-20" />
      <SkeletonList count={6} />
    </LoadingFrame>
  );
}
