import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Standalone server for container deployment (Coolify). The tracing root is the
  // monorepo root so workspace packages are included in the output.
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  transpilePackages: ['@familylife/shared'],
};

export default nextConfig;
