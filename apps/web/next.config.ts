import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The shared game logic is TypeScript source in the monorepo; compile it with the app.
  transpilePackages: ['@gts/core'],
  poweredByHeader: false,
  experimental: {
    // Imported files and pasted lists arrive as parsed rows; a 10,000-song playlist is about 2 MB.
    serverActions: { bodySizeLimit: '4mb' },
  },
  // Dev only: lets a second browser profile on 127.0.0.1 (separate cookies, so a second player)
  // load the dev server's scripts. Add your LAN address here to test from a phone.
  allowedDevOrigins: ['127.0.0.1'],
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
