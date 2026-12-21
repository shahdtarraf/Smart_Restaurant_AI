import type {
  SentimentAnalysisResult,
  SentimentLabel,
} from './reviews.types.js';

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

function normalizeArabicToken(token: string): string {
  return token
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .trim();
}

const AR_POSITIVE = new Set(
  [
    'ممتاز',
    'ممتازه',
    'رائع',
    'رائعه',
    'لذيذ',
    'لذيذه',
    'شهي',
    'شهيه',
    'طيب',
    'طيبه',
    'سريع',
    'سريعه',
    'نظيف',
    'نظيفه',
    'طازج',
    'طازجه',
    'جميل',
    'جميله',
    'مذهل',
    'مذهله',
    'خرافي',
    'احترافي',
    'مرتب',
    'مرتبه',
    'دافئ',
    'ساخن',
    'ساخنه',
    'شكر',
    'شكرا',
    'احسنت',
    'احسنتم',
    'انصح',
    'افضل',
    'مبهر',
    'مريح',
    'ودود',
    'راقي',
    'راقيه',
    'مثالي',
    'مثاليه',
    'عظيم',
    'جيد',
    'جيده',
    'حلو',
    'حلوه',
    'زاكي',
    'زاكيه',
  ].map(normalizeArabicToken),
);

const AR_NEGATIVE = new Set(
  [
    'سيء',
    'سيئه',
    'سيئ',
    'سيءه',
    'بارد',
    'بارده',
    'متاخر',
    'متاخره',
    'تاخير',
    'تأخير',
    'بطيء',
    'بطيئه',
    'محروق',
    'محروقه',
    'مالح',
    'مالحه',
    'فاسد',
    'فاسده',
    'قديم',
    'قديمه',
    'ناقص',
    'ناقصه',
    'غالي',
    'غاليه',
    'وسخ',
    'وسخه',
    'مزعج',
    'مقرف',
    'رديء',
    'رديئه',
    'ضعيف',
    'ضعيفه',
    'خطا',
    'غلط',
    'شكوي',
    'مشكله',
    'كارثه',
    'فظيع',
    'اسوا',
    'خيبه',
    'مخيب',
    'قليل',
    'نيئ',
    'نيء',
    'صغير',
    'مهمل',
    'وقح',
    'بشع',
  ].map(normalizeArabicToken),
);

const AR_NEGATIONS = new Set(
  ['لا', 'ليس', 'ليست', 'غير', 'مش', 'مو', 'ما', 'لم', 'لن', 'بلا', 'بدون'].map(
    normalizeArabicToken,
  ),
);

const AR_INTENSIFIERS = new Set(
  ['جدا', 'للغايه', 'كثير', 'كثيرا', 'فعلا', 'حقا', 'تماما', 'للغاية'].map(
    normalizeArabicToken,
  ),
);

const EN_POSITIVE = new Set([
  'great',
  'excellent',
  'amazing',
  'delicious',
  'tasty',
  'fresh',
  'fast',
  'clean',
  'friendly',
  'perfect',
  'awesome',
  'wonderful',
  'good',
  'nice',
  'love',
  'loved',
  'best',
  'recommend',
  'warm',
  'hot',
  'fantastic',
  'superb',
  'pleasant',
  'polite',
  'quick',
  'yummy',
  'satisfied',
]);

const EN_NEGATIVE = new Set([
  'bad',
  'terrible',
  'horrible',
  'awful',
  'cold',
  'late',
  'delay',
  'delayed',
  'slow',
  'dirty',
  'rude',
  'burnt',
  'burned',
  'salty',
  'stale',
  'spoiled',
  'missing',
  'wrong',
  'worst',
  'disappointed',
  'disappointing',
  'poor',
  'overpriced',
  'expensive',
  'raw',
  'undercooked',
  'disgusting',
  'unacceptable',
  'mediocre',
  'tasteless',
  'bland',
]);

const EN_NEGATIONS = new Set([
  'not',
  'no',
  'never',
  'neither',
  'hardly',
  'barely',
  'without',
  "wasn't",
  "weren't",
  "isn't",
  "aren't",
  "didn't",
  "doesn't",
  "don't",
  "couldn't",
]);

const EN_INTENSIFIERS = new Set([
  'very',
  'extremely',
  'really',
  'super',
  'so',
  'too',
  'totally',
  'absolutely',
  'quite',
]);

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;
const LATIN_CHAR_RE = /[A-Za-z]/;

function stripArabicPrefix(norm: string): string {
  if (norm.length > 4 && norm.startsWith('ال')) {
    return norm.slice(2);
  }
  if (norm.length > 4 && (norm.startsWith('و') || norm.startsWith('ف'))) {
    const rest = norm.slice(1);
    if (rest.startsWith('ال') && rest.length > 4) {
      return rest.slice(2);
    }
    return rest;
  }
  return norm;
}

export interface AnalyzeReviewSentimentInput {
  overallRating: number;
  serviceRating: number;
  itemRatings: number[];
  comment?: string | null;
  itemComments?: (string | null | undefined)[];
}

/**
 * محرك تحليل مشاعر ثنائي اللغة (عربي / إنجليزي) حتمي وموثوق:
 * يجمع بين تحليل النص (مع مراعاة النفي والمكثفات والتطبيع العربي) وبين التقييمات الرقمية
 * لتحديد sentiment_label و sentiment_score وهل يستدعي التقييم متابعة إدارية فورية.
 */
export function analyzeReviewSentiment(
  input: AnalyzeReviewSentimentInput,
): SentimentAnalysisResult {
  const combinedText = [
    input.comment ?? '',
    ...(input.itemComments ?? []).map((c) => c ?? ''),
  ]
    .join(' ')
    .trim();

  const hasArabic = ARABIC_CHAR_RE.test(combinedText);
  const hasEnglish = LATIN_CHAR_RE.test(combinedText);
  const detectedLanguage: SentimentAnalysisResult['detectedLanguage'] =
    hasArabic && hasEnglish
      ? 'mixed'
      : hasArabic
        ? 'ar'
        : hasEnglish
          ? 'en'
          : 'none';

  const matchedPositive: string[] = [];
  const matchedNegative: string[] = [];
  let textRawScore = 0;
  let textSignalCount = 0;

  if (combinedText.length > 0) {
    const tokens = combinedText
      .toLowerCase()
      .replace(/[.,!?;:"()[\]{}،؛؟\-_/\\]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 0);

    let negateNext = 0;
    let boostNext = 1;

    for (const rawToken of tokens) {
      const isAr = ARABIC_CHAR_RE.test(rawToken);
      if (isAr) {
        const norm = normalizeArabicToken(rawToken);
        const stem = stripArabicPrefix(norm);

        if (AR_NEGATIONS.has(norm)) {
          negateNext = 2;
          continue;
        }
        if (AR_INTENSIFIERS.has(norm)) {
          boostNext = 1.35;
          continue;
        }

        const isPos = AR_POSITIVE.has(norm) || AR_POSITIVE.has(stem);
        const isNeg = AR_NEGATIVE.has(norm) || AR_NEGATIVE.has(stem);

        if (isPos || isNeg) {
          let polarity = isPos ? 1 : -1;
          if (negateNext > 0) {
            polarity = -polarity;
          }
          textRawScore += polarity * boostNext;
          textSignalCount += 1;
          if (polarity > 0) {
            matchedPositive.push(rawToken);
          } else {
            matchedNegative.push(rawToken);
          }
          negateNext = 0;
          boostNext = 1;
          continue;
        }
      } else {
        if (EN_NEGATIONS.has(rawToken)) {
          negateNext = 2;
          continue;
        }
        if (EN_INTENSIFIERS.has(rawToken)) {
          boostNext = 1.35;
          continue;
        }

        const isPos = EN_POSITIVE.has(rawToken);
        const isNeg = EN_NEGATIVE.has(rawToken);

        if (isPos || isNeg) {
          let polarity = isPos ? 1 : -1;
          if (negateNext > 0) {
            polarity = -polarity;
          }
          textRawScore += polarity * boostNext;
          textSignalCount += 1;
          if (polarity > 0) {
            matchedPositive.push(rawToken);
          } else {
            matchedNegative.push(rawToken);
          }
          negateNext = 0;
          boostNext = 1;
          continue;
        }
      }

      if (negateNext > 0) negateNext -= 1;
      boostNext = 1;
    }
  }

  const avgItems =
    input.itemRatings.length > 0
      ? input.itemRatings.reduce((acc, r) => acc + r, 0) /
        input.itemRatings.length
      : input.overallRating;

  const weightedRating =
    input.overallRating * 0.45 + input.serviceRating * 0.35 + avgItems * 0.2;
  // Map 1..5 -> -1..+1
  const ratingScore = (weightedRating - 3) / 2;

  let finalScore: number;
  if (textSignalCount > 0) {
    const normalizedTextScore = Math.max(
      -1,
      Math.min(1, textRawScore / Math.max(2, textSignalCount)),
    );
    finalScore = ratingScore * 0.65 + normalizedTextScore * 0.35;
  } else {
    finalScore = ratingScore;
  }

  finalScore = Math.max(-1, Math.min(1, Number(finalScore.toFixed(3))));

  let label: SentimentLabel;
  const minStar = Math.min(
    input.overallRating,
    input.serviceRating,
    ...(input.itemRatings.length > 0 ? input.itemRatings : [input.overallRating]),
  );

  if (
    input.overallRating <= 2 ||
    input.serviceRating <= 2 ||
    finalScore <= -0.2
  ) {
    label = 'negative';
  } else if (finalScore >= 0.25 && minStar >= 3) {
    label = 'positive';
  } else {
    label = 'neutral';
  }

  const requiresManagerFollowup =
    label === 'negative' ||
    input.overallRating <= 2 ||
    input.serviceRating <= 2 ||
    minStar <= 1;

  return {
    label,
    score: finalScore,
    detectedLanguage,
    matchedPositive,
    matchedNegative,
    requiresManagerFollowup,
  };
}
