import type { NextConfig } from 'next';

const api = process.env.API_URL ?? 'http://127.0.0.1:5201';

const config: NextConfig = {
  // Stops `next dev` writing instruction files for coding agents into the repository.
  agentRules: false,
  poweredByHeader: false,
  transpilePackages: ['@slate/ui', '@slate/domain'],
  // The browser only ever talks to this server, so the session cookie is same-origin.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        // Scripts are not yet restricted: that needs a nonce on every page.
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }];
  },
};
export default config;
