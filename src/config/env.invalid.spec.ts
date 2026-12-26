import { afterEach, describe, expect, it, vi } from 'vitest';

describe('env module bootstrap', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('throws a stable error when process environment validation fails', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('PORT', '99999');
    vi.resetModules();

    await expect(import('./env.js')).rejects.toThrow(
      'Invalid environment configuration',
    );
    expect(consoleError).toHaveBeenCalledWith(
      'Invalid environment configuration',
    );
  });
});
