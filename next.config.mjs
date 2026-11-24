/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['jsdom', 'rss-parser', 'unpdf'], // unpdf ships its own PDF.js build; bundling it breaks it
};
export default nextConfig;
