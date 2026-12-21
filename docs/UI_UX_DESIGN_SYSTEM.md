# نظام التصميم وتجربة المستخدم — Smart Restaurant AI
## UI/UX Design System & Commercial Redesign Reference

تُوثّق هذه الوثيقة نظام التصميم الموحّد المعتمد في إعادة التصميم الشاملة لواجهات نظام إدارة المطاعم الذكي (**Smart Restaurant AI**) بعد المرحلة الثامنة، بما يضمن هوية بصرية تجارية راقية، اتساقاً كاملاً في الاتجاه من اليمين إلى اليسار (**RTL**)، وإبرازاً واضحاً للإجراءات الأساسية لكل دور من الأدوار الستة.

---

## 1. الهوية البصرية ولوحة الألوان (Color Palette & Tokens)

المصدر الوحيد للحقيقة لجميع متغيرات الألوان والخطوط والتباعد والظلال هو ملف [tokens.css](file:///d:/Smart_Restaurant_AI/frontend/src/styles/tokens.css)، وقد تم توحيد جميع ملفات الأنماط الفرعية (`auth.css`, `menu.css`, `inventory.css`, `orders.css`, `phase7.css`, `phase8.css`, `HealthPage.css`) لتستمد منه مباشرةً دون أي تسرب عالمي (مثل إزالة قاعدة `button` العامة السابقة من `HealthPage.css`).

| الرمز (Token) | القيمة (Hex) | الدور البصري والاستخدام |
|---|---|---|
| `--forest-950` / `--forest-900` | `#0c2119` / `#16382c` | **Deep Forest Green** — اللون الأساسي للعلامة، الشريط الجانبي، العناوين، والأزرار الأساسية (`Primary`). |
| `--cream-100` / `--cream-50` | `#f8f5ee` / `#fcfaf6` | **Warm Cream / Off-white** — خلفية الصفحات الهادئة والأسطح الثانوية الدافئة. |
| `--sage-500` / `--sage-200` | `#6e8b74` / `#d5e0d7` | **Muted Sage** — عناصر مساعدة، حدود الحالات الهادئة، وتفاصيل الشريط الجانبي. |
| `--gold-500` / `--gold-100` | `#c69c4b` / `#fdf6e7` | **Soft Gold Accent** — إبراز الإجراءات المميزة (`btn-gold`)، التوصيات الذكية، التقييمات بالنجوم، والشارات النشطة. |
| `--charcoal-900` / `--charcoal-500` | `#1e2421` / `#5a6761` | **Dark Charcoal** — النصوص الرئيسية والثانوية بتباين عالٍ ومريح للقراءة. |
| `--bg-surface` | `#ffffff` | **White Surfaces** — البطاقات، الجداول، النوافذ المنبثقة، والشريط العلوي. |

### ألوان الحالات الدلالية (Semantic Status Colors)
- **النجاح (`--success`)**: `#1f6f4a` مع خلفية `#e8f5ee` (طلب جاهز، دفعة ناجحة، مخزون طبيعي، SLA سليم).
- **التحذير (`--warning`)**: `#a86411` مع خلفية `#fef5e7` (اقتراب تأخير SLA، مخزون منخفض، حجز معلق).
- **الخطر / التأخير (`--danger`)**: `#b92b2b` مع خلفية `#fdecec` (تجاوز SLA، نفاد مخزون، تقييم سلبي، فشل دفع).
- **المعلومات (`--info`)**: `#1d5b79` مع خلفية `#eaf3f8` (تأكيد للمطبخ، إشعار تشغيلي، توضيح بوابة الدفع).

---

## 2. الطباعة ودعم RTL الكامل (Typography & RTL)

- **الخطوط العربية المعتمدة**: `Cairo` كخط أساسي مع `IBM Plex Sans Arabic` كبديل عالي الوضوح، محمّلة من Google Fonts في [index.html](file:///d:/Smart_Restaurant_AI/frontend/index.html).
- **مقياس الأحجام**:
  - `--text-xs`: `0.75rem` | `--text-sm`: `0.85rem` | `--text-base`: `0.95rem`
  - `--text-lg`: `1.125rem` | `--text-xl`: `1.35rem` | `--text-2xl`: `1.65rem` | `--text-3xl`: `2rem`
- **الاتجاه والتنسيق الرقمي**:
  - `dir="rtl"` و `lang="ar"` على جذر المستند، مع `font-variant-numeric: tabular-nums` لمؤشرات الأداء (KPIs) والأسعار.
  - تطبيق `.ltr-input` على الحقول اللاتينية (البريد الإلكتروني، أرقام الهاتف، رموز SKU، التواريخ والأوقات).

---

## 3. التخطيط والتنقل المخصص حسب الدور (Layout & Role-Scoped Navigation)

استُبدل شريط التنقل العلوي المزدحم بنظام [AppShell.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/components/AppShell.tsx):

1. **الشريط الجانبي القابل للطي (`Collapsible RTL Sidebar`)**:
   - مثبّت يميناً بعرض `268px` ويُطوى إلى `78px` على سطح المكتب، ويتحوّل تلقائياً إلى درج منزلق (`Mobile Drawer`) مع طبقة تظليل أسفل `1024px`.
   - مقسّم إلى 5 مجموعات منطقية: `لوحة القيادة`، `العمليات والخدمة`، `القائمة والمستودع`، `الذكاء والتحليلات`، `الفريق والتنبيهات`.
   - **تصفية صارمة حسب الدور**: كل دور يرى الروابط المخصصة له فقط (فلا يرى الزبون روابط الإدارة أو المخزون، ولا يرى الزائر رابط `/health`).
   - شارات حية لعدد الإشعارات غير المقروءة (مرتبطة بـ Supabase Realtime) وعدد أصناف السلة.
2. **الشريط العلوي المبسّط (`Top Utility Bar`)**:
   - يعرض عنوان الصفحة الحالي، زر القائمة للأجهزة اللوحية والجوال، اختصار السلة، جرس الإشعارات بالعداد، وقائمة المستخدم المنسدلة (الملف الشخصي، وردياتي، تشخيص صحة النظام للمدير/المالك فقط، تسجيل الخروج).
3. **واجهة الزوار (`Guest Header`)**:
   - ترويسة ضيافة نظيفة توجه الزوار إلى `/menu` (الصفحة الرئيسية الافتراضية للزوار)، `/login`، و `/register` دون عرض أي روابط تقنية.

---

## 4. نظام الأزرار والتفاعلات الموحد (Button System & Interactions)

جميع الأزرار ترث من `.btn` مع حالات `hover`، `active`، `focus-visible` (إطار ذهبي عالي الوضوح)، و `disabled`:

| النوع | الصنف (Class) | الاستخدام المعتمد |
|---|---|---|
| أساسي | `.btn-primary` | الإجراء الرئيسي في الصفحة أو النموذج (تأكيد الطلب، حفظ، تسجيل الدخول). |
| مميز (ذهبي) | `.btn-gold` | الإجراءات الذكية والتجارية البارزة (استشارة AI، السلة، الجدولة الذكية، تقييم الطلب). |
| ثانوي | `.btn-secondary` / `.btn-outline` | إجراءات مساعدة أو تصفية أو تنقل فرعي. |
| شفاف | `.btn-ghost` | إجراءات اختيارية غير بارزة (تخطي التقييم، عرض الكل). |
| تحذيري / خطر | `.btn-danger` / `.btn-danger-outline` | الإلغاء، الإبلاغ عن نفاد مكون، الإلغاء المحاسبي (Void)، الاسترجاع. |
| نجاح | `.btn-success` | تعليم الصنف كجاهز في KDS. |
| أيقونة | `.btn-icon` | أزرار الأدوات المدمجة بحجم `38×38px`. |

كما تتوفر مكونات واجهة موحدة في `frontend/src/components/ui/`:
- [Charts.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/components/ui/Charts.tsx): مخططات SVG تفاعلية (`ResponsiveAreaChart`, `ResponsiveBarChart`, `ProgressGauge`) متوافقة مع RTL وبلا مكتبات خارجية ثقيلة.
- [StarRating.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/components/ui/StarRating.tsx): إدخال وعرض تقييم النجوم (1–5) مع دعم لوحة المفاتيح وARIA.
- [ConfirmDialog.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/components/ui/ConfirmDialog.tsx): نافذة تأكيد موحدة للعمليات الحساسة.

---

## 5. اللوحات والواجهات المعاد تصميمها حسب الدور

| المسار | الصفحة الجديدة / المعاد تصميمها | أبرز التحسينات |
|---|---|---|
| `/workspace/owner` | [OwnerDashboardPage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/dashboards/OwnerDashboardPage.tsx) | لوحة مالك استراتيجية بفلاتر تاريخ (`اليوم` / `7 أيام` / `30 يوماً` / مخصص)، 6 مؤشرات KPI، مخطط الإيرادات، ساعات الذروة، جدول ربحية القائمة (BOM)، المخزون الحرج، بطاقة AI، وسجل Workflows — دون أي مفاتيح صلاحيات تقنية. |
| `/workspace/management` | [ManagerDashboardPage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/dashboards/ManagerDashboardPage.tsx) | لوحة تشغيلية لمتابعة المطبخ والالتزام بـ SLA، الحجوزات والانتظار، المخزون، ومتابعة التقييمات السلبية مع زر توثيق المتابعة الفوري. |
| `/workspace/customer` | [CustomerPortalPage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/dashboards/CustomerPortalPage.tsx) | بوابة زبون تعرض توصيات الطعام المخصصة (أو الأكثر طلباً للزبون الجديد) مع الإضافة المباشرة للسلة، تقييم الطلبات المسلّمة مع خيار التخطي، تتبع الطلبات، الحجوزات، والفواتير. |
| `/workspace/reception` | [ReceptionDashboardPage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/dashboards/ReceptionDashboardPage.tsx) | لوحة استقبال بمؤشرات الطاولات والطلبات والانتظار والفواتير مع دليل بحث سريع عن الزبائن المسجلين. |
| `/workspace/kitchen` & `/kds` | [KitchenWorkspacePage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/dashboards/KitchenWorkspacePage.tsx) و [KitchenDisplayPage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/orders/KitchenDisplayPage.tsx) | شاشة مطبخ عالية التباين بشارات الأولوية الذكية، عدادات SLA، عرض المكونات التفصيلية لكل طبق، وزر إبلاغ نفاد مكون يوقف الأصناف المرتبطة وينبّه المخزون فوراً. |
| `/menu` | [PublicMenuPage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/menu/PublicMenuPage.tsx) | ترويسة ضيافة، شريط التوصيات/الأكثر طلباً، فلاتر فئات وسعر، إضافة مباشرة للسلة، ونافذة تفاصيل تعرض المكونات وتقييمات الضيوف. |
| `/health` | [HealthPage.tsx](file:///d:/Smart_Restaurant_AI/frontend/src/pages/HealthPage.tsx) | صفحة تشخيص تقنية داخلية محمية بدور `manager`/`owner` فقط بعد إزالة عبارة المرحلة الأولى وتوحيد التصميم. |

---

## 6. نقاط التجاوب (Responsive Breakpoints)

- **Desktop (`> 1024px`)**: الشريط الجانبي الكامل (`268px`) أو المطوي (`78px`)، شبكات `grid-2` و `grid-3` متعددة الأعمدة، ولوحة POS بعمودين مع سلة ثابتة (`sticky`).
- **Tablet (`<= 1024px`)**: يتحوّل الشريط الجانبي إلى درج قابل للسحب بزر القائمة، وتتحول `grid-2`/`grid-3` إلى عمود واحد منظم، وتصبح الجداول قابلة للتمرير الأفقي السلس عبر `.data-table-wrapper`.
- **Mobile (`<= 640px` و `<= 420px`)**: تقليص الحواف الداخلية، تكديس أشرطة الفلاتر، وتنظيم بطاقات KPI بعمودين ثم عمود واحد على الشاشات الصغيرة جداً.
