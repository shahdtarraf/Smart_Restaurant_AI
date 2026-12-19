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
  type TableAvailabilityQueryDto,
  tableAvailabilityQuerySchema,
} from '../tables/tables.schemas.js';
import type { TableAvailabilityResponseDto } from '../tables/tables.types.js';
import {
  type AssignReservationTableDto,
  assignReservationTableSchema,
  type CalendarReservationsQueryDto,
  calendarReservationsQuerySchema,
  type CancelReservationDto,
  cancelReservationSchema,
  type CreateReservationDto,
  createReservationSchema,
  type ListReservationsQueryDto,
  listReservationsQuerySchema,
  type NoShowReservationDto,
  noShowReservationSchema,
  type SeatReservationDto,
  seatReservationSchema,
  type UpdateReservationDto,
  updateReservationSchema,
} from './reservations.schemas.js';
import { ReservationsService } from './reservations.service.js';
import type {
  PaginatedResult,
  ReservationCalendarResponseDto,
  ReservationDetailDto,
  ReservationSummaryDto,
  ReservationSummaryKpisDto,
} from './reservations.types.js';

@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservationsService: ReservationsService) {}

  @Get('availability')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  checkAvailability(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(tableAvailabilityQuerySchema))
    query: TableAvailabilityQueryDto,
  ): Promise<TableAvailabilityResponseDto> {
    return this.reservationsService.checkAvailability(actor, query);
  }

  @Get('summary')
  @Roles('receptionist', 'manager', 'owner')
  getSummaryKpis(): Promise<ReservationSummaryKpisDto> {
    return this.reservationsService.getSummaryKpis();
  }

  @Get('calendar')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getCalendar(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(calendarReservationsQuerySchema))
    query: CalendarReservationsQueryDto,
  ): Promise<ReservationCalendarResponseDto> {
    return this.reservationsService.getReservationCalendar(actor, query);
  }

  @Post()
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createReservation(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createReservationSchema))
    body: CreateReservationDto,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.createReservation(actor, body);
  }

  @Get()
  @Roles('customer', 'receptionist', 'manager', 'owner')
  listReservations(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listReservationsQuerySchema))
    query: ListReservationsQueryDto,
  ): Promise<PaginatedResult<ReservationSummaryDto>> {
    return this.reservationsService.listReservations(actor, query);
  }

  @Get(':reservationId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getReservationDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.getReservationDetail(actor, reservationId);
  }

  @Patch(':reservationId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  updateReservation(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
    @Body(new JoiValidationPipe(updateReservationSchema))
    body: UpdateReservationDto,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.updateReservation(
      actor,
      reservationId,
      body,
    );
  }

  @Post(':reservationId/confirm')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  confirmReservation(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.confirmReservation(actor, reservationId);
  }

  @Post(':reservationId/assign-table')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  assignTable(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
    @Body(new JoiValidationPipe(assignReservationTableSchema))
    body: AssignReservationTableDto,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.assignTable(actor, reservationId, body);
  }

  @Post(':reservationId/seat')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  seatReservation(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
    @Body(new JoiValidationPipe(seatReservationSchema))
    body?: SeatReservationDto,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.seatReservation(actor, reservationId, body);
  }

  @Post(':reservationId/complete')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  completeReservation(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.completeReservation(actor, reservationId);
  }

  @Post(':reservationId/cancel')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  cancelReservation(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
    @Body(new JoiValidationPipe(cancelReservationSchema))
    body: CancelReservationDto,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.cancelReservation(
      actor,
      reservationId,
      body,
    );
  }

  @Post(':reservationId/no-show')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  markNoShow(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reservationId', new ParseUUIDPipe()) reservationId: string,
    @Body(new JoiValidationPipe(noShowReservationSchema))
    body?: NoShowReservationDto,
  ): Promise<ReservationDetailDto> {
    return this.reservationsService.markNoShow(actor, reservationId, body);
  }
}
