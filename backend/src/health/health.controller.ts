import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { Public } from '../auth/auth.decorators.js';
import type { AppConfig } from '../config/configuration.js';
import { DatabaseService, DependencyStatus } from '../database/database.module.js';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** Liveness: يعيد 200 ما دامت العملية حيّة (لا يفحص التبعيات). */
  @Get()
  liveness() {
    return {
      status: 'ok',
      service: 'backend',
      timestamp: new Date().toISOString(),
      uptime: Math.round(process.uptime()),
      version: process.env.npm_package_version ?? '0.0.1',
    };
  }

  /** Readiness: يفحص قاعدة البيانات وn8n. 503 إن كانت تبعية مضبوطة وغير متاحة. */
  @Get('ready')
  async readiness(@Res({ passthrough: true }) res: Response) {
    const [database, n8n] = await Promise.all([
      this.database.ping(),
      this.checkN8n(),
    ]);
    const dependencies = { database, n8n };
    const anyDown = Object.values(dependencies).includes('down');
    res.status(anyDown ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.OK);
    return {
      status: anyDown ? 'degraded' : 'ok',
      service: 'backend',
      timestamp: new Date().toISOString(),
      dependencies,
    };
  }

  private async checkN8n(timeoutMs = 2000): Promise<DependencyStatus> {
    const baseUrl = this.config.get('n8n.baseUrl', { infer: true });
    if (!baseUrl) return 'not_configured';
    try {
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/healthz`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      return response.ok ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }
}
