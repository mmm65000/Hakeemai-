# توثيق واجهات البرمجة (REST API) — HAKEEM AI 2.0

تعمل جميع نقاط النهاية تحت المسار `/api/*` بصيغة JSON، وتتطلب ترويسة `Authorization: Bearer <token>` مع عزل خادم صارم لمعرف العيادة (`tenant_id`) ورفض أي تلاعب عبر المؤسسات (`rejectCrossTenantPayload`)، باستثناء نقاط الدخول التسجيلية، فحص الصحة، ومسار بث الصور الطبية المؤقت والموقع بـ `HMAC-SHA256`.

## 1. الصحة والمصادقة (`/api/auth`)
- `GET /api/health` — فحص جاهزية الخادم وقاعدة البيانات.
- `POST /api/auth/login` — تسجيل دخول الموظفين والأطباء بالبريد وكلمة المرور (`scrypt` + محدد معدل المحاولات).
- `POST /api/auth/register-clinic` — تسجيل مؤسسة طبية SaaS جديدة وإنشاء حساب المالك والفرع الرئيسي والاشتراك التجريبي.
- `POST /api/auth/firebase-sync` — مزامنة جلسة Firebase Google Auth مع مستخدمي PostgreSQL.
- `POST /api/auth/demo-login` — دخول فوري بحساب تجريبي معزول (`CLINIC_OWNER`, `DOCTOR`, `RECEPTIONIST`, `ACCOUNTANT`, `PHARMACIST`, `SUPER_ADMIN`).
- `GET /api/auth/me` — استرجاع بيانات المستخدم الحالي والعيادة والصلاحيات المحسوبة.
- `POST /api/auth/logout` — إبطال رمز الجلسة الحالية فوراً.

## 2. المؤشرات والمرضى والسجل الطبي والمواعيد (`/api`)
- `GET /api/dashboard` — استرجاع 14 مؤشر أداء حيوي وبيانات الرسوم البيانية الخمسة للعيادة.
- `GET /api/executive-briefing` — الموجز التنفيذي الصباحي المفلتر حسب الصلاحيات (التخصصات المفعلة، مواعيد اليوم، الحجوزات غير المؤكدة، الفواتير المفتوحة، نواقص الأدوية، ومقترحات الذكاء الطبي بانتظار مراجعة الطبيب).
- `GET /api/directory` — دليل الأطباء والتخصصات والفروع والخدمات المتاحة.
- `GET /api/patients` · `POST /api/patients` · `PUT /api/patients/:id` — قائمة المرضى مع البحث والترقيم، تسجيل مريض جديد وتوليد `MRN`، وتحديث البيانات.
- `GET /api/patients/:id/full` — الملف الطبي الشامل للمريض (الزيارات، العلامات الحيوية، التشخيصات، الوصفات، التحاليل، الأشعة، الفواتير، المرفقات).
- `GET /api/patients/:patientId/health-intelligence` — الخط الزمني الذكي الطولي للمريض عبر 9 فئات سريرية مدمجة مع رصد اتجاهات العلامات الحيوية والالتزام العلاجي.
- `PATCH /api/patients/:id/archive` · `POST /api/patients/:id/attachments` — أرشفة/استعادة ملف مريض وإرفاق وثائق طبية.
- `GET /api/appointments` · `POST /api/appointments` · `PATCH /api/appointments/:id` · `DELETE /api/appointments/:id` — إدارة المواعيد مع التحقق من ساعات عمل الطبيب ومنع الحجز المزدوج.
- `POST /api/emr/visits` · `GET /api/emr/records/:id` · `PUT /api/emr/records/:id` — توثيق الزيارات السريرية، حساب BMI، وتحديث السجلات مع حفظ سجل التعديلات في `change_history_json`.
- `GET /api/doctors` · `POST /api/doctors` · `PUT /api/doctors/:id` · `GET /api/staff` · `POST /api/staff` · `PATCH /api/staff/:id` · `POST /api/branches` · `POST /api/services` — إدارة الكادر الطبي والموظفين والفروع والخدمات.

## 3. التخصصات الطبية الـ 12 والفحوصات التخصصية (`/api/specialties`)
- `GET /api/specialties/catalog` — كتالوج التخصصات الـ 12 وحالة تفعيل كل تخصص ورسومه ومدته الافتراضية بالعيادة.
- `PUT /api/specialties/clinic-activation` — تفعيل/تعطيل التخصصات الطبية وضبط رسوم ومدة الكشف لكل مؤسسة.
- `GET /api/specialties/:code/dashboard` — مؤشرات الأداء السريرية وخريطة جاهزية الوحدات للتخصص المختار.
- `GET /api/specialties/:code/templates` · `POST /api/specialties/:code/templates` · `DELETE /api/specialties/templates/:id` — إدارة القوالب السريرية المخصصة لكل تخصص.
- `GET /api/specialties/:code/examinations` · `POST /api/specialties/:code/examinations` · `GET /api/specialties/examinations/:id` · `PUT /api/specialties/examinations/:id` — إنشاء وتحديث الفحوصات التخصصية المهيكلة.
- `POST /api/specialties/examinations/:id/approve` — اعتماد الفحص التخصصي بتوقيع الطبيب ومزامنته تلقائياً مع السجل الطبي الموحد (`medical_visits` و`medical_records`).
- `GET /api/patients/:id/specialty-records` — استرجاع جميع الفحوصات التخصصية المعتمدة والمسودات الخاصة بمريض محدد.

## 4. مركز الصور والأشعة الطبية والبث الموقع (`/api/imaging`)
- `GET /api/imaging/studies` · `POST /api/imaging/studies` · `GET /api/imaging/studies/:id` · `PATCH /api/imaging/studies/:id/status` — إدارة دراسات التصوير الطبي (بانوراما الأسنان OPG، ذروية، CBCT، DICOM، ديرموسكوب، قاع العين، ECG) مع الحفاظ على ثبات الأصل (`is_original = true`).
- `POST /api/imaging/images/:id/annotations` · `DELETE /api/imaging/annotations/:id` — حفظ وحذف طبقات القياس ومناطق الاهتمام (`ROI`) بالمليمتر في جدول مستقل دون تعديل الصورة الأصلية.
- `POST /api/imaging/images/:id/signed-url` — إصدار رابط معاينة مؤقت ومحمي بتوقيع `HMAC-SHA256` صالح لمدة 5 دقائق ومقيد بـ `tenantId` و`imageId`.
- `GET /api/imaging/stream/:token` — بث الصورة الطبية بعد التحقق من صحة التوقيع الرقمي وعدم انتهاء الصلاحية مع `Cache-Control: private, no-store`.
- `GET /api/imaging/studies/:id/compare/:compareId` — المقارنة الطولية لدراستي تصوير لنفس المريض وحساب فروق القياسات (`Δ ROI mm`) والفترة الزمنية الفاصلة.

## 5. محرك الذكاء الطبي الهجين، الحاسبات التخصصية، والإملاء الصوتي (`/api/ai-engine`)
- `GET /api/ai-engine/overview` — سجل نماذج الذكاء المحكومة، إحصاءات الاستخدام، وقائمة التوصيات المعلقة بانتظار اعتماد الطبيب.
- `POST /api/ai-engine/clinical-copilot` — المساعد السريري المفسر للتخصصات الـ 12 (أساس التوصية، البيانات الناقصة، ملاحظات عدم اليقين، والأدلة الداعمة) مع تجريد بيانات الهوية الشخصية.
- `POST /api/ai-engine/specialty-workbench/analyze` — الحاسبات السريرية الكمية وفحص أمان الوصفات عبر 4 منصات تخصصية:
  - `INTERNAL_MEDICINE_LABS_RX` (تفسير التحاليل وفحص تعارضات الحساسية والقصور الكلوي من ملف المريض في PostgreSQL)
  - `CARDIOLOGY_ECG_ECHO` (حساب `QTc` بمعادلتي Bazett وFridericia، `MAP`، ضغط النبض، وتغير `LVEF`)
  - `DERMATOLOGY_ABCDE` (تقييم معايير `ABCDE` ونسبة نمو قطر الآفة الجلدية غير التشخيصي)
  - `OPHTHALMOLOGY_ORTHO_METRICS` (عدم تناظر ضغط العين `IOP` ونسبة `Cup-to-Disc` ومدى حركة المفاصل `ROM`)
- `POST /api/ai-engine/imaging-assist` — مساعد فحص الصور الطبية الخاضع لبوابة حوكمة التحقق السريري (`UNVALIDATED_BLOCKED` للنماذج غير المتحقق منها).
- `GET /api/ai-engine/voice-scribe` · `POST /api/ai-engine/voice-scribe` · `POST /api/ai-engine/voice-scribe/:id/apply-to-exam` — الإملاء الصوتي السريري لتحويل صوت الطبيب أو النص الطبي إلى مسودة `SOAP` وترحيلها لفحص تخصصي بعد المراجعة البشرية.
- `POST /api/ai-engine/results/:id/review` — اعتماد الطبيب (`APPROVE`، `EDIT_AND_APPROVE`، أو `REJECT`) لمخرجات الذكاء الطبي وتوثيق التوقيع في `doctor_approvals` و`ai_audit_logs`.
- `POST /api/ai/chat` · `GET /api/ai/logs` — المساعد التشغيلي العام للعيادة وسجل تفاعلاته.

## 6. ذكاء طب الأسنان، مخطط FDI، خطط العلاج والفوترة، والموافقات (`/api/dental` & `/api/consents`)
- `GET /api/dental/chart/:patientId` · `PUT /api/dental/chart/:patientId/tooth` — مخطط الأسنان الدائمة (32 سناً وفق نظام `FDI`) مع الأسطح والجيوب اللثوية وحساب مؤشر `DMFT`.
- `GET /api/dental/treatment-plans` · `POST /api/dental/treatment-plans` · `PATCH /api/dental/treatment-plans/:id/phase-status` · `POST /api/dental/treatment-plans/:id/approve` — إدارة خطط علاج الأسنان المرحلية، التكلفة التقديرية، خارطة مراحل الاصطفاف التقويمي التوضيحية، واعتماد الطبيب.
- `POST /api/dental/treatment-plans/:id/create-invoice` — تحويل خطة علاج الأسنان بضغطة واحدة إلى فاتورة مالية مفصلة في قسم المحاسبة (`invoices` + `invoice_items` + عمولة الطبيب) داخل معاملة ذرية مع حماية منع الفوترة المزدوجة (`Idempotency`).
- `POST /api/ai-engine/smile-design/analyze` · `POST /api/ai-engine/smile-design/save-simulation` · `GET /api/ai-engine/smile-design/simulations` · `POST /api/ai-engine/smile-design/simulations/:id/approve` — استوديو محاكاة وتصميم الابتسامة (`Before & After`) مع التحقق من وجود العلامة المائية الإلزامية.
- `GET /api/consents` · `POST /api/consents` — توثيق واسترجاع إقرارات الموافقة المستنيرة للمرضى.

## 7. الصيدلية، المختبر، المحاسبة، التقارير، ومنصة Super Admin (`/api`)
- `GET /api/pharmacy/overview` · `POST /api/pharmacy/medications` · `PUT /api/pharmacy/medications/:id` · `POST /api/pharmacy/stock-adjust` · `POST /api/pharmacy/prescriptions/:id/dispense` — إدارة الصيدلية والمخزون وصرف الوصفات ذرياً.
- `GET /api/labs` · `POST /api/labs/orders` · `PATCH /api/labs/orders/:id` · `DELETE /api/labs/orders/:id` — إدارة طلبات ونتائج المختبر والأشعة.
- `GET /api/finance/overview` · `POST /api/finance/invoices` · `GET /api/finance/invoices/:id` · `PATCH /api/finance/invoices/:id` · `POST /api/finance/payments` · `POST /api/finance/expenses` — الفواتير، التحصيل الذري بمفتاح `idempotencyKey`، المصروفات، وعمولات الأطباء.
- `GET /api/reports/summary` · `GET /api/notifications` · `POST /api/notifications/read-all` · `GET /api/settings` · `PUT /api/settings` — التقارير الشاملة والإشعارات وإعدادات المؤسسة.
- `GET /api/super-admin/overview` · `PATCH /api/super-admin/tenants/:id` · `PUT /api/super-admin/plans/:id` — لوحة Super Admin لإدارة العيادات والباقات وسجل التدقيق.
