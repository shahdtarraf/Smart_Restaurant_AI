import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type KdsQueueQueryDto,
  kdsQuerySchema,
  type UpdateOrderItemStatusDto,
  updateOrderItemStatusSchema,
} from './orders.schemas.js';
import { OrdersService } from './orders.service.js';
import type { KdsQueueResponseDto, OrderDetailDto } from './orders.types.js';

@Controller('kds')
export class KdsController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('orders')
  @Roles('kitchen_staff', 'manager', 'owner')
  listKitchenOrders(
    @Query(new JoiValidationPipe(kdsQuerySchema)) query: KdsQueueQueryDto,
  ): Promise<KdsQueueResponseDto> {
    return this.ordersService.listKdsQueue(query);
  }

  @Patch('orders/:orderId/items/:itemId/status')
  @Roles('kitchen_staff', 'manager', 'owner')
  updateOrderItemStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Body(new JoiValidationPipe(updateOrderItemStatusSchema))
    body: UpdateOrderItemStatusDto,
  ): Promise<OrderDetailDto> {
    return this.ordersService.updateOrderItemStatus(
      actor,
      orderId,
      itemId,
      body,
    );
  }
}
