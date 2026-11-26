// Web app manifest: lets phones install the site like an app (name, colours, icons).
import type { MetadataRoute } from 'next';

const BRAND_BLUE = '#0b5cad';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'StockPulse LK',
    short_name: 'StockPulse',
    description: 'Daily Sri Lankan market news, AI summaries and buy/hold/sell signals for your CSE holdings.',
    start_url: '/',
    display: 'standalone',
    background_color: BRAND_BLUE,
    theme_color: BRAND_BLUE,
    icons: [
      { src: '/icon', sizes: '512x512', type: 'image/png' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
  };
}
