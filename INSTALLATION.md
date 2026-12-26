# دليل التثبيت والتشغيل — HAKEEM AI

## المتطلبات الأساسية

- **Node.js**: الإصدار `20.x` أو أحدث (`22.x` موصى به).
- **PostgreSQL**: الإصدار `15` أو أحدث (محلي أو Google Cloud SQL).
- **مشروع Firebase**: لتفعيل مصادقة Google / البريد الإلكتروني (ملف `firebase-applet-config.json`).

## خطوات التشغيل في بيئة التطوير

1. **تثبيت الحزم والاعتماديات**:
   ```bash
   npm install
   ```

2. **إعداد متغيرات البيئة**:
   انسخ ملف `.env.example` إلى `.env` وقم بتعبئة القيم المطلوبة (راجع ملف `ENVIRONMENT_VARIABLES.md` للتفاصيل الكاملة):
   ```bash
   cp .env.example .env
   ```

3. **مزامنة مخطط قاعدة البيانات (PostgreSQL + Drizzle ORM)**:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```

4. **تشغيل الاختبارات الوحدوية للمنطق الطبي والمالي والصلاحيات**:
   ```bash
   npx tsx --test src/utils/clinicalLogic.test.ts
   ```

5. **تشغيل خادم التطوير الموحد (Express API + Vite Frontend على المنفذ 3000)**:
   ```bash
   npm run dev
   ```
   سيعمل التطبيق على الرابط `http://localhost:3000`.

## البناء للإنتاج (Production Build)

```bash
npm run build
NODE_ENV=production npm start
```

## البيانات التجريبية المعزولة `[DEMO]`

عند أول طلب مصادقة أو عبر تبويب **"دخول تجريبي فوري [DEMO]"** في شاشة الدخول، يقوم النظام تلقائياً وبشكل آمن (`idempotent`) بتهيئة الباقات الأساسية والأدوار وعيادتين تجريبيتين معزولتين تماماً (`is_demo = true`) ببيانات افتراضية لا تختلط أبداً ببيانات العيادات الحقيقية المسجلة.
