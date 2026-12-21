import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AiModule } from './ai/ai.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AutomationModule } from './automation/automation.module.js';
import { BillingModule } from './billing/billing.module.js';
import { OperationsRealtimeModule } from './common/operations-realtime.service.js';
import configuration from './config/configuration.js';
import { envValidationSchema } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { MenuModule } from './menu/menu.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { RecommendationsModule } from './recommendations/recommendations.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { StaffModule } from './staff/staff.module.js';
import { TablesModule } from './tables/tables.module.js';
import { UsersModule } from './users/users.module.js';
import { WaitlistModule } from './waitlist/waitlist.module.js';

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
    OperationsRealtimeModule,
    NotificationsModule,
    AutomationModule,
    HealthModule,
    UsersModule,
    AuthModule,
    MenuModule,
    InventoryModule,
    OrdersModule,
    TablesModule,
    ReservationsModule,
    WaitlistModule,
    BillingModule,
    ReviewsModule,
    RecommendationsModule,
    AnalyticsModule,
    AiModule,
    StaffModule,
    ReportsModule,
  ],
})
export class AppModule {}
