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
  type CreateTableDto,
  createTableSchema,
  type ListTablesQueryDto,
  listTablesQuerySchema,
  type SaveFloorPlanDto,
  saveFloorPlanSchema,
  type TableAvailabilityQueryDto,
  tableAvailabilityQuerySchema,
  type UpdateTableDto,
  updateTableSchema,
  type UpdateTableStatusDto,
  updateTableStatusSchema,
} from './tables.schemas.js';
import { TablesService } from './tables.service.js';
import type {
  TableAvailabilityResponseDto,
  TableDetailDto,
  TableSummaryDto,
} from './tables.types.js';

@Controller('tables')
export class TablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @Roles('customer', 'receptionist', 'manager', 'owner')
  listTables(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listTablesQuerySchema))
    query: ListTablesQueryDto,
  ): Promise<TableSummaryDto[]> {
    return this.tablesService.listTables(actor, query);
  }

  @Get('availability')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  checkAvailability(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(tableAvailabilityQuerySchema))
    query: TableAvailabilityQueryDto,
  ): Promise<TableAvailabilityResponseDto> {
    return this.tablesService.checkAvailability(actor, query);
  }

  @Patch('floor-plan')
  @Roles('manager', 'owner')
  saveFloorPlanLayout(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(saveFloorPlanSchema)) body: SaveFloorPlanDto,
  ): Promise<TableSummaryDto[]> {
    return this.tablesService.saveFloorPlanLayout(actor, body);
  }

  @Get(':tableId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getTableDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
  ): Promise<TableDetailDto> {
    return this.tablesService.getTableDetail(actor, tableId);
  }

  @Post()
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createTable(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createTableSchema)) body: CreateTableDto,
  ): Promise<TableSummaryDto> {
    return this.tablesService.createTable(actor, body);
  }

  @Patch(':tableId')
  @Roles('manager', 'owner')
  updateTable(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
    @Body(new JoiValidationPipe(updateTableSchema)) body: UpdateTableDto,
  ): Promise<TableSummaryDto> {
    return this.tablesService.updateTable(actor, tableId, body);
  }

  @Patch(':tableId/status')
  @Roles('receptionist', 'manager', 'owner')
  updateTableStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
    @Body(new JoiValidationPipe(updateTableStatusSchema))
    body: UpdateTableStatusDto,
  ): Promise<TableSummaryDto> {
    return this.tablesService.updateTableStatus(actor, tableId, body);
  }

  @Post(':tableId/deactivate')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  deactivateTable(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
  ): Promise<TableSummaryDto> {
    return this.tablesService.deactivateTable(actor, tableId);
  }
}
