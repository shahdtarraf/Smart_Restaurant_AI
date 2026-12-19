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
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type DispatchNotificationDto,
  dispatchNotificationSchema,
  type ListNotificationsQueryDto,
  listNotificationsQuerySchema,
  type MarkAllReadDto,
  markAllReadSchema,
  type UpdateNotificationPreferencesDto,
  updateNotificationPreferencesSchema,
} from './notifications.schemas.js';
import { NotificationsService } from './notifications.service.js';
import type {
  DispatchNotificationBatchResult,
  NotificationItemDto,
  NotificationPreferencesDto,
  PaginatedNotificationsDto,
  UnreadCountDto,
} from './notifications.types.js';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  listMyNotifications(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listNotificationsQuerySchema))
    query: ListNotificationsQueryDto,
  ): Promise<PaginatedNotificationsDto> {
    return this.notificationsService.listMyNotifications(actor, query);
  }

  @Get('unread-count')
  getUnreadCount(
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<UnreadCountDto> {
    return this.notificationsService.getMyUnreadCount(actor);
  }

  @Get('preferences')
  getPreferences(
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<NotificationPreferencesDto> {
    return this.notificationsService.getMyPreferences(actor);
  }

  @Patch('preferences')
  updatePreferences(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(updateNotificationPreferencesSchema))
    body: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesDto> {
    return this.notificationsService.updateMyPreferences(actor, body);
  }

  @Post('mark-all-read')
  @HttpCode(HttpStatus.OK)
  markAllAsRead(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(markAllReadSchema)) body: MarkAllReadDto,
  ): Promise<{ updatedCount: number }> {
    return this.notificationsService.markAllAsRead(actor, body ?? {});
  }

  @Post('dispatch')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  dispatchManual(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(dispatchNotificationSchema))
    body: DispatchNotificationDto,
  ): Promise<DispatchNotificationBatchResult> {
    return this.notificationsService.dispatchManual(actor, body);
  }

  @Get(':notificationId')
  getNotificationDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('notificationId', new ParseUUIDPipe()) notificationId: string,
  ): Promise<NotificationItemDto> {
    return this.notificationsService.getMyNotificationDetail(
      actor,
      notificationId,
    );
  }

  @Patch(':notificationId/read')
  markAsRead(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('notificationId', new ParseUUIDPipe()) notificationId: string,
  ): Promise<NotificationItemDto> {
    return this.notificationsService.markAsRead(actor, notificationId);
  }
}
