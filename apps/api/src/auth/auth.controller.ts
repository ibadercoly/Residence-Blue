import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService, IssuedAuthResult, RequestMeta } from './auth.service';
import { ChangeInitialPasswordDto, ChangePasswordDto, LoginDto } from './dto/auth.dto';
import { Acces } from '../common/decorators/acces.decorator';
import { AllowDeferredRoles, Public, Roles } from '../common/decorators/roles.decorator';
import { AlwaysAvailable } from '../common/decorators/always-available.decorator';
import { ALL_ROLES, Role } from '@residence-blue/shared';
import { parseCookieHeader, REFRESH_COOKIE_NAME } from './jwt.util';

@Controller()
@AlwaysAvailable()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private extractMeta(req: Request, deviceLabel?: string): RequestMeta {
    // BUG-039 : ne JAMAIS lire l'en-tête X-Forwarded-For falsifiable.
    // On s'appuie uniquement sur req.ip (résolu par Express selon `trust proxy` sûr)
    // avec repli sur l'adresse socket réelle.
    return {
      ip: req.ip || req.socket?.remoteAddress,
      userAgent: req.headers['user-agent'],
      deviceLabel,
    };
  }

  private setRefreshCookie(res: Response, rawToken: string, maxAgeMs: number): void {
    const disableSecure = process.env.COOKIE_SECURE === 'false';
    res.cookie(REFRESH_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: !disableSecure,
      sameSite: 'strict',
      path: '/api/auth',
      maxAge: maxAgeMs,
    });
  }

  private clearRefreshCookie(res: Response): void {
    const disableSecure = process.env.COOKIE_SECURE === 'false';
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: !disableSecure,
      sameSite: 'strict',
      path: '/api/auth',
    });
  }

  private respondAuthenticated(res: Response, issued: IssuedAuthResult) {
    this.setRefreshCookie(res, issued.refreshTokenRaw, issued.refreshMaxAgeMs);
    return {
      status: issued.status,
      accessToken: issued.accessToken,
      expiresInSeconds: issued.expiresInSeconds,
      user: issued.user,
    };
  }

  @Public()
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto, this.extractMeta(req, dto.deviceLabel));
    return this.respondAuthenticated(res, result);
  }

  @Public()
  @Post('auth/refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = parseCookieHeader(req.headers.cookie);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    try {
      const result = await this.authService.refreshSession(rawRefresh, this.extractMeta(req));
      return this.respondAuthenticated(res, result);
    } catch (err) {
      this.clearRefreshCookie(res);
      throw err;
    }
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = parseCookieHeader(req.headers.cookie);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    const actor = (req as any).user as { id?: string; sid?: string } | undefined;
    const ip = this.extractMeta(req).ip;

    await this.authService.logoutByCookieOrSession(rawRefresh, actor?.sid, actor?.id, ip);
    this.clearRefreshCookie(res);
    return { loggedOut: true };
  }

  @Get('auth/me')
  @Roles(...ALL_ROLES)
  @AllowDeferredRoles()
  async getMe(@Req() req: Request) {
    const actor = (req as any).user as { id: string; sid?: string };
    return this.authService.getMe(actor.id, actor.sid);
  }

  @Post('auth/change-initial-password')
  @Acces({ allowAuthenticated: true })
  @AllowDeferredRoles()
  @HttpCode(HttpStatus.OK)
  async changeInitialPassword(
    @Body() dto: ChangeInitialPasswordDto,
    @Req() req: Request,
  ) {
    const actor = (req as any).user as { id: string; sid?: string };
    return this.authService.changeInitialPassword(
      actor.id,
      dto,
      actor.sid,
      this.extractMeta(req).ip,
    );
  }

  /** BUG-004 : changement de mot de passe volontaire exigeant l'ancien mot de passe (+2FA si active). */
  @Post('auth/change-password')
  @Acces({ allowAuthenticated: true })
  @AllowDeferredRoles()
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    const actor = (req as any).user as { id: string; sid?: string };
    return this.authService.changePassword(
      actor.id,
      dto,
      actor.sid,
      this.extractMeta(req).ip,
    );
  }

  @Get('auth/sessions')
  @Roles(Role.DIRECTION)
  async listAllSessions(@Query('userId') userId: string | undefined, @Req() req: Request) {
    const actor = (req as any).user as { sid?: string };
    return this.authService.listSessions(userId, actor?.sid);
  }

  @Get('auth/my-sessions')
  @Roles(...ALL_ROLES)
  @AllowDeferredRoles()
  async listMySessions(@Req() req: Request) {
    const actor = (req as any).user as { id: string; sid?: string };
    return this.authService.listSessions(actor.id, actor.sid);
  }

  @Delete('auth/sessions/:familyId')
  @Roles(...ALL_ROLES)
  @AllowDeferredRoles()
  @HttpCode(HttpStatus.OK)
  async revokeSession(@Param('familyId') familyId: string, @Req() req: Request) {
    const actor = (req as any).user as { id: string; role: string };
    return this.authService.revokeSessionByFamilyId(
      familyId,
      actor,
      this.extractMeta(req).ip,
    );
  }
}
