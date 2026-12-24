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
    summary: 'Get CSRF token',
    description:
      'Creates or returns the CSRF token and sets the csrf_token cookie.',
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
    login_ip: {
      limit: 20,
      ttl: 60_000,
    },
  })
  @ResponseMessage('Signed in successfully.')
  @ApiEndpoint({
    summary: 'Sign in user',
    description: 'Sign-in succeeded; auth cookies are set.',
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
  @Throttle({
    default: { limit: 30, ttl: 60_000 },
    refresh_ip: { limit: 60, ttl: 60_000 },
  })
  @ResponseMessage('Token refreshed.')
  @ApiEndpoint({
    summary: 'Refresh access token',
    description: 'Refresh token rotated; new auth cookies are set.',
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
    summary: 'Sign out current session',
    description: 'Revokes the current session and clears all auth cookies.',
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
    summary: 'Sign out all sessions',
    description: 'Revokes all user sessions and clears all auth cookies.',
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
    summary: 'Get current user context',
    description: 'Auth context for the signed-in user.',
    response: AuthContextSchema,
  })
  me(@CurrentUser() user: AuthenticatedUser): Promise<AuthContext> {
    return this.auth.me(user.id);
  }

  @Patch('profile')
  @ResponseMessage('Profile updated.')
  @ApiEndpoint({
    summary: 'Update user profile',
    description: 'Updated user profile.',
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
    summary: 'Change user password',
    description:
      'Password updated; other sessions are revoked and the current session is rotated with a new refresh cookie.',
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
