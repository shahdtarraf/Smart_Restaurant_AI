import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UsersController } from './users.controller.js';
import { PgUsersRepository, USERS_REPOSITORY } from './users.repository.js';
import { UsersService } from './users.service.js';
import { WorkspacesController } from './workspaces.controller.js';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [UsersController, WorkspacesController],
  providers: [
    UsersService,
    {
      provide: USERS_REPOSITORY,
      useClass: PgUsersRepository,
    },
  ],
  exports: [UsersService, USERS_REPOSITORY],
})
export class UsersModule {}
