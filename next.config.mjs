/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['jsdom', 'rss-parser', 'unpdf'], // unpdf ships its own PDF.js build; bundling it breaks it
  // The service worker (phone notifications) must never be served stale, or a fix to it would not reach the phone.
  async headers() {
    return [{ source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] }];
  },
};
export default nextConfig;
