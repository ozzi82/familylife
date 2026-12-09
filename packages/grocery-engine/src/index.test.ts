import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

describe('@familylife/grocery-engine', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@familylife/grocery-engine');
  });
});
