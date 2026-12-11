import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration.js';
import { envValidationSchema } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema: envValidationSchema,
      // يُقرأ backend/.env أولاً ثم .env في جذر المشروع
      envFilePath: ['.env', '../.env'],
    }),
    DatabaseModule,
    HealthModule,
  ],
})
export class AppModule {}
