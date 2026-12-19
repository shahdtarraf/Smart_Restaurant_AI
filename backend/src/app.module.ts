import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import configuration from './config/configuration.js';
import { envValidationSchema } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { MenuModule } from './menu/menu.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { UsersModule } from './users/users.module.js';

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
    UsersModule,
    AuthModule,
    MenuModule,
    InventoryModule,
    OrdersModule,
  ],
})
export class AppModule {}
