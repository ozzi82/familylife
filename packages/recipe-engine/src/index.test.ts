import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

describe('@familylife/recipe-engine', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@familylife/recipe-engine');
  });
});
