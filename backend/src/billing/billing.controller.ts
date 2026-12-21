import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type CreateInvoiceDto,
  createInvoiceSchema,
  type ListInvoicesQueryDto,
  listInvoicesQuerySchema,
  type RequestBillDto,
  requestBillSchema,
  type VoidInvoiceDto,
  voidInvoiceSchema,
} from './billing.schemas.js';
import { BillingService } from './billing.service.js';
import type {
  BillingSettingsDto,
  BillingSummaryKpisDto,
  EligibleOrderForInvoiceDto,
  InvoiceDetailDto,
  InvoiceSummaryDto,
  OperationsFinancialReportDto,
  PaginatedResult,
  RequestBillResultDto,
} from './billing.types.js';

@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('settings')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getSettings(): BillingSettingsDto {
    return this.billingService.getSettings();
  }

  @Get('summary')
  @Roles('receptionist', 'manager', 'owner')
  getSummary(): Promise<BillingSummaryKpisDto> {
    return this.billingService.getBillingSummary();
  }

  @Get('reports')
  @Roles('receptionist', 'manager', 'owner')
  getOperationsFinancialReport(): Promise<OperationsFinancialReportDto> {
    return this.billingService.getOperationsFinancialReport();
  }

  @Get('eligible-orders')
  @Roles('receptionist', 'manager', 'owner')
  listEligibleOrders(
    @Query('search') search?: string,
    @Query('includeInvoiced') includeInvoiced?: string,
  ): Promise<EligibleOrderForInvoiceDto[]> {
    return this.billingService.listEligibleOrders({
      search,
      includeInvoiced: includeInvoiced === 'true',
    });
  }

  @Post('request-bill')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  requestBill(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(requestBillSchema)) body: RequestBillDto,
  ): Promise<RequestBillResultDto> {
    return this.billingService.requestBill(actor, body);
  }

  @Post('invoices')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createInvoice(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createInvoiceSchema)) body: CreateInvoiceDto,
  ): Promise<InvoiceDetailDto> {
    return this.billingService.createInvoice(actor, body);
  }

  @Get('invoices')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  listInvoices(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listInvoicesQuerySchema))
    query: ListInvoicesQueryDto,
  ): Promise<PaginatedResult<InvoiceSummaryDto>> {
    return this.billingService.listInvoices(actor, query);
  }

  @Get('invoices/by-order/:orderId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getInvoiceByOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ): Promise<InvoiceDetailDto> {
    return this.billingService.getInvoiceByOrder(actor, orderId);
  }

  @Get('invoices/:invoiceId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getInvoiceDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
  ): Promise<InvoiceDetailDto> {
    return this.billingService.getInvoiceDetail(actor, invoiceId);
  }

  @Post('invoices/:invoiceId/void')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  voidInvoice(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
    @Body(new JoiValidationPipe(voidInvoiceSchema)) body: VoidInvoiceDto,
  ): Promise<InvoiceDetailDto> {
    return this.billingService.voidInvoice(actor, invoiceId, body);
  }

  @Get('invoices/:invoiceId/pdf')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  async downloadInvoicePdf(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.billingService.generateInvoicePdf(
      actor,
      invoiceId,
    );
    const disposition = download === 'true' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${filename}"`,
    );
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  }
}
