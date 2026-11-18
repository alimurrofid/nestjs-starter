import { Injectable } from '@nestjs/common';
import { hash as argonHash, verify as argonVerify } from 'argon2';

@Injectable()
export class PasswordService {
  private dummyHashPromise?: Promise<string>;

  hash(password: string): Promise<string> {
    return argonHash(password, {
      type: 2,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argonVerify(hash, password);
    } catch {
      return false;
    }
  }

  async verifyDummy(password: string): Promise<void> {
    this.dummyHashPromise ??= this.hash('dummy-password-for-timing');
    await this.verify(await this.dummyHashPromise, password);
  }
}
