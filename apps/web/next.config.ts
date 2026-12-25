import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

// The browser calls the API on the page's own host. In the cluster the Ingress does the
// forwarding; rewrites are fixed at build time, so only the development server has them.
const API_PREFIXES = ['auth', 'watches', 'unsubscribe', 'healthz'];

export default function config(phase: string): NextConfig {
  return {
    transpilePackages: ['@job-alerts/shared'],
    // `next dev` would otherwise write its own blocks into AGENTS.md.
    agentRules: false,
    experimental: { agentUpgrade: false },
    // The cluster image runs the traced server, without the workspace's node_modules.
    output: 'standalone',
    // The image is built on one architecture for two, so the optimizer's native library won't do.
    images: { unoptimized: true },
    ...(phase === PHASE_DEVELOPMENT_SERVER && {
      rewrites: async () =>
        API_PREFIXES.map((prefix) => ({
          source: `/${prefix}/:path*`,
          destination: `http://localhost:3001/${prefix}/:path*`,
        })),
    }),
  };
}
