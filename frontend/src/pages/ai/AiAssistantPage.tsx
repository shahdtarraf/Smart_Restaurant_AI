import { formatDate } from '../../utils/format'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../../services/api'
import { aiAssistantApi } from '../../services/phase8Service'
import type {
  AiAssistantStatus,
  AiConversationHistory,
  AiConversationTurn,
} from '../../types/phase8'

const TOOL_LABELS_AR: Record<string, string> = {
  get_sales_summary: 'تحليلات المبيعات',
  get_menu_performance: 'أداء القائمة والهوامش',
  get_inventory_analytics: 'تحليلات المخزون والهدر',
  get_reservations_analytics: 'تحليلات الحجوزات والانتظار',
  get_billing_analytics: 'تحليلات الفوترة والمدفوعات',
  get_demand_forecast: 'التنبؤ الإحصائي بالطلب',
  get_ingredient_demand_forecast: 'توقع استهلاك المكونات (BOM)',
  get_staff_summary: 'ملخص طاقم العمل والورديات',
}

export default function AiAssistantPage() {
  const [status, setStatus] = useState<AiAssistantStatus | null>(null)
  const [history, setHistory] = useState<AiConversationHistory | null>(null)
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>(
    undefined,
  )
  const [turns, setTurns] = useState<AiConversationTurn[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadAll = useCallback(async (sessionId?: string) => {
    setLoading(true)
    setError(null)
    try {
      const [st, hist] = await Promise.all([
        aiAssistantApi.getStatus(),
        aiAssistantApi.getHistory({ sessionId, limit: 30 }),
      ])
      setStatus(st)
      setHistory(hist)
      setActiveSessionId(hist.sessionId ?? undefined)
      setTurns(hist.turns)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل حالة المساعد الذكي',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      aiAssistantApi.getStatus(),
      aiAssistantApi.getHistory({ limit: 30 }),
    ])
      .then(([st, hist]) => {
        if (cancelled) return
        setStatus(st)
        setHistory(hist)
        setActiveSessionId(hist.sessionId ?? undefined)
        setTurns(hist.turns)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل حالة المساعد الذكي',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim()
    if (!trimmed || sending) return
    setSending(true)
    setError(null)
    setInput('')

    try {
      const reply = await aiAssistantApi.chat({
        message: trimmed,
        sessionId: activeSessionId,
      })
      setActiveSessionId(reply.sessionId)
      setTurns((prev) => [
        ...prev,
        {
          id: reply.id,
          sessionId: reply.sessionId,
          questionAr: reply.questionAr,
          answerAr: reply.answerAr,
          modelUsed: reply.modelUsed,
          toolsUsed: reply.toolsUsed,
          succeeded: true,
          errorMessage: null,
          createdAt: reply.createdAt,
        },
      ])
      const [st, hist] = await Promise.all([
        aiAssistantApi.getStatus(),
        aiAssistantApi.getHistory({ sessionId: reply.sessionId, limit: 30 }),
      ])
      setStatus(st)
      setHistory(hist)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر الحصول على إجابة من Google Gemini حالياً',
      )
    } finally {
      setSending(false)
    }
  }

  const handleClearSession = async () => {
    if (!activeSessionId) {
      setTurns([])
      return
    }
    try {
      await aiAssistantApi.clearSession(activeSessionId)
      setActiveSessionId(undefined)
      setTurns([])
      await loadAll()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذّر مسح المحادثة الحالية',
      )
    }
  }

  const startNewSession = () => {
    setActiveSessionId(undefined)
    setTurns([])
    setError(null)
  }

  return (
    <section className="phase8-shell" dir="rtl">
      <div className="phase8-header">
        <div>
          <h1>مساعد المطعم الذكي (Smart Restaurant AI Assistant)</h1>
          <p className="muted-text">
            مدعوم بـ Google Gemini API عبر الخادم الخلفي فقط وبأدوات تحليل للقراءة
            فقط مستندة إلى بيانات المطعم الحقيقية.
          </p>
        </div>
        {status && (
          <div className="inline-actions">
            <span
              className={`priority-badge ${
                status.configured ? 'priority-normal' : 'priority-urgent'
              }`}
            >
              {status.configured
                ? `متصل (${status.model})`
                : 'GEMINI_API_KEY غير مضبوط'}
            </span>
            <span className="role-pill">
              المتبقي اليوم: {status.remainingToday} / {status.dailyLimit}
            </span>
          </div>
        )}
      </div>

      {status && !status.configured && (
        <div className="alert-error">
          خدمة Google Gemini غير مفعّلة حالياً لعدم ضبط مفتاح{' '}
          <code>GEMINI_API_KEY</code> في بيئة الخادم (<code>backend/.env</code>).
          تبقى جميع عمليات الطلبات والمخزون والحجوزات والفوترة تعمل بصورة طبيعية.
        </div>
      )}

      {error && <div className="alert-error">{error}</div>}

      <div className="ai-layout">
        <aside className="stack-md">
          <div className="card stack-sm">
            <div className="notif-card-head">
              <h2 style={{ margin: 0, fontSize: '1rem' }}>أسئلة مقترحة للمالك</h2>
            </div>
            <div className="ai-suggested-list">
              {(status?.suggestedQuestions ?? []).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className="ai-suggested-btn"
                  disabled={sending || !status?.configured}
                  onClick={() => void sendQuestion(q.questionAr)}
                >
                  <strong style={{ display: 'block', fontSize: '0.74rem', color: '#0f766e' }}>
                    {q.categoryAr}
                  </strong>
                  {q.questionAr}
                </button>
              ))}
            </div>
          </div>

          <div className="card stack-sm">
            <div className="notif-card-head">
              <h2 style={{ margin: 0, fontSize: '1rem' }}>سجل المحادثات</h2>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={startNewSession}
              >
                محادثة جديدة
              </button>
            </div>
            {loading ? (
              <p className="muted-text">جارٍ التحميل…</p>
            ) : !history || history.sessions.length === 0 ? (
              <p className="muted-text">لا توجد محادثات سابقة بعد.</p>
            ) : (
              <div className="ai-suggested-list">
                {history.sessions.map((s) => (
                  <button
                    key={s.sessionId}
                    type="button"
                    className={`ai-suggested-btn ${
                      activeSessionId === s.sessionId ? 'selected' : ''
                    }`}
                    onClick={() => void loadAll(s.sessionId)}
                  >
                    <div style={{ fontWeight: 600 }}>
                      {s.lastQuestionAr.slice(0, 65)}
                    </div>
                    <small className="muted-text">
                      {s.turnsCount} رسائل —{' '}
                      {formatDate(s.lastActivityAt)}
                    </small>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        <div className="card ai-chat-card">
          <div className="notif-card-head" style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '0.6rem' }}>
            <div>
              <strong>جلسة التحليل الذكي</strong>
              <p className="muted-text" style={{ margin: 0, fontSize: '0.8rem' }}>
                جميع الأرقام مسترجعة حصراً من خدمات التحليلات الخلفية (Read-Only).
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => void handleClearSession()}
              disabled={turns.length === 0}
            >
              مسح المحادثة
            </button>
          </div>

          <div className="ai-messages-scroll">
            {turns.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
                <h3>مرحباً بك في مساعد المطعم الذكي</h3>
                <p className="muted-text">
                  اختر أحد الأسئلة المقترحة من القائمة الجانبية أو اكتب سؤالك حول
                  المبيعات، المخزون، أداء القائمة، الحجوزات، الفواتير، أو التوقعات.
                </p>
              </div>
            ) : (
              turns.map((t) => (
                <div key={t.id} className="stack-sm">
                  <div className="ai-bubble ai-bubble-user">{t.questionAr}</div>
                  <div className="ai-bubble ai-bubble-assistant">
                    {t.succeeded ? (
                      <div>{t.answerAr}</div>
                    ) : (
                      <div className="alert-error">
                        تعذّرت الإجابة: {t.errorMessage ?? 'خطأ خارجي'}
                      </div>
                    )}
                    {t.toolsUsed.length > 0 && (
                      <div className="ai-tools-pills">
                        {t.toolsUsed.map((tool, idx) => (
                          <span key={`${t.id}-${idx}`} className="ai-tool-pill">
                            ✓ {TOOL_LABELS_AR[tool.toolName] ?? tool.toolName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {sending && (
              <div className="ai-bubble ai-bubble-assistant">
                جارٍ استرجاع البيانات الحقيقية وتحليلها عبر Gemini…
              </div>
            )}
          </div>

          <form
            className="ai-composer"
            onSubmit={(e) => {
              e.preventDefault()
              void sendQuestion(input)
            }}
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="اسأل عن مبيعات اليوم، الأصناف الأكثر ربحية، المواد المعرضة للنفاد، أو الفواتير غير المسددة…"
              maxLength={1200}
              disabled={sending}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void sendQuestion(input)
                }
              }}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={sending || input.trim().length < 2}
            >
              {sending ? 'جارٍ التحليل…' : 'إرسال'}
            </button>
          </form>
        </div>
      </div>
    </section>
  )
}
