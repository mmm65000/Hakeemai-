import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronDown,
  Lock,
  Mail,
  PlayCircle,
  ShieldCheck,
  Stethoscope,
  Ticket,
  UserCheck,
} from 'lucide-react';
import { apiFetch, setMemorySessionToken, signInWithGoogle } from '../lib/firebase';
import type {
  AuthUserSummary,
  MedicalSpecialtyCode,
  TenantSummary,
} from '../types/hakeem';
import type { DentalSubMode } from './DentalSmileStudio';
import { PWAInstallButton } from './PWAInstallButton';
import type { ClinicPracticeMode } from '../utils/specialtyIsolationLogic';

export interface PortalLaunchDestination {
  section?: 'dashboard' | 'specialties' | 'ai';
  specialtyCode?: MedicalSpecialtyCode;
  dentalSubMode?: DentalSubMode;
}

interface AuthPortalProps {
  onAuthenticated: (
    user: AuthUserSummary,
    tenant: TenantSummary | null,
    launchDestination?: PortalLaunchDestination,
  ) => void;
  onOpenPublicBooking: (clinicSlug?: string) => void;
  language: 'ar' | 'en';
  onToggleLanguage: () => void;
}

interface SpecialtyShowcaseItem {
  code: MedicalSpecialtyCode;
  nameAr: string;
  nameEn: string;
  summaryAr: string;
  summaryEn: string;
  clinicalToolsAr: string;
  clinicalToolsEn: string;
  calculatorsAr: string;
  calculatorsEn: string;
}

const SPECIALTY_SHOWCASE: SpecialtyShowcaseItem[] = [
  {
    code: 'DENTISTRY',
    nameAr: 'طب وجراحة الأسنان',
    nameEn: 'Dentistry & Orthodontics',
    summaryAr:
      'منظومة متكاملة تشمل مخطط FDI التفاعلي لـ 32 سناً، تسعير المراحل العلاجية، تحليل أشعة البانوراما والـ CBCT، تصميم الابتسامة، ومحاكاة التقويم.',
    summaryEn:
      'Complete 32-tooth FDI interactive chart, multi-phase treatment costing, Panoramic/CBCT radiograph review, Smile Design, and Orthodontic simulation.',
    clinicalToolsAr: 'مخطط FDI لـ 32 سناً · تسعير مرتبط بالمحاسبة · أرشيف صور أصلية محمية',
    clinicalToolsEn: '32-Tooth FDI Chart · Linked Billing · Protected Original Archive',
    calculatorsAr: 'تقدير مسافات IPR · مراحل التقويم · مقارنة قبل وبعد متعددة الزوايا',
    calculatorsEn: 'IPR Spacing · Aligner Staging · Multi-Angle Before/After',
  },
  {
    code: 'INTERNAL_MEDICINE',
    nameAr: 'الباطنة العامة',
    nameEn: 'Internal Medicine',
    summaryAr:
      'قراءة وفحص أشعة الصدر والموجات فوق الصوتية للبطن بالذكاء الاصطناعي، توليد التشخيص التفريقي ICD-10، واقتراح الأدوية المزمنة مع فحص تداخلات الكلى والتحاليل المخبرية.',
    summaryEn:
      'AI chest X-ray & abdominal ultrasound scan reading, ICD-10 differential diagnosis, and chronic-care prescribing with automated renal & drug-interaction safety checks.',
    clinicalToolsAr: 'قراءة أشعة الصدر والبطن AI · تشخيص تفريقي ICD-10 · روشتة ذكية مرتبطة بالصيدلية',
    clinicalToolsEn: 'AI Chest/Abdomen Scan Reader · ICD-10 Diagnosis · Smart Pharmacy-Linked Rx',
    calculatorsAr: 'معدل الترشيح الكبيبي eGFR · تفسير التحاليل AI · تصنيف ضغط الدم و BMI',
    calculatorsEn: 'CKD-EPI eGFR · AI Lab Result Interpreter · BP & BMI Staging',
  },
  {
    code: 'CARDIOLOGY',
    nameAr: 'القلب والأوعية الدموية',
    nameEn: 'Cardiology',
    summaryAr:
      'تحليل صور تخطيط القلب 12-Lead ECG والإيكو وأشعة الصدر بالذكاء الاصطناعي، واقتراح بروتوكولات مضادات التخثر والضغط مع فحص أمان فترة QTc والبوتاسيوم.',
    summaryEn:
      'Multimodal AI analysis for 12-lead ECGs, Echocardiograms, and cardiac radiographs with QTc/electrolyte-safe cardiovascular medication recommendations.',
    clinicalToolsAr: 'قراءة تخطيط ECG والإيكو AI · تشخيص قلبي ICD-10 · فحص أمان QTc والبوتاسيوم',
    clinicalToolsEn: 'AI ECG & Echo Reader · Cardiac ICD-10 Diagnosis · QTc & K+ Drug Guardrails',
    calculatorsAr: 'مقياس CHA₂DS₂-VASc للجلطات · متوسط الضغط MAP · تصنيف قصور القلب',
    calculatorsEn: 'CHA₂DS₂-VASc Stroke Score · Mean Arterial Pressure · Heart Failure Class',
  },
  {
    code: 'OPHTHALMOLOGY',
    nameAr: 'طب وجراحة العيون',
    nameEn: 'Ophthalmology',
    summaryAr:
      'قراءة وفحص صور قاع العين Fundus ومقاطع الشبكية OCT بالذكاء الاصطناعي مع تحديد مناطق الاهتمام ROI، واقتراح القطرات العلاجية مع تنبيهات ضغط العين والجلوكوما.',
    summaryEn:
      'AI retinal fundus & macular OCT scan analysis with interactive ROI markers, refraction logging, and glaucoma-safe ophthalmic drop prescribing.',
    clinicalToolsAr: 'فحص صور الشبكية و OCT AI · قياسات OD/OS · تنبيه الستيرويد مع ضغط العين IOP',
    clinicalToolsEn: 'AI Fundus & OCT Reader · OD/OS Refraction · IOP Steroid Safety Guard',
    calculatorsAr: 'المكافئ الكروي Spherical Equivalent · تنبيه ارتفاع ضغط العين IOP',
    calculatorsEn: 'Spherical Equivalent · Elevated IOP Threshold Alert',
  },
  {
    code: 'DERMATOLOGY',
    nameAr: 'الجلدية والليزر',
    nameEn: 'Dermatology',
    summaryAr:
      'تحليل صور الديرموسكوب والآفات الجلدية بالذكاء الاصطناعي وفق معايير ABCDE، وتشخيص الأمراض الجلدية مع اقتراح العلاجات الموضعية والجهازية وفحص موانع الحمل.',
    summaryEn:
      'AI dermoscopy & clinical skin lesion evaluation, differential diagnosis, and topical/systemic dermatological prescribing with teratogen safety checks.',
    clinicalToolsAr: 'فحص صور الديرموسكوب AI · خريطة الآفات الجلدية · روشتة جلدية آمنة',
    clinicalToolsEn: 'AI Dermoscopy Reader · Lesion Mapping · Teratogen-Guarded Prescribing',
    calculatorsAr: 'طول موجة الليزر Fitzpatrick I–VI · الجرعة التراكمية لـ Isotretinoin',
    calculatorsEn: 'Fitzpatrick Laser Wavelength Guard · Isotretinoin 120–150 mg/kg Target',
  },
  {
    code: 'PEDIATRICS',
    nameAr: 'طب الأطفال وحديثي الولادة',
    nameEn: 'Pediatrics',
    summaryAr:
      'قراءة أشعة صدر وعظام الأطفال بالذكاء الاصطناعي، تشخيص العدوى وأمراض الطفولة، وحساب جرعات الأشربة والمضادات تلقائياً بـ mg/kg حسب وزن وعمر الطفل.',
    summaryEn:
      'AI pediatric chest & bone radiograph reading, childhood differential diagnosis, and automated mg/kg weight-calibrated syrup & antibiotic prescribing.',
    clinicalToolsAr: 'قراءة أشعة الأطفال AI · حساب جرعات الوزن تلقائياً · حجب الأدوية الممنوعة للأطفال',
    clinicalToolsEn: 'AI Pediatric X-Ray Reader · Auto mg/kg Rx Dosing · Age Contraindication Block',
    calculatorsAr: 'جرعات خافضات الحرارة والمضادات بالوزن · سوائل الإدامة Holliday-Segar',
    calculatorsEn: 'mg/kg Antipyretic & Antibiotic Dosing · Holliday-Segar Daily Fluids',
  },
  {
    code: 'OBGYN',
    nameAr: 'النساء والتوليد',
    nameEn: 'Obstetrics & Gynecology',
    summaryAr:
      'تحليل صور سونار الجنين والحوض بالذكاء الاصطناعي، متابعة الحمل أسبوعاً بأسبوع، واقتراح المكملات والأدوية الآمنة للحامل مع حظر صارم للأدوية المشوهة للأجنة.',
    summaryEn:
      'AI fetal & pelvic ultrasound scan analysis, weekly antenatal tracking, and pregnancy-safe prescribing with hard blocks against teratogenic medications.',
    clinicalToolsAr: 'قراءة سونار الحمل والحوض AI · حظر الأدوية المشوهة للأجنة · تنبيهات تسمم الحمل',
    clinicalToolsEn: 'AI Obstetric Ultrasound Reader · Hard Teratogen Block · Preeclampsia Guard',
    calculatorsAr: 'عمر الحمل ونبض الجنين FHR · فحص ضغط وهيموجلوبين الأم الحامل',
    calculatorsEn: 'Gestational Age & Fetal HR · Maternal BP & Anemia Screening',
  },
  {
    code: 'ORTHOPEDICS',
    nameAr: 'جراحة العظام والمفاصل',
    nameEn: 'Orthopedics',
    summaryAr:
      'فحص صور الأشعة السينية X-Ray والرنين المغناطيسي MRI للكسور والغضاريف والعمود الفقري بالذكاء الاصطناعي، مع اقتراح المسكنات ومضادات الالتهاب الآمنة كلوياً ومعدياً.',
    summaryEn:
      'AI musculoskeletal X-ray & spine/joint MRI fracture and ligament analysis, paired with renal- and GI-safe analgesic & anti-inflammatory prescribing.',
    clinicalToolsAr: 'كشف الكسور وخشونة المفاصل AI · تحديد مناطق ROI · خطط دوائية وتأهيلية',
    clinicalToolsEn: 'AI Fracture & Joint MRI Reader · ROI Highlights · GI/Renal-Safe NSAID Rx',
    calculatorsAr: 'تعافي المدى الحركي للمفاصل ROM% · تقييم تحسن شدة الألم VAS',
    calculatorsEn: 'Goniometric ROM Recovery % · VAS Pain Trajectory Delta',
  },
  {
    code: 'ENT',
    nameAr: 'الأنف والأذن والحنجرة',
    nameEn: 'ENT (Otolaryngology)',
    summaryAr:
      'قراءة الأشعة المقطعية للجيوب الأنفية CT Sinuses وصور منظار الأذن والحنجرة بالذكاء الاصطناعي، وتشخيص التهابات الأنف والأذن مع اقتراح البخاخات والمضادات الملائمة.',
    summaryEn:
      'AI paranasal sinus CT & otoscopic/endoscopic image analysis, ENT differential diagnosis, and targeted antibiotic stewardship & nasal therapy plans.',
    clinicalToolsAr: 'قراءة مقطعية الجيوب ومنظار الأذن AI · تشخيص ICD-10 · ترشيد المضادات الحيوية',
    clinicalToolsEn: 'AI Sinus CT & Endoscopy Reader · ENT ICD-10 Diagnosis · Antibiotic Stewardship',
    calculatorsAr: 'مقياس Modified Centor للوزتين · متوسط عتبة السمع النقي PTA WHO',
    calculatorsEn: 'Modified Centor/McIsaac Score · WHO Pure-Tone Average (PTA)',
  },
  {
    code: 'RADIOLOGY',
    nameAr: 'الأشعة والتصوير التشخيصي',
    nameEn: 'Diagnostic Radiology',
    summaryAr:
      'استوديو قراءة وفحص دراسات X-Ray و CT و MRI و Ultrasound بالذكاء الاصطناعي مع إحداثيات ROI التفاعلية، صياغة المسودة التشخيصية، وفحص أمان الصبغة الوريدية.',
    summaryEn:
      'Comprehensive AI multimodal reader for X-Ray, CT, MRI, and Ultrasound with interactive ROI overlays, structured impression drafting, and IV contrast safety.',
    clinicalToolsAr: 'قراءة شاملة X-Ray/CT/MRI/US AI · إحداثيات ROI تفاعلية · مسودة تقرير إشعاعي',
    clinicalToolsEn: 'Multimodal AI Scan Reader · Interactive ROI Markers · Structured Report Draft',
    calculatorsAr: 'فحص أمان الصبغة الوريدية CKD-EPI eGFR · تنبيه إيقاف الميتفورمين',
    calculatorsEn: 'CKD-EPI IV Contrast Safety · Automated Metformin Hold Alert',
  },
  {
    code: 'PHYSIOTHERAPY',
    nameAr: 'العلاج الطبيعي والتأهيل',
    nameEn: 'Physiotherapy & Rehab',
    summaryAr:
      'تحليل صور الأشعة الحركية وتقارير الرنين لتصميم برامج التأهيل بالذكاء الاصطناعي، وقياس استعادة مدى حركة المفاصل ROM والقوة العضلية عبر الجلسات.',
    summaryEn:
      'AI musculoskeletal imaging review for rehabilitation planning, goniometric ROM recovery tracking, manual muscle testing, and therapy progression.',
    clinicalToolsAr: 'مراجعة الأشعة الحركية للتأهيل AI · خطط جلسات مخصصة · قياس القوة العضلية MMT',
    clinicalToolsEn: 'AI Rehab Imaging Review · Multi-Session Protocols · MMT 0–5 Grading',
    calculatorsAr: 'نسبة تعافي مدى الحركة ROM% · نطاق نبض التأهيل الهوائي Karvonen',
    calculatorsEn: 'Joint ROM Recovery % · Karvonen Aerobic Rehab HR Zone',
  },
  {
    code: 'COSMETIC_MEDICINE',
    nameAr: 'الطب التجميلي غير الجراحي',
    nameEn: 'Aesthetic & Cosmetic Medicine',
    summaryAr:
      'تحليل الصور السريرية وتناسق الوجه والبشرة بالذكاء الاصطناعي، توثيق مناطق الحقن وأرقام التشغيلات، واقتراح بروتوكولات العناية الموضعية والدوائية بعد الجلسات.',
    summaryEn:
      'AI facial & skin clinical photo assessment, anatomical injection zone & batch tracking, and post-procedure dermatological care prescribing.',
    clinicalToolsAr: 'تحليل صور البشرة والوجه AI · توثيق الوحدات والتشغيلات · بروتوكول عناية بعد الإجراء',
    clinicalToolsEn: 'AI Aesthetic Photo Analysis · Unit & Lot Tracking · Post-Procedure Care Rx',
    calculatorsAr: 'اختيار بارامترات الليزر الآمنة Fitzpatrick · جدول المتابعة التجميلية',
    calculatorsEn: 'Fitzpatrick Laser PIH Safety · Aesthetic Follow-Up Planner',
  },
];

const FAQ_ITEMS = [
  {
    qAr: 'كيف يضمن نظام HAKEEM AI خصوصية وعزل بيانات كل عيادة؟',
    qEn: 'How does HAKEEM AI guarantee strict multi-tenant clinic data privacy?',
    aAr: 'يعمل نظام حكيم بمعمارية Multi-Tenant صارمة على قواعد بيانات PostgreSQL، حيث تُعزل سجلات كل عيادة وفرع بمفتاح tenant_id مستقل مع تحقق خادمي كامل من الصلاحيات عبر 9 أدوار وظيفية، وتشفير كلمات المرور، وتوثيق كل عملية حساسة في سجل التدقيق الأمني.',
    aEn: 'Every clinic runs inside an isolated PostgreSQL tenant_id boundary enforced on the server across 9 granular clinical and administrative roles, backed by cryptographic session tokens and immutable audit logs.',
  },
  {
    qAr: 'ما التخصصات الطبية التي يدعمها النظام بشكل جاهز؟',
    qEn: 'Which medical specialties are supported out of the box?',
    aAr: 'يدعم النظام 12 تخصصاً سريرياً متكاملاً تشمل طب الأسنان، الباطنة العامة، القلب، العيون، الجلدية، الأطفال، النساء والتوليد، العظام، الأنف والأذن، الأشعة، العلاج الطبيعي، والطب التجميلي، مع إمكانية تفعيل تخصص واحد أو عدة تخصصات داخل نفس المركز الطبي.',
    aEn: 'HAKEEM AI ships with 12 tailored clinical modules—Dentistry, Internal Medicine, Cardiology, Ophthalmology, Dermatology, Pediatrics, OB/GYN, Orthopedics, ENT, Radiology, Physiotherapy, and Aesthetic Medicine—usable solo or in multi-specialty centers.',
  },
  {
    qAr: 'هل يدعم النظام عيادات الأسنان والأشعة وتقويم الأسنان؟',
    qEn: 'Does the platform include specialized digital dentistry and orthodontic tools?',
    aAr: 'نعم، يضم HAKEEM Dental AI أربع وحدات مترابطة: تصميم الابتسامة التجميلي مع حفظ الصورة السريرية الأصلية دون مساس، تحليل أشعة البانوراما والـ CBCT جنباً إلى جنب، مخطط الأسنان التفاعلي FDI لـ 32 سناً المربوط بإصدار الفواتير، ومحاكاة مراحل تقويم الأسنان.',
    aEn: 'Yes. HAKEEM Dental AI unifies AI Smile Design (preserving unmodified clinical originals), side-by-side Panoramic/CBCT radiograph review, a 32-tooth FDI chart wired directly to clinic invoicing, and interactive IPR orthodontic staging.',
  },
  {
    qAr: 'كيف أبدأ بتأسيس عيادتي على منصة drhakeemai.com؟',
    qEn: 'How quickly can I onboard my clinic on drhakeemai.com?',
    aAr: 'من تبويب «إنشاء عيادة جديدة» في أعلى الصفحة، يمكنك تأسيس مساحة عيادتك المستقلة وفرعها الرئيسي خلال أقل من دقيقة مع باقة تجربة مجانية لمدة 14 يوماً، أو النقر على «معاينة المنصة مباشرة» لاستكشاف جميع الوحدات فوراً ببيانات تجريبية آمنة.',
    aEn: 'Select "Create Clinic" in the access card above to provision an isolated clinic workspace and main branch in under 60 seconds with a 14-day Free Trial, or launch the instant Live Demo with synthetic records.',
  },
];

export function AuthPortal({
  onAuthenticated,
  onOpenPublicBooking,
  language,
  onToggleLanguage,
}: AuthPortalProps) {
  const [tab, setTab] = useState<'login' | 'register' | 'demo'>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Resilient image fallback states (Zero-Broken-Image Policy)
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [emrImgFailed, setEmrImgFailed] = useState(false);
  const [dentalImgFailed, setDentalImgFailed] = useState(false);

  // Interactive 12-Specialty Hub active preview state
  const [selectedSpecialtyCode, setSelectedSpecialtyCode] =
    useState<MedicalSpecialtyCode>('DENTISTRY');

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // New Clinic SaaS registration state (with explicit Medical Specialty Isolation)
  const [practiceMode, setPracticeMode] =
    useState<ClinicPracticeMode>('SINGLE_SPECIALTY');
  const [primarySpecialtyCode, setPrimarySpecialtyCode] =
    useState<MedicalSpecialtyCode>('DENTISTRY');
  const [additionalSpecialtyCodes, setAdditionalSpecialtyCodes] = useState<
    MedicalSpecialtyCode[]
  >([]);
  const [clinicNameAr, setClinicNameAr] = useState('');
  const [clinicNameEn, setClinicNameEn] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [currency, setCurrency] = useState('EGP');

  const toggleAdditionalSpecialty = (code: MedicalSpecialtyCode) => {
    if (code === primarySpecialtyCode) return;
    setAdditionalSpecialtyCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const handlePrimarySpecialtyChange = (nextCode: MedicalSpecialtyCode) => {
    setPrimarySpecialtyCode(nextCode);
    setAdditionalSpecialtyCodes((prev) => prev.filter((c) => c !== nextCode));
  };

  const isAr = language === 'ar';
  const DirectionalArrow = isAr ? ArrowLeft : ArrowRight;

  const selectedSpecialty =
    SPECIALTY_SHOWCASE.find((item) => item.code === selectedSpecialtyCode) ??
    SPECIALTY_SHOWCASE[0];

  const scrollToPortalTab = (nextTab: 'login' | 'register' | 'demo', focusId?: string) => {
    setTab(nextTab);
    setError(null);
    const portalEl = document.getElementById('portal');
    portalEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (focusId) {
      window.setTimeout(() => {
        document.getElementById(focusId)?.focus();
      }, 220);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      const syncPayload =
        tab === 'register'
          ? {
              primarySpecialtyCode,
              practiceMode,
              additionalSpecialtyCodes:
                practiceMode === 'MULTI_SPECIALTY' ? additionalSpecialtyCodes : [],
            }
          : {};
      const synced = await apiFetch<{ user: AuthUserSummary; tenant: TenantSummary | null }>(
        '/api/auth/firebase-sync',
        {
          method: 'POST',
          body: JSON.stringify(syncPayload),
        },
      );
      onAuthenticated(synced.user, synced.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        sessionToken: string;
        user: AuthUserSummary;
        tenant: TenantSummary | null;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user, res.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        sessionToken: string;
        user: AuthUserSummary;
        tenant: TenantSummary | null;
      }>('/api/auth/register-clinic', {
        method: 'POST',
        body: JSON.stringify({
          clinicNameAr,
          clinicNameEn: clinicNameEn || clinicNameAr,
          ownerName,
          phone: regPhone,
          email: regEmail,
          password: regPassword,
          currency,
          primarySpecialtyCode,
          practiceMode,
          additionalSpecialtyCodes:
            practiceMode === 'MULTI_SPECIALTY' ? additionalSpecialtyCodes : [],
        }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user, res.tenant, {
        section: 'specialties',
        specialtyCode: primarySpecialtyCode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل العيادة الجديدة.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLaunch = async (
    role:
      | 'CLINIC_OWNER'
      | 'DOCTOR'
      | 'RECEPTIONIST'
      | 'ACCOUNTANT'
      | 'PHARMACIST'
      | 'SUPER_ADMIN',
    clinicSlug: 'hakeem-demo-center' | 'nile-cardio-demo' = 'hakeem-demo-center',
    destination?: PortalLaunchDestination,
  ) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        sessionToken: string;
        user: AuthUserSummary;
        tenant: TenantSummary | null;
      }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ role, clinicSlug }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user, res.tenant, destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تشغيل البيئة التجريبية.');
      document.getElementById('portal')?.scrollIntoView({ behavior: 'smooth' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      id="top"
      className="min-h-screen bg-[#F4F7FA] dark:bg-[#0B1520] text-[#253746] dark:text-slate-100 flex flex-col"
    >
      {/* Top 3-Zone Navigation Bar adhering strictly to Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8 px-4 sm:px-6 lg:px-8 py-3.5">
          {/* Zone 1: Single clean brand lockup with official app icon */}
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-lg sm:text-xl font-bold tracking-tight text-[#173D5A] dark:text-white whitespace-nowrap shrink-0"
          >
            <img
              src="/logo.png"
              alt={isAr ? 'شعار HAKEEM AI' : 'HAKEEM AI Logo'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg object-contain shrink-0"
            />
            <span>{isAr ? 'HAKEEM AI · حكيم' : 'HAKEEM AI'}</span>
          </a>

          {/* Zone 2: 5 concise single-line text navigation links */}
          <nav
            aria-label={isAr ? 'التنقل الرئيسي' : 'Primary Navigation'}
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#capabilities"
              className="hover:text-[#173D5A] dark:hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
            >
              {isAr ? 'المنظومة السريرية' : 'Capabilities'}
            </a>
            <a
              href="#specialties"
              className="hover:text-[#173D5A] dark:hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
            >
              {isAr ? '12 تخصصاً طبياً' : '12 Specialties'}
            </a>
            <a
              href="#dental-suite"
              className="hover:text-[#173D5A] dark:hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
            >
              {isAr ? 'طب الأسنان الذكي' : 'Dental AI'}
            </a>
            <a
              href="#faq"
              className="hover:text-[#173D5A] dark:hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
            >
              {isAr ? 'الأمان والأسئلة' : 'Security & FAQ'}
            </a>
            <button
              type="button"
              onClick={onToggleLanguage}
              className="hover:text-[#173D5A] dark:hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
            >
              {isAr ? 'English' : 'العربية'}
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleDemoLaunch('CLINIC_OWNER', 'hakeem-demo-center')}
              className="min-h-10 px-4 py-2 text-xs font-semibold text-white bg-[#173D5A] hover:bg-[#102B40] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isAr ? 'معاينة المنصة مباشرة' : 'Launch Live Demo'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* SECTION 1: HERO PROPOSITION & EMBEDDED CLINIC ACCESS PORTAL */}
        <section
          id="portal"
          aria-labelledby="hero-heading"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-12 lg:pt-12 lg:pb-16"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left / Editorial Proposition + Architectural Medical Visual */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-8">
              <div className="space-y-5">
                {/* Clean unboxed metadata kicker with typographic separators + mobile language switch */}
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#173D5A] dark:text-[#8CE6EC]">
                      {isAr ? 'منصة سحابية متعددة العيادات' : 'Multi-Tenant Clinic Cloud'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>drhakeemai.com</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {isAr ? 'سجل طبي إلكتروني وذكاء سريري' : 'Unified EMR & Clinical AI'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleLanguage}
                    className="md:hidden text-xs font-semibold text-[#173D5A] dark:text-[#8CE6EC] underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    {isAr ? 'Switch to English' : 'التبديل للعربية'}
                  </button>
                </div>

                <h1
                  id="hero-heading"
                  className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold tracking-tight text-[#173D5A] dark:text-white leading-[1.2] max-w-2xl"
                >
                  {isAr
                    ? 'نظام حكيم الذكي لإدارة العيادات والمراكز الطبية و12 تخصصاً سريرياً'
                    : 'HAKEEM AI Operating System for Multi-Specialty Clinics & Medical Centers'}
                </h1>

                <p className="text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
                  {isAr
                    ? 'منصة تشغيل طبية ومالية موحدة تجمع السجل الطبي الإلكتروني EMR، وجدولة المواعيد بمنع التداخل، والفوترة والمحاسبة، ومخزون الصيدلية والمختبر، واستوديو طب الأسنان والتصوير الطبي في مساحة معزولة وآمنة لكل عيادة.'
                    : 'Run patient EMR timelines, conflict-free appointment scheduling, itemized clinic billing, pharmacy inventory, diagnostic imaging, and specialty-calibrated clinical AI inside an isolated workspace built for modern healthcare teams.'}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => scrollToPortalTab('register', 'reg-clinic-ar')}
                    className="min-h-11 px-5 py-2.5 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>
                      {isAr ? 'تأسيس عيادة جديدة (14 يوماً مجاناً)' : 'Start 14-Day Free Clinic Trial'}
                    </span>
                    <DirectionalArrow className="w-4 h-4 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPublicBooking('hakeem-demo-center')}
                    className="min-h-11 px-4 py-2.5 rounded-xl bg-[#4DB7BD]/15 hover:bg-[#4DB7BD]/25 border border-[#4DB7BD]/40 text-[#173D5A] dark:text-[#8CE6EC] text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Ticket className="w-4 h-4 shrink-0" />
                    <span>
                      {isAr ? 'بوابة حجز المرضى ورقم الدور الذكي' : 'Online Patient Booking & Smart Queue'}
                    </span>
                  </button>
                  <PWAInstallButton language={language} showFallbackGuide />
                </div>
              </div>

              {/* Architectural Hero Visual with Measured Contrast Scrim */}
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 aspect-[16/9] bg-[#173D5A]">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/clinic_hero_showcase_1798295928364.jpg"
                    alt={
                      isAr
                        ? 'مركز حكيم الطبي التخصصي المزود بمحطات عمل رقمية لإدارة السجلات الطبية والمواعيد'
                        : 'Modern multi-specialty medical center powered by HAKEEM AI clinical workstations'
                    }
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#173D5A] via-[#1C4B6E] to-[#102B40]" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B1E2E]/90 via-[#0B1E2E]/35 to-transparent flex items-end p-5 sm:p-6">
                  <div className="w-full flex flex-col sm:flex-row sm:items-end justify-between gap-3 text-white">
                    <div>
                      <div className="text-xs text-[#8CE6EC] font-medium">
                        {isAr
                          ? 'معمارية سحابية موثوقة للعيادات الفردية والمراكز متعددة الفروع'
                          : 'Built for Solo Practices & Multi-Branch Polyclinics'}
                      </div>
                      <div className="text-sm sm:text-base font-semibold mt-0.5">
                        {isAr
                          ? 'حوكمة سريرية صارمة تحفظ الصور الطبية الأصلية وتشترط اعتماد الطبيب المختص'
                          : 'Immutable clinical originals with mandatory physician sign-off'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right / Interactive Access, Onboarding & Instant Demo Card */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between">
              <div>
                {/* Official App Emblem & Clinic Portal Identity */}
                <div className="flex items-center gap-3 pb-4 mb-5 border-b border-slate-100 dark:border-slate-800">
                  <img
                    src="/logo.png"
                    alt={isAr ? 'أيقونة تطبيق HAKEEM AI' : 'HAKEEM AI App Icon'}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-xl object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#173D5A] dark:text-white truncate">
                      {isAr ? 'بوابة العيادات والأطباء · HAKEEM AI' : 'HAKEEM AI Clinic & Doctor Portal'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {isAr
                        ? 'بيئة عمل سريرية معزولة ومخصصة لتخصصك الطبي'
                        : 'Isolated clinical workspace tailored to your medical specialty'}
                    </div>
                  </div>
                </div>

                {/* Segmented Interactive Auth Mode Selector */}
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setError(null);
                    }}
                    className={`min-h-10 py-2 px-2 sm:px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                      tab === 'login'
                        ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isAr ? 'تسجيل الدخول' : 'Sign In'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setError(null);
                    }}
                    className={`min-h-10 py-2 px-2 sm:px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                      tab === 'register'
                        ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isAr ? 'إنشاء عيادة جديدة' : 'Create Clinic'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('demo');
                      setError(null);
                    }}
                    className={`min-h-10 py-2 px-2 sm:px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                      tab === 'demo'
                        ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isAr ? 'العرض الحي' : 'Live Demo'}
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mb-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-[#DC5252] dark:text-red-300 font-medium"
                  >
                    {error}
                  </div>
                )}

                {tab === 'login' && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-xl font-bold text-[#173D5A] dark:text-white">
                        {isAr ? 'الدخول إلى مساحة عمل العيادة' : 'Sign in to Clinic Workspace'}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {isAr
                          ? 'استخدم حساب Google المعتمد أو البريد الوظيفي للوصول الآمن إلى عيادتك.'
                          : 'Sign in with Google or your clinic staff credentials.'}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogleLogin}
                      className="w-full min-h-11 py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-white flex items-center justify-center gap-2.5 transition-colors"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#38989E] shrink-0" />
                      <span className="whitespace-nowrap truncate">
                        {isAr ? 'الدخول السريع بحساب Google' : 'Continue with Google'}
                      </span>
                    </button>

                    <div className="relative flex items-center py-1">
                      <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                      <span className="mx-3 text-xs text-slate-400 whitespace-nowrap">
                        {isAr ? 'أو بالبريد الإلكتروني وكلمة المرور' : 'or staff email'}
                      </span>
                      <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                    </div>

                    <form onSubmit={handlePasswordLogin} className="space-y-4">
                      <div>
                        <label
                          htmlFor="login-email"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          {isAr ? 'البريد الإلكتروني الوظيفي' : 'Staff Email'}
                        </label>
                        <div className="relative" dir="ltr">
                          <Mail className="w-4 h-4 text-slate-400 absolute top-3.5 right-3.5 pointer-events-none" />
                          <input
                            id="login-email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="doctor@drhakeemai.com"
                            className="w-full min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3.5 pr-10 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4DB7BD]"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="login-password"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          {isAr ? 'كلمة المرور' : 'Password'}
                        </label>
                        <div className="relative" dir="ltr">
                          <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 right-3.5 pointer-events-none" />
                          <input
                            id="login-password"
                            type="password"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3.5 pr-10 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4DB7BD]"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full min-h-11 py-2.5 px-4 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        {loading
                          ? isAr
                            ? 'جاري التحقق...'
                            : 'Signing in...'
                          : isAr
                          ? 'تسجيل الدخول للعيادة'
                          : 'Sign In'}
                      </button>
                    </form>
                  </div>
                )}

                {tab === 'register' && (
                  <form onSubmit={handleRegisterClinic} className="space-y-3.5">
                    <div>
                      <h2 className="text-xl font-bold text-[#173D5A] dark:text-white">
                        {isAr ? 'تأسيس عيادة أو مركز طبي مستقل' : 'Launch Your Clinic Workspace'}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {isAr
                          ? 'اختر تخصص عيادتك ليتم عزل وتخصيص النماذج السريرية والحاسبات وأدوات الذكاء الطبي لتخصصك فقط.'
                          : 'Select your medical specialty to isolate clinical forms, calculators, and AI tools exclusively to your practice.'}
                      </p>
                    </div>

                    {/* Practice Mode Selector: Single-Specialty Solo Clinic vs Multi-Specialty Medical Center */}
                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {isAr ? 'نوع المنشأة الطبية' : 'Practice Structure'}
                      </span>
                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                        <button
                          type="button"
                          aria-pressed={practiceMode === 'SINGLE_SPECIALTY'}
                          onClick={() => {
                            setPracticeMode('SINGLE_SPECIALTY');
                            setAdditionalSpecialtyCodes([]);
                          }}
                          className={`min-h-9 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                            practiceMode === 'SINGLE_SPECIALTY'
                              ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {isAr ? 'عيادة تخصص واحد مستقل' : 'Single-Specialty Clinic'}
                        </button>
                        <button
                          type="button"
                          aria-pressed={practiceMode === 'MULTI_SPECIALTY'}
                          onClick={() => setPracticeMode('MULTI_SPECIALTY')}
                          className={`min-h-9 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                            practiceMode === 'MULTI_SPECIALTY'
                              ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {isAr ? 'مركز طبي متعدد التخصصات' : 'Multi-Specialty Center'}
                        </button>
                      </div>
                    </div>

                    {/* Primary Medical Specialty Selector */}
                    <div>
                      <label
                        htmlFor="reg-primary-specialty"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        {isAr
                          ? practiceMode === 'SINGLE_SPECIALTY'
                            ? 'تخصص العيادة الطبي *'
                            : 'التخصص الطبي الأساسي للمركز *'
                          : 'Primary Medical Specialty *'}
                      </label>
                      <div className="relative">
                        <select
                          id="reg-primary-specialty"
                          required
                          value={primarySpecialtyCode}
                          onChange={(e) =>
                            handlePrimarySpecialtyChange(e.target.value as MedicalSpecialtyCode)
                          }
                          className="w-full min-h-10 appearance-none rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 pe-9 py-2 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4DB7BD]"
                        >
                          {SPECIALTY_SHOWCASE.map((item) => (
                            <option key={item.code} value={item.code}>
                              {isAr ? item.nameAr : item.nameEn}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute top-3 end-3" />
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {practiceMode === 'SINGLE_SPECIALTY'
                          ? isAr
                            ? `تفعيل حصري لتخصص ${
                                SPECIALTY_SHOWCASE.find((s) => s.code === primarySpecialtyCode)?.nameAr ?? ''
                              } وإخفاء أدوات التخصصات الأخرى تلقائياً.`
                            : `Strictly isolates all forms and AI tools to ${
                                SPECIALTY_SHOWCASE.find((s) => s.code === primarySpecialtyCode)?.nameEn ?? ''
                              }.`
                          : isAr
                          ? 'حدد التخصصات الإضافية العاملة في المركز الطبي أدناه:'
                          : 'Select the additional specialties operating in your medical center:'}
                      </p>
                    </div>

                    {/* Additional Specialties Multi-Select (Only for Multi-Specialty Centers) */}
                    {practiceMode === 'MULTI_SPECIALTY' && (
                      <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-semibold">
                            {isAr ? 'التخصصات الإضافية للمركز' : 'Additional Center Specialties'}
                          </span>
                          <span className="font-mono tabular-nums">
                            {1 + additionalSpecialtyCodes.length} / 12
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pe-1">
                          {SPECIALTY_SHOWCASE.filter(
                            (item) => item.code !== primarySpecialtyCode,
                          ).map((item) => {
                            const selected = additionalSpecialtyCodes.includes(item.code);
                            return (
                              <button
                                key={item.code}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => toggleAdditionalSpecialty(item.code)}
                                className={`min-h-8 px-2.5 py-1.5 rounded-lg border text-start text-[11px] font-medium transition-colors truncate ${
                                  selected
                                    ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950 dark:border-[#4DB7BD]'
                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#4DB7BD]'
                                }`}
                              >
                                {isAr ? item.nameAr : item.nameEn}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="reg-clinic-ar"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {isAr ? 'اسم العيادة (عربي)' : 'Clinic Name (Arabic)'}
                        </label>
                        <input
                          id="reg-clinic-ar"
                          type="text"
                          required
                          value={clinicNameAr}
                          onChange={(e) => setClinicNameAr(e.target.value)}
                          placeholder="عيادة الشفاء التخصصية"
                          className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="reg-clinic-en"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {isAr ? 'الاسم الإنجليزي' : 'Clinic Name (English)'}
                        </label>
                        <input
                          id="reg-clinic-en"
                          type="text"
                          value={clinicNameEn}
                          onChange={(e) => setClinicNameEn(e.target.value)}
                          placeholder="Al-Shifa Medical Clinic"
                          className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="reg-owner"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {isAr ? 'اسم مالك / مدير العيادة' : 'Owner Full Name'}
                        </label>
                        <input
                          id="reg-owner"
                          type="text"
                          required
                          value={ownerName}
                          onChange={(e) => setOwnerName(e.target.value)}
                          placeholder="د. محمد عبد الله"
                          className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="reg-phone"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {isAr ? 'رقم الهاتف' : 'Phone Number'}
                        </label>
                        <input
                          id="reg-phone"
                          type="tel"
                          required
                          value={regPhone}
                          onChange={(e) => setRegPhone(e.target.value)}
                          placeholder="01012345678"
                          className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="reg-email"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {isAr ? 'البريد الإلكتروني الرسمي' : 'Email'}
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="owner@clinic.com"
                          className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="reg-currency"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {isAr ? 'العملة' : 'Currency'}
                        </label>
                        <select
                          id="reg-currency"
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value)}
                          className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="EGP">EGP (ج.م)</option>
                          <option value="SAR">SAR (ر.س)</option>
                          <option value="AED">AED (د.إ)</option>
                          <option value="USD">USD ($)</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reg-password"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        {isAr ? 'كلمة المرور (8 أحرف على الأقل)' : 'Password (min 8 chars)'}
                      </label>
                      <input
                        id="reg-password"
                        type="password"
                        required
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-11 py-2.5 px-4 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      {loading
                        ? isAr
                          ? 'جاري إنشاء العيادة...'
                          : 'Provisioning Clinic...'
                        : isAr
                        ? 'إنشاء العيادة والبدء فوراً'
                        : 'Create Clinic Workspace'}
                    </button>
                  </form>
                )}

                {tab === 'demo' && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold text-[#173D5A] dark:text-white">
                        {isAr
                          ? 'معاينة الصلاحيات وعزل العيادات [DEMO]'
                          : 'Explore Live RBAC & Tenant Isolation [DEMO]'}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {isAr
                          ? 'جميع الحسابات أدناه معزولة ومميزة بعلامة DEMO على قاعدة بيانات PostgreSQL دون أي بيانات مرضى حقيقية.'
                          : 'All demo accounts run against isolated PostgreSQL DEMO tenants with synthetic records.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLaunch('CLINIC_OWNER', 'hakeem-demo-center')}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                          <Building2 className="w-4 h-4 text-[#38989E] shrink-0" />
                          <span>{isAr ? 'مالك العيادة [DEMO]' : 'Clinic Owner [DEMO]'}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isAr
                            ? 'مركز حكيم التخصصي · صلاحيات شاملة للعيادة'
                            : 'Full clinic operations, staff, and analytics'}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLaunch('DOCTOR', 'hakeem-demo-center')}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                          <Stethoscope className="w-4 h-4 text-[#38989E] shrink-0" />
                          <span>{isAr ? 'طبيبة استشارية [DEMO]' : 'Consultant Doctor [DEMO]'}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isAr
                            ? 'السجل الطبي EMR · الوصفات · المساعد السريري'
                            : 'Patient EMR, prescriptions, and clinical AI'}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLaunch('ACCOUNTANT', 'hakeem-demo-center')}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                          <UserCheck className="w-4 h-4 text-[#22A06B] shrink-0" />
                          <span>{isAr ? 'محاسب مالي [DEMO]' : 'Accountant [DEMO]'}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isAr
                            ? 'الفواتير والمدفوعات فقط (معزول عن السجل الطبي)'
                            : 'Invoices & ledger only (blocked from confidential EMR)'}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLaunch('SUPER_ADMIN', 'hakeem-demo-center')}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                          <ShieldCheck className="w-4 h-4 text-[#E6A23C] shrink-0" />
                          <span>{isAr ? 'مدير المنصة SaaS [DEMO]' : 'SaaS Super Admin [DEMO]'}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isAr
                            ? 'إدارة العيادات والباقات والاشتراكات'
                            : 'Platform tenants, plans, and subscriptions'}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleDemoLaunch('CLINIC_OWNER', 'nile-cardio-demo')}
                        className="sm:col-span-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                          <PlayCircle className="w-4 h-4 text-[#38989E] shrink-0" />
                          <span>
                            {isAr
                              ? 'عيادة النيل للقلب [DEMO-2 — اختبار عزل البيانات بين العيادات]'
                              : 'Nile Cardiology Clinic [DEMO-2 — Multi-Tenant Isolation Proof]'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isAr
                            ? 'عيادة ثانية مستقلة تماماً للتحقق من عدم ظهور مرضى أو فواتير العيادة الأولى'
                            : 'Independent second clinic proving zero cross-tenant patient or invoice leakage'}
                        </p>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {isAr
                    ? 'تحقق خادمي من الصلاحيات · سجل تدقيق نشط'
                    : 'Server-side RBAC · Audit logging active'}
                </span>
                <span>{isAr ? 'اتصال مشفر TLS/HTTPS' : 'Encrypted TLS/HTTPS'}</span>
              </div>
            </div>
          </div>

          {/* Full-Width 4-Column Quantified Operational Proof Strip */}
          <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
            <div className="space-y-1">
              <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#173D5A] dark:text-white">
                12
              </div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {isAr ? 'تخصصاً طبياً مستقلاً' : 'Clinical Specialty Suites'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'نماذج كشف وحاسبات طبية مدمجة لكل تخصص'
                  : 'Tailored EMR schemas and clinical calculators'}
              </div>
            </div>

            <div className="space-y-1">
              <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#173D5A] dark:text-white">
                62
              </div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {isAr ? 'جدول بيانات علائقي معزول' : 'Isolated Relational Tables'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'عزل Multi-Tenant صارم على PostgreSQL'
                  : 'Strict tenant_id scoping in Cloud SQL PostgreSQL'}
              </div>
            </div>

            <div className="space-y-1">
              <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#173D5A] dark:text-white">
                9
              </div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {isAr ? 'أدوار وظيفية وطبية' : 'Clinical & Staff RBAC Roles'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'فصل دقيق بين السجل الطبي السري والحسابات المالية'
                  : 'Separates confidential EMR from financial billing'}
              </div>
            </div>

            <div className="space-y-1">
              <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#38989E] dark:text-[#8CE6EC]">
                &lt; 60s
              </div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {isAr ? 'لتأسيس عيادتك السحابية' : 'Clinic Workspace Provisioning'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'تشمل الفرع الرئيسي وتجربة مجانية 14 يوماً'
                  : 'Includes main branch setup and 14-day Free Trial'}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: ASYMMETRIC BENTO CAPABILITIES ARCHITECTURE */}
        <section
          id="capabilities"
          aria-labelledby="capabilities-heading"
          className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 py-14 lg:py-20"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                {isAr
                  ? 'البنية التشغيلية والسريرية · HAKEEM CORE'
                  : 'Clinical & Operational Architecture · HAKEEM CORE'}
              </div>
              <h2
                id="capabilities-heading"
                className="text-2xl sm:text-3xl font-bold text-[#173D5A] dark:text-white"
              >
                {isAr
                  ? 'دورة عمل طبية وإدارية مترابطة من لحظة الحجز حتى اعتماد الخطة العلاجية'
                  : 'One Cohesive Clinical & Financial Workflow from Check-In to Discharge'}
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                {isAr
                  ? 'صُمم نظام حكيم ليُلغي التشتت بين برامج المواعيد المنفصلة وملفات المرضى الورقية وجداول المحاسبة التقليدية، عبر قاعدة بيانات موحدة تربط قرار الطبيب بالفوترة والصيدلية والمختبر تلقائياً.'
                  : 'Replace disconnected booking tools, paper charts, and manual spreadsheets with a unified medical record that connects doctor orders directly to pharmacy stock, lab requisitions, and itemized billing.'}
              </p>
            </div>

            {/* Asymmetric Bento Grid (2-col marquee + 1-col companion cards) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* 01. Marquee Span-2 Card */}
              <article className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FA] dark:bg-slate-900 p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-7 space-y-3">
                  <div className="font-mono tabular-nums text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                    {isAr ? '01 · السجل الطبي الموحد' : '01 · Longitudinal Patient EMR'}
                  </div>
                  <h3 className="text-xl font-bold text-[#173D5A] dark:text-white">
                    {isAr
                      ? '01. ملف طبي إلكتروني شامل وخط زمني طولي لكل مريض'
                      : '01. Unified Electronic Medical Record & Patient Health Timeline'}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isAr
                      ? 'يعرض الخط الزمني للمريض جميع الزيارات السابقة، العلامات الحيوية، الحساسية الدوائية، الأمراض المزمنة، الوصفات الطبية القابلة للطباعة برمز تحقق، ونتائج المختبر والأشعة في شاشة واحدة واضحة.'
                      : 'View every historical visit, vital sign trajectory, drug allergy, chronic condition, printable prescription, lab panel, and imaging study on one chronological patient timeline.'}
                  </p>
                  <div className="pt-2 text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'توثيق صوتي سريري مهيكل SOAP · تنبيهات حساسية وتداخل دوائي · طباعة روشتة معتمدة'
                      : 'Voice-to-SOAP Clinical Scribe · Allergy Warnings · Verified Printable Prescriptions'}
                  </div>
                </div>

                <div className="md:col-span-5 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 aspect-[16/10] bg-slate-200 dark:bg-slate-800">
                  {!emrImgFailed ? (
                    <img
                      src="/src/assets/images/landing_emr_workstation_1798493424934.jpg"
                      alt={
                        isAr
                          ? 'مكتب استشارة طبية حديث يعرض المؤشرات الحيوية والسجل الطبي الإلكتروني'
                          : 'Modern physician consultation desk showing patient EMR analytics'
                      }
                      referrerPolicy="no-referrer"
                      onError={() => setEmrImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#173D5A] to-[#38989E]" />
                  )}
                </div>
              </article>

              {/* 02. Span-1 Card */}
              <article className="lg:col-span-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FA] dark:bg-slate-900 p-6 sm:p-8 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="font-mono tabular-nums text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                    {isAr ? '02 · المواعيد والطوابير' : '02 · Conflict-Free Scheduling'}
                  </div>
                  <h3 className="text-xl font-bold text-[#173D5A] dark:text-white">
                    {isAr
                      ? '02. جدولة مواعيد تمنع تضارب أوقات الأطباء والفروع'
                      : '02. Smart Scheduling with Automatic Overlap Prevention'}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isAr
                      ? 'يتحقق الخادم تلقائياً من جدول كل طبيب وفرع قبل تثبيت الحجز لمنع أي تداخل زمني، مع إدارة قائمة الانتظار وحالات الحضور والإلغاء لحظياً.'
                      : 'Server-validated time-slot locking prevents double-booking across doctors and branches while tracking live waiting-room queues.'}
                  </p>
                </div>
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'تقويم يومي وأسبوعي · حالات انتظار وكشف مكتمل · دعم تعدد الفروع'
                    : 'Daily & Weekly Views · Walk-In Queue · Multi-Branch Filtering'}
                </div>
              </article>

              {/* 03. Span-1 Card */}
              <article className="lg:col-span-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FA] dark:bg-slate-900 p-6 sm:p-8 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="font-mono tabular-nums text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                    {isAr ? '03 · الدورة المالية والمخزون' : '03 · Billing & Pharmacy Stock'}
                  </div>
                  <h3 className="text-xl font-bold text-[#173D5A] dark:text-white">
                    {isAr
                      ? '03. محاسبة وفواتير مفصلة مربوطة بالخطة العلاجية والصيدلية'
                      : '03. Transactional Billing, Expenses & Pharmacy Inventory'}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isAr
                      ? 'إصدار فواتير مفصلة بالبنود والضرائب والخصومات، تسجيل الدفعات الجزئية والكاملة، متابعة مصروفات العيادة وصافي الربح، وتنبيهات نقص مخزون الأدوية.'
                      : 'Generate itemized invoices directly from clinical procedures, record partial or full payments, monitor clinic net profit, and track pharmacy stock thresholds.'}
                  </p>
                </div>
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'دعم عملات EGP / SAR / AED / USD · تقارير إيرادات 12 شهراً'
                    : 'Multi-Currency EGP / SAR / AED / USD · 12-Month Revenue Analytics'}
                </div>
              </article>

              {/* 04. Span-2 Card */}
              <article className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FA] dark:bg-slate-900 p-6 sm:p-8 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="font-mono tabular-nums text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                    {isAr
                      ? '04 · حوكمة الذكاء الاصطناعي والتصوير الطبي'
                      : '04 · Governed Clinical AI & Diagnostic Imaging'}
                  </div>
                  <h3 className="text-xl font-bold text-[#173D5A] dark:text-white">
                    {isAr
                      ? '04. ذكاء اصطناعي طبي مسؤول يدعم قرار الطبيب ولا يستبدله'
                      : '04. Responsible Clinical Decision Support with Mandatory Physician Sign-Off'}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isAr
                      ? 'تُحفظ جميع صور الأشعة والصور السريرية الأصلية بنسخة غير قابلة للتعديل، وتُفصل مخرجات المحاكاة التجميلية في سجل مستقل بعلامة مائية إلزامية وموافقة المريض، ولا يُعتمد أي تقرير أو خطة علاجية في ملف المريض إلا بمراجعة الطبيب المختص.'
                      : 'Original diagnostic radiographs and clinical photos remain immutable. Aesthetic simulations are isolated with mandatory watermarks and consent tracking, and every AI report requires explicit clinician review.'}
                  </p>
                </div>
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {isAr
                      ? 'مقارنة الأصلية بالمشروحة جنباً إلى جنب · سجل حوكمة لكل طلب ذكاء اصطناعي'
                      : 'Side-by-Side Original vs Annotated ROI · Full AI Governance Audit Trail'}
                  </span>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      handleDemoLaunch('DOCTOR', 'hakeem-demo-center', {
                        section: 'ai',
                        specialtyCode: 'INTERNAL_MEDICINE',
                      })
                    }
                    className="font-semibold text-[#173D5A] dark:text-[#8CE6EC] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <span>
                      {isAr ? 'جرب مركز الذكاء الطبي الآن' : 'Try AI Medical Center Live'}
                    </span>
                    <DirectionalArrow className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* SECTION 3: INTERACTIVE 12-SPECIALTY CLINICAL HUB */}
        <section
          id="specialties"
          aria-labelledby="specialties-heading"
          className="py-14 lg:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8"
        >
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2.5">
              <div className="text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                {isAr
                  ? 'وحدات سريرية متخصصة · 12 تخصصاً طبياً'
                  : 'Modular Clinical Workbenches · 12 Medical Specialties'}
              </div>
              <h2
                id="specialties-heading"
                className="text-2xl sm:text-3xl font-bold text-[#173D5A] dark:text-white"
              >
                {isAr
                  ? 'اختر تخصص عيادتك لمعاينة الأدوات والحاسبات السريرية المخصصة له'
                  : 'Select Your Medical Specialty to Inspect Its Clinical Workbench'}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md">
              {isAr
                ? 'يمكن للعيادة الواحدة تفعيل تخصص منفرد أو تشغيل مركز طبي متعدد التخصصات تحت سقف واحد.'
                : 'Activate a single specialty for a focused clinic or combine all 12 inside a multi-specialty medical center.'}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Interactive 12-Specialty Selector Buttons */}
            <div
              role="tablist"
              aria-label={isAr ? 'قائمة التخصصات الطبية' : 'Medical Specialties List'}
              className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5"
            >
              {SPECIALTY_SHOWCASE.map((spec, idx) => {
                const isSelected = spec.code === selectedSpecialty.code;
                return (
                  <button
                    key={spec.code}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedSpecialtyCode(spec.code)}
                    className={`min-h-12 px-3.5 py-3 rounded-xl border text-start transition-colors flex flex-col justify-between ${
                      isSelected
                        ? 'bg-[#173D5A] text-white border-[#173D5A]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD]'
                    }`}
                  >
                    <span
                      className={`font-mono tabular-nums text-[11px] ${
                        isSelected ? 'text-[#8CE6EC]' : 'text-slate-400'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold truncate mt-0.5">
                      {isAr ? spec.nameAr : spec.nameEn}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Live Selected Specialty Blueprint Card */}
            <div
              role="tabpanel"
              className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between gap-6"
            >
              <div className="space-y-5">
                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                  <span className="font-mono tabular-nums font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                    {selectedSpecialty.code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {isAr
                      ? 'نموذج فحص سريري مهيكل + مساعد ذكاء اصطناعي متخصص'
                      : 'Structured Clinical Exam + Calibrated AI Assistant'}
                  </span>
                </div>

                <div>
                  <h3 className="text-2xl font-bold text-[#173D5A] dark:text-white">
                    {isAr ? selectedSpecialty.nameAr : selectedSpecialty.nameEn}
                  </h3>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed mt-2">
                    {isAr ? selectedSpecialty.summaryAr : selectedSpecialty.summaryEn}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#173D5A] dark:text-slate-200">
                      {isAr ? 'أدوات الفحص والتوثيق السريري' : 'Clinical Charting & Workflows'}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {isAr ? selectedSpecialty.clinicalToolsAr : selectedSpecialty.clinicalToolsEn}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#173D5A] dark:text-slate-200">
                      {isAr
                        ? 'الحاسبات والمقاييس الطبية المدمجة'
                        : 'Built-In Clinical Calculators'}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {isAr ? selectedSpecialty.calculatorsAr : selectedSpecialty.calculatorsEn}
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'متصل مباشرة بالملف الطبي للمريض والفوترة والوصفات'
                    : 'Directly linked to patient EMR timeline, prescriptions, and invoicing'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPracticeMode('SINGLE_SPECIALTY');
                      handlePrimarySpecialtyChange(selectedSpecialty.code);
                      scrollToPortalTab('register', 'reg-clinic-ar');
                    }}
                    className="min-h-10 px-3.5 py-2 rounded-xl border border-[#173D5A]/30 dark:border-[#4DB7BD]/50 text-[#173D5A] dark:text-[#8CE6EC] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    {isAr
                      ? `إنشاء حساب ${selectedSpecialty.nameAr}`
                      : `Create ${selectedSpecialty.nameEn} Account`}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      handleDemoLaunch('CLINIC_OWNER', 'hakeem-demo-center', {
                        section: 'ai',
                        specialtyCode: selectedSpecialty.code,
                        dentalSubMode:
                          selectedSpecialty.code === 'DENTISTRY' ? 'FDI_CHART_PLANNER' : undefined,
                      })
                    }
                    className="min-h-10 px-4 py-2 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <span>
                      {isAr
                        ? `تشغيل وحدة ${selectedSpecialty.nameAr} مباشرة`
                        : `Launch ${selectedSpecialty.nameEn} Workbench`}
                    </span>
                    <DirectionalArrow className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: FLAGSHIP HAKEEM DENTAL AI 4-PILLAR SPOTLIGHT */}
        <section
          id="dental-suite"
          aria-labelledby="dental-heading"
          className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 py-14 lg:py-20"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-5 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#173D5A] flex flex-col justify-between">
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-800">
                {!dentalImgFailed ? (
                  <img
                    src="/src/assets/images/landing_dental_digital_suite_1798493425331.jpg"
                    alt={
                      isAr
                        ? 'عيادة طب وتقويم أسنان رقمية حديثة مزودة بشاشة تخطيط الأسنان ثلاثي الأبعاد'
                        : 'State-of-the-art digital dentistry and orthodontics suite with 3D dental arch monitor'
                    }
                    referrerPolicy="no-referrer"
                    onError={() => setDentalImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#173D5A] to-[#102B40]" />
                )}
              </div>
              <div className="p-6 sm:p-7 text-white space-y-2.5">
                <div className="text-xs text-[#8CE6EC] font-semibold">
                  HAKEEM Dental AI · 4 Integrated Studios
                </div>
                <h2 id="dental-heading" className="text-2xl font-bold leading-snug">
                  {isAr
                    ? 'منظومة طب الأسنان الرقمي والتجميلي وتقويم الأسنان في مكان واحد'
                    : 'Complete Digital Dentistry, Radiograph ROI & Orthodontic Suite'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                  {isAr
                    ? 'تجمع عيادات ومراكز الأسنان بين التخطيط السريري الدقيق على مخطط FDI لـ 32 سناً والمحاكاة البصرية التجميلية وتوليد الفواتير المفصلة بضغطة واحدة.'
                    : 'Unify 32-tooth FDI clinical charting, side-by-side dental X-ray inspection, aesthetic smile simulation, and automated treatment-phase invoicing.'}
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(
                [
                  {
                    num: '01',
                    mode: 'SMILE_STUDIO' as DentalSubMode,
                    titleAr: '01. تصميم الابتسامة التجميلي (AI Smile Design)',
                    titleEn: '01. AI Smile Design Studio',
                    descAr:
                      'محاكاة تبييض الأسنان، الفينير، إغلاق الفراغات، وتجميل اللثة مع شريط مقارنة تفاعلي Before/After وحفظ الصورة الأصلية محمية.',
                    descEn:
                      'Simulate whitening, veneers, and diastema closure with an interactive Before/After slider while preserving unmodified clinical originals.',
                  },
                  {
                    num: '02',
                    mode: 'DENTAL_XRAY_AI' as DentalSubMode,
                    titleAr: '02. تحليل أشعة الأسنان (Dental X-Ray AI)',
                    titleEn: '02. Dental X-Ray & CBCT Review',
                    descAr:
                      'رفع ومراجعة أشعة Panoramic وPeriapical وBitewing وCBCT في وضع مقارنة جنباً إلى جنب بين الأشعة الأصلية والمشروحة بمناطق الاهتمام.',
                    descEn:
                      'Inspect Panoramic, Periapical, Bitewing, and CBCT studies side-by-side with ROI bounding boxes and structured diagnostic notes.',
                  },
                  {
                    num: '03',
                    mode: 'FDI_CHART_PLANNER' as DentalSubMode,
                    titleAr: '03. مخطط الأسنان FDI لـ 32 سناً والخطة العلاجية',
                    titleEn: '03. 32-Tooth FDI Chart & Costing',
                    descAr:
                      'تحديد حالة كل سن (تسوس، عصب، زراعة، تاج، خلع) وبناء مراحل العلاج بتقدير التكلفة وتصديرها مباشرة كفاتورة مفصلة لقسم المحاسبة.',
                    descEn:
                      'Chart tooth-level clinical findings across all 32 FDI teeth, stage procedures with transparent pricing, and issue itemized accounting invoices.',
                  },
                  {
                    num: '04',
                    mode: 'ORTHO_SIMULATION' as DentalSubMode,
                    titleAr: '04. محاكاة تقويم الأسنان (Orthodontic Simulation)',
                    titleEn: '04. AI Orthodontic IPR Simulation',
                    descAr:
                      'عرض تفاعلي لقوس الأسنان مع مؤشرات برد المسافات البينية IPR بالمليمتر، شريط تقدم مراحل القوالب، ومقارنة متعددة الزوايا قبل وبعد.',
                    descEn:
                      'Visualize arch alignment stages with interproximal reduction (IPR) millimeter markers, aligner step scrubbing, and multi-angle Before/After views.',
                  },
                ] as const
              ).map((pillar) => (
                <div
                  key={pillar.mode}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FA] dark:bg-slate-900 p-6 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="font-mono tabular-nums text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                      {pillar.num} · HAKEEM DENTAL
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-[#173D5A] dark:text-white">
                      {isAr ? pillar.titleAr : pillar.titleEn}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {isAr ? pillar.descAr : pillar.descEn}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      handleDemoLaunch('CLINIC_OWNER', 'hakeem-demo-center', {
                        section: 'ai',
                        specialtyCode: 'DENTISTRY',
                        dentalSubMode: pillar.mode,
                      })
                    }
                    className="self-start text-xs font-semibold text-[#173D5A] dark:text-[#8CE6EC] hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>{isAr ? 'فتح الأستوديو مباشرة' : 'Open Studio Live'}</span>
                    <DirectionalArrow className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 5: SECURITY GOVERNANCE, FAQ & FINAL CONVERSION */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="py-14 lg:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#38989E] dark:text-[#8CE6EC]">
                {isAr
                  ? 'الأمان الطبي والأسئلة الشائعة'
                  : 'Clinical Security & Frequently Asked Questions'}
              </div>
              <h2
                id="faq-heading"
                className="text-2xl sm:text-3xl font-bold text-[#173D5A] dark:text-white"
              >
                {isAr
                  ? 'إجابات واضحة لأصحاب العيادات ومديري المراكز الطبية'
                  : 'Clear Answers for Clinic Owners & Medical Directors'}
              </h2>
            </div>

            <div className="space-y-3">
              {FAQ_ITEMS.map((item, idx) => (
                <details
                  key={idx}
                  open={idx === 0}
                  className="group bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5"
                >
                  <summary className="list-none cursor-pointer flex items-center justify-between gap-4 text-sm sm:text-base font-semibold text-[#173D5A] dark:text-white">
                    <span>{isAr ? item.qAr : item.qEn}</span>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isAr ? item.aAr : item.aEn}
                  </p>
                </details>
              ))}
            </div>
          </div>

          {/* Adjacent Conversion Call-to-Action Card */}
          <div className="lg:col-span-5 bg-[#173D5A] text-white rounded-2xl p-6 sm:p-8 space-y-5">
            <div className="text-xs text-[#8CE6EC] font-semibold">
              {isAr ? 'جاهز للعمل الفوري · drhakeemai.com' : 'Production Ready · drhakeemai.com'}
            </div>
            <h3 className="text-2xl font-bold leading-snug">
              {isAr
                ? 'ابدأ تشغيل عيادتك اليوم على بنية سحابية مصممة للقطاع الطبي الحديث'
                : 'Launch Your Clinic Today on Cloud Infrastructure Built for Modern Healthcare'}
            </h3>
            <p className="text-sm text-slate-200 leading-relaxed">
              {isAr
                ? 'أنشئ مساحة عمل مستقلة لعيادتك خلال أقل من دقيقة، أضف الأطباء وطاقم الاستقبال والمحاسبة بصلاحيات محددة، أو جرب النظام بالكامل الآن عبر البيئة التجريبية الحية.'
                : 'Provision an isolated clinic tenant in under a minute, invite doctors, receptionists, and accountants with role-scoped permissions, or explore the full live demo right now.'}
            </p>
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => scrollToPortalTab('register', 'reg-clinic-ar')}
                className="min-h-11 px-5 py-2.5 rounded-xl bg-white text-[#173D5A] hover:bg-slate-100 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
              >
                {isAr ? 'تأسيس عيادة جديدة مجاناً' : 'Create Free Clinic Workspace'}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoLaunch('CLINIC_OWNER', 'hakeem-demo-center')}
                className="min-h-11 px-4 py-2.5 rounded-xl border border-white/30 hover:bg-white/10 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {isAr ? 'تشغيل العرض الفوري' : 'Launch Instant Demo'}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* QUIET EDITORIAL FOOTER */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2.5">
            <img
              src="/logo.png"
              alt={isAr ? 'شعار HAKEEM AI' : 'HAKEEM AI Logo'}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg object-contain shrink-0"
            />
            <span className="font-bold text-[#173D5A] dark:text-white">
              {isAr ? 'HAKEEM AI · نظام حكيم الذكي' : 'HAKEEM AI Healthcare Cloud'}
            </span>
            <span aria-hidden="true">·</span>
            <span>drhakeemai.com</span>
            <span aria-hidden="true">·</span>
            <span>
              {isAr
                ? 'الأدوات الذكية مخصصة لدعم القرار الطبي تحت إشراف الطبيب المختص'
                : 'Clinical AI tools provide physician decision support under licensed medical supervision'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a href="#portal" className="hover:text-[#173D5A] dark:hover:text-white transition-colors">
              {isAr ? 'بوابة الدخول' : 'Portal'}
            </a>
            <a
              href="#capabilities"
              className="hover:text-[#173D5A] dark:hover:text-white transition-colors"
            >
              {isAr ? 'المنظومة' : 'Capabilities'}
            </a>
            <a
              href="#specialties"
              className="hover:text-[#173D5A] dark:hover:text-white transition-colors"
            >
              {isAr ? 'التخصصات' : 'Specialties'}
            </a>
            <a href="#faq" className="hover:text-[#173D5A] dark:hover:text-white transition-colors">
              {isAr ? 'الأسئلة الشائعة' : 'FAQ'}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
