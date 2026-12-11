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
import type { AppConfig } from '../config/configuration.js';

export const PG_POOL = Symbol('PG_POOL');
export const SUPABASE_CLIENT = Symbol('SUPABASE_CLIENT');

export type DependencyStatus = 'up' | 'down' | 'not_configured';

/**
 * خدمة الوصول لقاعدة البيانات.
 * - `pool`: اتصال PostgreSQL مباشر (للمعاملات الذرية والـ RPC في المراحل القادمة).
 * - `supabase`: عميل Supabase بصلاحية service-role (يُستخدم من الـ Backend فقط).
 * كلاهما `null` إن لم تُضبط متغيرات البيئة.
 */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);

  constructor(
    @Inject(PG_POOL) readonly pool: pg.Pool | null,
    @Inject(SUPABASE_CLIENT) readonly supabase: SupabaseClient | null,
  ) {}

  async ping(timeoutMs = 2000): Promise<DependencyStatus> {
    if (!this.pool) return 'not_configured';
    try {
      await Promise.race([
        this.pool.query('SELECT 1'),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('database ping timeout')), timeoutMs),
        ),
      ]);
      return 'up';
    } catch (error) {
      this.logger.warn(`Database ping failed: ${(error as Error).message}`);
      return 'down';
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
        const url = config.get('database.url', { infer: true });
        if (!url) return null;
        const pool = new pg.Pool({
          connectionString: url,
          max: 10,
          connectionTimeoutMillis: 2000,
        });
        // يمنع انهيار العملية عند انقطاع اتصال خامل
        pool.on('error', (err) =>
          new Logger('PgPool').error(`Idle client error: ${err.message}`),
        );
        return pool;
      },
    },
    {
      provide: SUPABASE_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>): SupabaseClient | null => {
        const url = config.get('supabase.url', { infer: true });
        const key = config.get('supabase.serviceRoleKey', { infer: true });
        if (!url || !key) return null;
        return createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
      },
    },
    DatabaseService,
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {}
