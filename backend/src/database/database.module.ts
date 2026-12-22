import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import type { AppConfig, DatabaseSslMode } from '../config/configuration.js';

export const PG_POOL = Symbol('PG_POOL');
export const SUPABASE_CLIENT = Symbol('SUPABASE_CLIENT');

export type DependencyStatus = 'up' | 'down' | 'not_configured';

const LOCAL_DB_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  'postgres',
  'restaurant_postgres',
  'host.docker.internal',
]);

const UNSUPPORTED_TX_POOLER_SQL_PATTERN =
  /^\s*(?:PREPARE|DEALLOCATE|LISTEN|UNLISTEN|DISCARD\s+ALL)\b/i;

export type PgPoolMode = 'session' | 'transaction';

export interface ResolvedPgConnection {
  connectionString: string;
  ssl: pg.PoolConfig['ssl'];
  isTransactionPooler: boolean;
  poolMode: PgPoolMode;
}

/**
 * يتحقق من أن الاستعلام المرسل عبر Transaction Pooler (المنفذ 6543)
 * لا يستخدم عبارات محضرة مسماة (Named Prepared Statements) أو أوامر مستوى الجلسة غير المدعومة.
 */
export function assertTransactionPoolerSafeQuery(queryTextOrConfig: unknown): void {
  if (!queryTextOrConfig) return;

  if (typeof queryTextOrConfig === 'string') {
    if (UNSUPPORTED_TX_POOLER_SQL_PATTERN.test(queryTextOrConfig)) {
      throw new Error(
        'Session-level SQL (PREPARE/DEALLOCATE/LISTEN/UNLISTEN/DISCARD ALL) is not supported on Supabase Transaction Pooler (port 6543)',
      );
    }
    return;
  }

  if (typeof queryTextOrConfig === 'object') {
    const cfg = queryTextOrConfig as { name?: unknown; text?: unknown };
    if (typeof cfg.name === 'string' && cfg.name.trim() !== '') {
      throw new Error(
        `Named prepared statement "${cfg.name}" is not supported on Supabase Transaction Pooler (port 6543); use unnamed parameterized queries instead`,
      );
    }
    if (
      typeof cfg.text === 'string' &&
      UNSUPPORTED_TX_POOLER_SQL_PATTERN.test(cfg.text)
    ) {
      throw new Error(
        'Session-level SQL (PREPARE/DEALLOCATE/LISTEN/UNLISTEN/DISCARD ALL) is not supported on Supabase Transaction Pooler (port 6543)',
      );
    }
  }
}

function guardClientForTransactionPooler<T extends pg.Pool | pg.PoolClient>(
  target: T,
): T {
  const originalQuery = target.query.bind(target) as (
    ...args: unknown[]
  ) => unknown;
  target.query = ((...args: unknown[]) => {
    assertTransactionPoolerSafeQuery(args[0]);
    return originalQuery(...args);
  }) as T['query'];
  return target;
}

/**
 * يحدد إعدادات SSL ووضع Transaction Pooler لاتصال PostgreSQL بشكل آمن:
 * - يدعم اتصالات Supabase السحابية (*.supabase.co / *.pooler.supabase.com) عبر TLS.
 * - يكتشف وضع Supavisor Transaction Pooler (المنفذ 6543 أو pgbouncer=true) ويزيل المعاملات الجلسية غير المتوافقة.
 * - يحافظ على التوافق مع PostgreSQL المحلي في Docker بدون SSL.
 */
export function resolvePgConnection(
  rawUrl: string,
  sslMode: DatabaseSslMode = 'auto',
): ResolvedPgConnection {
  const parsed = new URL(rawUrl);
  const hostname = parsed.hostname.toLowerCase();
  const urlSslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
  const pgbouncerFlag = parsed.searchParams.get('pgbouncer')?.toLowerCase();

  const isTransactionPooler =
    parsed.port === '6543' || pgbouncerFlag === 'true';
  const poolMode: PgPoolMode = isTransactionPooler ? 'transaction' : 'session';

  // نزيل معاملات pgbouncer و options الجلسية عند استخدام Transaction Pooler
  parsed.searchParams.delete('pgbouncer');
  if (isTransactionPooler) {
    parsed.searchParams.delete('options');
  }

  if (sslMode === 'false' || urlSslMode === 'disable') {
    parsed.searchParams.delete('sslmode');
    return {
      connectionString: parsed.toString(),
      ssl: false,
      isTransactionPooler,
      poolMode,
    };
  }

  const isSupabaseHost =
    hostname.endsWith('.supabase.co') || hostname.endsWith('.supabase.com');
  const isLocalHost = LOCAL_DB_HOSTS.has(hostname);

  const shouldUseSsl =
    sslMode === 'true' ||
    Boolean(urlSslMode) ||
    isSupabaseHost ||
    (sslMode === 'auto' && !isLocalHost);

  if (!shouldUseSsl) {
    return {
      connectionString: parsed.toString(),
      ssl: false,
      isTransactionPooler,
      poolMode,
    };
  }

  const verifyFull = urlSslMode === 'verify-full';
  // نزيل sslmode من الرابط حتى لا يفرض pg-connection-string سلوك verify-full على شهادة Supavisor الوسيطة
  if (urlSslMode && !verifyFull) {
    parsed.searchParams.delete('sslmode');
  }

  return {
    connectionString: parsed.toString(),
    ssl: { rejectUnauthorized: verifyFull },
    isTransactionPooler,
    poolMode,
  };
}

/**
 * خدمة الوصول لقاعدة البيانات.
 * - `pool`: اتصال PostgreSQL متوافق مع Supavisor Transaction Pooler (بدون عبارات محضرة مسماة).
 * - `supabase`: عميل Supabase بالمفتاح السري للخادم (`SUPABASE_SECRET_KEY` — Backend فقط).
 * كلاهما `null` إن لم تُضبط متغيرات البيئة بعد، مما يضمن إقلاعاً آمناً.
 */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);

  constructor(
    @Inject(PG_POOL) readonly pool: pg.Pool | null,
    @Inject(SUPABASE_CLIENT) readonly supabase: SupabaseClient | null,
  ) {}

  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>> {
    if (!this.pool) {
      throw new Error('Database pool is not configured');
    }
    return this.pool.query<T>(text, values);
  }

  /**
   * ينفذ معاملة ذرية متوافقة مع Transaction Pooler (تظل الجلسة مثبتة طوال BEGIN..COMMIT فقط).
   */
  async withTransaction<T>(
    fn: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    if (!this.pool) {
      throw new Error('Database pool is not configured');
    }
    const client = await this.pool.connect();
    let clientError: Error | null = null;
    const onClientError = (err: Error) => {
      clientError = err;
      this.logger.warn(`Active transaction PG client error: ${err.message}`);
    };
    client.on('error', onClientError);
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      if (!clientError) {
        await client.query('ROLLBACK').catch(() => undefined);
      }
      throw error;
    } finally {
      client.off('error', onClientError);
      client.release(clientError ?? undefined);
    }
  }

  async ping(timeoutMs = 10000): Promise<DependencyStatus> {
    if (!this.pool) return 'not_configured';
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.pool.query('SELECT 1'),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('database ping timeout')),
            timeoutMs,
          );
        }),
      ]);
      return 'up';
    } catch (error) {
      this.logger.warn(`Database ping failed: ${(error as Error).message}`);
      return 'down';
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.pool) await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>): pg.Pool | null => {
        const rawUrl = config.get('database.url', { infer: true });
        if (!rawUrl) return null;
        const sslMode = config.get('database.ssl', { infer: true });
        const { connectionString, ssl, isTransactionPooler } =
          resolvePgConnection(rawUrl, sslMode);
        const pool = new pg.Pool({
          connectionString,
          ssl,
          max: 10,
          connectionTimeoutMillis: 10000,
          idleTimeoutMillis: 20000,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
        });

        if (isTransactionPooler) {
          guardClientForTransactionPooler(pool);
          const originalConnect = pool.connect.bind(pool) as () => Promise<pg.PoolClient>;
          pool.connect = (async (...args: unknown[]) => {
            if (args.length > 0 && typeof args[0] === 'function') {
              const cb = args[0] as (
                err: Error | undefined,
                client: pg.PoolClient | undefined,
                done: (release?: unknown) => void,
              ) => void;
              try {
                const client = await originalConnect();
                guardClientForTransactionPooler(client);
                cb(undefined, client, (release?: unknown) =>
                  client.release(release as boolean | Error | undefined),
                );
              } catch (err) {
                cb(err as Error, undefined, () => undefined);
              }
              return undefined as unknown as pg.PoolClient;
            }
            const client = await originalConnect();
            return guardClientForTransactionPooler(client);
          }) as pg.Pool['connect'];
        }

        // يمنع انهيار العملية عند انقطاع اتصال خامل أو نشط (مثل ECONNRESET من Supavisor)
        const poolLogger = new Logger('PgPool');
        pool.on('error', (err) =>
          poolLogger.warn(`Idle client error: ${err.message}`),
        );
        pool.on('connect', (client) => {
          client.on('error', (err) =>
            poolLogger.warn(`PG client socket error: ${err.message}`),
          );
        });
        return pool;
      },
    },
    {
      provide: SUPABASE_CLIENT,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<AppConfig, true>,
      ): SupabaseClient | null => {
        const url = config.get('supabase.url', { infer: true });
        const secretKey = config.get('supabase.secretKey', { infer: true });
        if (!url || !secretKey) return null;
        return createClient(url, secretKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
      },
    },
    DatabaseService,
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {}
