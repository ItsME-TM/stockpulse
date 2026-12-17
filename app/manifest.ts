// Web app manifest: lets phones install the site like an app (name, colours, icons).
import type { MetadataRoute } from 'next';

// The page colour (app/globals.css --page): Android's own opening screen and the launch intro then match, with no blue flash.
const PAGE_COLOUR = '#0a0e16';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'StockPulse LK',
    short_name: 'StockPulse',
    description: 'Daily Sri Lankan market news, AI summaries and buy/hold/sell signals for your CSE holdings.',
    start_url: '/',
    display: 'standalone',
    background_color: PAGE_COLOUR,
    theme_color: PAGE_COLOUR,
    icons: [
      { src: '/icon', sizes: '512x512', type: 'image/png' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
  };
}
