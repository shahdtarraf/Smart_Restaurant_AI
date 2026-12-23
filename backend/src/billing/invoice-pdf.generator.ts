import fs from 'node:fs';
import { createRequire } from 'node:module';
import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import {
  getRestaurantDateString,
  getRestaurantTimeString,
} from '../common/timezone.helper.js';
import {
  ltrIsolate,
  prepareArabicPdfLine,
  wrapArabicPdfText,
} from './arabic-rtl-text.js';
import type { InvoiceDetailDto } from './billing.types.js';

const require = createRequire(import.meta.url);

export interface InvoicePdfOptions {
  timeZone: string;
  currencyPrecision: number;
}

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

function formatMoney(
  amount: number,
  currencyCode: string,
  precision: number,
): string {
  const digits = precision === 0 ? 0 : 2;
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${formatted} ${currencyCode}`;
}

function formatDateTimeInTz(iso: string, timeZone: string): string {
  const d = new Date(iso);
  return `${getRestaurantDateString(d, timeZone)} ${getRestaurantTimeString(d, timeZone)}`;
}

const COLORS = {
  brand: '#0b3d2e',
  brandDark: '#06241a',
  brandSoft: '#f0faf5',
  ink: '#121a17',
  muted: '#66726c',
  border: '#d9dcd7',
  rowAlt: '#fbf9f4',
  successBg: '#e6f5ec',
  successText: '#1c7a50',
  warningBg: '#fff4e5',
  warningText: '#b45309',
  dangerBg: '#fdecec',
  dangerText: '#c0262d',
};

/**
 * مولّد فواتير PDF احترافية تدعم العربية وRTL بالكامل (تشكيل سياقي دقيق + BiDi UAX#9)
 * وخط Vazirmatn OFL المضمّن، وتطابق القيم المخزنة في قاعدة البيانات حرفياً.
 */
@Injectable()
export class InvoicePdfGenerator {
  private readonly fonts: ResolvedFonts;

  constructor() {
    this.fonts = resolveArabicFonts();
  }

  async generate(
    invoice: InvoiceDetailDto,
    options: InvoicePdfOptions,
  ): Promise<Buffer> {
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        bufferPages: true,
        info: {
          Title: `Invoice ${invoice.invoiceNumber}`,
          Author: invoice.restaurant.nameEn || invoice.restaurant.nameAr,
          Subject: `Restaurant Invoice ${invoice.invoiceNumber}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.registerFont('ArRegular', this.fonts.regular);
      doc.registerFont('ArBold', this.fonts.bold);

      // نثبّت اتجاه التخطيط داخل fontkit لهذا المستند فقط على 'ltr'
      // لأن `arabic-rtl-text.ts` ينجز التشكيل العربي وخوارزمية Unicode BiDi (UAX#9)
      // مسبقاً لإنتاج ترتيب بصري نهائي دون عكس مزدوج من fontkit.
      const patchFontToVisualLtr = (fontAlias: 'ArRegular' | 'ArBold') => {
        doc.font(fontAlias);
        const internalDoc = doc as unknown as {
          _font?: {
            font?: {
              layout?: (
                str: string,
                features?: string[],
                script?: string,
                language?: string,
                direction?: string,
              ) => unknown;
              __ltrPatched?: boolean;
            };
          };
        };
        const fkFont = internalDoc._font?.font;
        if (fkFont && typeof fkFont.layout === 'function' && !fkFont.__ltrPatched) {
          const origLayout = fkFont.layout.bind(fkFont);
          fkFont.layout = (
            str: string,
            features?: string[],
            script?: string,
            language?: string,
          ) => origLayout(str, features ?? [], script, language, 'ltr');
          fkFont.__ltrPatched = true;
        }
      };
      patchFontToVisualLtr('ArRegular');
      patchFontToVisualLtr('ArBold');
      doc.font('ArRegular');

      const pageLeft = 40;
      const pageWidth = doc.page.width - 80; // 515.28pt on A4
      const pageRight = pageLeft + pageWidth;
      const bottomLimit = doc.page.height - 72;

      const drawTextVisual = (
        text: string,
        x: number,
        y: number,
        width: number,
        opts: {
          font?: 'ArRegular' | 'ArBold';
          size?: number;
          color?: string;
          align?: 'right' | 'left' | 'center';
          direction?: 'rtl' | 'ltr';
        } = {},
      ): number => {
        const fontName = opts.font ?? 'ArRegular';
        const fontSize = opts.size ?? 10;
        const align = opts.align ?? 'right';
        const dir = opts.direction ?? 'rtl';

        doc.font(fontName).fontSize(fontSize).fillColor(opts.color ?? COLORS.ink);
        const lines = wrapArabicPdfText(
          text,
          width,
          (line) => doc.widthOfString(line, { features: [] }),
          dir,
        );
        const lineHeight = fontSize * 1.48;
        let cursorY = y;
        for (const line of lines) {
          doc.text(line, x, cursorY, {
            width,
            align,
            lineBreak: false,
            features: [],
          });
          cursorY += lineHeight;
        }
        return cursorY;
      };

      const ensurePageSpace = (neededHeight: number, currentY: number): number => {
        if (currentY + neededHeight <= bottomLimit) {
          return currentY;
        }
        doc.addPage();
        return 44;
      };

      // =====================================================================
      // 1. الترويسة العلوية + شعار المطعم المتجه + شارة حالة الفاتورة
      // =====================================================================
      let y = 36;
      doc
        .save()
        .roundedRect(pageLeft, y, pageWidth, 92, 10)
        .fill(COLORS.brandSoft)
        .lineWidth(1)
        .strokeColor('#99f6e4')
        .stroke()
        .restore();

      // شعار هندسي متجه في الزاوية اليمنى العليا (RTL)
      const logoSize = 52;
      const logoX = pageRight - logoSize - 16;
      const logoY = y + 20;
      doc
        .save()
        .roundedRect(logoX, logoY, logoSize, logoSize, 12)
        .fill(COLORS.brand)
        .restore();
      doc
        .save()
        .circle(logoX + logoSize / 2, logoY + logoSize / 2, 16)
        .lineWidth(2)
        .strokeColor('#ffffff')
        .stroke()
        .restore();
      doc
        .font('ArBold')
        .fontSize(13)
        .fillColor('#ffffff')
        .text('SR', logoX, logoY + 17, {
          width: logoSize,
          align: 'center',
          lineBreak: false,
          features: [],
        });

      // معلومات المطعم بجانب الشعار (يمين)
      const infoWidth = 265;
      const infoX = logoX - infoWidth - 12;
      drawTextVisual(invoice.restaurant.nameAr, infoX, y + 12, infoWidth, {
        font: 'ArBold',
        size: 16,
        color: COLORS.brandDark,
      });
      drawTextVisual(invoice.restaurant.nameEn, infoX, y + 36, infoWidth, {
        font: 'ArRegular',
        size: 9.5,
        color: COLORS.muted,
        direction: 'ltr',
        align: 'right',
      });
      drawTextVisual(invoice.restaurant.addressAr, infoX, y + 51, infoWidth, {
        font: 'ArRegular',
        size: 8.8,
        color: COLORS.muted,
      });
      const phoneLine = invoice.restaurant.taxNumber
        ? `هاتف: ${ltrIsolate(invoice.restaurant.phone)}  |  الرقم الضريبي: ${ltrIsolate(invoice.restaurant.taxNumber)}`
        : `هاتف: ${ltrIsolate(invoice.restaurant.phone)}`;
      drawTextVisual(phoneLine, infoX, y + 66, infoWidth, {
        font: 'ArRegular',
        size: 8.5,
        color: COLORS.muted,
      });

      // عنوان الفاتورة وشارة الحالة على اليسار (تجنب «فاتورة ضريبية» عند ضريبة 0%)
      const hasTax = invoice.taxRatePct > 0 || invoice.taxAmount > 0;
      const leftBoxX = pageLeft + 14;
      const leftBoxWidth = 155;
      drawTextVisual(
        hasTax ? 'فاتورة ضريبية / إيصال' : 'فاتورة / إيصال',
        leftBoxX,
        y + 12,
        leftBoxWidth,
        {
          font: 'ArBold',
          size: 12.5,
          color: COLORS.ink,
          align: 'left',
        },
      );
      drawTextVisual(invoice.invoiceNumber, leftBoxX, y + 33, leftBoxWidth, {
        font: 'ArBold',
        size: 10,
        color: COLORS.brand,
        align: 'left',
        direction: 'ltr',
      });

      const statusPalette =
        invoice.paymentStatus === 'paid'
          ? { bg: COLORS.successBg, fg: COLORS.successText }
          : invoice.paymentStatus === 'voided' ||
              invoice.paymentStatus === 'refunded'
            ? { bg: COLORS.dangerBg, fg: COLORS.dangerText }
            : { bg: COLORS.warningBg, fg: COLORS.warningText };

      doc
        .save()
        .roundedRect(leftBoxX, y + 54, 132, 22, 6)
        .fill(statusPalette.bg)
        .restore();
      drawTextVisual(
        invoice.paymentStatusLabelAr,
        leftBoxX,
        y + 58,
        132,
        {
          font: 'ArBold',
          size: 9.2,
          color: statusPalette.fg,
          align: 'center',
        },
      );

      y += 108;

      // =====================================================================
      // 2. بطاقتا معلومات الطلب والفاتورة ومعلومات الزبون
      // =====================================================================
      const cardGap = 14;
      const cardWidth = (pageWidth - cardGap) / 2;
      const rightCardX = pageLeft + cardWidth + cardGap;
      const leftCardX = pageLeft;
      const metaCardH = 88;

      for (const cx of [leftCardX, rightCardX]) {
        doc
          .save()
          .roundedRect(cx, y, cardWidth, metaCardH, 8)
          .fill('#ffffff')
          .lineWidth(0.8)
          .strokeColor(COLORS.border)
          .stroke()
          .restore();
      }

      // البطاقة اليمنى: بيانات الفاتورة والطلب
      drawTextVisual('تفاصيل الفاتورة والطلب', rightCardX + 10, y + 8, cardWidth - 20, {
        font: 'ArBold',
        size: 10,
        color: COLORS.brandDark,
      });
      drawTextVisual(
        `رقم الطلب: ${ltrIsolate(invoice.orderNumber)}`,
        rightCardX + 10,
        y + 26,
        cardWidth - 20,
        { size: 9 },
      );
      drawTextVisual(
        `تاريخ الإصدار: ${ltrIsolate(formatDateTimeInTz(invoice.issuedAt, options.timeZone))}`,
        rightCardX + 10,
        y + 42,
        cardWidth - 20,
        { size: 9 },
      );
      drawTextVisual(
        `نوع الطلب: ${invoice.orderType === 'takeaway' ? 'سفري / استلام' : `داخل الصالة${invoice.tableLabel ? ` (${invoice.tableLabel})` : ''}`}`,
        rightCardX + 10,
        y + 58,
        cardWidth - 20,
        { size: 9 },
      );

      // البطاقة اليسرى: بيانات الزبون والمُصدر
      drawTextVisual('بيانات الزبون والمُصدر', leftCardX + 10, y + 8, cardWidth - 20, {
        font: 'ArBold',
        size: 10,
        color: COLORS.brandDark,
      });
      drawTextVisual(
        `الزبون: ${invoice.customer.name}`,
        leftCardX + 10,
        y + 26,
        cardWidth - 20,
        { size: 9 },
      );
      drawTextVisual(
        `الهاتف: ${invoice.customer.phone ? ltrIsolate(invoice.customer.phone) : 'غير مسجل'}`,
        leftCardX + 10,
        y + 42,
        cardWidth - 20,
        { size: 9 },
      );
      drawTextVisual(
        `أُصدرت بواسطة: ${invoice.issuedByName ?? 'النظام'}  |  العملة: ${invoice.currencyCode}`,
        leftCardX + 10,
        y + 58,
        cardWidth - 20,
        { size: 9 },
      );

      y += metaCardH + 16;

      // =====================================================================
      // 3. جدول الأصناف (مرتب من اليمين إلى اليسار RTL)
      // الأعمدة من اليمين لليسار: [# | الصنف | الكمية | سعر الوحدة | الإجمالي]
      // =====================================================================
      const colTotalW = 105;
      const colUnitW = 95;
      const colQtyW = 55;
      const colIdxW = 30;
      const colItemW = pageWidth - colTotalW - colUnitW - colQtyW - colIdxW;

      const xTotal = pageLeft;
      const xUnit = xTotal + colTotalW;
      const xQty = xUnit + colUnitW;
      const xItem = xQty + colQtyW;
      const xIdx = xItem + colItemW;

      const drawItemsTableHeader = (startY: number): number => {
        doc
          .save()
          .roundedRect(pageLeft, startY, pageWidth, 26, 5)
          .fill(COLORS.brand)
          .restore();

        drawTextVisual('#', xIdx, startY + 6, colIdxW - 4, {
          font: 'ArBold',
          size: 9.2,
          color: '#ffffff',
          align: 'center',
          direction: 'ltr',
        });
        drawTextVisual('الصنف', xItem + 4, startY + 6, colItemW - 8, {
          font: 'ArBold',
          size: 9.5,
          color: '#ffffff',
          align: 'right',
        });
        drawTextVisual('الكمية', xQty, startY + 6, colQtyW, {
          font: 'ArBold',
          size: 9.5,
          color: '#ffffff',
          align: 'center',
        });
        drawTextVisual('سعر الوحدة', xUnit + 4, startY + 6, colUnitW - 8, {
          font: 'ArBold',
          size: 9.5,
          color: '#ffffff',
          align: 'left',
        });
        drawTextVisual('الإجمالي', xTotal + 6, startY + 6, colTotalW - 10, {
          font: 'ArBold',
          size: 9.5,
          color: '#ffffff',
          align: 'left',
        });
        return startY + 26;
      };

      y = drawItemsTableHeader(y);

      invoice.items.forEach((item, index) => {
        doc.font('ArRegular').fontSize(9.2);
        const itemLabel = item.sku
          ? `${item.nameAr} (${item.sku})`
          : item.nameAr;
        const wrappedName = wrapArabicPdfText(
          itemLabel,
          colItemW - 10,
          (line) => doc.widthOfString(line, { features: [] }),
          'rtl',
        );
        const rowHeight = Math.max(26, wrappedName.length * 14 + 10);

        if (y + rowHeight > bottomLimit) {
          doc.addPage();
          y = drawItemsTableHeader(44);
        }

        if (index % 2 === 1) {
          doc
            .save()
            .rect(pageLeft, y, pageWidth, rowHeight)
            .fill(COLORS.rowAlt)
            .restore();
        }

        doc
          .save()
          .moveTo(pageLeft, y + rowHeight)
          .lineTo(pageRight, y + rowHeight)
          .lineWidth(0.5)
          .strokeColor('#e2e8f0')
          .stroke()
          .restore();

        drawTextVisual(String(index + 1), xIdx, y + 6, colIdxW - 4, {
          size: 9,
          color: COLORS.muted,
          align: 'center',
          direction: 'ltr',
        });

        let lineY = y + 6;
        doc.font('ArRegular').fontSize(9.2).fillColor(COLORS.ink);
        for (const visualLine of wrappedName) {
          doc.text(visualLine, xItem + 4, lineY, {
            width: colItemW - 8,
            align: 'right',
            lineBreak: false,
            features: [],
          });
          lineY += 14;
        }

        drawTextVisual(String(item.quantity), xQty, y + 6, colQtyW, {
          font: 'ArBold',
          size: 9.2,
          align: 'center',
          direction: 'ltr',
        });

        drawTextVisual(
          formatMoney(
            item.unitPrice,
            invoice.currencyCode,
            options.currencyPrecision,
          ),
          xUnit + 4,
          y + 6,
          colUnitW - 8,
          {
            size: 9,
            align: 'left',
            direction: 'ltr',
          },
        );

        drawTextVisual(
          formatMoney(
            item.lineTotal,
            invoice.currencyCode,
            options.currencyPrecision,
          ),
          xTotal + 6,
          y + 6,
          colTotalW - 10,
          {
            font: 'ArBold',
            size: 9.2,
            align: 'left',
            direction: 'ltr',
          },
        );

        y += rowHeight;
      });

      y += 14;

      // =====================================================================
      // 4. الملخص المالي والرصيد المتبقي
      // =====================================================================
      const summaryBoxW = 245;
      const summaryBoxX = pageLeft;
      const summaryRows: Array<{
        label: string;
        value: string;
        bold?: boolean;
        color?: string;
      }> = [
        {
          label: 'المجموع الفرعي:',
          value: formatMoney(
            invoice.subtotal,
            invoice.currencyCode,
            options.currencyPrecision,
          ),
        },
        ...(invoice.discountAmount > 0
          ? [
              {
                label: 'الخصم:',
                value: formatMoney(
                  invoice.discountAmount,
                  invoice.currencyCode,
                  options.currencyPrecision,
                ),
              },
            ]
          : []),
        ...(hasTax
          ? [
              {
                label: `الضريبة (${invoice.taxRatePct}%):`,
                value: formatMoney(
                  invoice.taxAmount,
                  invoice.currencyCode,
                  options.currencyPrecision,
                ),
              },
            ]
          : []),
        {
          label: 'الإجمالي النهائي:',
          value: formatMoney(
            invoice.totalAmount,
            invoice.currencyCode,
            options.currencyPrecision,
          ),
          bold: true,
          color: COLORS.brandDark,
        },
        {
          label: 'إجمالي المدفوع:',
          value: formatMoney(
            invoice.grossPaidAmount,
            invoice.currencyCode,
            options.currencyPrecision,
          ),
          color: COLORS.successText,
        },
      ];

      if (invoice.refundedAmount > 0) {
        summaryRows.push({
          label: 'إجمالي المسترد:',
          value: formatMoney(
            invoice.refundedAmount,
            invoice.currencyCode,
            options.currencyPrecision,
          ),
          color: COLORS.dangerText,
        });
      }

      summaryRows.push({
        label: 'الرصيد المتبقي:',
        value: formatMoney(
          invoice.remainingBalance,
          invoice.currencyCode,
          options.currencyPrecision,
        ),
        bold: true,
        color:
          invoice.remainingBalance > 0 ? COLORS.warningText : COLORS.successText,
      });

      const summaryHeight = summaryRows.length * 22 + 16;
      y = ensurePageSpace(summaryHeight + 20, y);

      doc
        .save()
        .roundedRect(summaryBoxX, y, summaryBoxW, summaryHeight, 8)
        .fill(COLORS.rowAlt)
        .lineWidth(0.9)
        .strokeColor(COLORS.border)
        .stroke()
        .restore();

      let sy = y + 10;
      for (const row of summaryRows) {
        drawTextVisual(row.label, summaryBoxX + 115, sy, summaryBoxW - 125, {
          font: row.bold ? 'ArBold' : 'ArRegular',
          size: row.bold ? 10 : 9.2,
          color: row.color ?? COLORS.ink,
          align: 'right',
        });
        drawTextVisual(row.value, summaryBoxX + 10, sy, 105, {
          font: row.bold ? 'ArBold' : 'ArRegular',
          size: row.bold ? 10 : 9.2,
          color: row.color ?? COLORS.ink,
          align: 'left',
          direction: 'ltr',
        });
        sy += 22;
      }

      // ملاحظات الفاتورة أو سبب الإلغاء المحاسبي بجانب الملخص المالي (يمين)
      const noteBoxX = summaryBoxX + summaryBoxW + 14;
      const noteBoxW = pageWidth - summaryBoxW - 14;
      if (invoice.voidReason || invoice.notes) {
        doc
          .save()
          .roundedRect(noteBoxX, y, noteBoxW, summaryHeight, 8)
          .fill(invoice.voidReason ? COLORS.dangerBg : '#ffffff')
          .lineWidth(0.8)
          .strokeColor(invoice.voidReason ? '#fca5a5' : COLORS.border)
          .stroke()
          .restore();

        let ny = y + 10;
        if (invoice.voidReason) {
          ny = drawTextVisual(
            'فاتورة ملغاة محاسبياً (VOID)',
            noteBoxX + 10,
            ny,
            noteBoxW - 20,
            { font: 'ArBold', size: 10, color: COLORS.dangerText },
          );
          ny = drawTextVisual(
            `السبب: ${invoice.voidReason}`,
            noteBoxX + 10,
            ny + 2,
            noteBoxW - 20,
            { size: 8.8, color: COLORS.dangerText },
          );
        }
        if (invoice.notes) {
          drawTextVisual(
            `ملاحظات: ${invoice.notes}`,
            noteBoxX + 10,
            ny + 4,
            noteBoxW - 20,
            { size: 8.8, color: COLORS.muted },
          );
        }
      }

      y += summaryHeight + 18;

      // =====================================================================
      // 5. سجل الدفعات والاسترجاعات المالية
      // =====================================================================
      if (invoice.payments.length > 0) {
        y = ensurePageSpace(65, y);
        y = drawTextVisual('سجل الدفعات والاسترجاعات', pageLeft, y, pageWidth, {
          font: 'ArBold',
          size: 11,
          color: COLORS.brandDark,
        });
        y += 4;

        const pColAmount = 105;
        const pColStatus = 105;
        const pColMethod = 135;
        const pColDate = 105;
        const pColRef = pageWidth - pColAmount - pColStatus - pColMethod - pColDate;

        const pxAmount = pageLeft;
        const pxStatus = pxAmount + pColAmount;
        const pxMethod = pxStatus + pColStatus;
        const pxRef = pxMethod + pColMethod;
        const pxDate = pxRef + pColRef;

        const drawPayHeader = (startY: number): number => {
          doc
            .save()
            .roundedRect(pageLeft, startY, pageWidth, 22, 4)
            .fill('#e2e8f0')
            .restore();
          drawTextVisual('التاريخ', pxDate + 4, startY + 5, pColDate - 8, {
            font: 'ArBold',
            size: 8.6,
            align: 'right',
          });
          drawTextVisual('المرجع', pxRef + 4, startY + 5, pColRef - 8, {
            font: 'ArBold',
            size: 8.6,
            align: 'right',
          });
          drawTextVisual('طريقة الدفع', pxMethod + 4, startY + 5, pColMethod - 8, {
            font: 'ArBold',
            size: 8.6,
            align: 'right',
          });
          drawTextVisual('الحالة', pxStatus + 4, startY + 5, pColStatus - 8, {
            font: 'ArBold',
            size: 8.6,
            align: 'center',
          });
          drawTextVisual('المبلغ', pxAmount + 6, startY + 5, pColAmount - 10, {
            font: 'ArBold',
            size: 8.6,
            align: 'left',
          });
          return startY + 22;
        };

        y = drawPayHeader(y);

        for (const pay of invoice.payments) {
          if (y + 24 > bottomLimit) {
            doc.addPage();
            y = drawPayHeader(44);
          }
          doc
            .save()
            .moveTo(pageLeft, y + 22)
            .lineTo(pageRight, y + 22)
            .lineWidth(0.5)
            .strokeColor('#e2e8f0')
            .stroke()
            .restore();

          drawTextVisual(
            formatDateTimeInTz(pay.paidAt ?? pay.createdAt, options.timeZone),
            pxDate + 4,
            y + 5,
            pColDate - 8,
            { size: 8.2, color: COLORS.muted, align: 'right', direction: 'ltr' },
          );
          drawTextVisual(
            pay.reference && pay.reference.trim() !== '' ? pay.reference : '—',
            pxRef + 4,
            y + 5,
            pColRef - 8,
            { size: 8.2, color: COLORS.muted, align: 'right', direction: 'ltr' },
          );
          drawTextVisual(
            pay.paymentMethodLabelAr,
            pxMethod + 4,
            y + 5,
            pColMethod - 8,
            { size: 8.4, align: 'right' },
          );
          drawTextVisual(
            pay.statusLabelAr,
            pxStatus + 4,
            y + 5,
            pColStatus - 8,
            {
              font: 'ArBold',
              size: 8.4,
              align: 'center',
              color:
                pay.status === 'succeeded'
                  ? COLORS.successText
                  : pay.status === 'refunded'
                    ? COLORS.dangerText
                    : COLORS.warningText,
            },
          );
          drawTextVisual(
            `${pay.isRefund ? '-' : ''}${formatMoney(pay.amount, invoice.currencyCode, options.currencyPrecision)}`,
            pxAmount + 6,
            y + 5,
            pColAmount - 10,
            {
              font: 'ArBold',
              size: 8.6,
              align: 'left',
              direction: 'ltr',
              color: pay.isRefund ? COLORS.dangerText : COLORS.ink,
            },
          );

          y += 22;
        }
      }

      // =====================================================================
      // 6. تذييل الصفحات مع الترقيم (دون إنشاء صفحات فارغة إضافية)
      // =====================================================================
      const pageRange = doc.bufferedPageRange();
      for (let i = 0; i < pageRange.count; i++) {
        doc.switchToPage(pageRange.start + i);
        const savedBottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const footerY = doc.page.height - 34;
        doc
          .save()
          .moveTo(pageLeft, footerY - 6)
          .lineTo(pageRight, footerY - 6)
          .lineWidth(0.6)
          .strokeColor(COLORS.border)
          .stroke()
          .restore();

        const footerText = prepareArabicPdfLine(
          `شكراً لزيارتكم ${invoice.restaurant.nameAr} — مستند مالي إلكتروني صادر عن نظام Smart Restaurant AI (صفحة ${i + 1} من ${pageRange.count})`,
          'rtl',
        );
        doc
          .font('ArRegular')
          .fontSize(8.2)
          .fillColor(COLORS.muted)
          .text(footerText, pageLeft, footerY, {
            width: pageWidth,
            align: 'center',
            lineBreak: false,
            features: [],
          });
        doc.page.margins.bottom = savedBottomMargin;
      }

      doc.end();
    });
  }
}
