export const AUTOMATION_EVENT_TYPES = [
  'inventory.low_stock',
  'inventory.out_of_stock',
  'order.created',
  'order.delayed',
  'order.ready',
  'order.completed',
  'reservation.created',
  'reservation.upcoming',
  'reservation.cancelled',
  'waitlist.promoted',
  'invoice.created',
  'payment.recorded',
  'invoice.paid',
  'shift.created',
  'shift.changed',
] as const;

export type AutomationEventType = (typeof AUTOMATION_EVENT_TYPES)[number];

export const EVENT_TO_WEBHOOK_PATH: Record<AutomationEventType, string> = {
  'inventory.low_stock': 'smart-restaurant/low-stock',
  'inventory.out_of_stock': 'smart-restaurant/low-stock',
  'order.created': 'smart-restaurant/order-event',
  'order.delayed': 'smart-restaurant/delayed-order',
  'order.ready': 'smart-restaurant/order-event',
  'order.completed': 'smart-restaurant/order-event',
  'reservation.created': 'smart-restaurant/reservation-event',
  'reservation.upcoming': 'smart-restaurant/reservation-reminder',
  'reservation.cancelled': 'smart-restaurant/reservation-event',
  'waitlist.promoted': 'smart-restaurant/waitlist-notification',
  'invoice.created': 'smart-restaurant/payment-notification',
  'payment.recorded': 'smart-restaurant/payment-notification',
  'invoice.paid': 'smart-restaurant/payment-notification',
  'shift.created': 'smart-restaurant/shift-event',
  'shift.changed': 'smart-restaurant/shift-event',
};

export interface DomainAutomationEventInput {
  eventType: AutomationEventType;
  entityType: string;
  entityId: string;
  idempotencyKey?: string;
  triggeredBy?: string | null;
  payload: Record<string, unknown>;
}

export interface AutomationDispatchResult {
  eventId: string;
  eventType: AutomationEventType;
  status:
    | 'delivered'
    | 'skipped_disabled'
    | 'skipped_unconfigured'
    | 'duplicate_ignored'
    | 'failed';
  attempts: number;
  httpStatus: number | null;
  latencyMs: number;
  errorMessage: string | null;
  logId: string | null;
}

export interface AutomationExecutionLogDto {
  id: string;
  workflowName: string;
  n8nExecutionId: string | null;
  featureKey: string;
  decisionSource: string;
  succeeded: boolean;
  latencyMs: number | null;
  errorMessage: string | null;
  inputSummary: Record<string, unknown>;
  outputPayload: Record<string, unknown>;
  triggeredBy: string | null;
  createdAt: string;
}

export interface AutomationWorkflowDescriptorDto {
  id: string;
  nameAr: string;
  fileName: string;
  triggerType: 'webhook' | 'schedule';
  webhookPath: string | null;
  events: AutomationEventType[];
  descriptionAr: string;
}

export interface AutomationStatusDto {
  enabled: boolean;
  n8nBaseUrl: string;
  webhookBaseUrl: string;
  webhookSecretConfigured: boolean;
  n8nStatus: 'up' | 'down' | 'not_configured';
  retryLimit: number;
  retryDelayMs: number;
  webhookTimeoutMs: number;
  stats: {
    totalExecutions: number;
    succeededCount: number;
    failedCount: number;
    last24hCount: number;
  };
  workflows: AutomationWorkflowDescriptorDto[];
}

export interface DueReservationReminderDto {
  reservationId: string;
  confirmationCode: string;
  customerId: string;
  partySize: number;
  reservedFrom: string;
  reservedUntil: string;
  tableLabel: string | null;
  minutesUntilStart: number;
  eligibleForInAppReminder: boolean;
}

export interface DelayedOrderAlertCandidateDto {
  orderId: string;
  orderNumber: string;
  customerId?: string | null;
  orderType: string;
  orderStatus: string;
  tableNumber: number | null;
  estimatedPrepMinutes: number;
  elapsedMinutes: number;
  delayMinutes: number;
  placedAt: string;
}

export interface AutoNoShowResultItemDto {
  reservationId: string;
  confirmationCode: string;
  customerId: string;
  partySize: number;
  releasedTableId: string | null;
  releasedTableLabel: string | null;
  promotedWaitlistEntryId: string | null;
  promotedCustomerId: string | null;
}

export interface AutoWaitlistExpiryResultItemDto {
  expiredEntryId: string;
  expiredCustomerId: string;
  releasedTableId: string | null;
  releasedTableLabel: string | null;
  promotedWaitlistEntryId: string | null;
  promotedCustomerId: string | null;
}

export interface DailyRestaurantSummaryDto {
  date: string;
  timeZone: string;
  currencyCode: string;
  orders: {
    totalCount: number;
    completedCount: number;
    cancelledCount: number;
    activeCount: number;
    grossOrderSales: number;
    averageOrderValue: number;
  };
  billing: {
    invoicesIssuedCount: number;
    totalInvoicedAmount: number;
    netCollectedCashflow: number;
    outstandingBalance: number;
  };
  reservations: {
    totalCount: number;
    seatedOrCompletedCount: number;
    cancelledCount: number;
    noShowCount: number;
  };
  topSellingItems: Array<{
    menuItemId: string;
    nameAr: string;
    quantitySold: number;
    grossSales: number;
  }>;
  inventoryAlerts: {
    lowStockCount: number;
    criticalCount: number;
    outOfStockCount: number;
    criticalItems: Array<{
      ingredientId: string;
      nameAr: string;
      availableQty: number;
      minThreshold: number;
      unit: string;
      stockStatus: string;
    }>;
  };
}
