import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { CsrfService } from './csrf.service.js';
import { PasswordService } from './password.service.js';
import { SessionCleanupService } from './session-cleanup.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';

@Global()
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [
    AuthService,
    CsrfService,
    PasswordService,
    SessionService,
    SessionCleanupService,
    TokenService,
  ],
  exports: [
    AuthService,
    CsrfService,
    PasswordService,
    SessionService,
    TokenService,
  ],
})
export class AuthModule {}
