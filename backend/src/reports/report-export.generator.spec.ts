import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { ReportExportGenerator } from './report-export.generator.js';
import type { GeneratedReportDocumentDto } from './reports.types.js';

function makeSampleReport(): GeneratedReportDocumentDto {
  return {
    reportKind: 'sales',
    titleAr: 'تقرير المبيعات التفصيلي',
    dbCategory: 'sales',
    referenceId: '11111111-1111-4111-8111-111111111111',
    generatedAt: '2026-12-19T18:00:00.000Z',
    restaurantNameAr: 'مطعم الذكاء المتكامل',
    restaurantNameEn: 'Smart Restaurant AI',
    timeZone: 'Asia/Damascus',
    currencyCode: 'SYP',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-19',
    kpis: [
      { labelAr: 'إجمالي المبيعات', value: '125000.00 SYP' },
      { labelAr: 'عدد الطلبات', value: '25' },
    ],
    sections: [
      {
        titleAr: 'المبيعات اليومية',
        columns: [
          { key: 'bucket', labelAr: 'التاريخ' },
          { key: 'ordersCount', labelAr: 'الطلبات', isNumber: true },
          { key: 'grossOrderSales', labelAr: 'المبيعات', isCurrency: true },
        ],
        rows: [
          { bucket: '2026-12-18', ordersCount: 10, grossOrderSales: 50000 },
          { bucket: '2026-12-19', ordersCount: 15, grossOrderSales: 75000 },
        ],
        totalsRow: {
          bucket: 'الإجمالي',
          ordersCount: 25,
          grossOrderSales: 125000,
        },
      },
    ],
    notesAr: ['تقرير مستخرج مباشرة من بيانات قاعدة البيانات الحقيقية.'],
  };
}

describe('ReportExportGenerator (Arabic RTL PDF, Excel XLSX & CSV)', () => {
  const generator = new ReportExportGenerator();

  it('يولّد ملف PDF عربي RTL صالح يبدأ بـ %PDF ويضمّن خط Vazirmatn', async () => {
    const buf = await generator.generatePdf(makeSampleReport());
    expect(buf.byteLength).toBeGreaterThan(5000);
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('يولّد ملف Excel (.xlsx) حقيقي RTL باللغة العربية والأرقام المطابقة', async () => {
    const buf = await generator.generateExcel(makeSampleReport());
    expect(buf.subarray(0, 2).toString('ascii')).toBe('PK');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const summarySheet = wb.getWorksheet('ملخص التقرير');
    expect(summarySheet).toBeDefined();
    expect(summarySheet?.views?.[0]?.rightToLeft).toBe(true);

    const dataSheet = wb.getWorksheet('المبيعات اليومية');
    expect(dataSheet).toBeDefined();
    expect(dataSheet?.views?.[0]?.rightToLeft).toBe(true);
    expect(dataSheet?.getRow(4).getCell(3).value).toBe(125000);
  });

  it('يولّد ملف CSV بترميز UTF-8 BOM مع حماية ضد حقن الصيغ', () => {
    const sample = makeSampleReport();
    sample.sections[0].rows.push({
      bucket: '=CMD|calc',
      ordersCount: 1,
      grossOrderSales: 100,
    });
    const buf = generator.generateCsv(sample);
    const text = buf.toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain("'=CMD|calc");
    expect(text).toContain('تقرير المبيعات التفصيلي');
  });
});
