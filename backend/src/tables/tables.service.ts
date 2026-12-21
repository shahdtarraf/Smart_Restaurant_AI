import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import { resolveReservationTimeWindow } from '../common/timezone.helper.js';
import type { AppConfig } from '../config/configuration.js';
import {
  TABLES_REPOSITORY,
  type TablesRepository,
} from './tables.repository.js';
import type {
  CreateTableDto,
  ListTablesQueryDto,
  SaveFloorPlanDto,
  TableAvailabilityQueryDto,
  UpdateTableDto,
  UpdateTableStatusDto,
} from './tables.schemas.js';
import type {
  TableAvailabilityResponseDto,
  TableDetailDto,
  TableSummaryDto,
} from './tables.types.js';

@Injectable()
export class TablesService {
  constructor(
    @Inject(TABLES_REPOSITORY)
    private readonly tablesRepo: TablesRepository,
    private readonly realtime: OperationsRealtimePublisher,
    @Optional()
    private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  private getTimezone(): string {
    return (
      this.configService?.get('restaurant.timezone', { infer: true }) ??
      'Asia/Damascus'
    );
  }

  private getReservationDurationBounds() {
    return {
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
    };
  }

  async listTables(
    actor: AuthenticatedUser,
    query: ListTablesQueryDto,
  ): Promise<TableSummaryDto[]> {
    return this.tablesRepo.listTables({ actor, query });
  }

  async getTableDetail(
    actor: AuthenticatedUser,
    tableId: string,
  ): Promise<TableDetailDto> {
    const detail = await this.tablesRepo.getTableDetail({
      actor,
      tableId,
      timeZone: this.getTimezone(),
    });
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'TABLE_NOT_FOUND',
        message: 'الطاولة المطلوبة غير موجودة',
      });
    }
    return detail;
  }

  async createTable(
    actor: AuthenticatedUser,
    dto: CreateTableDto,
  ): Promise<TableSummaryDto> {
    const created = await this.tablesRepo.createTable({ actor, dto });
    await this.realtime.publish({
      domain: 'tables',
      eventType: 'table_created',
      entityId: created.id,
      referenceCode: `#${created.tableNumber}`,
      status: created.status,
    });
    return created;
  }

  async updateTable(
    actor: AuthenticatedUser,
    tableId: string,
    dto: UpdateTableDto,
  ): Promise<TableSummaryDto> {
    const updated = await this.tablesRepo.updateTable({ actor, tableId, dto });
    await this.realtime.publish({
      domain: 'tables',
      eventType: 'table_updated',
      entityId: updated.id,
      referenceCode: `#${updated.tableNumber}`,
      status: updated.status,
    });
    return updated;
  }

  async updateTableStatus(
    actor: AuthenticatedUser,
    tableId: string,
    dto: UpdateTableStatusDto,
  ): Promise<TableSummaryDto> {
    const updated = await this.tablesRepo.updateTableStatus({
      actor,
      tableId,
      status: dto.status,
      reason: dto.reason,
    });
    await this.realtime.publish({
      domain: 'tables',
      eventType: 'table_status_changed',
      entityId: updated.id,
      referenceCode: `#${updated.tableNumber}`,
      status: updated.status,
    });
    return updated;
  }

  async deactivateTable(
    actor: AuthenticatedUser,
    tableId: string,
    reason?: string | null,
  ): Promise<TableSummaryDto> {
    const updated = await this.tablesRepo.deactivateTable({
      actor,
      tableId,
      reason,
    });
    await this.realtime.publish({
      domain: 'tables',
      eventType: 'table_status_changed',
      entityId: updated.id,
      referenceCode: `#${updated.tableNumber}`,
      status: updated.status,
    });
    return updated;
  }

  async saveFloorPlanLayout(
    actor: AuthenticatedUser,
    dto: SaveFloorPlanDto,
  ): Promise<TableSummaryDto[]> {
    const updated = await this.tablesRepo.saveFloorPlanLayout({ actor, dto });
    await this.realtime.publish({
      domain: 'tables',
      eventType: 'table_layout_updated',
      entityId: dto.items[0]?.tableId ?? 'floor-plan',
      status: 'updated',
    });
    return updated;
  }

  async checkAvailability(
    actor: AuthenticatedUser,
    query: TableAvailabilityQueryDto,
  ): Promise<TableAvailabilityResponseDto> {
    const timeZone = this.getTimezone();
    const bounds = this.getReservationDurationBounds();

    let resolved: ReturnType<typeof resolveReservationTimeWindow>;
    try {
      resolved = resolveReservationTimeWindow({
        reservedFrom: query.reservedFrom,
        reservedUntil: query.reservedUntil,
        reservationDate: query.date,
        startTime: query.startTime,
        durationMinutes: query.durationMinutes,
        ...bounds,
        timeZone,
      });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.startsWith('INVALID_DURATION:')) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'INVALID_RESERVATION_DURATION',
          message: `مدة الحجز يجب أن تكون بين ${bounds.minDurationMinutes} و${bounds.maxDurationMinutes} دقيقة`,
        });
      }
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_RESERVATION_TIME',
        message: 'تاريخ أو وقت الحجز المحدد غير صالح',
      });
    }

    const evaluation = await this.tablesRepo.evaluateAvailability({
      reservedFromIso: resolved.reservedFromIso,
      reservedUntilIso: resolved.reservedUntilIso,
      partySize: query.partySize,
      preferredZone: query.zone ?? null,
      excludeReservationId: query.excludeReservationId ?? null,
    });

    const isCustomer = actor.role === 'customer';
    const sanitize = (
      list: TableAvailabilityResponseDto['availableTables'],
    ) =>
      isCustomer
        ? list
            .filter((t) => t.isActive)
            .map((t) => ({
              ...t,
              activeOrderCount: 0,
              activeOrderNumber: null,
              nextReservationId: null,
              nextReservationCode: null,
              nextReservationFrom: null,
              nextReservationUntil: null,
              nextReservationPartySize: null,
              conflictReasons: t.conflictReasons.map((r) =>
                r.includes('(') ? r.replace(/\s*\([^)]*\)/g, '') : r,
              ),
            }))
        : list;

    const sanitizedAvailable = sanitize(evaluation.availableTables);
    const nearestAvailableSlots: NonNullable<
      TableAvailabilityResponseDto['nearestAvailableSlots']
    > = [];

    // عند عدم توفر طاولات في الوقت المطلوب، نبحث تلقائياً عن أقرب أوقات شاغرة (UC-08 / AD-4)
    if (sanitizedAvailable.length === 0) {
      const baseStartMs = Date.parse(resolved.reservedFromIso);
      const durationMs = resolved.durationMinutes * 60_000;
      for (let step = 1; step <= 8 && nearestAvailableSlots.length < 3; step++) {
        const candStartIso = new Date(
          baseStartMs + step * 30 * 60_000,
        ).toISOString();
        const candEndIso = new Date(
          baseStartMs + step * 30 * 60_000 + durationMs,
        ).toISOString();
        const candEval = await this.tablesRepo.evaluateAvailability({
          reservedFromIso: candStartIso,
          reservedUntilIso: candEndIso,
          partySize: query.partySize,
          preferredZone: query.zone ?? null,
          excludeReservationId: query.excludeReservationId ?? null,
        });
        const candAvail = sanitize(candEval.availableTables);
        if (candAvail.length > 0) {
          const candResolved = resolveReservationTimeWindow({
            reservedFrom: candStartIso,
            reservedUntil: candEndIso,
            ...bounds,
            timeZone,
          });
          nearestAvailableSlots.push({
            reservedFrom: candStartIso,
            reservedUntil: candEndIso,
            localDate: candResolved.localDate,
            localStartTime: candResolved.localStartTime,
            localEndTime: candResolved.localEndTime,
            availableCount: candAvail.length,
            recommendedTableId: candEval.recommendedTableId,
          });
        }
      }
    }

    return {
      reservedFrom: resolved.reservedFromIso,
      reservedUntil: resolved.reservedUntilIso,
      durationMinutes: resolved.durationMinutes,
      partySize: query.partySize,
      preferredZone: query.zone ?? null,
      restaurantTimezone: timeZone,
      localDate: resolved.localDate,
      localStartTime: resolved.localStartTime,
      localEndTime: resolved.localEndTime,
      crossesMidnight: resolved.crossesMidnight,
      availableTables: sanitizedAvailable,
      unavailableTables: sanitize(evaluation.unavailableTables),
      recommendedTableId: evaluation.recommendedTableId,
      nearestAvailableSlots,
    };
  }
}
