import { describe, expect, it } from 'vitest';
import configuration from '../config/configuration.js';
import { envValidationSchema } from '../config/env.validation.js';
import {
  assertTransactionPoolerSafeQuery,
  DatabaseService,
  resolvePgConnection,
} from './database.module.js';

describe('Database & Supabase configuration', () => {
  it('يفعل وضع Session Mode مع TLS لاتصال Supabase Session Pooler على المنفذ 5432 المفضل لخادم NestJS المستمر', () => {
    const resolved = resolvePgConnection(
      'postgresql://postgres.projectref:encoded%40pass@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require&options=-c%20statement_timeout%3D30000',
      'auto',
    );
    expect(resolved.ssl).toEqual({ rejectUnauthorized: false });
    expect(resolved.isTransactionPooler).toBe(false);
    expect(resolved.poolMode).toBe('session');
    expect(resolved.connectionString).not.toContain('sslmode=');
    expect(resolved.connectionString).toContain('options=');
  });

  it('يفعل SSL ويكتشف وضع Transaction Pooler على المنفذ 6543 ويزيل المعاملات الجلسية', () => {
    const resolved = resolvePgConnection(
      'postgresql://postgres.projectref:encoded%40pass@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true&options=-c%20search_path%3Dpublic',
      'auto',
    );
    expect(resolved.ssl).toEqual({ rejectUnauthorized: false });
    expect(resolved.isTransactionPooler).toBe(true);
    expect(resolved.poolMode).toBe('transaction');
    expect(resolved.connectionString).not.toContain('sslmode=');
    expect(resolved.connectionString).not.toContain('pgbouncer=');
    expect(resolved.connectionString).not.toContain('options=');
  });

  it('يبقي SSL معطلاً و Session Mode مفعلاً لقاعدة PostgreSQL المحلية في Docker', () => {
    const resolved = resolvePgConnection(
      'postgresql://restaurant:change_me@localhost:5432/restaurant',
      'auto',
    );
    expect(resolved.ssl).toBe(false);
    expect(resolved.isTransactionPooler).toBe(false);
    expect(resolved.poolMode).toBe('session');
  });

  it('يمنع العبارات المحضرة المسماة وأوامر الجلسة غير المدعومة مع Transaction Pooler', () => {
    expect(() =>
      assertTransactionPoolerSafeQuery({
        name: 'named_stmt_not_allowed',
        text: 'SELECT $1::int',
        values: [1],
      }),
    ).toThrow(/Named prepared statement/);

    expect(() =>
      assertTransactionPoolerSafeQuery('LISTEN orders_channel'),
    ).toThrow(/Session-level SQL/);

    expect(() =>
      assertTransactionPoolerSafeQuery('PREPARE my_plan AS SELECT 1'),
    ).toThrow(/Session-level SQL/);

    // الاستعلامات غير المسماة والمعاملات العادية مسموحة
    expect(() =>
      assertTransactionPoolerSafeQuery({
        text: 'SELECT 1 WHERE $1 = 1',
        values: [1],
      }),
    ).not.toThrow();
  });

  it('يرفض تمرير مفتاح سري sb_secret_* داخل SUPABASE_PUBLISHABLE_KEY', () => {
    const { error } = envValidationSchema.validate({
      SUPABASE_PUBLISHABLE_KEY: 'sb_secret_should_not_be_here',
    });
    expect(error).toBeDefined();
  });

  it('يفصل MIGRATION_DATABASE_URL عن وقت التشغيل ويرفض استخدام المنفذ 6543 للترحيل', () => {
    const invalidMigrationPort = envValidationSchema.validate({
      MIGRATION_DATABASE_URL:
        'postgresql://postgres.projectref:encoded%40pass@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
    });
    expect(invalidMigrationPort.error).toBeDefined();

    const validSessionMigrationPort = envValidationSchema.validate({
      MIGRATION_DATABASE_URL:
        'postgresql://postgres.projectref:encoded%40pass@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    });
    expect(validSessionMigrationPort.error).toBeUndefined();

    const prevDbUrl = process.env.DATABASE_URL;
    const prevMigUrl = process.env.MIGRATION_DATABASE_URL;
    try {
      delete process.env.DATABASE_URL;
      process.env.MIGRATION_DATABASE_URL =
        'postgresql://postgres.projectref:encoded%40pass@aws-0-eu-west-1.pooler.supabase.com:5432/postgres';
      const cfg = configuration();
      expect(cfg.database.url).toBeNull();
      expect(cfg.database.migrationUrl).toContain(':5432/');
    } finally {
      if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDbUrl;
      if (prevMigUrl === undefined) delete process.env.MIGRATION_DATABASE_URL;
      else process.env.MIGRATION_DATABASE_URL = prevMigUrl;
    }
  });

  it('يقرأ التسميات الحديثة SUPABASE_PUBLISHABLE_KEY و SUPABASE_SECRET_KEY بأمان', () => {
    const prevPub = process.env.SUPABASE_PUBLISHABLE_KEY;
    const prevSec = process.env.SUPABASE_SECRET_KEY;
    try {
      process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_placeholder';
      process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_placeholder';
      const cfg = configuration();
      expect(cfg.supabase.publishableKey).toBe('sb_publishable_test_placeholder');
      expect(cfg.supabase.secretKey).toBe('sb_secret_test_placeholder');
    } finally {
      process.env.SUPABASE_PUBLISHABLE_KEY = prevPub;
      process.env.SUPABASE_SECRET_KEY = prevSec;
    }
  });

  it('يعيد not_configured عند عدم تهيئة اتصال قاعدة البيانات', async () => {
    const service = new DatabaseService(null, null);
    await expect(service.ping()).resolves.toBe('not_configured');
  });
});
