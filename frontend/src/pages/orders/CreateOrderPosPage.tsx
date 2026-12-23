import { type FormEvent, useEffect, useMemo, useState } from 'react'
import OrdersSubnav from '../../components/OrdersSubnav'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import { navigateTo } from '../../router/navigation'
import { ApiError } from '../../services/api'
import { fetchCustomersApi } from '../../services/authService'
import { fetchPublicMenuApi } from '../../services/menuService'
import {
  clearSharedCart,
  readSharedCart,
  writeSharedCart,
} from '../../services/cartStorage'
import {
  createOrderApi,
  fetchOrderTablesApi,
  generateOrderIdempotencyKey,
  validateCartApi,
} from '../../services/ordersService'
import { recommendationsApi } from '../../services/reviewsAndRecsService'
import type { UserDetail } from '../../types/auth'
import type { PublicMenuCategory, PublicMenuItem } from '../../types/menu'
import {
  type CartSubstituteSuggestion,
  type CartValidationResponse,
  type DiningTable,
  ORDER_TYPE_LABELS_AR,
  type OrderType,
} from '../../types/orders'
import { formatMoney } from '../../utils/format'

interface CartLine {
  menuItem: PublicMenuItem
  quantity: number
  specialInstructions: string
}

export default function CreateOrderPosPage() {
  const { user } = useAuth()
  const toast = useToast()
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [menuItems, setMenuItems] = useState<PublicMenuItem[]>([])
  const [categories, setCategories] = useState<PublicMenuCategory[]>([])
  const [tables, setTables] = useState<DiningTable[]>([])
  const [customers, setCustomers] = useState<UserDetail[]>([])

  const [selectedCategoryId, setSelectedCategoryId] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  // حالة سلة الطلب (تعديلها لا يخصم المخزون إطلاقاً)
  const [cartLines, setCartLines] = useState<CartLine[]>([])
  const [orderType, setOrderType] = useState<OrderType>('dine_in')
  const [selectedTableId, setSelectedTableId] = useState('')
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [discountAmount, setDiscountAmount] = useState('0')
  const [customerNotes, setCustomerNotes] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    generateOrderIdempotencyKey(),
  )

  const [validation, setValidation] = useState<CartValidationResponse | null>(
    null,
  )
  const [isValidating, setIsValidating] = useState(false)
  const [isLoadingMenu, setIsLoadingMenu] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadInitialData = async () => {
      setIsLoadingMenu(true)
      try {
        const [menuRes, tablesRes, custRes] = await Promise.all([
          fetchPublicMenuApi({ page: 1, pageSize: 100 }),
          fetchOrderTablesApi(),
          isStaff ? fetchCustomersApi().catch(() => []) : Promise.resolve([]),
        ])
        if (!cancelled) {
          setMenuItems(menuRes.items)
          setCategories(menuRes.categories)
          setTables(tablesRes)
          setCustomers(custRes)

          // استيراد الأصناف المضافة مسبقاً من قائمة الطعام أو التوصيات
          const shared = readSharedCart()
          if (shared.length > 0) {
            const hydrated: CartLine[] = []
            for (const entry of shared) {
              const found = menuRes.items.find((m) => m.id === entry.menuItemId)
              if (found) {
                hydrated.push({
                  menuItem: found,
                  quantity: entry.quantity,
                  specialInstructions: entry.specialInstructions ?? '',
                })
              }
            }
            if (hydrated.length > 0) {
              setCartLines(hydrated)
            }
          }

          if (tablesRes.length > 0) {
            setSelectedTableId(tablesRes[0].id)
          } else {
            setOrderType('takeaway')
          }
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل أصناف القائمة والطاولات المتاحة',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoadingMenu(false)
        }
      }
    }

    void loadInitialData()
    return () => {
      cancelled = true
    }
  }, [isStaff])

  // التحقق الخادمي الفوري من السلة والأسعار والتوفر دون أي خصم للمخزون
  useEffect(() => {
    if (cartLines.length === 0) {
      return
    }

    let cancelled = false
    const timer = setTimeout(() => {
      const runValidation = async () => {
        setIsValidating(true)
        try {
          const res = await validateCartApi({
            orderType,
            tableId: orderType === 'dine_in' ? selectedTableId || null : null,
            items: cartLines.map((line) => ({
              menuItemId: line.menuItem.id,
              quantity: line.quantity,
              specialInstructions: line.specialInstructions.trim() || null,
            })),
          })
          if (!cancelled) {
            setValidation(res)
          }
        } catch {
          if (!cancelled) {
            setValidation(null)
          }
        } finally {
          if (!cancelled) {
            setIsValidating(false)
          }
        }
      }
      void runValidation()
    }, 220)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [cartLines, orderType, selectedTableId])

  const filteredMenuItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return menuItems.filter((item) => {
      if (selectedCategoryId && item.categoryId !== selectedCategoryId) {
        return false
      }
      if (!q) return true
      return (
        item.nameAr.toLowerCase().includes(q) ||
        (item.nameEn ?? '').toLowerCase().includes(q) ||
        item.categoryNameAr.toLowerCase().includes(q)
      )
    })
  }, [menuItems, selectedCategoryId, searchQuery])

  const addToCart = (item: PublicMenuItem) => {
    setErrorMsg(null)
    setCartLines((prev) => {
      const existing = prev.find((l) => l.menuItem.id === item.id)
      if (existing) {
        return prev.map((l) =>
          l.menuItem.id === item.id
            ? { ...l, quantity: Math.min(100, l.quantity + 1) }
            : l,
        )
      }
      return [...prev, { menuItem: item, quantity: 1, specialInstructions: '' }]
    })
  }

  const updateLineQuantity = (menuItemId: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCartLines((prev) => prev.filter((l) => l.menuItem.id !== menuItemId))
      return
    }
    setCartLines((prev) =>
      prev.map((l) =>
        l.menuItem.id === menuItemId
          ? { ...l, quantity: Math.min(100, nextQty) }
          : l,
      ),
    )
  }

  const updateLineNotes = (menuItemId: string, notes: string) => {
    setCartLines((prev) =>
      prev.map((l) =>
        l.menuItem.id === menuItemId ? { ...l, specialInstructions: notes } : l,
      ),
    )
  }

  const clearCart = () => {
    setCartLines([])
    clearSharedCart()
    setValidation(null)
    setCustomerNotes('')
    setDiscountAmount('0')
    setIdempotencyKey(generateOrderIdempotencyKey())
    setErrorMsg(null)
  }

  const handleSubstituteItem = (
    unavailableId: string,
    sub: CartSubstituteSuggestion,
  ) => {
    const found = menuItems.find((m) => m.id === sub.menuItemId)
    const fallbackItem: PublicMenuItem = found ?? {
      id: sub.menuItemId,
      categoryId: '',
      categorySlug: '',
      categoryNameAr: sub.categoryNameAr,
      categoryNameEn: null,
      nameAr: sub.nameAr,
      nameEn: null,
      descriptionAr: null,
      price: sub.price,
      prepTimeMinutes: sub.prepTimeMinutes,
      calories: null,
      imageUrl: sub.imageUrl,
      tags: [],
      isFeatured: false,
      averageRating: sub.averageRating,
      ratingsCount: 0,
      allergens: [],
    }
    setCartLines((prev) => {
      const removed = prev.find((l) => l.menuItem.id === unavailableId)
      const withoutOld = prev.filter((l) => l.menuItem.id !== unavailableId)
      const existingSub = withoutOld.find((l) => l.menuItem.id === sub.menuItemId)
      const next = existingSub
        ? withoutOld.map((l) =>
            l.menuItem.id === sub.menuItemId
              ? { ...l, quantity: l.quantity + (removed?.quantity ?? 1) }
              : l,
          )
        : [
            ...withoutOld,
            {
              menuItem: fallbackItem,
              quantity: removed?.quantity ?? 1,
              specialInstructions: removed?.specialInstructions ?? '',
            },
          ]
      writeSharedCart(
        next.map((l) => ({
          menuItemId: l.menuItem.id,
          nameAr: l.menuItem.nameAr,
          unitPrice: l.menuItem.price,
          quantity: l.quantity,
          imageUrl: l.menuItem.imageUrl,
          prepTimeMinutes: l.menuItem.prepTimeMinutes,
          specialInstructions: l.specialInstructions,
        })),
      )
      return next
    })
    void recommendationsApi
      .recordEvent({
        menuItemId: sub.menuItemId,
        eventType: 'added_to_cart',
        strategy: 'out_of_stock_substitute',
        substitutedForItemId: unavailableId,
      })
      .catch(() => undefined)
  }

  const activeValidation = cartLines.length === 0 ? null : validation

  const clientSubtotal = cartLines.reduce(
    (sum, line) => sum + line.menuItem.price * line.quantity,
    0,
  )
  const displaySubtotal = activeValidation
    ? activeValidation.subtotal
    : clientSubtotal
  const parsedDiscount = isStaff ? Math.max(0, Number(discountAmount) || 0) : 0
  const displayTax = activeValidation ? activeValidation.estimatedTaxAmount : 0
  const displayGrandTotal = Math.max(
    0,
    displaySubtotal - parsedDiscount + displayTax,
  )

  const handleCreateOrder = async (e: FormEvent) => {
    e.preventDefault()
    if (cartLines.length === 0) {
      setErrorMsg('السلة فارغة؛ أضف صنفاً واحداً على الأقل قبل إرسال الطلب.')
      return
    }
    if (orderType === 'dine_in' && !selectedTableId) {
      setErrorMsg('يرجى اختيار طاولة صالة نشطة أو تحويل نوع الطلب إلى سفري.')
      return
    }

    setIsSubmitting(true)
    setErrorMsg(null)

    try {
      const created = await createOrderApi({
        orderType,
        tableId: orderType === 'dine_in' ? selectedTableId : null,
        customerId: isStaff && selectedCustomerId ? selectedCustomerId : null,
        discountAmount: isStaff && parsedDiscount > 0 ? parsedDiscount : undefined,
        customerNotes: customerNotes.trim() || null,
        idempotencyKey,
        items: cartLines.map((line) => ({
          menuItemId: line.menuItem.id,
          quantity: line.quantity,
          specialInstructions: line.specialInstructions.trim() || null,
        })),
      })
      clearSharedCart()
      setIdempotencyKey(generateOrderIdempotencyKey())
      toast.success('تم إرسال الطلب بنجاح')
      navigateTo(`/orders/${created.id}`)
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'تعذّر إرسال الطلب؛ يرجى مراجعة توفر الأصناف والمحاولة مجدداً'
      setErrorMsg(msg)
      toast.error(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <OrdersSubnav />

      <div className="pos-layout-grid">
        <section className="surface-card">
          <div className="surface-header">
            <div>
              <h1>{isStaff ? 'إنشاء طلب جديد — نقطة البيع' : 'سلة الطلب وإتمامه'}</h1>
              <p className="muted-text" style={{ marginBottom: 0 }}>
                {isStaff
                  ? 'اختر الأصناف وراجع توفرها قبل تأكيد الطلب وإرساله مباشرة إلى المطبخ.'
                  : 'اختر أطباقك المفضلة وحدد نوع الطلب لإرساله إلى المطبخ فوراً.'}
              </p>
            </div>
          </div>

          <div className="filter-toolbar">
            <input
              type="search"
              className="field-input"
              placeholder="بحث باسم الطبق أو الرمز (SKU)…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {categories.length > 0 && (
            <div className="category-tabs" role="tablist" aria-label="فئات الطعام">
              <button
                type="button"
                className={`category-tab ${selectedCategoryId === '' ? 'active' : ''}`}
                onClick={() => setSelectedCategoryId('')}
              >
                الكل ({menuItems.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`category-tab ${selectedCategoryId === cat.id ? 'active' : ''}`}
                  onClick={() => setSelectedCategoryId(cat.id)}
                >
                  {cat.nameAr} ({cat.availableItemsCount})
                </button>
              ))}
            </div>
          )}

          {isLoadingMenu ? (
            <p className="muted-text">جارٍ تحميل أصناف القائمة المتاحة…</p>
          ) : filteredMenuItems.length === 0 ? (
            <div className="empty-state-box">
              <h3>لا توجد أصناف متاحة مطابقة للبحث</h3>
              <p>تحقق من فلاتر البحث أو توفر الأصناف في إدارة القائمة.</p>
            </div>
          ) : (
            <div className="menu-cards-grid">
              {filteredMenuItems.map((item) => {
                const inCart = cartLines.find((l) => l.menuItem.id === item.id)
                return (
                  <article key={item.id} className="dish-card">
                    <div className="dish-body">
                      <div className="dish-title-row">
                        <div>
                          <h2 className="dish-title">{item.nameAr}</h2>
                          <div className="field-hint">
                            {item.categoryNameAr} • {item.prepTimeMinutes} دقيقة
                          </div>
                        </div>
                        <span className="dish-price">
                          {formatMoney(item.price)}
                        </span>
                      </div>

                      {item.descriptionAr && (
                        <p className="dish-desc">{item.descriptionAr}</p>
                      )}

                      {item.allergens.length > 0 && (
                        <div className="tag-list">
                          {item.allergens.map((alg) => (
                            <span key={alg} className="allergen-chip">
                              حساسية: {alg}
                            </span>
                          ))}
                        </div>
                      )}

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginTop: 'auto',
                          paddingTop: '0.5rem',
                        }}
                      >
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => addToCart(item)}
                        >
                          {inCart
                            ? `+ إضافة أخرى (في السلة: ${inCart.quantity})`
                            : '+ إضافة إلى السلة'}
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        <aside className="surface-card cart-sticky-panel">
          <div className="surface-header">
            <h2 style={{ margin: 0 }}>
              سلة الطلب ({cartLines.reduce((s, l) => s + l.quantity, 0)})
            </h2>
            {cartLines.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger-outline"
                onClick={clearCart}
                disabled={isSubmitting}
              >
                تفريغ السلة
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="alert-banner alert-error" role="alert">
              {errorMsg}
            </div>
          )}

          {activeValidation?.kitchenLoad?.isOverloaded && (
            <div className="alert-banner alert-warning" role="status">
              <strong>تنبيه ضغط المطبخ الحالي:</strong>{' '}
              {activeValidation.kitchenLoad.warningMessageAr ??
                `يوجد حالياً ${activeValidation.kitchenLoad.activeOrdersCount} طلب نشط في المطبخ — قد يتطلب التحضير وقتاً إضافياً (+${activeValidation.kitchenLoad.extraPrepMinutes} دقيقة).`}
            </div>
          )}

          {activeValidation && activeValidation.blockingIssues.length > 0 && (
            <div className="alert-banner alert-error" role="alert">
              <strong>
                {isStaff
                  ? 'عوائق تحقق فوري من المخزون أو التوفر:'
                  : 'تنبيهات توفر الأصناف المختارة:'}
              </strong>
              <ul style={{ margin: '0.35rem 0 0', paddingInlineStart: '1.2rem' }}>
                {activeValidation.blockingIssues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          {isStaff && activeValidation && activeValidation.recipeWarnings.length > 0 && (
            <div className="alert-banner alert-warning">
              {activeValidation.recipeWarnings.join(' — ')}
            </div>
          )}

          <form
            className="form-stack"
            onSubmit={(e) => void handleCreateOrder(e)}
          >
            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="pos-order-type">نوع الطلب *</label>
                <select
                  id="pos-order-type"
                  className="field-select"
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as OrderType)}
                >
                  <option value="dine_in">{ORDER_TYPE_LABELS_AR.dine_in}</option>
                  <option value="takeaway">
                    {ORDER_TYPE_LABELS_AR.takeaway}
                  </option>
                </select>
              </div>

              {orderType === 'dine_in' && (
                <div className="field-group">
                  <label htmlFor="pos-table">الطاولة *</label>
                  <select
                    id="pos-table"
                    className="field-select"
                    value={selectedTableId}
                    onChange={(e) => setSelectedTableId(e.target.value)}
                    required
                  >
                    <option value="">— اختر طاولة —</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} (سعة {t.capacity} —{' '}
                        {t.zone === 'outdoor' ? 'خارجي' : 'داخلي'})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {isStaff && (
              <div className="form-grid-2">
                <div className="field-group">
                  <label htmlFor="pos-customer">ربط بزبون (اختياري)</label>
                  <select
                    id="pos-customer"
                    className="field-select"
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                  >
                    <option value="">زبون مباشر / بدون حساب</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="pos-discount">خصم مالي (ل.س)</label>
                  <input
                    id="pos-discount"
                    type="number"
                    min="0"
                    step="0.5"
                    className="field-input ltr-input"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                  />
                </div>
              </div>
            )}

            {cartLines.length === 0 ? (
              <div className="empty-state-box" style={{ padding: '1.5rem 1rem' }}>
                <h3>السلة فارغة حالياً</h3>
                <p style={{ marginBottom: 0 }}>
                  اختر الأصناف من القائمة المجاورة لإضافتها إلى الطلب.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {cartLines.map((line) => {
                  const validatedLine = activeValidation?.items.find(
                    (i) => i.menuItemId === line.menuItem.id,
                  )
                  const hasIssue =
                    validatedLine !== undefined && !validatedLine.canFulfillStock
                  return (
                    <div
                      key={line.menuItem.id}
                      className={`cart-line-card ${hasIssue ? 'has-shortage' : ''}`}
                    >
                      <div className="cart-line-header">
                        <div>
                          <strong>{line.menuItem.nameAr}</strong>
                          <div className="field-hint">
                            {formatMoney(
                              validatedLine?.unitPrice ?? line.menuItem.price,
                            )}
                            {isStaff && validatedLine
                              ? ` • ${validatedLine.stationLabelAr}`
                              : ''}
                          </div>
                        </div>
                        <div className="qty-stepper">
                          <button
                            type="button"
                            aria-label="إنقاص الكمية"
                            onClick={() =>
                              updateLineQuantity(
                                line.menuItem.id,
                                line.quantity - 1,
                              )
                            }
                          >
                            −
                          </button>
                          <strong>{line.quantity}</strong>
                          <button
                            type="button"
                            aria-label="زيادة الكمية"
                            onClick={() =>
                              updateLineQuantity(
                                line.menuItem.id,
                                line.quantity + 1,
                              )
                            }
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        className="field-input"
                        placeholder="ملاحظة خاصة للصنف (مثل: بدون بصل / قليل الملح)…"
                        value={line.specialInstructions}
                        onChange={(e) =>
                          updateLineNotes(line.menuItem.id, e.target.value)
                        }
                      />

                      {validatedLine?.shortageReason && (
                        <div className="stack-sm" style={{ gap: '0.4rem' }}>
                          <div
                            className="field-hint"
                            style={{ color: 'var(--danger)', fontWeight: 700 }}
                          >
                            {validatedLine.shortageReason}
                          </div>
                          {validatedLine.suggestedSubstitutes &&
                            validatedLine.suggestedSubstitutes.length > 0 && (
                              <div className="inline-actions">
                                <span
                                  className="field-hint"
                                  style={{ fontWeight: 700 }}
                                >
                                  بدائل متاحة فوراً:
                                </span>
                                {validatedLine.suggestedSubstitutes.map((sub) => (
                                  <button
                                    key={sub.menuItemId}
                                    type="button"
                                    className="btn btn-sm btn-gold"
                                    onClick={() =>
                                      handleSubstituteItem(line.menuItem.id, sub)
                                    }
                                  >
                                    استبدال بـ {sub.nameAr} ({formatMoney(sub.price)})
                                  </button>
                                ))}
                              </div>
                            )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            <div className="field-group">
              <label htmlFor="pos-notes">ملاحظات عامة للطلب</label>
              <textarea
                id="pos-notes"
                rows={2}
                className="field-textarea"
                placeholder="مثال: تقديم الأطباق معاً أو تعليمات تغليف…"
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
              />
            </div>

            {cartLines.length > 0 && (
              <div className="order-totals-box">
                <div className="order-totals-row">
                  <span>{isStaff ? 'المجموع الفرعي (سعر الخادم)' : 'المجموع الفرعي'}</span>
                  <strong>{formatMoney(displaySubtotal)}</strong>
                </div>
                {parsedDiscount > 0 && (
                  <div className="order-totals-row">
                    <span>الخصم</span>
                    <span>− {formatMoney(parsedDiscount)}</span>
                  </div>
                )}
                {displayTax > 0 && (
                  <div className="order-totals-row">
                    <span>الضريبة ({activeValidation?.taxRatePct ?? 0}%)</span>
                    <span>{formatMoney(displayTax)}</span>
                  </div>
                )}
                <div className="order-totals-row grand-total">
                  <span>الإجمالي التقديري</span>
                  <span>{formatMoney(displayGrandTotal)}</span>
                </div>
                {activeValidation && (
                  <div className="field-hint">
                    زمن التحضير المتوقع:{' '}
                    <strong>{activeValidation.estimatedPrepMinutes} دقيقة</strong>
                    {isValidating ? ' (جارٍ إعادة الفحص…)' : ''}
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              className={`btn btn-primary ${isSubmitting ? 'is-loading' : ''}`}
              disabled={
                isSubmitting ||
                cartLines.length === 0 ||
                (activeValidation !== null && !activeValidation.valid)
              }
            >
              {isSubmitting
                ? isStaff
                  ? 'جارٍ إرسال الطلب وحجز المكونات…'
                  : 'جارٍ إرسال طلبك…'
                : isStaff
                  ? 'تأكيد وإرسال الطلب إلى النظام'
                  : 'تأكيد وإرسال الطلب'}
            </button>
          </form>
        </aside>
      </div>
    </div>
  )
}
