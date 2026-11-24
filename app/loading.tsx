import { LoadingFrame, SkeletonCards, SkeletonTitle } from '@/components/Skeletons';

// Shown instantly while a page loads, so clicking a link always gives feedback.
export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle withText={false} />
      <SkeletonCards count={3} />
      <div className="skeleton h-64" />
    </LoadingFrame>
  );
}
