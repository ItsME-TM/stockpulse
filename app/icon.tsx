// The browser tab icon, drawn from components/AppIcon.tsx.
import { ImageResponse } from 'next/og';
import AppIcon from '@/components/AppIcon';

const ICON_SIZE = 512;

export const size = { width: ICON_SIZE, height: ICON_SIZE };
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(<AppIcon size={ICON_SIZE} />, size);
}
