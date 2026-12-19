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
  type AssignWaitlistTableDto,
  assignWaitlistTableSchema,
  type CancelWaitlistDto,
  cancelWaitlistSchema,
  type CreateWaitlistEntryDto,
  createWaitlistEntrySchema,
  type ListWaitlistQueryDto,
  listWaitlistQuerySchema,
  type NoShowWaitlistDto,
  noShowWaitlistSchema,
  type NotifyWaitlistDto,
  notifyWaitlistSchema,
  type SeatWaitlistDto,
  seatWaitlistSchema,
  type UpdateWaitlistEntryDto,
  updateWaitlistEntrySchema,
} from './waitlist.schemas.js';
import { WaitlistService } from './waitlist.service.js';
import type {
  PaginatedResult,
  WaitlistCandidatesForTableDto,
  WaitlistDetailDto,
  WaitlistEntryDto,
  WaitlistSummaryDto,
} from './waitlist.types.js';

@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlistService: WaitlistService) {}

  @Get('summary')
  @Roles('receptionist', 'manager', 'owner')
  getSummary(): Promise<WaitlistSummaryDto> {
    return this.waitlistService.getSummary();
  }

  @Get('candidates/:tableId')
  @Roles('receptionist', 'manager', 'owner')
  getCandidatesForTable(
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
  ): Promise<WaitlistCandidatesForTableDto> {
    return this.waitlistService.getCandidatesForTable(tableId);
  }

  @Post()
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createEntry(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createWaitlistEntrySchema))
    body: CreateWaitlistEntryDto,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.createEntry(actor, body);
  }

  @Get()
  @Roles('customer', 'receptionist', 'manager', 'owner')
  listEntries(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listWaitlistQuerySchema))
    query: ListWaitlistQueryDto,
  ): Promise<PaginatedResult<WaitlistEntryDto>> {
    return this.waitlistService.listEntries(actor, query);
  }

  @Get(':entryId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getEntryDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.getEntryDetail(actor, entryId);
  }

  @Patch(':entryId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  updateEntry(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body(new JoiValidationPipe(updateWaitlistEntrySchema))
    body: UpdateWaitlistEntryDto,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.updateEntry(actor, entryId, body);
  }

  @Post(':entryId/notify')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  notifyEntry(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body(new JoiValidationPipe(notifyWaitlistSchema)) body?: NotifyWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.notifyEntry(actor, entryId, body);
  }

  @Post(':entryId/assign-table')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  assignTable(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body(new JoiValidationPipe(assignWaitlistTableSchema))
    body: AssignWaitlistTableDto,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.assignTable(actor, entryId, body);
  }

  @Post(':entryId/seat')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  seatEntry(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body(new JoiValidationPipe(seatWaitlistSchema)) body?: SeatWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.seatEntry(actor, entryId, body);
  }

  @Post(':entryId/cancel')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  cancelEntry(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body(new JoiValidationPipe(cancelWaitlistSchema)) body: CancelWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.cancelEntry(actor, entryId, body);
  }

  @Post(':entryId/no-show')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  markNoShow(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body(new JoiValidationPipe(noShowWaitlistSchema)) body?: NoShowWaitlistDto,
  ): Promise<WaitlistDetailDto> {
    return this.waitlistService.markNoShow(actor, entryId, body);
  }
}
