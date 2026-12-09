import { describe, expect, it } from 'vitest';
import { handleNoop } from './jobs';

describe('worker jobs', () => {
  it('handles the no-op job', async () => {
    await expect(handleNoop({ note: 'synthetic' })).resolves.toEqual({
      handled: true,
      note: 'synthetic',
    });
  });
});
