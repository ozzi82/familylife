// T-SEC-012 (partial, M1-04): module-boundary lint rules reject forbidden imports.
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIds(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

describe('module boundaries (ADR-0002, ADR-0003)', () => {
  it.each(['safety-engine', 'nutrition-engine', 'metabolic-engine', 'portion-engine'])(
    '%s cannot import the database, AI, I/O modules or read the clock',
    async (pkg) => {
      const file = `packages/${pkg}/src/violation.ts`;
      expect(await ruleIds("import '@familylife/database';\n", file)).toContain(
        'no-restricted-imports',
      );
      expect(await ruleIds("import '@familylife/ai-orchestrator';\n", file)).toContain(
        'no-restricted-imports',
      );
      expect(await ruleIds("import 'node:fs';\n", file)).toContain('no-restricted-imports');
      expect(await ruleIds("import 'postgres';\n", file)).toContain('no-restricted-imports');
      expect(await ruleIds('export const t = Date.now();\n', file)).toContain(
        'no-restricted-properties',
      );
    },
  );

  it('ai-orchestrator cannot import the database or the publication service', async () => {
    const file = 'packages/ai-orchestrator/src/violation.ts';
    expect(await ruleIds("import '@familylife/database';\n", file)).toContain(
      'no-restricted-imports',
    );
    expect(await ruleIds("import '../../web/src/server/publication-service';\n", file)).toContain(
      'no-restricted-imports',
    );
  });

  it('only @familylife/database may import a raw Postgres driver', async () => {
    expect(await ruleIds("import 'postgres';\n", 'apps/web/src/app/page.tsx')).toContain(
      'no-restricted-imports',
    );
    expect(await ruleIds("import 'postgres';\n", 'packages/database/src/client.ts')).not.toContain(
      'no-restricted-imports',
    );
  });
});
