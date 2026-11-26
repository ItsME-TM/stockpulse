// The iPhone home-screen icon, drawn from components/AppIcon.tsx.
import { ImageResponse } from 'next/og';
import AppIcon from '@/components/AppIcon';

const APPLE_ICON_SIZE = 180;

export const size = { width: APPLE_ICON_SIZE, height: APPLE_ICON_SIZE };
export const contentType = 'image/png';

// iOS rounds the corners itself, so the artwork fills the whole square.
export default function AppleIcon() {
  return new ImageResponse(<AppIcon size={APPLE_ICON_SIZE} />, size);
}
