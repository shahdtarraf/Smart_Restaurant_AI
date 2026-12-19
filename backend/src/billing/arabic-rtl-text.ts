import { createRequire } from 'node:module';
import type { Bidi } from 'bidi-js';

const require = createRequire(import.meta.url);
const createBidi = require('bidi-js') as () => Bidi;
const bidi = createBidi();

/**
 * خريطة أشكال الحروف العربية السياقية (Arabic Presentation Forms-B):
 * [معزول, نهائي, ابتدائي, وسطي] — أو null إن كان الحرف لا يتصل بما بعده.
 */
type ArabicFormTuple = readonly [
  isolated: number,
  final: number,
  initial: number | null,
  medial: number | null,
];

const ARABIC_FORMS: Readonly<Record<number, ArabicFormTuple>> = {
  0x0621: [0xfe80, 0xfe80, null, null], // ء
  0x0622: [0xfe81, 0xfe82, null, null], // آ
  0x0623: [0xfe83, 0xfe84, null, null], // أ
  0x0624: [0xfe85, 0xfe86, null, null], // ؤ
  0x0625: [0xfe87, 0xfe88, null, null], // إ
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // ئ
  0x0627: [0xfe8d, 0xfe8e, null, null], // ا
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // ب
  0x0629: [0xfe93, 0xfe94, null, null], // ة
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // ت
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // ث
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // ج
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // ح
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // خ
  0x062f: [0xfea9, 0xfeaa, null, null], // د
  0x0630: [0xfeab, 0xfeac, null, null], // ذ
  0x0631: [0xfead, 0xfeae, null, null], // ر
  0x0632: [0xfeaf, 0xfeb0, null, null], // ز
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // س
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // ش
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // ص
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // ض
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // ط
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // ظ
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // ع
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // غ
  0x0640: [0x0640, 0x0640, 0x0640, 0x0640], // ـ (تطويل)
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // ف
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // ق
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // ك
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // ل
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // م
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // ن
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // ه
  0x0648: [0xfeed, 0xfeee, null, null], // و
  0x0649: [0xfeef, 0xfef0, null, null], // ى
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // ي
  0x067e: [0xfb56, 0xfb57, 0xfb58, 0xfb59], // پ
  0x0686: [0xfb7a, 0xfb7b, 0xfb7c, 0xfb7d], // چ
  0x0698: [0xfb8a, 0xfb8b, null, null], // ژ
  0x06a9: [0xfb8e, 0xfb8f, 0xfb90, 0xfb91], // ک
  0x06af: [0xfb92, 0xfb93, 0xfb94, 0xfb95], // گ
  0x06cc: [0xfbfc, 0xfbfd, 0xfbfe, 0xfbff], // ی
};

const LAM_ALEF_LIGATURES: Readonly<Record<number, readonly [number, number]>> = {
  0x0622: [0xfef5, 0xfef6], // لآ
  0x0623: [0xfef7, 0xfef8], // لأ
  0x0625: [0xfef9, 0xfefa], // لإ
  0x0627: [0xfefb, 0xfefc], // لا
};

function isTransparentDiacritic(cp: number): boolean {
  return (
    (cp >= 0x064b && cp <= 0x065f) ||
    cp === 0x0670 ||
    (cp >= 0x06d6 && cp <= 0x06ed)
  );
}

function connectsLeft(cp: number | undefined): boolean {
  if (cp === undefined) return false;
  const entry = ARABIC_FORMS[cp];
  return Boolean(entry && entry[2] !== null);
}

function connectsRight(cp: number | undefined): boolean {
  if (cp === undefined) return false;
  return Boolean(ARABIC_FORMS[cp]);
}

/**
 * يحوّل الحروف العربية في النص المنطقي إلى أشكالها المتصلة الدقيقة (Presentation Forms-B)
 * مع دمج تركيبات لام-ألف (لا، لأ، لإ، لآ) وحفظ الحروف اللاتينية والأرقام دون مساس.
 */
export function shapeArabicLogical(input: string): string {
  const chars = Array.from(input);
  const codePoints = chars.map((c) => c.codePointAt(0) ?? 0);
  const out: string[] = [];

  const findPrevBase = (index: number): number | undefined => {
    for (let j = index - 1; j >= 0; j--) {
      if (!isTransparentDiacritic(codePoints[j])) return codePoints[j];
    }
    return undefined;
  };

  const findNextBaseIndex = (index: number): number => {
    for (let j = index + 1; j < codePoints.length; j++) {
      if (!isTransparentDiacritic(codePoints[j])) return j;
    }
    return -1;
  };

  for (let i = 0; i < codePoints.length; i++) {
    const cp = codePoints[i];
    if (isTransparentDiacritic(cp)) {
      // نتجاهل التشكيل الزائد عند التشكيل السطري لتفادي إزاحات غير مرغوبة في PDFKit
      continue;
    }

    const form = ARABIC_FORMS[cp];
    if (!form) {
      out.push(chars[i]);
      continue;
    }

    const prevBase = findPrevBase(i);
    const joinFromPrev = connectsLeft(prevBase);

    // معالجة لام-ألف المركبة (لا / لأ / لإ / لآ)
    if (cp === 0x0644) {
      const nextIdx = findNextBaseIndex(i);
      if (nextIdx !== -1 && LAM_ALEF_LIGATURES[codePoints[nextIdx]]) {
        const lig = LAM_ALEF_LIGATURES[codePoints[nextIdx]];
        out.push(String.fromCodePoint(joinFromPrev ? lig[1] : lig[0]));
        i = nextIdx;
        continue;
      }
    }

    const nextIdx = findNextBaseIndex(i);
    const nextBase = nextIdx !== -1 ? codePoints[nextIdx] : undefined;
    const joinToNext = form[2] !== null && connectsRight(nextBase);

    let shapedCp: number;
    if (joinFromPrev && joinToNext && form[3] !== null) {
      shapedCp = form[3];
    } else if (joinFromPrev) {
      shapedCp = form[1];
    } else if (joinToNext && form[2] !== null) {
      shapedCp = form[2];
    } else {
      shapedCp = form[0];
    }
    out.push(String.fromCodePoint(shapedCp));
  }

  return out.join('');
}

/**
 * يطبّق خوارزمية Unicode BiDi (UAX #9) بعد التشكيل العربي لإنتاج سطر بصري جاهز للرسم
 * من اليسار إلى اليمين في PDFKit (مع عكس الأقواس المتناظرة وضبط الأرقام والرموز الإنجليزية).
 */
/**
 * يعزل الرموز الرقمية والهواتف والتواريخ (LTR Isolate) داخل النص العربي قبل تطبيق BiDi
 * ثم يزيل محارف التحكم بعد الترتيب البصري حتى لا تظهر كمحارف غير مرئية في PDF.
 */
export function ltrIsolate(text: string): string {
  return `\u2066${text}\u2069`;
}

export function prepareArabicPdfLine(
  input: string,
  baseDirection: 'rtl' | 'ltr' = 'rtl',
): string {
  if (!input) return '';
  const shaped = shapeArabicLogical(input);
  const embedding = bidi.getEmbeddingLevels(shaped, baseDirection);
  return bidi
    .getReorderedString(shaped, embedding)
    .replace(/[\u2066-\u2069\u200e\u200f]/g, '');
}

/**
 * يقسم النص الطويل منطقياً إلى أسطر ضمن العرض المسموح ثم يطبق التشكيل والـ BiDi على كل سطر على حدة
 * لمنع انعكاس ترتيب الأسطر أو قص النصوص في الجداول.
 */
export function wrapArabicPdfText(
  input: string,
  maxWidth: number,
  measureWidth: (visualLine: string) => number,
  baseDirection: 'rtl' | 'ltr' = 'rtl',
): string[] {
  const paragraphs = input.split(/\r?\n/);
  const resultLines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      resultLines.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentWords: string[] = [];

    for (const word of words) {
      const candidateLogical = [...currentWords, word].join(' ');
      const candidateVisual = prepareArabicPdfLine(
        candidateLogical,
        baseDirection,
      );
      if (
        currentWords.length === 0 ||
        measureWidth(candidateVisual) <= maxWidth
      ) {
        currentWords.push(word);
      } else {
        resultLines.push(
          prepareArabicPdfLine(currentWords.join(' '), baseDirection),
        );
        currentWords = [word];
      }
    }

    if (currentWords.length > 0) {
      resultLines.push(
        prepareArabicPdfLine(currentWords.join(' '), baseDirection),
      );
    }
  }

  return resultLines;
}
