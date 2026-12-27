-- ============================================================================
-- HAKEEM AI 2.0 — Idempotent Seed for 12 Medical Specialties & 6 Governed Models
-- File: database/seeds/001_specialties.sql
-- ============================================================================

INSERT INTO medical_specialties (code, name_ar, name_en, category, icon_name, supports_medical_imaging, supports_visual_simulation, sort_order)
VALUES
  ('DENTISTRY', 'طب وجراحة وتجميل الأسنان', 'Dentistry & Aesthetic Dental AI', 'SURGICAL_DENTAL', 'Smile', TRUE, TRUE, 1),
  ('INTERNAL_MEDICINE', 'الباطنة العامة والغدد الصماء', 'Internal Medicine & Endocrinology', 'MEDICAL', 'Stethoscope', FALSE, FALSE, 2),
  ('DERMATOLOGY', 'الأمراض الجلدية والديرموسكوب', 'Dermatology & Dermoscopy', 'MEDICAL_IMAGING', 'ScanFace', TRUE, TRUE, 3),
  ('CARDIOLOGY', 'القلب والأوعية الدموية', 'Cardiology & Vascular Medicine', 'CRITICAL_CARE', 'HeartPulse', TRUE, FALSE, 4),
  ('OPHTHALMOLOGY', 'طب وجراحة العيون', 'Ophthalmology & Retinal Care', 'SURGICAL_SENSORY', 'Eye', TRUE, FALSE, 5),
  ('ORTHOPEDICS', 'جراحة العظام والمفاصل والعمود الفقري', 'Orthopedics & Musculoskeletal', 'SURGICAL', 'Bone', TRUE, FALSE, 6),
  ('PEDIATRICS', 'طب الأطفال وحديثي الولادة', 'Pediatrics & Neonatology', 'MEDICAL', 'Baby', FALSE, FALSE, 7),
  ('OBGYN', 'أمراض النساء والتوليد', 'Obstetrics & Gynecology', 'MATERNAL_HEALTH', 'Activity', TRUE, FALSE, 8),
  ('RADIOLOGY', 'الأشعة التشخيصية والتصوير الطبي', 'Diagnostic Radiology & Medical Imaging', 'DIAGNOSTIC', 'ScanLine', TRUE, FALSE, 9),
  ('ENT', 'الأنف والأذن والحنجرة', 'Otorhinolaryngology (ENT)', 'SURGICAL_SENSORY', 'Ear', TRUE, FALSE, 10),
  ('PHYSIOTHERAPY', 'العلاج الطبيعي والتأهيل الحركي', 'Physiotherapy & Rehabilitation', 'REHABILITATION', 'Dumbbell', FALSE, FALSE, 11),
  ('COSMETIC_MEDICINE', 'الطب التجميلي والليزر', 'Cosmetic & Aesthetic Medicine', 'AESTHETIC', 'Sparkles', TRUE, TRUE, 12)
ON CONFLICT (code) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  name_en = EXCLUDED.name_en,
  supports_medical_imaging = EXCLUDED.supports_medical_imaging,
  supports_visual_simulation = EXCLUDED.supports_visual_simulation;

INSERT INTO ai_models (code, name, provider, task_category, specialty_code, intended_use, known_limitations, validation_status, requires_human_review, is_enabled)
VALUES
  ('HAKEEM_CLINICAL_COPILOT', 'Hakeem Multi-Specialty Clinical Copilot', 'GOOGLE_GEMINI', 'CLINICAL_SUMMARIZATION', NULL,
   'تنظيم وتلخيص البيانات السريرية وتقديم مسودات توصيات مفسرة خاضعة لمراجعة واعتماد الطبيب.',
   'لا يصدر تشخيصاً نهائياً مستقلاً ولا يحل محل الفحص الطبي المباشر.', 'VALIDATED_ASSISTIVE', TRUE, TRUE),
  ('HAKEEM_DENTAL_CLINICAL_COPILOT', 'Hakeem Dental Clinical & Treatment Copilot', 'GOOGLE_GEMINI', 'DENTAL_CLINICAL_SUPPORT', 'DENTISTRY',
   'مساعدة طبيب الأسنان في تلخيص فحص FDI واقتراح مسودات خطط علاجية استرشادية للمراجعة البشرية.',
   'لا يعتمد خطة علاج جراحية أو تعويضية نهائية دون توقيع طبيب الأسنان.', 'VALIDATED_ASSISTIVE', TRUE, TRUE),
  ('HAKEEM_SMILE_VISUAL_SIMULATOR', 'Hakeem AI Smile Design Visual Simulator', 'VISUAL_SIMULATION', 'COSMETIC_SIMULATION', 'DENTISTRY',
   'إنشاء محاكاة بصرية تقريبية غير سريرية لنتائج تجميل الابتسامة مع علامة مائية إلزامية.',
   'محاكاة تواصلية توضيحية فقط وليست نتيجة طبية أو مخبرية مضمونة.', 'ASSISTIVE_ONLY', TRUE, TRUE),
  ('HAKEEM_IMAGING_CHECKLIST_ASSISTANT', 'Hakeem Imaging Systematic Review Checklist Assistant', 'GOOGLE_GEMINI', 'IMAGING_REPORT_STRUCTURE', 'RADIOLOGY',
   'إعداد قوائم مراجعة منهجية ومسودات هيكلية لتقارير التصوير الطبي يملؤها ويعتمدها الطبيب.',
   'لا يكتشف الآفات المرضية تلقائياً من البكسلات دون نموذج متخصص متحقق منه.', 'ASSISTIVE_ONLY', TRUE, TRUE),
  ('HAKEEM_DENTAL_RADIOGRAPH_SPECIALIST', 'Hakeem Dental Radiograph Specialist Analyzer', 'SPECIALIZED_MEDICAL', 'DENTAL_XRAY_DIAGNOSIS', 'DENTISTRY',
   'الكشف المساعد عن التسوس والآفات الذروية وفقدان العظم في أشعة الأسنان عند ربط مزود معتمد.',
   'معطل لإصدار أي تشخيص آلي مستقل حتى استكمال التحقق السريري لمزود الأشعة السنية المتخصص.', 'UNVALIDATED_BLOCKED', TRUE, FALSE),
  ('HAKEEM_RADIOLOGY_TRIAGE_SPECIALIST', 'Hakeem Radiology Specialist Pathology Triage', 'SPECIALIZED_MEDICAL', 'RADIOLOGY_PATHOLOGY_DETECTION', 'RADIOLOGY',
   'فرز وتحديد مناطق الاشتباه في صور الأشعة المقطعية والسينية عند ربط نموذج متخصص معتمد.',
   'محظور من إصدار استنتاجات مرضية تلقائية لعدم ربط نموذج أشعة تخصصي معتمد سريرياً.', 'UNVALIDATED_BLOCKED', TRUE, FALSE)
ON CONFLICT (code) DO NOTHING;
