import { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import { useDomainRealtime } from '../../hooks/useDomainRealtime'
import {
  refreshUnreadCount,
  setUnreadCount,
  useUnreadCount,
} from '../../hooks/useUnreadCount'
import { formatDateTime as fmtDateTime, formatNumber } from '../../utils/format'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { notificationsApi } from '../../services/phase8Service'
import type { UserRole } from '../../types/auth'
import {
  NOTIFICATION_CATEGORY_OPTIONS,
  type NotificationCategory,
  type NotificationItem,
  type NotificationPreferences,
  type NotificationPriority,
  type PaginatedNotifications,
} from '../../types/phase8'

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  return fmtDateTime(iso)
}

/** إزالة التكرار حسب المعرّف مع الحفاظ على الترتيب. */
function dedupeById(res: PaginatedNotifications): PaginatedNotifications {
  const seen = new Set<string>()
  const items = res.items.filter((i) => {
    if (seen.has(i.id)) return false
    seen.add(i.id)
    return true
  })
  return { ...res, items }
}

export default function NotificationsCenterPage() {
  const { user } = useAuth()
  const toast = useToast()
  const unreadCount = useUnreadCount(Boolean(user))
  const [markingId, setMarkingId] = useState<string | null>(null)
  const [markingAll, setMarkingAll] = useState(false)
  const [savingPrefs, setSavingPrefs] = useState(false)
  const isManager = user?.role === 'manager' || user?.role === 'owner'

  const [tab, setTab] = useState<'inbox' | 'preferences' | 'dispatch'>('inbox')
  const [statusFilter, setStatusFilter] = useState<'all' | 'unread' | 'read'>(
    'all',
  )
  const [typeFilter, setTypeFilter] = useState<NotificationCategory | ''>('')
  const [priorityFilter, setPriorityFilter] = useState<
    NotificationPriority | ''
  >('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [data, setData] = useState<PaginatedNotifications | null>(null)
  const [selected, setSelected] = useState<NotificationItem | null>(null)
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // نموذج الإرسال اليدوي للمدير/المالك
  const [dispatchRoles, setDispatchRoles] = useState<UserRole[]>([
    'receptionist',
    'kitchen_staff',
  ])
  const [dispatchType, setDispatchType] =
    useState<NotificationCategory>('system_alert')
  const [dispatchPriority, setDispatchPriority] =
    useState<NotificationPriority>('normal')
  const [dispatchTitle, setDispatchTitle] = useState('')
  const [dispatchMessage, setDispatchMessage] = useState('')
  const [dispatching, setDispatching] = useState(false)

  const [refreshTick, setRefreshTick] = useState(0)
  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const loadInbox = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await notificationsApi.list({
        status: statusFilter,
        type: typeFilter,
        priority: priorityFilter,
        search: search.trim() || undefined,
        page,
        pageSize: 15,
      })
      const clean = dedupeById(res)
      setData(clean)
      setUnreadCount(clean.unreadCount)
      setSelected((prev) => {
        if (!prev) return clean.items[0] ?? null
        return clean.items.find((i) => i.id === prev.id) ?? clean.items[0] ?? null
      })
      void refreshUnreadCount()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذّر تحميل مركز الإشعارات',
      )
    } finally {
      setLoading(false)
    }
  }, [statusFilter, typeFilter, priorityFilter, search, page])

  useEffect(() => {
    let cancelled = false
    void notificationsApi
      .list({
        status: statusFilter,
        type: typeFilter,
        priority: priorityFilter,
        search: search.trim() || undefined,
        page,
        pageSize: 15,
      })
      .then((res) => {
        if (cancelled) return
        const clean = dedupeById(res)
        setData(clean)
        setUnreadCount(clean.unreadCount)
        setError(null)
        setSelected((prev) => {
          if (!prev) return clean.items[0] ?? null
          return clean.items.find((i) => i.id === prev.id) ?? clean.items[0] ?? null
        })
        void refreshUnreadCount()
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل مركز الإشعارات',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [statusFilter, typeFilter, priorityFilter, search, page, refreshTick])

  useEffect(() => {
    if (tab !== 'preferences') return
    let cancelled = false
    void notificationsApi
      .getPreferences()
      .then((res) => {
        if (!cancelled) setPrefs(res)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل تفضيلات الإشعارات',
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [tab])

  const { connectionState } = useDomainRealtime({
    channelName: user ? `user-notifications:${user.id}` : 'noop',
    enabled: Boolean(user),
    onAuthoritativeRefresh: triggerRefresh,
    fallbackPollMs: 25_000,
  })

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.isRead || markingId) return
    setMarkingId(item.id)
    try {
      const updated = await notificationsApi.markAsRead(item.id)
      setSelected(updated)
      await loadInbox()
      await refreshUnreadCount()
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تمييز الإشعار كمقروء',
      )
    } finally {
      setMarkingId(null)
    }
  }

  const handleMarkAllRead = async () => {
    setMarkingAll(true)
    try {
      const res = await notificationsApi.markAllAsRead(
        typeFilter || undefined,
      )
      toast.success(`تم تمييز ${formatNumber(res.updatedCount)} إشعار كمقروء.`)
      await loadInbox()
      await refreshUnreadCount()
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تمييز جميع الإشعارات كمقروءة',
      )
    } finally {
      setMarkingAll(false)
    }
  }

  const handleSavePrefs = async () => {
    if (!prefs) return
    setSavingPrefs(true)
    try {
      const updated = await notificationsApi.updatePreferences({
        notificationsEnabled: prefs.notificationsEnabled,
        inAppEnabled: prefs.inAppEnabled,
        mutedTypes: prefs.mutedTypes,
        minPriority: prefs.minPriority,
      })
      setPrefs(updated)
      toast.success('تم حفظ تفضيلات الإشعارات بنجاح.')
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر حفظ تفضيلات الإشعارات',
      )
    } finally {
      setSavingPrefs(false)
    }
  }

  const toggleMutedType = (cat: NotificationCategory) => {
    if (!prefs) return
    const exists = prefs.mutedTypes.includes(cat)
    setPrefs({
      ...prefs,
      mutedTypes: exists
        ? prefs.mutedTypes.filter((c) => c !== cat)
        : [...prefs.mutedTypes, cat],
    })
  }

  const toggleDispatchRole = (role: UserRole) => {
    setDispatchRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    )
  }

  const handleManualDispatch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (dispatchRoles.length === 0) {
      toast.warning('يرجى اختيار دور واحد على الأقل لإرسال الإشعار.')
      return
    }
    setDispatching(true)
    try {
      const res = await notificationsApi.dispatchManual({
        roles: dispatchRoles,
        type: dispatchType,
        priority: dispatchPriority,
        titleAr: dispatchTitle.trim(),
        messageAr: dispatchMessage.trim(),
      })
      toast.success(
        `تم إرسال الإشعار بنجاح (المستهدفون: ${formatNumber(res.targetedUsersCount)} | المنشأ: ${formatNumber(res.createdCount)} | المكرر: ${formatNumber(res.deduplicatedCount)} | المكتوم: ${formatNumber(res.suppressedCount)}).`,
      )
      setDispatchTitle('')
      setDispatchMessage('')
      await loadInbox()
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'فشل إرسال الإشعار الإداري',
      )
    } finally {
      setDispatching(false)
    }
  }

  return (
    <section className="phase8-shell" dir="rtl">
      <div className="phase8-header">
        <div>
          <h1>مركز الإشعارات الذكي</h1>
          <p className="muted-text">
            إشعارات دائمة موثّقة في قاعدة البيانات مع تحديث لحظي فوري ومنع
            التكرار وتفضيلات مخصصة لكل مستخدم.
          </p>
        </div>
        <div className="inline-actions">
          <span className="role-pill pill-brand">
            غير مقروء: <span className="num">{formatNumber(unreadCount)}</span>
          </span>
          {(data?.urgentUnreadCount ?? 0) > 0 && (
            <span className="priority-badge priority-urgent">
              عاجل: <span className="num">{formatNumber(data?.urgentUnreadCount ?? 0)}</span>
            </span>
          )}
          <span className="role-pill">
            البث اللحظي:{' '}
            {connectionState === 'connected' ? 'متصل' : 'مزامنة دورية'}
          </span>
        </div>
      </div>

      <div className="phase8-tabs">
        <button
          type="button"
          className={`phase8-tab ${tab === 'inbox' ? 'active' : ''}`}
          onClick={() => setTab('inbox')}
        >
          صندوق الإشعارات (<span className="num">{formatNumber(data?.total ?? 0)}</span>)
        </button>
        <button
          type="button"
          className={`phase8-tab ${tab === 'preferences' ? 'active' : ''}`}
          onClick={() => setTab('preferences')}
        >
          تفضيلات وقنوات الإشعار
        </button>
        {isManager && (
          <button
            type="button"
            className={`phase8-tab ${tab === 'dispatch' ? 'active' : ''}`}
            onClick={() => setTab('dispatch')}
          >
            إرسال إشعار إداري
          </button>
        )}
      </div>

      {error && <div className="alert-error">{error}</div>}

      {tab === 'inbox' && (
        <>
          <div className="card">
            <div className="filters-row">
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | 'unread' | 'read')
                  setPage(1)
                }}
              >
                <option value="all">جميع الإشعارات</option>
                <option value="unread">غير المقروءة فقط</option>
                <option value="read">المقروءة فقط</option>
              </select>

              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as NotificationCategory | '')
                  setPage(1)
                }}
              >
                <option value="">جميع الأنواع</option>
                {NOTIFICATION_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.labelAr}
                  </option>
                ))}
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value as NotificationPriority | '')
                  setPage(1)
                }}
              >
                <option value="">جميع الأولويات</option>
                <option value="urgent">عاجلة</option>
                <option value="high">مرتفعة</option>
                <option value="normal">عادية</option>
                <option value="low">منخفضة</option>
              </select>

              <input
                type="search"
                placeholder="بحث في العنوان أو الرسالة…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />

              <button
                type="button"
                className={`btn btn-secondary${markingAll ? ' is-loading' : ''}`}
                onClick={() => void handleMarkAllRead()}
                disabled={unreadCount === 0 || markingAll}
              >
                تمييز الكل كمقروء
              </button>
            </div>
          </div>

          <div className="notif-layout">
            <div className="notif-list">
              {loading ? (
                <div className="card">
                  <p className="muted-text">جارٍ تحميل الإشعارات…</p>
                </div>
              ) : !data || data.items.length === 0 ? (
                <div className="card">
                  <p className="muted-text">
                    لا توجد إشعارات مطابقة لمعايير التصفية الحالية.
                  </p>
                </div>
              ) : (
                data.items.map((item) => (
                  <article
                    key={item.id}
                    className={`notif-card priority-${item.priority} ${
                      item.isRead ? '' : 'unread'
                    } ${selected?.id === item.id ? 'selected' : ''}`}
                    onClick={() => {
                      setSelected(item)
                      if (!item.isRead) void handleMarkRead(item)
                    }}
                  >
                    <div className="notif-card-head">
                      <h3 className="notif-card-title">{item.titleAr}</h3>
                      <span className={`priority-badge priority-${item.priority}`}>
                        {item.priorityLabelAr}
                      </span>
                    </div>
                    <p style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>
                      {item.messageAr}
                    </p>
                    <div className="notif-meta-row">
                      <span>{item.typeLabelAr}</span>
                      <span>•</span>
                      <span className="nowrap">{formatDateTime(item.createdAt)}</span>
                      <span>•</span>
                      <span>{item.isRead ? 'مقروء' : 'جديد'}</span>
                    </div>
                  </article>
                ))
              )}

              {data && data.totalPages > 1 && (
                <div className="pagination-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    السابق
                  </button>
                  <span className="muted-text">
                    صفحة <span className="num">{formatNumber(data.page)}</span> من <span className="num">{formatNumber(data.totalPages)}</span> (<span className="num">{formatNumber(data.total)}</span> إشعار)
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={page >= data.totalPages}
                    onClick={() =>
                      setPage((p) => Math.min(data.totalPages, p + 1))
                    }
                  >
                    التالي
                  </button>
                </div>
              )}
            </div>

            <aside className="card">
              <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>
                تفاصيل الإشعار
              </h2>
              {selected ? (
                <div className="stack-sm">
                  <div className="inline-actions">
                    <span
                      className={`priority-badge priority-${selected.priority}`}
                    >
                      الأولوية: {selected.priorityLabelAr}
                    </span>
                    <span className="role-pill">{selected.typeLabelAr}</span>
                  </div>
                  <h3 style={{ margin: '0.35rem 0' }}>{selected.titleAr}</h3>
                  <p style={{ lineHeight: 1.7 }}>{selected.messageAr}</p>
                  <dl className="meta-list">
                    <div>
                      <dt>حالة التوصيل</dt>
                      <dd>{selected.deliveryStatusLabelAr}</dd>
                    </div>
                    <div>
                      <dt>تاريخ الإنشاء</dt>
                      <dd>{formatDateTime(selected.createdAt)}</dd>
                    </div>
                    <div>
                      <dt>تاريخ القراءة</dt>
                      <dd>{formatDateTime(selected.readAt)}</dd>
                    </div>
                    {selected.domainEvent && (
                      <div>
                        <dt>حدث النطاق</dt>
                        <dd>{selected.domainEvent}</dd>
                      </div>
                    )}
                    {selected.relatedEntityType && (
                      <div>
                        <dt>الكيان المرتبط</dt>
                        <dd>{selected.relatedEntityType}</dd>
                      </div>
                    )}
                  </dl>
                  <div className="inline-actions">
                    {!selected.isRead && (
                      <button
                        type="button"
                        className={`btn btn-sm btn-primary${markingId === selected.id ? ' is-loading' : ''}`}
                        disabled={markingId !== null}
                        onClick={() => void handleMarkRead(selected)}
                      >
                        تمييز كمقروء
                      </button>
                    )}
                    {selected.actionUrl && (
                      <AppLink
                        to={selected.actionUrl}
                        className="btn btn-sm btn-secondary"
                      >
                        فتح الصفحة المرتبطة
                      </AppLink>
                    )}
                  </div>
                </div>
              ) : (
                <p className="muted-text">
                  اختر إشعاراً من القائمة لعرض تفاصيله الكاملة.
                </p>
              )}
            </aside>
          </div>
        </>
      )}

      {tab === 'preferences' && prefs && (
        <div className="card stack-md">
          <h2 style={{ marginTop: 0 }}>تفضيلات استلام الإشعارات</h2>
          <div className="form-grid">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={prefs.notificationsEnabled}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    notificationsEnabled: e.target.checked,
                  })
                }
              />
              <span>تفعيل الإشعارات لحسابي بشكل عام</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={prefs.inAppEnabled}
                onChange={(e) =>
                  setPrefs({ ...prefs, inAppEnabled: e.target.checked })
                }
              />
              <span>تفعيل الإشعارات داخل النظام (In-App)</span>
            </label>
            <label>
              الحد الأدنى للأولوية المستلمة
              <select
                value={prefs.minPriority}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    minPriority: e.target.value as NotificationPriority,
                  })
                }
              >
                <option value="low">الكل (منخفضة فأعلى)</option>
                <option value="normal">عادية فأعلى</option>
                <option value="high">مرتفعة وعاجلة فقط</option>
                <option value="urgent">العاجلة فقط</option>
              </select>
            </label>
          </div>

          <div>
            <h3>كتم أنواع محددة من الإشعارات</h3>
            <div className="inline-actions" style={{ flexWrap: 'wrap' }}>
              {NOTIFICATION_CATEGORY_OPTIONS.map((opt) => {
                const muted = prefs.mutedTypes.includes(opt.value)
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`phase8-tab ${muted ? 'active' : ''}`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    onClick={() => toggleMutedType(opt.value)}
                  >
                    {muted ? (
                      <BellOff size={14} strokeWidth={1.9} aria-hidden="true" />
                    ) : (
                      <Bell size={14} strokeWidth={1.9} aria-hidden="true" />
                    )}
                    {opt.labelAr}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <h3>حالة قنوات التوصيل</h3>
            <div className="workflow-card-grid">
              {prefs.channels.map((ch) => (
                <div key={ch.channel} className="card">
                  <div className="notif-card-head">
                    <strong>{ch.labelAr}</strong>
                    <span
                      className={`priority-badge ${
                        ch.status === 'active'
                          ? 'priority-normal'
                          : 'priority-low'
                      }`}
                    >
                      {ch.status === 'active' ? 'مفعّلة' : 'غير مفعّلة'}
                    </span>
                  </div>
                  <p className="muted-text" style={{ margin: 0 }}>
                    {ch.descriptionAr}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <button
              type="button"
              className={`btn btn-primary${savingPrefs ? ' is-loading' : ''}`}
              disabled={savingPrefs}
              onClick={() => void handleSavePrefs()}
            >
              حفظ التفضيلات
            </button>
          </div>
        </div>
      )}

      {tab === 'dispatch' && isManager && (
        <form className="card stack-md" onSubmit={(e) => void handleManualDispatch(e)}>
          <h2 style={{ marginTop: 0 }}>إرسال إشعار تشغيلي للموظفين</h2>
          <div>
            <label>الأدوار المستهدفة</label>
            <div className="inline-actions" style={{ marginTop: '0.4rem' }}>
              {(
                [
                  ['customer', 'الزبائن'],
                  ['receptionist', 'الاستقبال'],
                  ['kitchen_staff', 'المطبخ'],
                  ['inventory_officer', 'المخزون'],
                  ['manager', 'المديرون'],
                  ['owner', 'المالك'],
                ] as const
              ).map(([role, label]) => (
                <button
                  key={role}
                  type="button"
                  className={`phase8-tab ${
                    dispatchRoles.includes(role) ? 'active' : ''
                  }`}
                  onClick={() => toggleDispatchRole(role)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="form-grid">
            <label>
              نوع الإشعار
              <select
                value={dispatchType}
                onChange={(e) =>
                  setDispatchType(e.target.value as NotificationCategory)
                }
              >
                {NOTIFICATION_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.labelAr}
                  </option>
                ))}
              </select>
            </label>
            <label>
              الأولوية
              <select
                value={dispatchPriority}
                onChange={(e) =>
                  setDispatchPriority(e.target.value as NotificationPriority)
                }
              >
                <option value="low">منخفضة</option>
                <option value="normal">عادية</option>
                <option value="high">مرتفعة</option>
                <option value="urgent">عاجلة</option>
              </select>
            </label>
          </div>
          <label>
            عنوان الإشعار
            <input
              type="text"
              required
              minLength={3}
              maxLength={160}
              value={dispatchTitle}
              onChange={(e) => setDispatchTitle(e.target.value)}
              placeholder="مثال: اجتماع تشغيل مسائي قبل ذروة العشاء"
            />
          </label>
          <label>
            نص الإشعار
            <textarea
              required
              minLength={5}
              maxLength={1000}
              rows={3}
              value={dispatchMessage}
              onChange={(e) => setDispatchMessage(e.target.value)}
              placeholder="اكتب تفاصيل التنبيه بوضوح…"
            />
          </label>
          <div>
            <button
              type="submit"
              className={`btn btn-primary${dispatching ? ' is-loading' : ''}`}
              disabled={dispatching}
            >
              {dispatching ? 'جارٍ الإرسال…' : 'إرسال الإشعار الآن'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
