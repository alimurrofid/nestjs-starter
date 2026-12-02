import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type {
  AuthenticatedUser,
  RequestWithContext,
} from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import { UserSchema } from '../../common/mappers/user.mapper.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { ChangePasswordDto, LoginDto, UpdateProfileDto } from './auth.dto.js';
import {
  AuthContextSchema,
  CsrfTokenSchema,
  type AuthContext,
  type UserResponse,
} from './auth.mapper.js';
import { AuthService } from './auth.service.js';
import { CsrfService } from './csrf.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly csrf: CsrfService,
  ) {}

  @Public()
  @Get('csrf')
  @ApiEndpoint({
    id: 'auth.csrf',
    summary: 'Ambil CSRF token',
    description:
      'CSRF token dibuat atau dikembalikan; cookie csrf_token ditetapkan.',
    response: CsrfTokenSchema,
  })
  @ResponseMessage('OK')
  csrfToken(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.csrf.getOrCreate(request, response);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
    },
  })
  @ResponseMessage('Login berhasil.')
  @ApiEndpoint({
    summary: 'Login user',
    description: 'Login berhasil; cookie auth ditetapkan.',
    response: AuthContextSchema,
  })
  login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthContext> {
    return this.auth.login(dto, request, response);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ResponseMessage('Token diperbarui.')
  @ApiEndpoint({
    summary: 'Refresh access token',
    description: 'Refresh token dirotasi; cookie auth baru ditetapkan.',
    response: AuthContextSchema,
    auth: 'refresh',
  })
  refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthContext> {
    return this.auth.refresh(request, response);
  }

  @OptionalAuth()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiEndpoint({
    summary: 'Logout sesi saat ini',
    description: 'Session saat ini dicabut dan seluruh cookie auth dihapus.',
    status: 204,
  })
  async logout(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(user, request, response);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiEndpoint({
    summary: 'Logout semua sesi',
    description: 'Seluruh session user dicabut dan seluruh cookie auth dihapus.',
    status: 204,
  })
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user, request, response);
  }

  @Get('me')
  @ApiEndpoint({
    summary: 'Ambil konteks user login',
    description: 'Auth context user saat ini.',
    response: AuthContextSchema,
  })
  me(@CurrentUser() user: AuthenticatedUser): Promise<AuthContext> {
    return this.auth.me(user.id);
  }

  @Patch('profile')
  @ResponseMessage('Profil diperbarui.')
  @ApiEndpoint({
    summary: 'Perbarui profil user',
    description: 'Profil user yang diperbarui.',
    response: UserSchema,
  })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
    @Req() request: RequestWithContext,
  ): Promise<UserResponse> {
    return this.auth.updateProfile(user, dto, request as unknown as Request);
  }

  @Put('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiEndpoint({
    summary: 'Ubah password user',
    description:
      'Password diubah; session lain dicabut dan session saat ini dirotasi dengan cookie refresh baru.',
    status: 204,
  })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.changePassword(user, dto, request, response);
  }
}
