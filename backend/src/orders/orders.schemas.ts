import Joi from 'joi';
import {
  KITCHEN_STATIONS,
  type KitchenStation,
  ORDER_LIFECYCLE_STATUSES,
  ORDER_TYPES,
  type OrderLifecycleStatus,
  type OrderType,
} from './orders.types.js';

export interface OrderLineInputDto {
  menuItemId: string;
  quantity: number;
  specialInstructions?: string | null;
}

export interface ValidateCartDto {
  orderType?: OrderType;
  tableId?: string | null;
  items: OrderLineInputDto[];
}

export interface CreateOrderDto {
  orderType: OrderType;
  tableId?: string | null;
  customerId?: string | null;
  discountAmount?: number;
  customerNotes?: string | null;
  idempotencyKey?: string;
  items: OrderLineInputDto[];
}

export interface UpdateOrderDto {
  tableId?: string | null;
  customerNotes?: string | null;
}

export interface CancelOrderDto {
  reason: string;
}

export interface TransitionOrderDto {
  assignedChefId?: string | null;
}

export interface UpdateOrderItemStatusDto {
  status: 'preparing' | 'ready' | 'served';
}

export interface ListOrdersQueryDto {
  status?: OrderLifecycleStatus;
  orderType?: OrderType;
  activeOnly?: boolean;
  search?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  pageSize?: number;
}

export interface KdsQueueQueryDto {
  station?: KitchenStation;
  status?: Extract<
    OrderLifecycleStatus,
    'pending' | 'confirmed' | 'preparing' | 'ready'
  >;
  delayedOnly?: boolean;
  includeRecentCompleted?: boolean;
}

const idempotencyKeySchema = Joi.string()
  .trim()
  .pattern(/^[A-Za-z0-9_:-]{8,128}$/)
  .messages({
    'string.pattern.base':
      'مفتاح منع التكرار (Idempotency Key) يجب أن يتكون من 8 إلى 128 محرفاً (أحرف إنجليزية، أرقام، -، _، :)',
  });

const orderLineItemSchema = Joi.object<OrderLineInputDto>({
  menuItemId: Joi.string().uuid().required(),
  quantity: Joi.number().integer().min(1).max(100).required(),
  specialInstructions: Joi.string().trim().max(300).allow(null, '').optional(),
});

export const validateCartSchema = Joi.object<ValidateCartDto>({
  orderType: Joi.string()
    .valid(...ORDER_TYPES)
    .optional(),
  tableId: Joi.string().uuid().allow(null).optional(),
  items: Joi.array().items(orderLineItemSchema).min(1).max(50).required(),
});

export const createOrderSchema = Joi.object<CreateOrderDto>({
  orderType: Joi.string()
    .valid(...ORDER_TYPES)
    .required(),
  tableId: Joi.string().uuid().allow(null).optional(),
  customerId: Joi.string().uuid().allow(null).optional(),
  discountAmount: Joi.number().min(0).max(100_000).precision(2).default(0),
  customerNotes: Joi.string().trim().max(500).allow(null, '').optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
  items: Joi.array().items(orderLineItemSchema).min(1).max(50).required(),
}).custom((val: CreateOrderDto, helpers) => {
  if (val.orderType === 'dine_in' && !val.tableId) {
    return helpers.error('any.custom', {
      message: 'طلبات الصالة (dine_in) تتطلب اختيار رقم طاولة نشطة',
    });
  }
  return val;
});

export const updateOrderSchema = Joi.object<UpdateOrderDto>({
  tableId: Joi.string().uuid().allow(null).optional(),
  customerNotes: Joi.string().trim().max(500).allow(null, '').optional(),
}).min(1);

export const cancelOrderSchema = Joi.object<CancelOrderDto>({
  reason: Joi.string().trim().min(3).max(400).required().messages({
    'string.min': 'يجب إدخال سبب واضح لإلغاء الطلب (3 محارف على الأقل)',
    'any.required': 'سبب الإلغاء مطلوب',
  }),
});

export const transitionOrderSchema = Joi.object<TransitionOrderDto>({
  assignedChefId: Joi.string().uuid().allow(null).optional(),
});

export const updateOrderItemStatusSchema = Joi.object<UpdateOrderItemStatusDto>(
  {
    status: Joi.string().valid('preparing', 'ready', 'served').required(),
  },
);

const isoDateOnlySchema = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);

export const listOrdersQuerySchema = Joi.object<ListOrdersQueryDto>({
  status: Joi.string()
    .valid(...ORDER_LIFECYCLE_STATUSES)
    .optional(),
  orderType: Joi.string()
    .valid(...ORDER_TYPES)
    .optional(),
  activeOnly: Joi.boolean().optional(),
  search: Joi.string().trim().max(120).allow('').optional(),
  fromDate: isoDateOnlySchema.optional(),
  toDate: isoDateOnlySchema.optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});

export const kdsQuerySchema = Joi.object<KdsQueueQueryDto>({
  station: Joi.string()
    .valid(...KITCHEN_STATIONS)
    .optional(),
  status: Joi.string()
    .valid('pending', 'confirmed', 'preparing', 'ready')
    .optional(),
  delayedOnly: Joi.boolean().optional(),
  includeRecentCompleted: Joi.boolean().default(false),
});
