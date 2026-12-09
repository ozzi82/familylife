import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

describe('@familylife/portion-engine', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@familylife/portion-engine');
  });
});
