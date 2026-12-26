# توثيق واجهات البرمجة (REST API) — HAKEEM AI

تعمل جميع نقاط النهاية تحت المسار `/api/*` بصيغة JSON، وتتطلب ترويسة `Authorization: Bearer <token>` (باستثناء نقاط الدخول التسجيلية وفحص الصحة).

## 1. الصحة والمصادقة (`/api/auth`)
- `GET /api/health` — فحص جاهزية الخادم.
- `POST /api/auth/login` — تسجيل دخول الموظفين والأطباء بالبريد وكلمة المرور.
- `POST /api/auth/register-clinic` — تسجيل عيادة SaaS جديدة وإنشاء حساب المالك والفرع الرئيسي والاشتراك التجريبي.
- `POST /api/auth/firebase-sync` — مزامنة جلسة Firebase Google Auth مع مستخدمي PostgreSQL.
- `POST /api/auth/demo-login` — دخول فوري بحساب تجريبي معزول (`CLINIC_OWNER`, `DOCTOR`, `RECEPTIONIST`, `ACCOUNTANT`, `PHARMACIST`, `SUPER_ADMIN`).
- `GET /api/auth/me` — استرجاع بيانات المستخدم الحالي والعيادة والصلاحيات.
- `POST /api/auth/logout` — إبطال الجلسة الحالية.

## 2. المؤشرات والمرضى والسجل الطبي والمواعيد (`/api`)
- `GET /api/dashboard` — استرجاع 14 مؤشر أداء حيوي وبيانات الرسوم البيانية الخمسة للعيادة.
- `GET /api/directory` — دليل الأطباء والتخصصات والفروع والخدمات المتاحة.
- `GET /api/patients` — قائمة المرضى مع البحث والترقيم وفلتر الأرشفة.
- `POST /api/patients` — تسجيل مريض جديد مع الحساسية وجهات اتصال الطوارئ وتوليد `MRN`.
- `GET /api/patients/:id/full` — الملف الطبي الشامل للمريض (الزيارات، العلامات الحيوية، التشخيصات، الوصفات، التحاليل، الأشعة، الفواتير، المرفقات).
- `PATCH /api/patients/:id/archive` — أرشفة أو استعادة ملف مريض (دون حذف السجلات السريرية).
- `POST /api/patients/:id/attachments` — إرفاق وثيقة أو تقرير بملف المريض.
- `GET /api/appointments` — استعراض المواعيد مع التصفية بالتاريخ والطبيب والحالة.
- `POST /api/appointments` — حجز موعد جديد مع التحقق من عدم تعارض وقت الطبيب وساعات دوامه.
- `PATCH /api/appointments/:id/status` — تحديث حالة الموعد (`CONFIRMED`, `CHECKED_IN`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `NO_SHOW`).
- `POST /api/emr/visits` — توثيق زيارة سريرية جديدة تشمل العلامات الحيوية (وحساب BMI) والتشخيص والخطة العلاجية والوصفة الدوائية.
- `PATCH /api/emr/records/:id` — تحديث محكوم للسجل السريري مع حفظ النسخة السابقة في `change_history_json`.
- `POST /api/doctors` · `GET /api/staff` · `POST /api/staff` · `POST /api/branches` · `POST /api/services` — إدارة الكادر الطبي والموظفين والفروع والخدمات.

## 3. الصيدلية، المختبر، المحاسبة، التقارير، الذكاء الاصطناعي، والمنصة (`/api`)
- `GET /api/pharmacy/overview` — كتالوج الأدوية والأرصدة وحركات المخزون والوصفات.
- `POST /api/pharmacy/medications` — إضافة صنف دوائي جديد ورصيد افتتاحي.
- `POST /api/pharmacy/stock-adjust` — تسجيل حركة إدخال (`IN`) أو إخراج (`OUT`) للمخزون.
- `POST /api/pharmacy/prescriptions/:id/dispense` — صرف وصفة طبية وخصم الكميات ذرياً.
- `GET /api/labs` · `POST /api/labs/orders` · `PATCH /api/labs/orders/:id/result` — إدارة طلبات ونتائج التحاليل المخبرية والأشعة.
- `GET /api/finance/overview` — ملخص الإيرادات والمصروفات والذمم والفواتير وعمولات الأطباء.
- `POST /api/finance/invoices` — إصدار فاتورة جديدة مع حساب الضرائب والخصومات وعمولة الطبيب.
- `POST /api/finance/payments` — تسجيل دفعة مالية محمية بـ `idempotencyKey`.
- `POST /api/finance/expenses` — تسجيل مصروف تشغيلي.
- `GET /api/reports/summary` — التقرير الطبي والمالي والتشغيلي المفلتر بالفترة والطبيب والفرع.
- `GET /api/notifications` · `POST /api/notifications/read-all` — مركز الإشعارات.
- `GET /api/settings` · `PUT /api/settings` — قراءة وتحديث إعدادات العيادة.
- `POST /api/ai/chat` · `GET /api/ai/logs` — مساعد حكيم الذكي وسجل استفساراته.
- `GET /api/super-admin/overview` · `PATCH /api/super-admin/tenants/:id` · `PUT /api/super-admin/plans/:id` — لوحة Super Admin لإدارة العيادات والباقات.
