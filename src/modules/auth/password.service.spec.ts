import { describe, expect, it, vi } from 'vitest';
import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes with Argon2id and verifies the correct password', async () => {
    const hash = await service.hash('CorrectHorseBatteryStaple');
    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(
      service.verify(hash, 'CorrectHorseBatteryStaple'),
    ).resolves.toBe(true);
    await expect(service.verify(hash, 'WrongPassword')).resolves.toBe(false);
  });

  it('returns false for malformed or unsupported hashes instead of throwing', async () => {
    await expect(service.verify('not-a-hash', 'password')).resolves.toBe(false);
    await expect(service.verify('', 'password')).resolves.toBe(false);
    await expect(service.verify('$argon2id$invalid', 'password')).resolves.toBe(
      false,
    );
  });

  it('runs a real dummy hash verify and caches the dummy hash across calls', async () => {
    const hashSpy = vi.spyOn(service, 'hash');
    const verifySpy = vi.spyOn(service, 'verify');

    await expect(service.verifyDummy('candidate-1')).resolves.toBeUndefined();
    await expect(service.verifyDummy('candidate-2')).resolves.toBeUndefined();

    expect(hashSpy).toHaveBeenCalledTimes(1);
    expect(verifySpy).toHaveBeenCalledTimes(2);
    const dummyHash = verifySpy.mock.calls[0]?.[0];
    expect(dummyHash).toMatch(/^\$argon2id\$/);
    expect(verifySpy.mock.calls[1]?.[0]).toBe(dummyHash);
  });
});
