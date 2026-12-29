import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The browser tests build into their own folder, so they never leave a test site key in .next.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  turbopack: { root: import.meta.dirname },
  // Both would write an AGENTS.md into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
