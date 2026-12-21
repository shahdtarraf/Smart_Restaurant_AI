import {
  BadRequestException,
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
import { resolveReservationTimeWindow } from '../common/timezone.helper.js';
import type { AppConfig } from '../config/configuration.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { TableAvailabilityQueryDto } from '../tables/tables.schemas.js';
import { TablesService } from '../tables/tables.service.js';
import type { TableAvailabilityResponseDto } from '../tables/tables.types.js';
import {
  RESERVATIONS_REPOSITORY,
  type ReservationsRepository,
} from './reservations.repository.js';
import type {
  AssignReservationTableDto,
  CalendarReservationsQueryDto,
  CancelReservationDto,
  CreateReservationDto,
  ListReservationsQueryDto,
  NoShowReservationDto,
  SeatReservationDto,
  UpdateReservationDto,
} from './reservations.schemas.js';
import type {
  PaginatedResult,
  ReservationCalendarResponseDto,
  ReservationDetailDto,
  ReservationSummaryDto,
  ReservationSummaryKpisDto,
} from './reservations.types.js';

@Injectable()
export class ReservationsService {
  constructor(
    @Inject(RESERVATIONS_REPOSITORY)
    private readonly reservationsRepo: ReservationsRepository,
    private readonly tablesService: TablesService,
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
      defaultDurationMinutes:
        this.configService?.get('reservations.defaultDurationMinutes', {
          infer: true,
        }) ?? 90,
      minDurationMinutes:
        this.configService?.get('reservations.minDurationMinutes', {
          infer: true,
        }) ?? 30,
      maxDurationMinutes:
        this.configService?.get('reservations.maxDurationMinutes', {
          infer: true,
        }) ?? 240,
      defaultGraceMinutes:
        this.configService?.get('reservations.defaultGraceMinutes', {
          infer: true,
        }) ?? 15,
    };
  }

  private resolveWindowOrThrow(input: {
    reservedFrom?: string;
    reservedUntil?: string;
    reservationDate?: string;
    startTime?: string;
    durationMinutes?: number;
  }) {
    const cfg = this.getConfig();
    try {
      return resolveReservationTimeWindow({
        ...input,
        defaultDurationMinutes: cfg.defaultDurationMinutes,
        minDurationMinutes: cfg.minDurationMinutes,
        maxDurationMinutes: cfg.maxDurationMinutes,
        timeZone: cfg.timeZone,
      });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.startsWith('INVALID_DURATION:')) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'INVALID_RESERVATION_DURATION',
          message: `مدة الحجز يجب أن تكون بين ${cfg.minDurationMinutes} و${cfg.maxDurationMinutes} دقيقة`,
        });
      }
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_RESERVATION_TIME',
        message: 'تاريخ أو وقت الحجز المدخل غير صالح',
      });
    }
  }

  async checkAvailability(
    actor: AuthenticatedUser,
    query: TableAvailabilityQueryDto,
  ): Promise<TableAvailabilityResponseDto> {
    return this.tablesService.checkAvailability(actor, query);
  }

  async createReservation(
    actor: AuthenticatedUser,
    dto: CreateReservationDto,
  ): Promise<ReservationDetailDto> {
    const cfg = this.getConfig();
    const resolved = this.resolveWindowOrThrow({
      reservedFrom: dto.reservedFrom,
      reservedUntil: dto.reservedUntil,
      reservationDate: dto.reservationDate,
      startTime: dto.startTime,
      durationMinutes: dto.durationMinutes,
    });

    const created = await this.reservationsRepo.createReservationAtomic({
      actor,
      dto,
      reservedFromIso: resolved.reservedFromIso,
      reservedUntilIso: resolved.reservedUntilIso,
      timeZone: cfg.timeZone,
      defaultGraceMinutes: cfg.defaultGraceMinutes,
    });

    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_created',
      entityId: created.id,
      referenceCode: created.confirmationCode,
      status: created.status,
      customerId: created.customerId,
      extraChannels: created.tableId ? [TABLES_REALTIME_CHANNEL] : undefined,
    });

    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(async () => {
        await notifSvc.dispatchToRoles({
          roles: ['receptionist', 'manager'],
          type: 'reservation_confirmation',
          titleAr: `حجز جديد: ${created.confirmationCode}`,
          messageAr: `تم تسجيل حجز جديد لعدد ${created.partySize} ضيوف بتاريخ ${created.localDate} الساعة ${created.localStartTime}.`,
          priority: 'normal',
          actionUrl: `/reservations/${created.id}`,
          relatedEntityType: 'reservation',
          relatedEntityId: created.id,
          domainEvent: 'reservation.created',
          dedupKey: `resv-created:${created.id}`,
        });
      });
    }
    this.automation?.emitDomainEventSafely({
      eventType: 'reservation.created',
      entityType: 'reservation',
      entityId: created.id,
      idempotencyKey: `reservation.created:${created.id}`,
      triggeredBy: actor.id,
      payload: {
        confirmationCode: created.confirmationCode,
        partySize: created.partySize,
        localDate: created.localDate,
        localStartTime: created.localStartTime,
      },
    });

    return created;
  }

  async listReservations(
    actor: AuthenticatedUser,
    query: ListReservationsQueryDto,
  ): Promise<PaginatedResult<ReservationSummaryDto>> {
    return this.reservationsRepo.listReservations({
      actor,
      query,
      timeZone: this.getConfig().timeZone,
    });
  }

  async getReservationCalendar(
    actor: AuthenticatedUser,
    query: CalendarReservationsQueryDto,
  ): Promise<ReservationCalendarResponseDto> {
    return this.reservationsRepo.getReservationCalendar({
      actor,
      query,
      timeZone: this.getConfig().timeZone,
    });
  }

  async getSummaryKpis(): Promise<ReservationSummaryKpisDto> {
    return this.reservationsRepo.getReservationSummaryKpis({
      timeZone: this.getConfig().timeZone,
    });
  }

  async getReservationDetail(
    actor: AuthenticatedUser,
    reservationId: string,
  ): Promise<ReservationDetailDto> {
    const detail = await this.reservationsRepo.getReservationDetail({
      actor,
      reservationId,
      timeZone: this.getConfig().timeZone,
    });
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'RESERVATION_NOT_FOUND',
        message: 'الحجز المطلوب غير موجود',
      });
    }
    return detail;
  }

  async updateReservation(
    actor: AuthenticatedUser,
    reservationId: string,
    dto: UpdateReservationDto,
  ): Promise<ReservationDetailDto> {
    const cfg = this.getConfig();
    const wantsTimeUpdate =
      dto.reservedFrom !== undefined ||
      dto.reservedUntil !== undefined ||
      dto.reservationDate !== undefined ||
      dto.startTime !== undefined ||
      dto.durationMinutes !== undefined;

    let resolvedWindow: {
      reservedFromIso: string;
      reservedUntilIso: string;
    } | null = null;

    if (wantsTimeUpdate) {
      const current = await this.getReservationDetail(actor, reservationId);
      const resolved = this.resolveWindowOrThrow({
        reservedFrom:
          dto.reservedFrom ??
          (dto.reservationDate || dto.startTime
            ? undefined
            : current.reservedFrom),
        reservedUntil: dto.reservedUntil,
        reservationDate: dto.reservationDate ?? current.localDate,
        startTime: dto.startTime ?? current.localStartTime,
        durationMinutes: dto.durationMinutes ?? current.durationMinutes,
      });
      resolvedWindow = {
        reservedFromIso: resolved.reservedFromIso,
        reservedUntilIso: resolved.reservedUntilIso,
      };
    }

    const updated = await this.reservationsRepo.updateReservationAtomic({
      actor,
      reservationId,
      dto,
      resolvedWindow,
      timeZone: cfg.timeZone,
    });

    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_updated',
      entityId: updated.id,
      referenceCode: updated.confirmationCode,
      status: updated.status,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });

    return updated;
  }

  async confirmReservation(
    actor: AuthenticatedUser,
    reservationId: string,
  ): Promise<ReservationDetailDto> {
    const updated = await this.reservationsRepo.confirmReservationAtomic({
      actor,
      reservationId,
      timeZone: this.getConfig().timeZone,
    });
    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_confirmed',
      entityId: updated.id,
      referenceCode: updated.confirmationCode,
      status: updated.status,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    if (this.notifications && updated.customerId && !updated.isGuestReservation) {
      const notifSvc = this.notifications;
      const targetUserId = updated.customerId;
      void notifSvc.notifySafely(() =>
        notifSvc.createNotification({
          userId: targetUserId,
          type: 'reservation_confirmation',
          titleAr: `تأكيد الحجز ${updated.confirmationCode}`,
          messageAr: `تم تأكيد حجزك بتاريخ ${updated.localDate} الساعة ${updated.localStartTime} لعدد ${updated.partySize} ضيوف${updated.tableLabel ? ` (طاولة ${updated.tableLabel})` : ''}.`,
          priority: 'normal',
          actionUrl: `/reservations/${updated.id}`,
          relatedEntityType: 'reservation',
          relatedEntityId: updated.id,
          domainEvent: 'reservation.confirmed',
          dedupKey: `resv-confirmed:${updated.id}`,
        }),
      );
    }
    return updated;
  }

  async assignTable(
    actor: AuthenticatedUser,
    reservationId: string,
    dto: AssignReservationTableDto,
  ): Promise<ReservationDetailDto> {
    const updated = await this.reservationsRepo.assignTableAtomic({
      actor,
      reservationId,
      tableId: dto.tableId,
      timeZone: this.getConfig().timeZone,
    });
    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_updated',
      entityId: updated.id,
      referenceCode: updated.confirmationCode,
      status: updated.status,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    return updated;
  }

  async seatReservation(
    actor: AuthenticatedUser,
    reservationId: string,
    dto?: SeatReservationDto,
  ): Promise<ReservationDetailDto> {
    const updated = await this.reservationsRepo.seatReservationAtomic({
      actor,
      reservationId,
      tableId: dto?.tableId ?? null,
      timeZone: this.getConfig().timeZone,
    });
    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_seated',
      entityId: updated.id,
      referenceCode: updated.confirmationCode,
      status: updated.status,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    return updated;
  }

  async completeReservation(
    actor: AuthenticatedUser,
    reservationId: string,
  ): Promise<ReservationDetailDto> {
    const updated = await this.reservationsRepo.completeReservationAtomic({
      actor,
      reservationId,
      timeZone: this.getConfig().timeZone,
    });
    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_completed',
      entityId: updated.id,
      referenceCode: updated.confirmationCode,
      status: updated.status,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    return updated;
  }

  async cancelReservation(
    actor: AuthenticatedUser,
    reservationId: string,
    dto: CancelReservationDto,
  ): Promise<ReservationDetailDto> {
    const updated = await this.reservationsRepo.cancelReservationAtomic({
      actor,
      reservationId,
      reason: dto.reason,
      timeZone: this.getConfig().timeZone,
    });
    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_cancelled',
      entityId: updated.id,
      referenceCode: updated.confirmationCode,
      status: updated.status,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.dispatchToRoles({
          roles: ['receptionist', 'manager'],
          type: 'reservation_confirmation',
          titleAr: `إلغاء الحجز ${updated.confirmationCode}`,
          messageAr: `تم إلغاء الحجز ${updated.confirmationCode} (${updated.localDate} ${updated.localStartTime}).`,
          priority: 'normal',
          actionUrl: `/reservations/${updated.id}`,
          relatedEntityType: 'reservation',
          relatedEntityId: updated.id,
          domainEvent: 'reservation.cancelled',
          dedupKey: `resv-cancelled:${updated.id}`,
        }),
      );
    }
    this.automation?.emitDomainEventSafely({
      eventType: 'reservation.cancelled',
      entityType: 'reservation',
      entityId: updated.id,
      idempotencyKey: `reservation.cancelled:${updated.id}`,
      triggeredBy: actor.id,
      payload: { confirmationCode: updated.confirmationCode },
    });
    return updated;
  }

  async markNoShow(
    actor: AuthenticatedUser,
    reservationId: string,
    dto?: NoShowReservationDto,
  ): Promise<ReservationDetailDto> {
    const updated = await this.reservationsRepo.markNoShowAtomic({
      actor,
      reservationId,
      reason: dto?.reason ?? null,
      timeZone: this.getConfig().timeZone,
    });
    await this.realtime.publish({
      domain: 'reservations',
      eventType: 'reservation_no_show',
      entityId: updated.id,
      referenceCode: updated.confirmationCode,
      status: updated.status,
      customerId: updated.customerId,
      extraChannels: [TABLES_REALTIME_CHANNEL],
    });
    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.dispatchToRoles({
          roles: ['manager', 'owner'],
          type: 'reservation_confirmation',
          titleAr: `تسجيل عدم حضور للحجز ${updated.confirmationCode}`,
          messageAr: `تم تسجيل حالة عدم الحضور (No-Show) للحجز ${updated.confirmationCode} لعدد ${updated.partySize} ضيوف.`,
          priority: 'normal',
          actionUrl: `/reservations/${updated.id}`,
          relatedEntityType: 'reservation',
          relatedEntityId: updated.id,
          domainEvent: 'reservation.no_show',
          dedupKey: `resv-noshow:${updated.id}`,
        }),
      );
    }
    return updated;
  }
}
