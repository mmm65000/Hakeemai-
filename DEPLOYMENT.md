# دليل النشر والاستضافة المستقلة — HAKEEM AI

يدعم نظام **HAKEEM AI** النشر المباشر على **Google Cloud Run** بالإضافة إلى التصدير والتشغيل المستقل على أي خادم **VPS** أو خدمة سحابية تدعم Node.js وPostgreSQL مع ربط نطاق خاص (**Custom Domain**) عبر HTTPS.

---

## الخيار الأول: النشر على Google Cloud Run + Cloud SQL

1. **بناء صورة الحاوية أو النشر من المصدر**:
   ```bash
   gcloud run deploy hakeem-ai \
     --source . \
     --region europe-west1 \
     --port 3000 \
     --allow-unauthenticated \
     --set-env-vars NODE_ENV=production
   ```
2. **ربط Cloud SQL PostgreSQL والأسرار (Secret Manager)**:
   - اربط مثيل Cloud SQL بخدمة Cloud Run واضبط متغيرات `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`.
   - احفظ مفتاح `GEMINI_API_KEY` في Google Secret Manager ومرّره كمتغير بيئة خادمي.
3. **ربط دومين خاص (Custom Domain)**:
   - من لوحة Cloud Run اختر **Manage Custom Domains** واربط نطاقك (مثل `app.yourclinic.com`)؛ يقوم Cloud Run بإصدار وتجديد شهادة TLS/HTTPS تلقائياً.
   - أضف الدومين المخصص ضمن **Authorized Domains** في إعدادات Firebase Authentication.

---

## الخيار الثاني: النشر المستقل على خادم VPS (Ubuntu + Nginx + PM2)

1. **تجهيز الخادم وقاعدة البيانات**:
   - ثبّت Node.js 22 وPostgreSQL 16 وNginx وCertbot.
   - أنشئ قاعدة بيانات ومستخدماً مخصصاً بأقل صلاحيات لازمة لتشغيل التطبيق.
2. **بناء المشروع وتشغيله**:
   ```bash
   npm ci
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   npm run build
   NODE_ENV=production pm2 start "npm start" --name hakeem-ai
   ```
3. **إعداد Nginx كـ Reverse Proxy مع HTTPS**:
   - وجّه حركة المرور من المنفذ `443` إلى `http://127.0.0.1:3000` مع تمرير ترويسات `X-Forwarded-For` و`X-Forwarded-Proto`.
   - فعّل شهادة SSL مجانية عبر:
     ```bash
     sudo certbot --nginx -d app.yourclinic.com
     ```
