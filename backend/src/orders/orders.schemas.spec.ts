import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  cancelOrderSchema,
  createOrderSchema,
  updateOrderItemStatusSchema,
} from './orders.schemas.js';

describe('Orders Joi Validation & Anti-Tampering Schemas', () => {
  const createPipe = new JoiValidationPipe(createOrderSchema);
  const cancelPipe = new JoiValidationPipe(cancelOrderSchema);
  const itemStatusPipe = new JoiValidationPipe(updateOrderItemStatusSchema);

  it('يرفض أي محاولة لتمرير أسعار أو إجماليات أو حالات محمية من الواجهة الأمامية (Mass Assignment)', () => {
    expect(() =>
      createPipe.transform({
        orderType: 'takeaway',
        totalAmount: 1,
        items: [
          {
            menuItemId: '11111111-1111-4111-8111-111111111111',
            quantity: 2,
          },
        ],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      createPipe.transform({
        orderType: 'takeaway',
        items: [
          {
            menuItemId: '11111111-1111-4111-8111-111111111111',
            quantity: 2,
            unitPrice: 0.01,
          },
        ],
      }),
    ).toThrow(BadRequestException);
  });

  it('يشترط اختيار طاولة لطلبات الصالة (dine_in) ويقبل الطلبات السفرية بدون طاولة', () => {
    expect(() =>
      createPipe.transform({
        orderType: 'dine_in',
        items: [
          {
            menuItemId: '11111111-1111-4111-8111-111111111111',
            quantity: 1,
          },
        ],
      }),
    ).toThrow(BadRequestException);

    const validTakeaway = createPipe.transform({
      orderType: 'takeaway',
      idempotencyKey: 'ord_idem_2026_abc123',
      items: [
        {
          menuItemId: '11111111-1111-4111-8111-111111111111',
          quantity: 3,
          specialInstructions: 'بدون مخلل',
        },
      ],
    });
    expect(validTakeaway.orderType).toBe('takeaway');
    expect(validTakeaway.items[0].quantity).toBe(3);
  });

  it('يتحقق من سبب الإلغاء وحالات تحديث عنصر الطلب (preparing / ready / served)', () => {
    expect(() => cancelPipe.transform({ reason: 'لا' })).toThrow(
      BadRequestException,
    );
    expect(cancelPipe.transform({ reason: 'تغيير رغبة الزبون' }).reason).toBe(
      'تغيير رغبة الزبون',
    );

    expect(itemStatusPipe.transform({ status: 'preparing' }).status).toBe(
      'preparing',
    );
    expect(itemStatusPipe.transform({ status: 'ready' }).status).toBe('ready');
    expect(itemStatusPipe.transform({ status: 'served' }).status).toBe(
      'served',
    );
    expect(() => itemStatusPipe.transform({ status: 'cancelled' })).toThrow(
      BadRequestException,
    );
  });
});
