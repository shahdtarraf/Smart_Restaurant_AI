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
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type CancelShiftDto,
  cancelShiftSchema,
  type CheckShiftConflictDto,
  checkShiftConflictSchema,
  type CreateEmployeeProfileDto,
  createEmployeeProfileSchema,
  type CreateScheduleDto,
  createScheduleSchema,
  type CreateShiftDto,
  createShiftSchema,
  type CreateShiftTemplateDto,
  createShiftTemplateSchema,
  type CreateSwapRequestDto,
  createSwapRequestSchema,
  type GenerateSmartScheduleDto,
  generateSmartScheduleSchema,
  type ListSchedulesQueryDto,
  listSchedulesQuerySchema,
  type ListShiftsQueryDto,
  listShiftsQuerySchema,
  type ListSwapsQueryDto,
  listSwapsQuerySchema,
  type ManagerSwapDecisionDto,
  managerSwapDecisionSchema,
  type PeerSwapDecisionDto,
  peerSwapDecisionSchema,
  type ReplaceAvailabilityDto,
  replaceAvailabilitySchema,
  type UpdateEmployeeProfileDto,
  updateEmployeeProfileSchema,
  type UpdateShiftDto,
  updateShiftSchema,
} from './staff.schemas.js';
import { StaffSchedulingService } from './staff.service.js';

@Controller('staff')
export class StaffController {
  constructor(private readonly staffService: StaffSchedulingService) {}

  @Get('my-schedule')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  getMySchedule(@CurrentUser() actor: AuthenticatedUser) {
    return this.staffService.getMySchedule(actor);
  }

  @Get('peers')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  listActivePeers() {
    return this.staffService.listActivePeers();
  }

  @Get('employees')
  @Roles('manager', 'owner')
  listEmployees() {
    return this.staffService.listEmployees();
  }

  @Post('employees')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createEmployeeProfile(
    @Body(new JoiValidationPipe(createEmployeeProfileSchema))
    body: CreateEmployeeProfileDto,
  ) {
    return this.staffService.createEmployeeProfile(body);
  }

  @Patch('employees/:employeeId')
  @Roles('manager', 'owner')
  updateEmployeeProfile(
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body(new JoiValidationPipe(updateEmployeeProfileSchema))
    body: UpdateEmployeeProfileDto,
  ) {
    return this.staffService.updateEmployeeProfile(employeeId, body);
  }

  @Get('employees/:employeeId/availability')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  getEmployeeAvailability(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
  ) {
    return this.staffService.getEmployeeAvailability(actor, employeeId);
  }

  @Put('employees/:employeeId/availability')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  replaceEmployeeAvailability(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @Body(new JoiValidationPipe(replaceAvailabilitySchema))
    body: ReplaceAvailabilityDto,
  ) {
    return this.staffService.replaceEmployeeAvailability(
      actor,
      employeeId,
      body,
    );
  }

  @Get('templates')
  @Roles('manager', 'owner')
  listTemplates() {
    return this.staffService.listTemplates();
  }

  @Post('templates')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createTemplate(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createShiftTemplateSchema))
    body: CreateShiftTemplateDto,
  ) {
    return this.staffService.createTemplate(actor, body);
  }

  @Get('schedules')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  listSchedules(
    @Query(new JoiValidationPipe(listSchedulesQuerySchema))
    query: ListSchedulesQueryDto,
  ) {
    return this.staffService.listSchedules(query);
  }

  @Post('schedules')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createSchedule(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createScheduleSchema)) body: CreateScheduleDto,
  ) {
    return this.staffService.createSchedule(actor, body);
  }

  @Post('schedules/generate-proposal')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  generateSmartScheduleProposal(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(generateSmartScheduleSchema))
    body: GenerateSmartScheduleDto,
  ) {
    return this.staffService.generateSmartScheduleProposal(actor, body);
  }

  @Post('shifts/check-conflicts')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  checkShiftConflicts(
    @Body(new JoiValidationPipe(checkShiftConflictSchema))
    body: CheckShiftConflictDto,
  ) {
    return this.staffService.checkShiftConflicts(body);
  }

  @Post('schedules/:scheduleId/publish')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  publishSchedule(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
  ) {
    return this.staffService.publishSchedule(actor, scheduleId);
  }

  @Get('shifts')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  listShifts(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listShiftsQuerySchema))
    query: ListShiftsQueryDto,
  ) {
    return this.staffService.listShifts(actor, query);
  }

  @Post('shifts')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createShift(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createShiftSchema)) body: CreateShiftDto,
  ) {
    return this.staffService.createShift(actor, body);
  }

  @Patch('shifts/:shiftId')
  @Roles('manager', 'owner')
  updateShift(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('shiftId', new ParseUUIDPipe()) shiftId: string,
    @Body(new JoiValidationPipe(updateShiftSchema)) body: UpdateShiftDto,
  ) {
    return this.staffService.updateShift(actor, shiftId, body);
  }

  @Post('shifts/:shiftId/cancel')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  cancelShift(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('shiftId', new ParseUUIDPipe()) shiftId: string,
    @Body(new JoiValidationPipe(cancelShiftSchema)) body: CancelShiftDto,
  ) {
    return this.staffService.cancelShift(actor, shiftId, body ?? {});
  }

  @Get('swaps')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  listSwaps(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listSwapsQuerySchema)) query: ListSwapsQueryDto,
  ) {
    return this.staffService.listSwapRequests(actor, query);
  }

  @Post('swaps')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createSwapRequest(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createSwapRequestSchema))
    body: CreateSwapRequestDto,
  ) {
    return this.staffService.createSwapRequest(actor, body);
  }

  @Post('swaps/:swapId/peer-response')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  respondAsPeer(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('swapId', new ParseUUIDPipe()) swapId: string,
    @Body(new JoiValidationPipe(peerSwapDecisionSchema))
    body: PeerSwapDecisionDto,
  ) {
    return this.staffService.respondToSwapAsPeer(actor, swapId, body);
  }

  @Post('swaps/:swapId/manager-decision')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  reviewAsManager(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('swapId', new ParseUUIDPipe()) swapId: string,
    @Body(new JoiValidationPipe(managerSwapDecisionSchema))
    body: ManagerSwapDecisionDto,
  ) {
    return this.staffService.reviewSwapAsManager(actor, swapId, body);
  }

  @Post('swaps/:swapId/cancel')
  @Roles('receptionist', 'kitchen_staff', 'inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  cancelSwap(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('swapId', new ParseUUIDPipe()) swapId: string,
  ) {
    return this.staffService.cancelSwapRequest(actor, swapId);
  }
}
