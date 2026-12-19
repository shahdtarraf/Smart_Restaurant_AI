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
  type CancelOrderDto,
  cancelOrderSchema,
  type CreateOrderDto,
  createOrderSchema,
  type ListOrdersQueryDto,
  listOrdersQuerySchema,
  type TransitionOrderDto,
  transitionOrderSchema,
  type UpdateOrderDto,
  updateOrderSchema,
  type ValidateCartDto,
  validateCartSchema,
} from './orders.schemas.js';
import { OrdersService } from './orders.service.js';
import type {
  CartValidationResponseDto,
  DiningTableDto,
  OrderAuditEventDto,
  OrderDetailDto,
  OrderInventoryMovementDto,
  OrderSummaryDto,
  PaginatedResult,
} from './orders.types.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('tables')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  listAvailableTables(): Promise<DiningTableDto[]> {
    return this.ordersService.listAvailableTables();
  }

  @Post('validate-cart')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  validateCart(
    @Body(new JoiValidationPipe(validateCartSchema)) body: ValidateCartDto,
  ): Promise<CartValidationResponseDto> {
    return this.ordersService.validateCartPreview(body);
  }

  @Post()
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createOrderSchema)) body: CreateOrderDto,
  ): Promise<OrderDetailDto> {
    return this.ordersService.createOrder(actor, body);
  }

  @Get()
  @Roles('customer', 'receptionist', 'kitchen_staff', 'manager', 'owner')
  listOrders(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listOrdersQuerySchema))
    query: ListOrdersQueryDto,
  ): Promise<PaginatedResult<OrderSummaryDto>> {
    return this.ordersService.listOrders(actor, query);
  }

  @Get(':orderId')
  @Roles('customer', 'receptionist', 'kitchen_staff', 'manager', 'owner')
  getOrderDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ): Promise<OrderDetailDto> {
    return this.ordersService.getOrderDetail(actor, orderId);
  }

  @Get(':orderId/audit')
  @Roles('customer', 'receptionist', 'kitchen_staff', 'manager', 'owner')
  getOrderAudit(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ): Promise<{
    orderId: string;
    orderNumber: string;
    auditEvents: OrderAuditEventDto[];
    inventoryMovements: OrderInventoryMovementDto[];
  }> {
    return this.ordersService.getOrderAudit(actor, orderId);
  }

  @Patch(':orderId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  updatePendingOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body(new JoiValidationPipe(updateOrderSchema)) body: UpdateOrderDto,
  ): Promise<OrderDetailDto> {
    return this.ordersService.updatePendingOrder(actor, orderId, body);
  }

  @Post(':orderId/confirm')
  @Roles('receptionist', 'kitchen_staff', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  confirmOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ): Promise<OrderDetailDto> {
    return this.ordersService.confirmOrder(actor, orderId);
  }

  @Post(':orderId/start-preparation')
  @Roles('kitchen_staff', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  startPreparation(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body(new JoiValidationPipe(transitionOrderSchema))
    body?: TransitionOrderDto,
  ): Promise<OrderDetailDto> {
    return this.ordersService.startPreparation(actor, orderId, body);
  }

  @Post(':orderId/ready')
  @Roles('kitchen_staff', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  markOrderReady(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ): Promise<OrderDetailDto> {
    return this.ordersService.markOrderReady(actor, orderId);
  }

  @Post(':orderId/serve')
  @Roles('receptionist', 'kitchen_staff', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  serveOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ): Promise<OrderDetailDto> {
    return this.ordersService.serveOrder(actor, orderId);
  }

  @Post(':orderId/complete')
  @Roles('receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  completeOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ): Promise<OrderDetailDto> {
    return this.ordersService.completeOrder(actor, orderId);
  }

  @Post(':orderId/cancel')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  cancelOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body(new JoiValidationPipe(cancelOrderSchema)) body: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    return this.ordersService.cancelOrder(actor, orderId, body);
  }
}
