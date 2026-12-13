import { useEffect, useState } from 'react'
import MenuAdminSubnav from '../../components/MenuAdminSubnav'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchMenuDashboardSummaryApi } from '../../services/menuService'
import type { MenuDashboardSummary } from '../../types/menu'

export default function MenuDashboardPage() {
  const [summary, setSummary] = useState<MenuDashboardSummary | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadSummary = async () => {
      try {
        const data = await fetchMenuDashboardSummaryApi()
        if (!cancelled) {
          setSummary(data)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل مؤشرات لوحة إدارة القائمة',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadSummary()
    return () => {
      cancelled = true
    }
  }, [refreshTick])

  return (
    <div className="workspace-container" dir="rtl">
      <MenuAdminSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>لوحة إدارة القائمة وهندسة الوصفات المعيارية (BOM)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              إدارة مركزية لفئات الطعام، الأصناف والأسعار، دليل المواد الأولية، وحساب التكلفة وهامش الربح الحتمي.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => {
              setIsLoading(true)
              setRefreshTick((t) => t + 1)
            }}
          >
            تحديث المؤشرات
          </button>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading && !summary ? (
          <p className="muted-text">جارٍ تحميل مؤشرات القائمة والوصفات…</p>
        ) : (
          summary && (
            <div className="kpi-grid">
              <div className="kpi-card">
                <span className="kpi-label">فئات القائمة</span>
                <span className="kpi-value">{summary.totalCategories}</span>
                <span className="kpi-sub">
                  نشط حالياً: {summary.activeCategories} فئة
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">إجمالي أصناف القائمة</span>
                <span className="kpi-value">{summary.totalMenuItems}</span>
                <span className="kpi-sub">
                  متاح: {summary.availableMenuItems} • مؤرشف/متوقف:{' '}
                  {summary.unavailableMenuItems}
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">تغطية الوصفات المعيارية (BOM)</span>
                <span className="kpi-value">{summary.itemsWithRecipes}</span>
                <span className="kpi-sub">
                  أصناف بلا وصفة بعد: {summary.itemsWithoutRecipes}
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">دليل المكونات الأولية</span>
                <span className="kpi-value">{summary.totalIngredients}</span>
                <span className="kpi-sub">
                  نشط: {summary.activeIngredients} • أصناف مميزة:{' '}
                  {summary.featuredMenuItems}
                </span>
              </div>
            </div>
          )
        )}
      </section>

      <section className="quick-nav-grid">
        <AppLink to="/menu/categories" className="quick-nav-card">
          <h3>إدارة فئات القائمة</h3>
          <p>
            إنشاء وتعديل وترتيب فئات الطعام وتفعيلها أو الحذف الآمن مع إعادة إسناد الأصناف.
          </p>
        </AppLink>

        <AppLink to="/menu/items" className="quick-nav-card">
          <h3>إدارة أصناف الطعام والصور</h3>
          <p>
            إضافة وتعديل الأصناف، الأسعار، أزمنة التحضير، الصور السحابية، والأرشفة الفورية.
          </p>
        </AppLink>

        <AppLink to="/menu/ingredients" className="quick-nav-card">
          <h3>دليل المواد الأولية والمكونات</h3>
          <p>
            تعريف المكونات، وحدات القياس، تكاليف الوحدة المعيارية، الموردين، ومسببات الحساسية.
          </p>
        </AppLink>

        <AppLink to="/menu" className="quick-nav-card">
          <h3>معاينة واجهة الزبائن الحية</h3>
          <p>
            التحقق من ظهور الفئات النشطة والأصناف المتاحة فقط دون كشف أي تكاليف أو وصفات سرية.
          </p>
        </AppLink>
      </section>
    </div>
  )
}
