import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Req,
  Res,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { resolveClientIp } from '../auth/client-ip.util';
import { AlwaysAvailable } from '../common/decorators/always-available.decorator';
import { Public } from '../common/decorators/roles.decorator';
import { MeteoService } from './meteo.service';

const RATE_LIMIT_MAX_REQUESTS = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

interface RateBucket {
  count: number;
  windowStartMs: number;
}

@Controller('meteo')
@Public()
@AlwaysAvailable()
export class MeteoController {
  private readonly ipBuckets = new Map<string, RateBucket>();

  constructor(private readonly meteoService: MeteoService) {}

  resetRateLimitForTest(): void {
    this.ipBuckets.clear();
  }

  private enforceIpRateLimit(ip: string): void {
    const now = Date.now();
    if (this.ipBuckets.size > 500) {
      for (const [k, b] of this.ipBuckets.entries()) {
        if (now - b.windowStartMs >= RATE_LIMIT_WINDOW_MS) {
          this.ipBuckets.delete(k);
        }
      }
    }

    const current = this.ipBuckets.get(ip);
    if (!current || now - current.windowStartMs >= RATE_LIMIT_WINDOW_MS) {
      this.ipBuckets.set(ip, { count: 1, windowStartMs: now });
      return;
    }

    if (current.count >= RATE_LIMIT_MAX_REQUESTS) {
      throw new HttpException(
        'Trop de requêtes météo. Réessayez dans une minute.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    current.count += 1;
  }

  @Get('publique')
  async getPublicWeather(@Req() req: Request, @Res() res: Response): Promise<void> {
    const clientIp = resolveClientIp(req);
    this.enforceIpRateLimit(clientIp);

    const weather = await this.meteoService.getPublicWeather();
    if (!weather) {
      res.status(HttpStatus.NO_CONTENT).send();
      return;
    }

    res.status(HttpStatus.OK).json({
      temperatureC: weather.temperatureC,
      weatherCode: weather.weatherCode,
      isDay: weather.isDay,
      minTempC: weather.minTempC,
      maxTempC: weather.maxTempC,
      label: weather.label,
      updatedAt: weather.updatedAt,
    });
  }
}
