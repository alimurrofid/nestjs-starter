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
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthenticatedUser, RequestWithContext } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import { CsrfService } from './csrf.service.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto, LoginDto, UpdateProfileDto } from './auth.dto.js';
import type { AuthContext, UserResponse } from './auth.mapper.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly csrf: CsrfService,
  ) {}

  @Public()
  @Get('csrf')
  @ApiOperation({ operationId: 'auth.csrf' })
  csrfToken(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.csrf.getOrCreate(request, response);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
      getTracker: (req: Record<string, unknown>) =>
        `${String(req.ip ?? '')}:${String((req.body as { username?: string } | undefined)?.username ?? '')}`,
    },
  })
  @ResponseMessage('Login berhasil.')
  @ApiOperation({ operationId: 'auth.login' })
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
  @ApiOperation({ operationId: 'auth.refresh' })
  refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthContext> {
    return this.auth.refresh(request, response);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'auth.logout' })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(request, response);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'auth.logoutAll' })
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user, request, response);
  }

  @Get('me')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'auth.me' })
  me(@CurrentUser() user: AuthenticatedUser): Promise<AuthContext> {
    return this.auth.me(user.id);
  }

  @Patch('profile')
  @ApiCookieAuth('access_token')
  @ResponseMessage('Profil diperbarui.')
  @ApiOperation({ operationId: 'auth.updateProfile' })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
    @Req() request: RequestWithContext,
  ): Promise<UserResponse> {
    return this.auth.updateProfile(user, dto, request as unknown as Request);
  }

  @Put('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'auth.changePassword' })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.changePassword(user, dto, request, response);
  }
}
