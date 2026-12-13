import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser, UserDetailDto } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type AdminUpdateUserDto,
  adminUpdateUserSchema,
  type CreateStaffDto,
  createStaffSchema,
  type ListUsersQueryDto,
  listUsersQuerySchema,
  type UpdateAccountStatusDto,
  updateAccountStatusSchema,
  type UpdateSelfProfileDto,
  updateSelfProfileSchema,
  type UpdateUserRoleDto,
  updateUserRoleSchema,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  getSelfProfile(
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<UserDetailDto> {
    return this.usersService.getSelfProfile(currentUser);
  }

  @Patch('me')
  updateSelfProfile(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body(new JoiValidationPipe(updateSelfProfileSchema))
    body: UpdateSelfProfileDto,
  ): Promise<UserDetailDto> {
    return this.usersService.updateSelfProfile(currentUser, body);
  }

  @Get('customers')
  @Roles('receptionist', 'manager', 'owner')
  listCustomers(): Promise<UserDetailDto[]> {
    return this.usersService.listCustomers();
  }

  @Get()
  @Roles('manager', 'owner')
  listUsers(
    @Query(new JoiValidationPipe(listUsersQuerySchema))
    query: ListUsersQueryDto,
  ): Promise<UserDetailDto[]> {
    return this.usersService.listUsers(query);
  }

  @Post('staff')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createStaff(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body(new JoiValidationPipe(createStaffSchema)) body: CreateStaffDto,
  ): Promise<UserDetailDto> {
    return this.usersService.createStaff(currentUser, body);
  }

  @Get(':id')
  @Roles('receptionist', 'manager', 'owner')
  getUserById(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<UserDetailDto> {
    return this.usersService.getUserById(currentUser, id);
  }

  @Patch(':id')
  @Roles('manager', 'owner')
  adminUpdateUser(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(adminUpdateUserSchema))
    body: AdminUpdateUserDto,
  ): Promise<UserDetailDto> {
    return this.usersService.adminUpdateUser(currentUser, id, body);
  }

  @Patch(':id/role')
  @Roles('owner')
  updateUserRole(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(updateUserRoleSchema)) body: UpdateUserRoleDto,
  ): Promise<UserDetailDto> {
    return this.usersService.updateUserRole(currentUser, id, body);
  }

  @Patch(':id/status')
  @Roles('manager', 'owner')
  updateAccountStatus(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(updateAccountStatusSchema))
    body: UpdateAccountStatusDto,
  ): Promise<UserDetailDto> {
    return this.usersService.updateAccountStatus(currentUser, id, body);
  }
}
