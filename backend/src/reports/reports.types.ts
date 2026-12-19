export const REPORT_KINDS = [
  'sales',
  'profitability',
  'inventory_consumption',
  'waste',
  'reservations',
  'orders_performance',
  'staff_schedule',
  'payments',
  'forecast',
  'daily_summary',
] as const;

export type ReportKind = (typeof REPORT_KINDS)[number];

export const EXPORT_FORMATS = ['pdf', 'xlsx', 'csv'] as const;
export type ReportExportFileFormat = (typeof EXPORT_FORMATS)[number];

export type DbReportCategory =
  | 'sales'
  | 'performance'
  | 'inventory'
  | 'financial'
  | 'ai_insights';

export const REPORT_CATALOG: Readonly<
  Record<
    ReportKind,
    {
      titleAr: string;
      descriptionAr: string;
      dbCategory: DbReportCategory;
      allowedRoles: readonly ('inventory_officer' | 'manager' | 'owner')[];
    }
  >
> = {
  sales: {
    titleAr: 'تقرير المبيعات التفصيلي',
    descriptionAr: 'اتجاهات المبيعات اليومية، المبيعات حسب الفئة والصنف، ومقارنة الفترة السابقة.',
    dbCategory: 'sales',
    allowedRoles: ['manager', 'owner'],
  },
  profitability: {
    titleAr: 'تقرير هامش المساهمة والربحية الإجمالية (BOM)',
    descriptionAr: 'تحليل تكلفة الوصفات وهامش الربح الإجمالي لكل صنف مع تمييز واضح عن صافي الربح.',
    dbCategory: 'financial',
    allowedRoles: ['manager', 'owner'],
  },
  inventory_consumption: {
    titleAr: 'تقرير استهلاك المخزون ومعدل الدوران',
    descriptionAr: 'الكميات المستهلكة، التكلفة التقديرية، معدل دوران المكونات، والمخزون الحالي.',
    dbCategory: 'inventory',
    allowedRoles: ['inventory_officer', 'manager', 'owner'],
  },
  waste: {
    titleAr: 'تقرير الهدر والتلف المخزني',
    descriptionAr: 'رصد كميات وتكاليف الهدر اليومية وحسب كل مكون ونسبتها إلى الاستهلاك.',
    dbCategory: 'inventory',
    allowedRoles: ['inventory_officer', 'manager', 'owner'],
  },
  reservations: {
    titleAr: 'تقرير الحجوزات وقائمة الانتظار',
    descriptionAr: 'الحجوزات اليومية، نسب الإلغاء وعدم الحضور، إشغال الطاولات، وتحويل الانتظار.',
    dbCategory: 'performance',
    allowedRoles: ['manager', 'owner'],
  },
  orders_performance: {
    titleAr: 'تقرير أداء الطلبات والمطبخ (SLA)',
    descriptionAr: 'توزيع حالات الطلبات، متوسط زمن التحضير الفعلي مقابل المقدر، والطلبات المتأخرة.',
    dbCategory: 'performance',
    allowedRoles: ['manager', 'owner'],
  },
  staff_schedule: {
    titleAr: 'تقرير جداول الموظفين والورديات',
    descriptionAr: 'ساعات العمل المجدولة لكل موظف وقسم وحالة الورديات وطلبات التبديل.',
    dbCategory: 'performance',
    allowedRoles: ['manager', 'owner'],
  },
  payments: {
    titleAr: 'تقرير الفواتير والمدفوعات والتدفق النقدي',
    descriptionAr: 'الفواتير الصادرة مقابل النقد المقبوض الفعلي، الاسترجاعات، والأرصدة غير المسددة.',
    dbCategory: 'financial',
    allowedRoles: ['manager', 'owner'],
  },
  forecast: {
    titleAr: 'تقرير التنبؤ الإحصائي بالطلب والمكونات',
    descriptionAr: 'توقعات المبيعات والطلبات والاحتياج المتوقع للمكونات عبر BOM مع مؤشر كفاية البيانات.',
    dbCategory: 'ai_insights',
    allowedRoles: ['inventory_officer', 'manager', 'owner'],
  },
  daily_summary: {
    titleAr: 'التقرير اليومي الشامل للمطعم',
    descriptionAr: 'ملخص تنفيذي موحد للمبيعات والمدفوعات والحجوزات والأصناف الأعلى مبيعاً وتنبيهات المخزون.',
    dbCategory: 'sales',
    allowedRoles: ['manager', 'owner'],
  },
};

export interface ReportTableColumn {
  key: string;
  labelAr: string;
  align?: 'right' | 'center' | 'left';
  isCurrency?: boolean;
  isNumber?: boolean;
}

export interface ReportKpiItem {
  labelAr: string;
  value: string;
}

export interface ReportSectionTable {
  titleAr: string;
  columns: ReportTableColumn[];
  rows: Array<Record<string, string | number | null>>;
  totalsRow?: Record<string, string | number | null>;
}

export interface GeneratedReportDocumentDto {
  reportKind: ReportKind;
  titleAr: string;
  dbCategory: DbReportCategory;
  referenceId: string;
  generatedAt: string;
  restaurantNameAr: string;
  restaurantNameEn: string;
  timeZone: string;
  currencyCode: string;
  periodStart: string;
  periodEnd: string;
  kpis: ReportKpiItem[];
  sections: ReportSectionTable[];
  notesAr: string[];
}

export interface ReportAuditHistoryItemDto {
  id: string;
  titleAr: string;
  reportType: DbReportCategory;
  reportKind: string | null;
  periodStart: string;
  periodEnd: string;
  exportFormat: string;
  generatedByName: string | null;
  createdAt: string;
}
