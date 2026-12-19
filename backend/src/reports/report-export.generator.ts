import fs from 'node:fs';
import { createRequire } from 'node:module';
import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import {
  ltrIsolate,
  prepareArabicPdfLine,
  wrapArabicPdfText,
} from '../billing/arabic-rtl-text.js';
import {
  getRestaurantDateString,
  getRestaurantTimeString,
} from '../common/timezone.helper.js';
import type { GeneratedReportDocumentDto } from './reports.types.js';

const require = createRequire(import.meta.url);

interface ResolvedFonts {
  regular: string;
  bold: string;
}

function resolveArabicFonts(): ResolvedFonts {
  const tryResolve = (specifier: string): string | null => {
    try {
      const p = require.resolve(specifier);
      return fs.existsSync(p) ? p : null;
    } catch {
      return null;
    }
  };

  const regular =
    tryResolve('vazirmatn/fonts/ttf/Vazirmatn-Regular.ttf') ??
    (fs.existsSync('C:\\Windows\\Fonts\\arial.ttf')
      ? 'C:\\Windows\\Fonts\\arial.ttf'
      : null);
  const bold =
    tryResolve('vazirmatn/fonts/ttf/Vazirmatn-Bold.ttf') ??
    (fs.existsSync('C:\\Windows\\Fonts\\arialbd.ttf')
      ? 'C:\\Windows\\Fonts\\arialbd.ttf'
      : regular);

  if (!regular || !bold) {
    throw new Error(
      'Arabic TrueType font not found. Ensure the "vazirmatn" package is installed.',
    );
  }
  return { regular, bold };
}

function formatCellValue(
  val: string | number | null | undefined,
  opts: { isCurrency?: boolean; isNumber?: boolean; currencyCode: string },
): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'number') {
    const formatted = val.toLocaleString('en-US', {
      minimumFractionDigits: opts.isCurrency ? 2 : 0,
      maximumFractionDigits: 2,
    });
    return opts.isCurrency ? `${formatted} ${opts.currencyCode}` : formatted;
  }
  return String(val);
}

/**
 * حماية CSV من هجمات حقن الصيغ (Formula Injection) مع دعم العربية بترميز UTF-8 BOM.
 */
function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);
  if (/^[=+\-@\t\r]/.test(text) && typeof raw === 'string') {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

@Injectable()
export class ReportExportGenerator {
  private readonly fonts: ResolvedFonts;

  constructor() {
    this.fonts = resolveArabicFonts();
  }

  async generatePdf(report: GeneratedReportDocumentDto): Promise<Buffer> {
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'portrait',
        margin: 36,
        info: {
          Title: report.titleAr,
          Author: report.restaurantNameEn,
          Subject: `Report ${report.reportKind} (${report.periodStart} - ${report.periodEnd})`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.registerFont('ArRegular', this.fonts.regular);
      doc.registerFont('ArBold', this.fonts.bold);

      const pageLeft = 36;
      const pageWidth = doc.page.width - 72;
      const pageBottom = doc.page.height - 48;

      const drawRtlText = (
        text: string,
        x: number,
        y: number,
        width: number,
        options: {
          font?: 'ArRegular' | 'ArBold';
          size?: number;
          color?: string;
          align?: 'right' | 'center' | 'left';
        } = {},
      ) => {
        doc
          .font(options.font ?? 'ArRegular')
          .fontSize(options.size ?? 9.5)
          .fillColor(options.color ?? '#0f172a');
        const visual = prepareArabicPdfLine(text, 'rtl');
        doc.text(visual, x, y, {
          width,
          align: options.align ?? 'right',
          lineBreak: false,
        });
      };

      // الترويسة
      doc
        .roundedRect(pageLeft, 34, pageWidth, 74, 8)
        .fill('#0f766e');

      drawRtlText(report.restaurantNameAr, pageLeft + 14, 44, pageWidth - 28, {
        font: 'ArBold',
        size: 14,
        color: '#ffffff',
      });
      drawRtlText(report.titleAr, pageLeft + 14, 65, pageWidth - 28, {
        font: 'ArBold',
        size: 11.5,
        color: '#ccfbf1',
      });

      const genDate = new Date(report.generatedAt);
      const genStamp = `${getRestaurantDateString(genDate, report.timeZone)} ${getRestaurantTimeString(genDate, report.timeZone)}`;
      const metaLine = `الفترة: ${ltrIsolate(`${report.periodStart} -> ${report.periodEnd}`)}  |  العملة: ${ltrIsolate(report.currencyCode)}  |  تاريخ الإصدار: ${ltrIsolate(genStamp)}  |  المرجع: ${ltrIsolate(report.referenceId.slice(0, 8))}`;
      drawRtlText(metaLine, pageLeft + 14, 86, pageWidth - 28, {
        font: 'ArRegular',
        size: 8.2,
        color: '#f0fdfa',
      });

      let y = 122;

      // بطاقات المؤشرات الرئيسية (KPIs)
      if (report.kpis.length > 0) {
        const colsPerRow = Math.min(3, report.kpis.length);
        const gap = 8;
        const cardW = (pageWidth - gap * (colsPerRow - 1)) / colsPerRow;
        const cardH = 44;

        for (let i = 0; i < report.kpis.length; i++) {
          const colIdx = i % colsPerRow;
          if (i > 0 && colIdx === 0) {
            y += cardH + gap;
          }
          if (y + cardH > pageBottom) {
            doc.addPage();
            y = 40;
          }
          // رسم من اليمين إلى اليسار
          const x =
            pageLeft + pageWidth - cardW - colIdx * (cardW + gap);
          doc
            .roundedRect(x, y, cardW, cardH, 6)
            .fillAndStroke('#f8fafc', '#cbd5e1');
          drawRtlText(report.kpis[i].labelAr, x + 8, y + 7, cardW - 16, {
            size: 8,
            color: '#475569',
          });
          drawRtlText(
            ltrIsolate(report.kpis[i].value),
            x + 8,
            y + 22,
            cardW - 16,
            {
              font: 'ArBold',
              size: 10.5,
              color: '#0f172a',
            },
          );
        }
        y += cardH + 16;
      }

      // الجداول التفصيلية (RTL — الأعمدة مرتبة من اليمين إلى اليسار)
      for (const section of report.sections) {
        if (y + 52 > pageBottom) {
          doc.addPage();
          y = 40;
        }

        drawRtlText(section.titleAr, pageLeft, y, pageWidth, {
          font: 'ArBold',
          size: 11,
          color: '#115e59',
        });
        y += 18;

        const colCount = Math.max(1, section.columns.length);
        const colW = pageWidth / colCount;
        const headerH = 22;

        const drawTableHeader = () => {
          doc.rect(pageLeft, y, pageWidth, headerH).fill('#0f766e');
          for (let c = 0; c < section.columns.length; c++) {
            const colX = pageLeft + pageWidth - (c + 1) * colW;
            drawRtlText(
              section.columns[c].labelAr,
              colX + 4,
              y + 6,
              colW - 8,
              {
                font: 'ArBold',
                size: 8.2,
                color: '#ffffff',
                align: section.columns[c].align ?? 'right',
              },
            );
          }
          y += headerH;
        };

        drawTableHeader();

        const rowsToRender =
          section.rows.length > 0
            ? section.rows
            : [
                Object.fromEntries(
                  section.columns.map((c, idx) => [
                    c.key,
                    idx === 0 ? 'لا توجد سجلات في هذه الفترة' : '—',
                  ]),
                ),
              ];

        const rowH = 20;
        for (let rIdx = 0; rIdx < rowsToRender.length; rIdx++) {
          if (y + rowH > pageBottom) {
            doc.addPage();
            y = 40;
            drawTableHeader();
          }
          const row = rowsToRender[rIdx];
          if (rIdx % 2 === 1) {
            doc.rect(pageLeft, y, pageWidth, rowH).fill('#f8fafc');
          }
          doc
            .moveTo(pageLeft, y + rowH)
            .lineTo(pageLeft + pageWidth, y + rowH)
            .strokeColor('#e2e8f0')
            .lineWidth(0.5)
            .stroke();

          for (let c = 0; c < section.columns.length; c++) {
            const col = section.columns[c];
            const colX = pageLeft + pageWidth - (c + 1) * colW;
            const formatted = formatCellValue(row[col.key], {
              isCurrency: col.isCurrency,
              isNumber: col.isNumber,
              currencyCode: report.currencyCode,
            });
            const cellText =
              col.isCurrency || col.isNumber
                ? ltrIsolate(formatted)
                : formatted.slice(0, 38);
            drawRtlText(cellText, colX + 4, y + 5, colW - 8, {
              size: 8,
              color: '#0f172a',
              align: col.align ?? 'right',
            });
          }
          y += rowH;
        }

        if (section.totalsRow) {
          if (y + rowH > pageBottom) {
            doc.addPage();
            y = 40;
          }
          doc.rect(pageLeft, y, pageWidth, rowH + 2).fill('#f0fdfa');
          for (let c = 0; c < section.columns.length; c++) {
            const col = section.columns[c];
            const colX = pageLeft + pageWidth - (c + 1) * colW;
            const val = section.totalsRow[col.key];
            const formatted =
              val === undefined
                ? ''
                : formatCellValue(val, {
                    isCurrency: col.isCurrency,
                    isNumber: col.isNumber,
                    currencyCode: report.currencyCode,
                  });
            drawRtlText(
              col.isCurrency || col.isNumber ? ltrIsolate(formatted) : formatted,
              colX + 4,
              y + 6,
              colW - 8,
              {
                font: 'ArBold',
                size: 8.3,
                color: '#115e59',
                align: col.align ?? 'right',
              },
            );
          }
          y += rowH + 4;
        }

        y += 14;
      }

      // ملاحظات محاسبية وإحصائية
      if (report.notesAr.length > 0) {
        if (y + 40 > pageBottom) {
          doc.addPage();
          y = 40;
        }
        doc.font('ArRegular').fontSize(8.2).fillColor('#475569');
        for (const note of report.notesAr) {
          const lines = wrapArabicPdfText(
            `• ${note}`,
            pageWidth - 12,
            (line) => doc.widthOfString(line),
            'rtl',
          );
          for (const line of lines) {
            if (y + 13 > pageBottom) {
              doc.addPage();
              y = 40;
            }
            doc.text(line, pageLeft, y, {
              width: pageWidth,
              align: 'right',
              lineBreak: false,
            });
            y += 13;
          }
        }
      }

      doc.end();
    });
  }

  async generateExcel(report: GeneratedReportDocumentDto): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = report.restaurantNameEn;
    workbook.created = new Date(report.generatedAt);

    // ورقة الملخص ومعلومات التقرير
    const summarySheet = workbook.addWorksheet('ملخص التقرير', {
      views: [{ rightToLeft: true }],
    });
    summarySheet.columns = [
      { header: 'البيان', key: 'label', width: 38 },
      { header: 'القيمة', key: 'value', width: 42 },
    ];

    summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    summarySheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F766E' },
    };

    const genDate = new Date(report.generatedAt);
    const genStamp = `${getRestaurantDateString(genDate, report.timeZone)} ${getRestaurantTimeString(genDate, report.timeZone)}`;

    const metaRows = [
      { label: 'اسم المطعم', value: report.restaurantNameAr },
      { label: 'عنوان التقرير', value: report.titleAr },
      { label: 'فترة التقرير', value: `${report.periodStart} إلى ${report.periodEnd}` },
      { label: 'تاريخ ووقت الإصدار', value: `${genStamp} (${report.timeZone})` },
      { label: 'العملة المعتمدة', value: report.currencyCode },
      { label: 'المرجع الموثّق', value: report.referenceId },
    ];
    for (const row of metaRows) summarySheet.addRow(row);
    summarySheet.addRow({ label: '', value: '' });

    for (const kpi of report.kpis) {
      summarySheet.addRow({ label: kpi.labelAr, value: kpi.value });
    }

    if (report.notesAr.length > 0) {
      summarySheet.addRow({ label: '', value: '' });
      for (const note of report.notesAr) {
        summarySheet.addRow({ label: 'ملاحظة', value: note });
      }
    }

    // ورقة مستقلة لكل جدول بيانات
    report.sections.forEach((section, idx) => {
      const cleanName = section.titleAr
        .replace(/[\\/?*[\]:]/g, ' ')
        .trim()
        .slice(0, 28);
      const sheetName = cleanName || `جدول ${idx + 1}`;
      const sheet = workbook.addWorksheet(
        workbook.getWorksheet(sheetName)
          ? `${sheetName.slice(0, 24)} ${idx + 1}`
          : sheetName,
        { views: [{ rightToLeft: true }] },
      );

      sheet.columns = section.columns.map((c) => ({
        header: c.labelAr,
        key: c.key,
        width: Math.max(16, Math.min(34, c.labelAr.length + 8)),
      }));

      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F766E' },
      };

      for (const row of section.rows) {
        const added = sheet.addRow(row);
        section.columns.forEach((col, cIdx) => {
          if (col.isCurrency && typeof row[col.key] === 'number') {
            added.getCell(cIdx + 1).numFmt = '#,##0.00';
          }
        });
      }

      if (section.totalsRow) {
        const totRow = sheet.addRow(section.totalsRow);
        totRow.font = { bold: true };
        totRow.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF0FDFA' },
        };
      }
    });

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  generateCsv(report: GeneratedReportDocumentDto): Buffer {
    const lines: string[] = [];
    lines.push(
      [
        escapeCsvCell('التقرير'),
        escapeCsvCell(report.titleAr),
        escapeCsvCell('المطعم'),
        escapeCsvCell(report.restaurantNameAr),
      ].join(','),
    );
    lines.push(
      [
        escapeCsvCell('الفترة'),
        escapeCsvCell(`${report.periodStart} -> ${report.periodEnd}`),
        escapeCsvCell('العملة'),
        escapeCsvCell(report.currencyCode),
      ].join(','),
    );
    lines.push('');

    for (const section of report.sections) {
      lines.push(escapeCsvCell(section.titleAr));
      lines.push(
        section.columns.map((c) => escapeCsvCell(c.labelAr)).join(','),
      );
      for (const row of section.rows) {
        lines.push(
          section.columns
            .map((c) => escapeCsvCell(row[c.key]))
            .join(','),
        );
      }
      if (section.totalsRow) {
        lines.push(
          section.columns
            .map((c) => escapeCsvCell(section.totalsRow?.[c.key] ?? ''))
            .join(','),
        );
      }
      lines.push('');
    }

    // UTF-8 BOM لضمان فتح العربية بشكل سليم في Microsoft Excel
    return Buffer.from(`\uFEFF${lines.join('\r\n')}`, 'utf8');
  }
}
