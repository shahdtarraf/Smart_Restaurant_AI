import { forwardRef, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { RolesGuard } from './guards/roles.guard.js';
import { SupabaseAuthGuard } from './guards/supabase-auth.guard.js';
import {
  AUTH_GATEWAY,
  SupabaseAuthGateway,
} from './supabase-auth.gateway.js';

@Module({
  imports: [forwardRef(() => UsersModule)],
  controllers: [AuthController],
  providers: [
    AuthService,
    {
      provide: AUTH_GATEWAY,
      useClass: SupabaseAuthGateway,
    },
    {
      provide: APP_GUARD,
      useClass: SupabaseAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
  exports: [AuthService, AUTH_GATEWAY],
})
export class AuthModule {}
