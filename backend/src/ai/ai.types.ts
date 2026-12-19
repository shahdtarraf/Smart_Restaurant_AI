export interface AiSuggestedQuestionDto {
  id: string;
  categoryAr: string;
  questionAr: string;
}

export interface AiAssistantStatusDto {
  configured: boolean;
  model: string;
  requestTimeoutMs: number;
  maxOutputTokens: number;
  dailyLimit: number;
  dailyUsed: number;
  remainingToday: number;
  perUserMinuteLimit: number;
  suggestedQuestions: AiSuggestedQuestionDto[];
}

export interface AiToolExecutionSummaryDto {
  toolName: string;
  args: Record<string, unknown>;
  succeeded: boolean;
}

export interface AiChatResponseDto {
  id: string;
  sessionId: string;
  questionAr: string;
  answerAr: string;
  modelUsed: string;
  decisionSource: 'gemini';
  toolsUsed: AiToolExecutionSummaryDto[];
  dataPeriodNoteAr: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  latencyMs: number;
  createdAt: string;
}

export interface AiConversationTurnDto {
  id: string;
  sessionId: string;
  questionAr: string;
  answerAr: string;
  modelUsed: string | null;
  toolsUsed: AiToolExecutionSummaryDto[];
  succeeded: boolean;
  errorMessage: string | null;
  createdAt: string;
}

export interface AiConversationHistoryDto {
  sessionId: string | null;
  sessions: Array<{
    sessionId: string;
    lastQuestionAr: string;
    turnsCount: number;
    lastActivityAt: string;
  }>;
  turns: AiConversationTurnDto[];
}

export const AI_SUGGESTED_QUESTIONS: readonly AiSuggestedQuestionDto[] = [
  {
    id: 'q-today-sales',
    categoryAr: 'المبيعات',
    questionAr: 'ما إجمالي مبيعات اليوم ومتوسط قيمة الطلب؟',
  },
  {
    id: 'q-top-5-month',
    categoryAr: 'أداء القائمة',
    questionAr: 'ما أكثر خمسة أصناف مبيعاً هذا الشهر؟',
  },
  {
    id: 'q-declining-items',
    categoryAr: 'أداء القائمة',
    questionAr: 'ما الأصناف التي انخفضت مبيعاتها مقارنة بالفترة السابقة؟',
  },
  {
    id: 'q-busiest-days',
    categoryAr: 'حركة المطعم',
    questionAr: 'ما أكثر الأيام ازدحاماً خلال آخر 30 يوماً؟',
  },
  {
    id: 'q-top-ingredients',
    categoryAr: 'المخزون',
    questionAr: 'ما المكونات الأكثر استهلاكاً وهل توجد مواد معرضة للنفاد؟',
  },
  {
    id: 'q-lowest-margin',
    categoryAr: 'الربحية',
    questionAr: 'ما الأصناف ذات هامش الربح الإجمالي الأقل بناءً على تكلفة الوصفات؟',
  },
  {
    id: 'q-outstanding-invoices',
    categoryAr: 'الفوترة',
    questionAr: 'ما قيمة الفواتير غير المسددة مقارنة بإجمالي المقبوضات؟',
  },
  {
    id: 'q-compare-month',
    categoryAr: 'المقارنة الدورية',
    questionAr: 'كيف كان أداء المطعم هذا الشهر مقارنة بالفترة السابقة وما توصياتك لتحسين المبيعات؟',
  },
  {
    id: 'q-patterns',
    categoryAr: 'التحليلات والتنبؤ',
    questionAr: 'ما الأنماط التي تلاحظها في الطلبات والحجوزات وتوقعات الطلب للأسبوع القادم؟',
  },
];
