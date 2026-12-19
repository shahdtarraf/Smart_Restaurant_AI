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
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type ListPaymentsQueryDto,
  listPaymentsQuerySchema,
  type RecordPaymentDto,
  recordPaymentSchema,
  type RefundPaymentDto,
  refundPaymentSchema,
} from './billing.schemas.js';
import { BillingService } from './billing.service.js';
import type {
  InvoiceBalanceDto,
  PaginatedResult,
  PaymentRecordDto,
  RecordPaymentResultDto,
} from './billing.types.js';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly billingService: BillingService) {}

  @Post()
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  recordPayment(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(recordPaymentSchema)) body: RecordPaymentDto,
  ): Promise<RecordPaymentResultDto> {
    return this.billingService.recordPayment(actor, body);
  }

  @Get()
  @Roles('customer', 'receptionist', 'manager', 'owner')
  listPayments(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listPaymentsQuerySchema))
    query: ListPaymentsQueryDto,
  ): Promise<PaginatedResult<PaymentRecordDto>> {
    return this.billingService.listPayments(actor, query);
  }

  @Get('invoice/:invoiceId/balance')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getInvoiceBalance(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
  ): Promise<InvoiceBalanceDto> {
    return this.billingService.getInvoiceBalance(actor, invoiceId);
  }

  @Get(':paymentId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getPaymentDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
  ): Promise<PaymentRecordDto> {
    return this.billingService.getPaymentDetail(actor, paymentId);
  }

  @Post(':paymentId/refund')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  refundPayment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
    @Body(new JoiValidationPipe(refundPaymentSchema)) body: RefundPaymentDto,
  ): Promise<RecordPaymentResultDto> {
    return this.billingService.refundPayment(actor, paymentId, body);
  }
}
