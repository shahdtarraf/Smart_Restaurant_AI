import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../database/database.module.js';
import { HealthController } from './health.controller.js';

const makeController = (dbStatus: 'up' | 'down' | 'not_configured') => {
  const database = { ping: vi.fn().mockResolvedValue(dbStatus) } as unknown as DatabaseService;
  const config = {
    get: vi.fn().mockReturnValue('http://127.0.0.1:1'),
  } as unknown as ConfigService<never, true>;
  return new HealthController(database, config as never);
};

describe('HealthController', () => {
  it('liveness يعيد status=ok و service=backend', () => {
    const result = makeController('not_configured').liveness();
    expect(result.status).toBe('ok');
    expect(result.service).toBe('backend');
    expect(typeof result.uptime).toBe('number');
  });

  it('readiness يعيد degraded مع 503 عند توقف تبعية مضبوطة', async () => {
    const statusMock = vi.fn();
    const res = { status: statusMock } as never as import('express').Response;
    const result = await makeController('down').readiness(res);
    expect(result.status).toBe('degraded');
    expect(result.dependencies.database).toBe('down');
    expect(statusMock).toHaveBeenCalledWith(503);
  });
});
