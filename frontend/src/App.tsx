import { lazy, Suspense, useEffect } from 'react'
import AppNavbar from './components/AppNavbar'
import ProtectedRoute from './components/ProtectedRoute'
import AuthProvider from './context/AuthProvider'
import { useAuth } from './context/useAuth'
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage'
import LoginPage from './pages/auth/LoginPage'
import ProfilePage from './pages/auth/ProfilePage'
import RegisterPage from './pages/auth/RegisterPage'
import ResetPasswordPage from './pages/auth/ResetPasswordPage'
import HealthPage from './pages/HealthPage'
import RoleWorkspacePage from './pages/workspaces/RoleWorkspacePage'
import AppLink from './router/AppLink'
import { navigateTo, useLocationPath } from './router/navigation'
import './styles/auth.css'
import './styles/menu.css'
import './styles/inventory.css'
import './styles/orders.css'
import './styles/phase7.css'
import './styles/phase8.css'
import { ROLE_HOME_PATH } from './types/auth'

const PublicMenuPage = lazy(() => import('./pages/menu/PublicMenuPage'))
const MenuDashboardPage = lazy(() => import('./pages/menu/MenuDashboardPage'))
const CategoriesManagementPage = lazy(
  () => import('./pages/menu/CategoriesManagementPage'),
)
const MenuItemsPage = lazy(() => import('./pages/menu/MenuItemsPage'))
const IngredientsCatalogPage = lazy(
  () => import('./pages/menu/IngredientsCatalogPage'),
)
const RecipeBomPage = lazy(() => import('./pages/menu/RecipeBomPage'))
const InventoryDashboardPage = lazy(
  () => import('./pages/inventory/InventoryDashboardPage'),
)
const InventoryStockListPage = lazy(
  () => import('./pages/inventory/InventoryStockListPage'),
)
const IngredientDetailPage = lazy(
  () => import('./pages/inventory/IngredientDetailPage'),
)
const StockOperationsPage = lazy(
  () => import('./pages/inventory/StockOperationsPage'),
)
const StockAdjustmentsAndCountPage = lazy(
  () => import('./pages/inventory/StockAdjustmentsAndCountPage'),
)
const InventoryMovementsPage = lazy(
  () => import('./pages/inventory/InventoryMovementsPage'),
)
const InventoryAlertsPage = lazy(
  () => import('./pages/inventory/InventoryAlertsPage'),
)
const SuppliersProcurementPage = lazy(
  () => import('./pages/inventory/SuppliersProcurementPage'),
)
const SupplierDetailPage = lazy(
  () => import('./pages/inventory/SupplierDetailPage'),
)
const InventoryReportsPage = lazy(
  () => import('./pages/inventory/InventoryReportsPage'),
)
const UsersManagementPage = lazy(
  () => import('./pages/workspaces/UsersManagementPage'),
)
const CreateOrderPosPage = lazy(
  () => import('./pages/orders/CreateOrderPosPage'),
)
const OrdersListPage = lazy(() => import('./pages/orders/OrdersListPage'))
const OrderDetailPage = lazy(() => import('./pages/orders/OrderDetailPage'))
const OrderHistoryPage = lazy(() => import('./pages/orders/OrderHistoryPage'))
const KitchenDisplayPage = lazy(
  () => import('./pages/orders/KitchenDisplayPage'),
)
const TablesFloorPlanPage = lazy(
  () => import('./pages/tables/TablesFloorPlanPage'),
)
const ReservationsDashboardPage = lazy(
  () => import('./pages/reservations/ReservationsDashboardPage'),
)
const ReservationsCalendarPage = lazy(
  () => import('./pages/reservations/ReservationsCalendarPage'),
)
const ReservationFormPage = lazy(
  () => import('./pages/reservations/ReservationFormPage'),
)
const ReservationDetailPage = lazy(
  () => import('./pages/reservations/ReservationDetailPage'),
)
const WaitlistDashboardPage = lazy(
  () => import('./pages/waitlist/WaitlistDashboardPage'),
)
const InvoicesListPage = lazy(
  () => import('./pages/billing/InvoicesListPage'),
)
const CreateInvoicePage = lazy(
  () => import('./pages/billing/CreateInvoicePage'),
)
const InvoiceDetailPage = lazy(
  () => import('./pages/billing/InvoiceDetailPage'),
)
const PaymentsHistoryPage = lazy(
  () => import('./pages/billing/PaymentsHistoryPage'),
)
const OperationsFinancialReportsPage = lazy(
  () => import('./pages/billing/OperationsFinancialReportsPage'),
)
const NotificationsCenterPage = lazy(
  () => import('./pages/notifications/NotificationsCenterPage'),
)
const AiAssistantPage = lazy(() => import('./pages/ai/AiAssistantPage'))
const AutomationCenterPage = lazy(
  () => import('./pages/automation/AutomationCenterPage'),
)
const AnalyticsForecastingPage = lazy(
  () => import('./pages/analytics/AnalyticsForecastingPage'),
)
const StaffSchedulingPage = lazy(
  () => import('./pages/staff/StaffSchedulingPage'),
)
const MySchedulePage = lazy(() => import('./pages/staff/MySchedulePage'))
const AdvancedReportsPage = lazy(
  () => import('./pages/reports/AdvancedReportsPage'),
)

function HomeRedirect() {
  const { user, isInitializing } = useAuth()

  useEffect(() => {
    if (isInitializing) return
    if (user && user.accountStatus === 'active') {
      navigateTo(ROLE_HOME_PATH[user.role], { replace: true })
    } else {
      navigateTo('/login', { replace: true })
    }
  }, [user, isInitializing])

  return null
}

function AppRoutes() {
  const { pathname } = useLocationPath()

  const recipeRouteMatch = /^\/menu\/items\/([0-9a-fA-F-]{36})\/recipe$/.exec(
    pathname,
  )
  if (recipeRouteMatch) {
    const targetItemId = recipeRouteMatch[1]
    return (
      <ProtectedRoute allowedRoles={['kitchen_staff', 'manager', 'owner']}>
        <RecipeBomPage key={targetItemId} menuItemId={targetItemId} />
      </ProtectedRoute>
    )
  }

  const ingredientDetailMatch =
    /^\/inventory\/stock\/([0-9a-fA-F-]{36})$/.exec(pathname)
  if (ingredientDetailMatch) {
    const targetIngredientId = ingredientDetailMatch[1]
    return (
      <ProtectedRoute
        allowedRoles={[
          'kitchen_staff',
          'inventory_officer',
          'manager',
          'owner',
        ]}
      >
        <IngredientDetailPage
          key={targetIngredientId}
          ingredientId={targetIngredientId}
        />
      </ProtectedRoute>
    )
  }

  const supplierDetailMatch = /^\/inventory\/suppliers\/(.+)$/.exec(pathname)
  if (supplierDetailMatch) {
    let decodedSupplier = supplierDetailMatch[1]
    try {
      decodedSupplier = decodeURIComponent(supplierDetailMatch[1])
    } catch {
      // keep raw segment if malformed percent encoding
    }
    return (
      <ProtectedRoute
        allowedRoles={['inventory_officer', 'manager', 'owner']}
      >
        <SupplierDetailPage
          key={decodedSupplier}
          supplierName={decodedSupplier}
        />
      </ProtectedRoute>
    )
  }

  const orderDetailMatch = /^\/orders\/([0-9a-fA-F-]{36})$/.exec(pathname)
  if (orderDetailMatch) {
    const targetOrderId = orderDetailMatch[1]
    return (
      <ProtectedRoute
        allowedRoles={[
          'customer',
          'receptionist',
          'kitchen_staff',
          'manager',
          'owner',
        ]}
      >
        <OrderDetailPage key={targetOrderId} orderId={targetOrderId} />
      </ProtectedRoute>
    )
  }

  const reservationEditMatch =
    /^\/reservations\/([0-9a-fA-F-]{36})\/edit$/.exec(pathname)
  if (reservationEditMatch) {
    const targetReservationId = reservationEditMatch[1]
    return (
      <ProtectedRoute
        allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
      >
        <ReservationFormPage
          key={targetReservationId}
          reservationId={targetReservationId}
        />
      </ProtectedRoute>
    )
  }

  const reservationDetailMatch = /^\/reservations\/([0-9a-fA-F-]{36})$/.exec(
    pathname,
  )
  if (reservationDetailMatch) {
    const targetReservationId = reservationDetailMatch[1]
    return (
      <ProtectedRoute
        allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
      >
        <ReservationDetailPage
          key={targetReservationId}
          reservationId={targetReservationId}
        />
      </ProtectedRoute>
    )
  }

  const invoiceDetailMatch = /^\/billing\/([0-9a-fA-F-]{36})$/.exec(pathname)
  if (invoiceDetailMatch) {
    const targetInvoiceId = invoiceDetailMatch[1]
    return (
      <ProtectedRoute
        allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
      >
        <InvoiceDetailPage key={targetInvoiceId} invoiceId={targetInvoiceId} />
      </ProtectedRoute>
    )
  }

  switch (pathname) {
    case '/':
      return <HomeRedirect />
    case '/menu':
      return <PublicMenuPage />
    case '/menu/manage':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <MenuDashboardPage />
        </ProtectedRoute>
      )
    case '/menu/categories':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <CategoriesManagementPage />
        </ProtectedRoute>
      )
    case '/menu/items':
      return (
        <ProtectedRoute
          allowedRoles={['receptionist', 'kitchen_staff', 'manager', 'owner']}
        >
          <MenuItemsPage />
        </ProtectedRoute>
      )
    case '/menu/ingredients':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <IngredientsCatalogPage />
        </ProtectedRoute>
      )
    case '/inventory':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <InventoryDashboardPage />
        </ProtectedRoute>
      )
    case '/inventory/stock':
      return (
        <ProtectedRoute
          allowedRoles={[
            'kitchen_staff',
            'inventory_officer',
            'manager',
            'owner',
          ]}
        >
          <InventoryStockListPage />
        </ProtectedRoute>
      )
    case '/inventory/operations':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <StockOperationsPage />
        </ProtectedRoute>
      )
    case '/inventory/adjustments':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <StockAdjustmentsAndCountPage />
        </ProtectedRoute>
      )
    case '/inventory/movements':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <InventoryMovementsPage />
        </ProtectedRoute>
      )
    case '/inventory/alerts':
      return (
        <ProtectedRoute
          allowedRoles={[
            'kitchen_staff',
            'inventory_officer',
            'manager',
            'owner',
          ]}
        >
          <InventoryAlertsPage />
        </ProtectedRoute>
      )
    case '/inventory/suppliers':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <SuppliersProcurementPage />
        </ProtectedRoute>
      )
    case '/inventory/reports':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <InventoryReportsPage />
        </ProtectedRoute>
      )
    case '/orders':
      return (
        <ProtectedRoute
          allowedRoles={[
            'customer',
            'receptionist',
            'kitchen_staff',
            'manager',
            'owner',
          ]}
        >
          <OrdersListPage />
        </ProtectedRoute>
      )
    case '/orders/new':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <CreateOrderPosPage />
        </ProtectedRoute>
      )
    case '/orders/history':
      return (
        <ProtectedRoute
          allowedRoles={[
            'customer',
            'receptionist',
            'kitchen_staff',
            'manager',
            'owner',
          ]}
        >
          <OrderHistoryPage />
        </ProtectedRoute>
      )
    case '/kds':
      return (
        <ProtectedRoute allowedRoles={['kitchen_staff', 'manager', 'owner']}>
          <KitchenDisplayPage />
        </ProtectedRoute>
      )
    case '/tables':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <TablesFloorPlanPage />
        </ProtectedRoute>
      )
    case '/reservations':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <ReservationsDashboardPage />
        </ProtectedRoute>
      )
    case '/reservations/calendar':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <ReservationsCalendarPage />
        </ProtectedRoute>
      )
    case '/reservations/new':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <ReservationFormPage />
        </ProtectedRoute>
      )
    case '/waitlist':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <WaitlistDashboardPage />
        </ProtectedRoute>
      )
    case '/billing':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <InvoicesListPage />
        </ProtectedRoute>
      )
    case '/billing/new':
      return (
        <ProtectedRoute allowedRoles={['receptionist', 'manager', 'owner']}>
          <CreateInvoicePage />
        </ProtectedRoute>
      )
    case '/billing/payments':
      return (
        <ProtectedRoute
          allowedRoles={['customer', 'receptionist', 'manager', 'owner']}
        >
          <PaymentsHistoryPage />
        </ProtectedRoute>
      )
    case '/billing/reports':
      return (
        <ProtectedRoute allowedRoles={['receptionist', 'manager', 'owner']}>
          <OperationsFinancialReportsPage />
        </ProtectedRoute>
      )
    case '/notifications':
      return (
        <ProtectedRoute>
          <NotificationsCenterPage />
        </ProtectedRoute>
      )
    case '/ai-assistant':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <AiAssistantPage />
        </ProtectedRoute>
      )
    case '/automation':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <AutomationCenterPage />
        </ProtectedRoute>
      )
    case '/analytics':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <AnalyticsForecastingPage />
        </ProtectedRoute>
      )
    case '/staff':
    case '/staff/swaps':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <StaffSchedulingPage />
        </ProtectedRoute>
      )
    case '/staff/my-schedule':
      return (
        <ProtectedRoute
          allowedRoles={[
            'receptionist',
            'kitchen_staff',
            'inventory_officer',
            'manager',
            'owner',
          ]}
        >
          <MySchedulePage />
        </ProtectedRoute>
      )
    case '/reports':
      return (
        <ProtectedRoute
          allowedRoles={['inventory_officer', 'manager', 'owner']}
        >
          <AdvancedReportsPage />
        </ProtectedRoute>
      )
    case '/login':
      return <LoginPage />
    case '/register':
      return <RegisterPage />
    case '/forgot-password':
      return <ForgotPasswordPage />
    case '/reset-password':
      return <ResetPasswordPage />
    case '/health':
      return <HealthPage />
    case '/profile':
      return (
        <ProtectedRoute>
          <ProfilePage />
        </ProtectedRoute>
      )
    case '/workspace/customer':
      return (
        <ProtectedRoute allowedRoles={['customer']}>
          <RoleWorkspacePage
            key={pathname}
            endpoint="customer"
            headingAr="بوابة الزبون الذكية"
            descriptionAr="مرحباً بك في مساحتك الشخصية المعتمدة لدور الزبون؛ جميع بياناتك وتفضيلاتك معزولة ومحمية بسياسات RLS."
          />
        </ProtectedRoute>
      )
    case '/workspace/reception':
      return (
        <ProtectedRoute allowedRoles={['receptionist', 'manager', 'owner']}>
          <RoleWorkspacePage
            key={pathname}
            endpoint="front-desk"
            headingAr="لوحة الاستقبال وخدمة الصالة"
            descriptionAr="مساحة عمل موظفي الاستقبال والإدارة لمتابعة الزبائن وخدمة الصالة."
            showCustomerDirectory
          />
        </ProtectedRoute>
      )
    case '/workspace/kitchen':
      return (
        <ProtectedRoute allowedRoles={['kitchen_staff', 'manager', 'owner']}>
          <RoleWorkspacePage
            key={pathname}
            endpoint="kitchen"
            headingAr="مساحة عمليات طاقم المطبخ"
            descriptionAr="مساحة محمية لطاقم المطبخ والإدارة التشغيلية."
          />
        </ProtectedRoute>
      )
    case '/workspace/inventory':
      return (
        <ProtectedRoute allowedRoles={['inventory_officer', 'manager', 'owner']}>
          <RoleWorkspacePage
            key={pathname}
            endpoint="inventory"
            headingAr="مساحة مسؤول المخزون والمستودع"
            descriptionAr="مساحة محمية لمسؤول المخزون والإدارة لمتابعة المستودع وسلامة المواد."
          />
        </ProtectedRoute>
      )
    case '/workspace/management':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <RoleWorkspacePage
            key={pathname}
            endpoint="management"
            headingAr="لوحة مدير المطعم"
            descriptionAr="مساحة الإدارة التشغيلية للإشراف على الكوادر والأقسام."
          />
        </ProtectedRoute>
      )
    case '/workspace/owner':
      return (
        <ProtectedRoute allowedRoles={['owner']}>
          <RoleWorkspacePage
            key={pathname}
            endpoint="executive"
            headingAr="لوحة مالك المطعم والحوكمة العليا"
            descriptionAr="أعلى مستوى صلاحيات في المنظومة — تعيين الأدوار الستة وإدارة المديرين والحوكمة الكاملة."
          />
        </ProtectedRoute>
      )
    case '/admin/users':
      return (
        <ProtectedRoute allowedRoles={['manager', 'owner']}>
          <UsersManagementPage />
        </ProtectedRoute>
      )
    default:
      return (
        <section className="auth-shell" dir="rtl">
          <div className="auth-card">
            <h2>الصفحة غير موجودة — 404</h2>
            <p className="muted-text">المسار المطلوب غير متوفر في التطبيق.</p>
            <AppLink to="/" className="btn btn-primary">
              العودة إلى الصفحة الرئيسية
            </AppLink>
          </div>
        </section>
      )
  }
}

export default function App() {
  return (
    <AuthProvider>
      <div className="app-layout" dir="rtl">
        <AppNavbar />
        <main className="app-main">
          <Suspense
            fallback={
              <p className="muted-text" style={{ padding: '1rem 0' }}>
                جارٍ تحميل الواجهة…
              </p>
            }
          >
            <AppRoutes />
          </Suspense>
        </main>
      </div>
    </AuthProvider>
  )
}
