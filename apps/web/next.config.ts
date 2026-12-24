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
    ...(phase === PHASE_DEVELOPMENT_SERVER && {
      rewrites: async () =>
        API_PREFIXES.map((prefix) => ({
          source: `/${prefix}/:path*`,
          destination: `http://localhost:3001/${prefix}/:path*`,
        })),
    }),
  };
}
