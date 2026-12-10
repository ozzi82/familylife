import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

const repoRoot = path.join(import.meta.dirname, '../../');

// Local development reads the monorepo root .env.local (see docs/deploy/LOCAL.md).
// Deployed containers get their environment from Coolify and have no such file.
const rootEnv = path.join(repoRoot, '.env.local');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Standalone server for container deployment (Coolify). The tracing root is the
  // monorepo root so workspace packages are included in the output.
  output: 'standalone',
  outputFileTracingRoot: repoRoot,
  transpilePackages: ['@familylife/shared', '@familylife/database', '@familylife/safety-engine'],
};

export default nextConfig;
