import { LoadingFrame, SkeletonList, SkeletonTitle } from '@/components/Skeletons';

export default function Loading() {
  return (
    <LoadingFrame>
      <SkeletonTitle />
      <SkeletonList count={6} />
    </LoadingFrame>
  );
}
