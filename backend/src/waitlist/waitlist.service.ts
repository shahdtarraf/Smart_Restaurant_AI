import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AutomationService } from '../automation/automation.service.js';
import {
  OperationsRealtimePublisher,
  TABLES_REALTIME_CHANNEL,
} from '../common/operations-realtime.service.js';
import type { AppConfig } from '../config/configuration.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  WAITLIST_REPOSITORY,
  type WaitlistRepository,
} from './waitlist.repository.js';
import type {
  AssignWaitlistTableDto,
  CancelWaitlistDto,
  CreateWaitlistEntryDto,
  ListWaitlistQueryDto,
  NoShowWaitlistDto,
  NotifyWaitlistDto,
  SeatWaitlistDto,
  UpdateWaitlistEntryDto,
} from './waitlist.schemas.js';
import type {
  PaginatedResult,
  WaitlistCandidatesForTableDto,
  WaitlistDetailDto,
  WaitlistEntryDto,
  WaitlistSummaryDto,
} from './waitlist.types.js';

@Injectable()
export class WaitlistService {
  constructor(
    @Inject(WAITLIST_REPOSITORY)
    private readonly waitlistRepo: WaitlistRepository,
    private readonly realtime: OperationsRealtimePublisher,
    @Optional()
    private readonly configService?: ConfigService<AppConfig, true>,
    @Optional()
    private readonly notifications?: NotificationsService,
    @Optional()
    private readonly automation?: AutomationService,
  ) {}

  private getConfig() {
    return {
      timeZone:
        this.configService?.get('restaurant.timezone', { infer: true }) ??
        'Asia/Damascus',
      defaultTurnMinutes:
        this.configService?.get('reservations.defaultWaitTurnMinutes', {
          infer: true,
        }) ?? 45,
      notifyExpiryMinutes:
        this.configService?.get('reservations.waitlistNotifyExpiryMinutes', {
          infer: true,
        }) ?? 15,
    };
  }

  async createEntry(
    actor: AuthenticatedUser,
    dto: CreateWaitlistEntryDto,
  ): Promise<WaitlistDetailDto> {
    const created = await this.waitlistRepo.createEntryAtomic({
      actor,
      dto,
      defaultTurnMinutes: this.getConfig().defaultTurnMinutes,
    });
    await this.realtime.publish({
      domain: 'waitlist',
      eventType: 'waitlist_created',
      entityId: created.id,
      status: created.effectiveStatus,
      customerId: created.customerId,
    });
    return created;
  }

  async listEntries(
    actor: AuthenticatedUser,
    query: ListWaitlistQueryDto,
  ): Promise<PaginatedResult<WaitlistEntryDto>> {
    return this.waitlistRepo.listEntries({ actor, query });
  }

  async getSummary(): Promise<WaitlistSummaryDto> {
    return this.waitlistRepo.getSummary({ timeZone: this.getConfig().timeZone });
  }

  async getCandidatesForTable(
    tableId: string,
  ): Promise<WaitlistCandidatesForTableDto> {
    return this.waitlistRepo.getCandidatesForTable(tableId);
  }

  async getEntryDetail(
    actor: AuthenticatedUser,
    entryId: string,
  ): Promise<WaitlistDetailDto> {
    const detail = await this.waitlistRepo.getEntryDetail({ actor, entryId });
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
        message: 'سجل قائمة الانتظار غير موجود',
      });
    }
    return detail;
  }

  async updateEntry(
    actor: AuthenticatedUser,
    entryId: string,
    dto: UpdateWaitlistEntryDto,
  ): Promise<WaitlistDetailDto> {
    const updated = await this.waitlistRepo.updateEntryAtomic({
      actor,
      entryId,
      dto,
      defaultTurnMinutes: this.getConfig().defaultTurnMinutes,
    });
    await this.realtime.publish({
      domain: 'waitlist',
      eventType:
        dto.priorityLevel !== undefined
          ? 'waitlist_position_changed'
          : 'waitlist_updated',
      entityId: updated.id,
      status: updated.effectiveStatus,
      customerId: updated.customerId,
    });
    return updated;
  }

  async notifyEntry(
    actor: AuthenticatedUser,
    entryId: string,
    dto?: NotifyWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    const cfg = this.getConfig();
    const updated = await this.waitlistRepo.notifyEntryAtomic({
      actor,
      entryId,
      tableId: dto?.tableId ?? null,
      expiryMinutes: dto?.expiryMinutes ?? cfg.notifyExpiryMinutes,
      message: dto?.message ?? null,
      defaultTurnMinutes: cfg.defaultTurnMinutes,
    });
    await this.realtime.publish({
      domain: 'waitlist',
      eventType: 'waitlist_notified',
      entityId: updated.id,
      status: updated.effectiveStatus,
      customerId: updated.customerId,
      extraChannels: updated.assignedTableId
        ? [TABLES_REALTIME_CHANNEL]
        : undefined,
    });
    if (this.notifications && updated.customerId) {
      const notifSvc = this.notifications;
      const targetUserId = updated.customerId;
      void notifSvc.notifySafely(() =>
        notifSvc.createNotification({
          userId: targetUserId,
          type: 'waitlist_alert',
          titleAr: 'دورك في قائمة الانتظار أصبح جاهزاً',
          messageAr: `تم استدعاؤك في قائمة الانتظار${updated.assignedTableLabel ? ` وتخصيص ${updated.assignedTableLabel}` : ''} لعدد ${updated.partySize} ضيوف.`,
          priority: 'high',
          actionUrl: '/waitlist',
          relatedEntityType: 'waitlist',
          relatedEntityId: updated.id,
          domainEvent: 'waitlist.promoted',
          dedupKey: `waitlist-promoted:${updated.id}`,
        }),
      );
    }
    this.automation?.emitDomainEventSafely({
      eventType: 'waitlist.promoted',
      entityType: 'waitlist',
      entityId: updated.id,
      triggeredBy: actor.id,
      payload: {
        customerId: updated.customerId,
        partySize: updated.partySize,
        tableLabel: updated.assignedTableLabel,
      },
    });
    return updated;
  }

  async assignTable(
    actor: AuthenticatedUser,
    entryId: string,
    dto: AssignWaitlistTableDto,
  ): Promise<WaitlistDetailDto> {
    const cfg = this.getConfig();
    const updated = await this.waitlistRepo.assignTableAtomic({
      actor,
      entryId,
      tableId: dto.tableId,
      expiryMinutes: dto.expiryMinutes ?? cfg.notifyExpiryMinutes,
      defaultTurnMinutes: cfg.defaultTurnMinutes,
    });
    await this.realtime.publish({
      domain: 'waitlist',
      eventType: 'waitlist_notified',
      entityId: updated.id,
      status: updated.effectiveStatus,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    this.automation?.emitDomainEventSafely({
      eventType: 'waitlist.promoted',
      entityType: 'waitlist',
      entityId: updated.id,
      triggeredBy: actor.id,
      payload: {
        customerId: updated.customerId,
        partySize: updated.partySize,
        tableLabel: updated.assignedTableLabel,
      },
    });
    return updated;
  }

  async seatEntry(
    actor: AuthenticatedUser,
    entryId: string,
    dto?: SeatWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    const updated = await this.waitlistRepo.seatEntryAtomic({
      actor,
      entryId,
      tableId: dto?.tableId ?? null,
      defaultTurnMinutes: this.getConfig().defaultTurnMinutes,
    });
    await this.realtime.publish({
      domain: 'waitlist',
      eventType: 'waitlist_seated',
      entityId: updated.id,
      status: updated.effectiveStatus,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    return updated;
  }

  async cancelEntry(
    actor: AuthenticatedUser,
    entryId: string,
    dto: CancelWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    const updated = await this.waitlistRepo.cancelEntryAtomic({
      actor,
      entryId,
      reason: dto.reason,
      defaultTurnMinutes: this.getConfig().defaultTurnMinutes,
    });
    await this.realtime.publish({
      domain: 'waitlist',
      eventType: 'waitlist_cancelled',
      entityId: updated.id,
      status: updated.effectiveStatus,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    return updated;
  }

  async markNoShow(
    actor: AuthenticatedUser,
    entryId: string,
    dto?: NoShowWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    const updated = await this.waitlistRepo.markNoShowAtomic({
      actor,
      entryId,
      reason: dto?.reason ?? null,
      defaultTurnMinutes: this.getConfig().defaultTurnMinutes,
    });
    await this.realtime.publish({
      domain: 'waitlist',
      eventType: 'waitlist_no_show',
      entityId: updated.id,
      status: updated.effectiveStatus,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    return updated;
  }
}
