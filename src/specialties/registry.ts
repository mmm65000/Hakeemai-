import type { MedicalSpecialtyCode, SpecialtyFormFieldSchema } from '../types/hakeem.ts';

export interface SpecialtyTemplateBlueprint {
  code: string;
  titleAr: string;
  titleEn: string;
  category: string;
  chiefComplaintTemplate: string;
  examinationTemplate: string;
  assessmentTemplate: string;
  planTemplate: string;
  structuredDefaults: Record<string, unknown>;
}

export interface SpecialtyModuleBlueprint {
  code: string;
  nameAr: string;
  nameEn: string;
  moduleType:
    | 'DASHBOARD'
    | 'CLINICAL_FORM'
    | 'EXAMINATION_TEMPLATES'
    | 'IMAGING'
    | 'AI_COPILOT'
    | 'VISUAL_SIMULATION'
    | 'REPORT';
  phaseNumber: number;
  requiresValidatedModel: boolean;
  clinicalReadinessStatus:
    | 'ACTIVE_PHASE_1'
    | 'ASSISTIVE_COPILOT_READY'
    | 'PENDING_SPECIALIST_MODEL_VALIDATION';
}

export interface SpecialtyDescriptor {
  code: MedicalSpecialtyCode;
  nameAr: string;
  nameEn: string;
  category: string;
  iconKey: string;
  descriptionAr: string;
  descriptionEn: string;
  defaultDurationMin: number;
  defaultFee: string;
  supportsImaging: boolean;
  supportsVisualSimulation: boolean;
  sortOrder: number;
  formSchema: SpecialtyFormFieldSchema[];
  aiCapabilities: string[];
  defaultTemplates: SpecialtyTemplateBlueprint[];
  modules: SpecialtyModuleBlueprint[];
}

export const FDI_PERMANENT_TEETH: readonly string[] = [
  '18', '17', '16', '15', '14', '13', '12', '11',
  '21', '22', '23', '24', '25', '26', '27', '28',
  '48', '47', '46', '45', '44', '43', '42', '41',
  '31', '32', '33', '34', '35', '36', '37', '38',
];

function buildStandardModules(params: {
  code: MedicalSpecialtyCode;
  nameAr: string;
  nameEn: string;
  supportsImaging: boolean;
  supportsVisualSimulation?: boolean;
  aiImagingToolAr?: string;
  aiImagingToolEn?: string;
}): SpecialtyModuleBlueprint[] {
  const { code, nameAr, nameEn, supportsImaging, supportsVisualSimulation } = params;
  const list: SpecialtyModuleBlueprint[] = [
    {
      code: `${code}_DASHBOARD`,
      nameAr: `لوحة مؤشرات ${nameAr}`,
      nameEn: `${nameEn} Clinical Dashboard`,
      moduleType: 'DASHBOARD',
      phaseNumber: 1,
      requiresValidatedModel: false,
      clinicalReadinessStatus: 'ACTIVE_PHASE_1',
    },
    {
      code: `${code}_CLINICAL_FORM`,
      nameAr: `نموذج الفحص السريري — ${nameAr}`,
      nameEn: `${nameEn} Structured Examination Form`,
      moduleType: 'CLINICAL_FORM',
      phaseNumber: 1,
      requiresValidatedModel: false,
      clinicalReadinessStatus: 'ACTIVE_PHASE_1',
    },
    {
      code: `${code}_TEMPLATES`,
      nameAr: `قوالب الفحص الجاهزة — ${nameAr}`,
      nameEn: `${nameEn} Examination Templates`,
      moduleType: 'EXAMINATION_TEMPLATES',
      phaseNumber: 1,
      requiresValidatedModel: false,
      clinicalReadinessStatus: 'ACTIVE_PHASE_1',
    },
    {
      code: `${code}_REPORTS`,
      nameAr: `السجلات والتقارير التخصصية — ${nameAr}`,
      nameEn: `${nameEn} Clinical Reports`,
      moduleType: 'REPORT',
      phaseNumber: 1,
      requiresValidatedModel: false,
      clinicalReadinessStatus: 'ACTIVE_PHASE_1',
    },
    {
      code: `${code}_CLINICAL_COPILOT`,
      nameAr: `المساعد السريري الذكي — ${nameAr}`,
      nameEn: `${nameEn} Clinical AI Copilot`,
      moduleType: 'AI_COPILOT',
      phaseNumber: code === 'DENTISTRY' ? 3 : 6,
      requiresValidatedModel: false,
      clinicalReadinessStatus: 'ASSISTIVE_COPILOT_READY',
    },
  ];

  if (supportsVisualSimulation) {
    list.push({
      code: `${code}_VISUAL_SIMULATION`,
      nameAr: 'محاكاة وتصميم الابتسامة الذكي (AI Smile Design)',
      nameEn: 'AI Smile Design Visual Simulation',
      moduleType: 'VISUAL_SIMULATION',
      phaseNumber: 3,
      requiresValidatedModel: true,
      clinicalReadinessStatus: 'PENDING_SPECIALIST_MODEL_VALIDATION',
    });
  }

  if (supportsImaging) {
    list.push({
      code: `${code}_IMAGING_AI`,
      nameAr: params.aiImagingToolAr ?? `إدارة وتحليل الصور الطبية — ${nameAr}`,
      nameEn: params.aiImagingToolEn ?? `${nameEn} Medical Imaging & AI Review`,
      moduleType: 'IMAGING',
      phaseNumber: code === 'DENTISTRY' ? 3 : 4,
      requiresValidatedModel: true,
      clinicalReadinessStatus: 'PENDING_SPECIALIST_MODEL_VALIDATION',
    });
  }

  return list;
}

export const MEDICAL_SPECIALTY_REGISTRY: readonly SpecialtyDescriptor[] = [
  // 1. DENTISTRY
  {
    code: 'DENTISTRY',
    nameAr: 'طب وجراحة وتجميل الأسنان',
    nameEn: 'Dentistry',
    category: 'DENTAL_ORAL',
    iconKey: 'Smile',
    descriptionAr: 'مخطط الأسنان التفاعلي FDI، تقييم اللثة، تجميل الابتسامة، والأشعة السنية البانورامية والذروية.',
    descriptionEn: 'Interactive FDI odontogram, periodontal charting, aesthetic smile intake, and dental imaging.',
    defaultDurationMin: 30,
    defaultFee: '650',
    supportsImaging: true,
    supportsVisualSimulation: true,
    sortOrder: 1,
    formSchema: [
      {
        key: 'targetTeeth',
        labelAr: 'الأسنان المستهدفة (مخطط FDI 11–48)',
        labelEn: 'Target Teeth (FDI Chart 11–48)',
        type: 'tooth_selector',
        required: true,
      },
      {
        key: 'procedureCategory',
        labelAr: 'تصنيف الإجراء السني',
        labelEn: 'Dental Procedure Category',
        type: 'select',
        required: true,
        options: [
          { value: 'COMPREHENSIVE_EXAM', labelAr: 'فحص أسنان ولثة شامل', labelEn: 'Comprehensive Oral Exam' },
          { value: 'ENDODONTICS', labelAr: 'علاج الجذور والعصب', labelEn: 'Endodontics / Root Canal' },
          { value: 'RESTORATIVE', labelAr: 'حشوات وترميم تجميلي', labelEn: 'Restorative Composite' },
          { value: 'SMILE_DESIGN_VENEERS', labelAr: 'تجميل الابتسامة وفينير', labelEn: 'Smile Design & Veneers' },
          { value: 'IMPLANTOLOGY', labelAr: 'زراعة الأسنان', labelEn: 'Dental Implantology' },
          { value: 'ORTHODONTICS', labelAr: 'تقويم الأسنان', labelEn: 'Orthodontics' },
          { value: 'PERIODONTICS', labelAr: 'علاج اللثة ودواعم الأسنان', labelEn: 'Periodontics' },
        ],
      },
      {
        key: 'periodontalStatus',
        labelAr: 'حالة اللثة ودواعم الأسنان',
        labelEn: 'Periodontal Status',
        type: 'select',
        options: [
          { value: 'HEALTHY', labelAr: 'لثة سليمة بدون نزف', labelEn: 'Healthy Gingiva' },
          { value: 'GINGIVITIS', labelAr: 'التهاب لثة سطحي', labelEn: 'Mild Gingivitis' },
          { value: 'MODERATE_PERIODONTITIS', labelAr: 'التهاب دواعم متوسط (جيوب 4–5 مم)', labelEn: 'Moderate Periodontitis' },
          { value: 'SEVERE_PERIODONTITIS', labelAr: 'التهاب دواعم متقدم (جيوب >= 6 مم)', labelEn: 'Advanced Periodontitis' },
        ],
      },
      {
        key: 'occlusionClass',
        labelAr: 'تصنيف الإطباق (Angle Class)',
        labelEn: 'Occlusion Classification',
        type: 'select',
        options: [
          { value: 'CLASS_I', labelAr: 'إطباق طبيعي Class I', labelEn: 'Angle Class I' },
          { value: 'CLASS_II', labelAr: 'تراجع سفلي Class II', labelEn: 'Angle Class II' },
          { value: 'CLASS_III', labelAr: 'تقدم سفلي Class III', labelEn: 'Angle Class III' },
          { value: 'CROSSBITE', labelAr: 'عضة معكوسة Crossbite', labelEn: 'Crossbite' },
        ],
      },
      {
        key: 'dmftScore',
        labelAr: 'مؤشر التسوس والفقد والحشو (DMFT)',
        labelEn: 'DMFT Index',
        type: 'number',
        min: 0,
        max: 32,
        unit: 'سن',
      },
      {
        key: 'currentShade',
        labelAr: 'درجة لون الأسنان الحالية (Vita Shade)',
        labelEn: 'Current Tooth Shade',
        type: 'text',
        placeholderAr: 'مثال: A3 أو A2',
        placeholderEn: 'e.g. A3',
      },
      {
        key: 'targetShade',
        labelAr: 'درجة اللون التجميلية المستهدفة',
        labelEn: 'Target Shade',
        type: 'text',
        placeholderAr: 'مثال: B1 أو BL2',
        placeholderEn: 'e.g. B1 / BL2',
      },
      {
        key: 'radiographType',
        labelAr: 'التصوير الإشعاعي السني المطلوب',
        labelEn: 'Required Dental Radiograph',
        type: 'select',
        options: [
          { value: 'NONE', labelAr: 'لا يلزم تصوير إشعاعي حالياً', labelEn: 'None required' },
          { value: 'PERIAPICAL', labelAr: 'أشعة ذروية (Periapical X-Ray)', labelEn: 'Periapical X-Ray' },
          { value: 'BITEWING', labelAr: 'أشعة مجنحة (Bitewing X-Ray)', labelEn: 'Bitewing X-Ray' },
          { value: 'PANORAMIC', labelAr: 'أشعة بانوراما (OPG Panoramic)', labelEn: 'Panoramic OPG' },
          { value: 'CBCT', labelAr: 'أشعة مقطعية ثلاثية الأبعاد (CBCT)', labelEn: '3D CBCT' },
        ],
      },
    ],
    aiCapabilities: [
      'AI Smile Design (محاكاة بصرية غير تشخيصية للابتسامة)',
      'Dental Imaging Review (مراجعة أولية للأشعة السنية بموافقة الطبيب)',
      'Dental Clinical Copilot (مساعد خطط العلاج السني وتلخيص الزيارة)',
    ],
    defaultTemplates: [
      {
        code: 'DENT_COMP_EXAM',
        titleAr: 'فحص أسنان شامل وتقييم صحة اللثة',
        titleEn: 'Comprehensive Dental & Periodontal Exam',
        category: 'DIAGNOSTIC',
        chiefComplaintTemplate: 'مراجعة دورية لفحص الأسنان وتنظيف الجير وحساسية خفيفة مع المشروبات الباردة.',
        examinationTemplate: 'فحص كامل للأسنان واللثة، تراكم جير بسيط خلف القواطع السفلية، نخر سطحي بالميناء في الضرس 36 و 46 بدون ألم عند القرع.',
        assessmentTemplate: 'تسوس سطحي Class I في 36 و 46 مع التهاب لثة سطحي مرتبط بالجير.',
        planTemplate: 'جلسة إزالة الجير وتلميع الأسنان (Scaling & Polishing) متبوعة بحشوات كومبوزيت ضوئية للضرسين 36 و 46.',
        structuredDefaults: {
          targetTeeth: ['36', '46', '31', '41'],
          procedureCategory: 'RESTORATIVE',
          periodontalStatus: 'GINGIVITIS',
          occlusionClass: 'CLASS_I',
          dmftScore: 3,
          currentShade: 'A2',
          targetShade: 'A1',
          radiographType: 'BITEWING',
        },
      },
      {
        code: 'DENT_SMILE_MAKEOVER',
        titleAr: 'استشارة تجميل الابتسامة وفينير القوس العلوي',
        titleEn: 'Aesthetic Smile Design & Veneers Intake',
        category: 'AESTHETIC',
        chiefComplaintTemplate: 'رغبة المريض في تحسين تناسق ولون الأسنان الأمامية العلوية وإغلاق الفراغات البسيطة.',
        examinationTemplate: 'خط الابتسامة متوازن، فراغات بسيطة (Diastema 1.2mm) بين 11 و 21، تلون درجة A3، اللثة سليمة تماماً والإطباق مستقر Class I.',
        assessmentTemplate: 'حالة مناسبة لتصميم ابتسامة رقمي وتجميل القواطع والأنياب العلوية (13–23).',
        planTemplate: 'التقاط صور ابتسامة قياسية، إعداد محاكاة بصرية استرشادية بموافقة المريض، وتحضير قشور خزفية محافظة للأسنان 13 إلى 23.',
        structuredDefaults: {
          targetTeeth: ['13', '12', '11', '21', '22', '23'],
          procedureCategory: 'SMILE_DESIGN_VENEERS',
          periodontalStatus: 'HEALTHY',
          occlusionClass: 'CLASS_I',
          dmftScore: 1,
          currentShade: 'A3',
          targetShade: 'BL2',
          radiographType: 'PANORAMIC',
        },
      },
      {
        code: 'DENT_ENDO_ACUTE',
        titleAr: 'التهاب عصب حاد وخطة علاج جذور',
        titleEn: 'Acute Pulpitis & Endodontic Treatment',
        category: 'ENDODONTICS',
        chiefComplaintTemplate: 'ألم نابض شديد ومستمر في الفك العلوي الأيمن يزداد ليلاً ومع السخونة.',
        examinationTemplate: 'تسوس عميق نافذ للحجرة اللبية في الضرس 16، استجابة مطولة لاختبار الحراري، حساسية بسيطة للقرع العمودي.',
        assessmentTemplate: 'التهاب لب غير عكوس مصحوب بالتهاب رباط ذروي أولي في السن 16 (K04.0).',
        planTemplate: 'أشعة ذروية لتحديد طول القنوات، فتح الحجرة اللبية واستئصال العصب وتنظيف القنوات ثم الحشو النهائي والتتويج الوقائي.',
        structuredDefaults: {
          targetTeeth: ['16'],
          procedureCategory: 'ENDODONTICS',
          periodontalStatus: 'HEALTHY',
          occlusionClass: 'CLASS_I',
          dmftScore: 5,
          radiographType: 'PERIAPICAL',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'DENTISTRY',
      nameAr: 'طب الأسنان',
      nameEn: 'Dentistry',
      supportsImaging: true,
      supportsVisualSimulation: true,
      aiImagingToolAr: 'تحليل الأشعة السنية البانورامية والذروية (Dental Imaging AI)',
      aiImagingToolEn: 'Dental Panoramic & Periapical Imaging AI',
    }),
  },

  // 2. INTERNAL MEDICINE
  {
    code: 'INTERNAL_MEDICINE',
    nameAr: 'الباطنة العامة والغدد الصماء',
    nameEn: 'Internal Medicine',
    category: 'MEDICAL',
    iconKey: 'Stethoscope',
    descriptionAr: 'متابعة الأمراض المزمنة، السكري، ضغط الدم، الغدد الصماء، والتقييم الجهازي الشامل.',
    descriptionEn: 'Chronic disease management, endocrinology, hypertension, and comprehensive systemic review.',
    defaultDurationMin: 20,
    defaultFee: '500',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 2,
    formSchema: [
      {
        key: 'chronicFocus',
        labelAr: 'المحور السريري الرئيسي',
        labelEn: 'Primary Clinical Focus',
        type: 'select',
        required: true,
        options: [
          { value: 'DIABETES_HTN', labelAr: 'السكري وضغط الدم المزمن', labelEn: 'Diabetes & Hypertension' },
          { value: 'THYROID_ENDOCRINE', labelAr: 'اضطرابات الغدة الدرقية والغدد', labelEn: 'Thyroid & Endocrine' },
          { value: 'GASTRO_HEPATIC', labelAr: 'الجهاز الهضمي والكبد', labelEn: 'GI & Hepatology' },
          { value: 'RESPIRATORY_INFECTIOUS', labelAr: 'الجهاز التنفسي والعدوى', labelEn: 'Respiratory & Infectious' },
          { value: 'GENERAL_CHECKUP', labelAr: 'فحص باطني دوري شامل', labelEn: 'General Systemic Review' },
        ],
      },
      {
        key: 'bloodPressureMmHg',
        labelAr: 'ضغط الدم الشرياني',
        labelEn: 'Arterial Blood Pressure',
        type: 'text',
        unit: 'mmHg',
        placeholderAr: '125/80',
        placeholderEn: '125/80',
      },
      {
        key: 'fastingGlucoseMgDl',
        labelAr: 'سكر الدم الصائم / العشوائي',
        labelEn: 'Blood Glucose',
        type: 'number',
        min: 30,
        max: 700,
        unit: 'mg/dL',
      },
      {
        key: 'hba1cPercent',
        labelAr: 'السكر التراكمي HbA1c',
        labelEn: 'HbA1c',
        type: 'number',
        min: 3,
        max: 18,
        step: 0.1,
        unit: '%',
      },
      {
        key: 'systemicAuscultation',
        labelAr: 'فحص الصدر والقلب بالسماعة',
        labelEn: 'Cardiopulmonary Auscultation',
        type: 'text',
        placeholderAr: 'أصوات تنفس طبيعية، نبض منتظم...',
      },
      {
        key: 'abdominalFindings',
        labelAr: 'فحص البطن والكبد والطحال',
        labelEn: 'Abdominal Examination',
        type: 'text',
        placeholderAr: 'البطن لين غير مؤلم، لا توجد ضخامة حشوية...',
      },
    ],
    aiCapabilities: [
      'قراءة وفحص أشعة الصدر وسونار البطن بالذكاء الاصطناعي',
      'التشخيص التفريقي الباطني الذكي مع أكواد ICD-10 وعلامات الخطورة',
      'اقتراح الأدوية وفحص وظائف الكلى والتعارضات الدوائية تلقائياً',
    ],
    defaultTemplates: [
      {
        code: 'INT_DM_HTN_FOLLOWUP',
        titleAr: 'متابعة السكري من النوع الثاني وضغط الدم',
        titleEn: 'Type 2 Diabetes & Hypertension Follow-Up',
        category: 'CHRONIC_CARE',
        chiefComplaintTemplate: 'متابعة دورية لقراءات السكر التراكمي وضغط الدم ومراجعة الجرعات الدوائية.',
        examinationTemplate: 'المريض بوعي كامل، ضغط الدم 134/84، فحص الصدر والقلب سليم، النبض الطرفي بالقدمين محسوس ولا توجد قرح.',
        assessmentTemplate: 'السكري من النوع الثاني تحت تحكم متوسط HbA1c 7.2% مع استقرار نسبي لضغط الدم.',
        planTemplate: 'الاستمرار على Metformin XR مع ضبط الحمية الغذائية، فحص وظائف الكلى والدهون، ومراجعة بعد 8 أسابيع.',
        structuredDefaults: {
          chronicFocus: 'DIABETES_HTN',
          bloodPressureMmHg: '134/84',
          fastingGlucoseMgDl: 132,
          hba1cPercent: 7.2,
          systemicAuscultation: 'أصوات القلب S1+S2 طبيعية، الرئتان صافيتان ثنائياً',
          abdominalFindings: 'البطن لين، غير مؤلم عند الجس، لا توجد ضخامة كبدية',
        },
      },
      {
        code: 'INT_THYROID_EVAL',
        titleAr: 'تقييم قصور الغدة الدرقية وضبط الجرعة',
        titleEn: 'Hypothyroidism Dose Titration Visit',
        category: 'ENDOCRINOLOGY',
        chiefComplaintTemplate: 'إرهاق عام ومراجعة تحليل TSH و Free T4 لضبط جرعة الثيروكسين.',
        examinationTemplate: 'لا يوجد تضخم عقدي محسوس بالغدة الدرقية، نبض 68/دقيقة منتظم، لا يوجد ارتعاش طرفي.',
        assessmentTemplate: 'قصور الغدة الدرقية الأولي (E03.9) مع تحسن تدريجي في مستوى TSH.',
        planTemplate: 'تثبيت جرعة Levothyroxine صباحاً على معدة فارغة وإعادة فحص TSH بعد 6 أسابيع.',
        structuredDefaults: {
          chronicFocus: 'THYROID_ENDOCRINE',
          bloodPressureMmHg: '118/76',
          fastingGlucoseMgDl: 96,
          systemicAuscultation: 'نبض منتظم 68 نبضة/دقيقة، فحص الصدر سليم',
          abdominalFindings: 'فحص البطن طبيعي',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'INTERNAL_MEDICINE',
      nameAr: 'الباطنة العامة',
      nameEn: 'Internal Medicine',
      supportsImaging: true,
    }),
  },

  // 3. DERMATOLOGY
  {
    code: 'DERMATOLOGY',
    nameAr: 'الأمراض الجلدية والديرموسكوب',
    nameEn: 'Dermatology',
    category: 'DERMATOLOGY',
    iconKey: 'ScanFace',
    descriptionAr: 'توصيف الآفات الجلدية، معايير ABCDE للتصبغات، تصنيف البشرة Fitzpatrick، وتوثيق الصور السريرية.',
    descriptionEn: 'Cutaneous lesion morphology, ABCDE pigment evaluation, Fitzpatrick typing, and dermoscopy documentation.',
    defaultDurationMin: 20,
    defaultFee: '550',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 3,
    formSchema: [
      {
        key: 'fitzpatrickType',
        labelAr: 'نمط البشرة الضوئي (Fitzpatrick)',
        labelEn: 'Fitzpatrick Skin Phototype',
        type: 'select',
        required: true,
        options: [
          { value: 'TYPE_I_II', labelAr: 'النمط I–II (فاتحة جداً / حساسة للشمس)', labelEn: 'Type I–II' },
          { value: 'TYPE_III', labelAr: 'النمط III (حنطية فاتحة)', labelEn: 'Type III' },
          { value: 'TYPE_IV', labelAr: 'النمط IV (حنطية متوسطة / شرق أوسطية)', labelEn: 'Type IV' },
          { value: 'TYPE_V_VI', labelAr: 'النمط V–VI (سمراء داكنة)', labelEn: 'Type V–VI' },
        ],
      },
      {
        key: 'anatomicalSite',
        labelAr: 'الموقع التشريحي للآفة الجلدية',
        labelEn: 'Anatomical Site',
        type: 'text',
        required: true,
        placeholderAr: 'مثال: الوجه والوجنتين، الساعد الأيمن، أعلى الظهر...',
      },
      {
        key: 'lesionMorphology',
        labelAr: 'الشكل المورفولوجي الأولي للآفة',
        labelEn: 'Primary Lesion Morphology',
        type: 'select',
        options: [
          { value: 'MACULE_PATCH', labelAr: 'بقعة مسطحة (Macule / Patch)', labelEn: 'Macule / Patch' },
          { value: 'PAPULE_PLAQUE', labelAr: 'حطاطة أو لويحة مرتفعة (Papule / Plaque)', labelEn: 'Papule / Plaque' },
          { value: 'NODULE_CYST', labelAr: 'عقيدة أو كيسة (Nodule / Cyst)', labelEn: 'Nodule / Cyst' },
          { value: 'VESICLE_PUSTULE', labelAr: 'حويصلة أو بثرة (Vesicle / Pustule)', labelEn: 'Vesicle / Pustule' },
          { value: 'PIGMENTED_NEVUS', labelAr: 'وحمة أو شامة مصطبغة (Pigmented Nevus)', labelEn: 'Pigmented Nevus' },
        ],
      },
      {
        key: 'lesionDiameterMm',
        labelAr: 'قطر الآفة الأقصى',
        labelEn: 'Max Lesion Diameter',
        type: 'number',
        min: 0,
        max: 250,
        step: 0.5,
        unit: 'mm',
      },
      {
        key: 'abcdeClassification',
        labelAr: 'تقييم معايير ABCDE السريري',
        labelEn: 'ABCDE Clinical Stratification',
        type: 'select',
        options: [
          { value: 'BENIGN_APPEARING', labelAr: 'مظهر حميد منتظم الحواف واللون', labelEn: 'Benign-Appearing Symmetric' },
          { value: 'ATYPICAL_MONITOR', labelAr: 'غير نمطي — يحتاج متابعة ديرموسكوب مصورة', labelEn: 'Atypical — Serial Dermoscopy' },
          { value: 'BIOPSY_INDICATED', labelAr: 'مشتبه — يستدعي خزعة جلدية تشخيصية', labelEn: 'Suspicious — Biopsy Indicated' },
        ],
      },
      {
        key: 'pruritusSeverity',
        labelAr: 'شدة الحكة أو التهيج (0–10)',
        labelEn: 'Pruritus / Irritation Scale (0–10)',
        type: 'pain_scale',
        min: 0,
        max: 10,
      },
      {
        key: 'dermoscopyDone',
        labelAr: 'تم الفحص بمنظار الجلد (Dermoscopy)',
        labelEn: 'Dermoscopy Performed',
        type: 'boolean',
      },
    ],
    aiCapabilities: [
      'قراءة وفحص صور الديرموسكوب والآفات الجلدية بالذكاء الاصطناعي',
      'التشخيص التفريقي الجلدي وتقييم معايير ABCDE وFitzpatrick',
      'اقتراح العلاجات الموضعية والجهازية وفحص موانع الحمل والتداخلات',
    ],
    defaultTemplates: [
      {
        code: 'DERM_ECZEMA_FLARE',
        titleAr: 'التهاب الجلد التأتبي / الإكزيما التحسسية',
        titleEn: 'Atopic Dermatitis Flare Assessment',
        category: 'INFLAMMATORY',
        chiefComplaintTemplate: 'جفاف واحمرار مصحوب بحكة متكررة في ثنايا الكوعين واليدين منذ أسبوعين.',
        examinationTemplate: 'لويحات حمامية متقشرة خفيفة في الحفرة المرفقية ثنائية الجانب بدون علامات عدوى بكتيرية ثانوية.',
        assessmentTemplate: 'نوبة التهاب جلد تأتبي متوسطة الشدة (L20.9).',
        planTemplate: 'مرطب طبي خالٍ من العطور 3 مرات يومياً، كورتيكوستيرويد موضعي متوسط الفعالية لمدة 7 أيام، وتجنب المهيجات.',
        structuredDefaults: {
          fitzpatrickType: 'TYPE_IV',
          anatomicalSite: 'ثنايا المرفقين وظهر اليدين',
          lesionMorphology: 'PAPULE_PLAQUE',
          lesionDiameterMm: 25,
          abcdeClassification: 'BENIGN_APPEARING',
          pruritusSeverity: 6,
          dermoscopyDone: false,
        },
      },
      {
        code: 'DERM_NEVUS_DERMOSCOPY',
        titleAr: 'فحص شامة مصطبغة بالديرموسكوب (ABCDE)',
        titleEn: 'Pigmented Nevus Dermoscopy Screening',
        category: 'DERMOSCOPY',
        chiefComplaintTemplate: 'مراجعة للاطمئنان على شامة مصطبغة بأعلى الكتف الأيسر.',
        examinationTemplate: 'وحمة بنية متجانسة اللون، حواف منتظمة، قطر 4.5 مم، شبكة صبغية منتظمة بالديرموسكوب بدون تراكيب غير نمطية.',
        assessmentTemplate: 'وحمة ميلانينية مكتسبة حميدة المظهر (D22.5).',
        planTemplate: 'توثيق القياس بالملف، استخدام واقي شمس SPF 50+، ومتابعة سنوية أو عند أي تغير في الحجم أو اللون.',
        structuredDefaults: {
          fitzpatrickType: 'TYPE_III',
          anatomicalSite: 'أعلى الكتف الأيسر',
          lesionMorphology: 'PIGMENTED_NEVUS',
          lesionDiameterMm: 4.5,
          abcdeClassification: 'BENIGN_APPEARING',
          pruritusSeverity: 0,
          dermoscopyDone: true,
        },
      },
    ],
    modules: buildStandardModules({
      code: 'DERMATOLOGY',
      nameAr: 'الأمراض الجلدية',
      nameEn: 'Dermatology',
      supportsImaging: true,
      aiImagingToolAr: 'توثيق وتحليل صور الآفات الجلدية والديرموسكوب',
      aiImagingToolEn: 'Dermoscopy & Skin Lesion Progression Tracking',
    }),
  },

  // 4. CARDIOLOGY
  {
    code: 'CARDIOLOGY',
    nameAr: 'القلب والأوعية الدموية',
    nameEn: 'Cardiology',
    category: 'CARDIOVASCULAR',
    iconKey: 'HeartPulse',
    descriptionAr: 'تخطيط القلب ECG، كفاءة البطين الأيسر Echo LVEF، تصنيف NYHA، وتقييم مخاطر الشرايين التاجية.',
    descriptionEn: 'ECG interpretation, echocardiographic LVEF tracking, NYHA functional class, and hemodynamic risk stratification.',
    defaultDurationMin: 30,
    defaultFee: '750',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 4,
    formSchema: [
      {
        key: 'nyhaClass',
        labelAr: 'التصنيف الوظيفي للقلب (NYHA Class)',
        labelEn: 'NYHA Functional Class',
        type: 'select',
        required: true,
        options: [
          { value: 'NYHA_I', labelAr: 'NYHA I — بدون تحديد للنشاط البدني المعتاد', labelEn: 'NYHA Class I' },
          { value: 'NYHA_II', labelAr: 'NYHA II — نهجان خفيف مع المجهود المتوسط', labelEn: 'NYHA Class II' },
          { value: 'NYHA_III', labelAr: 'NYHA III — تحدد ملحوظ مع المجهود البسيط', labelEn: 'NYHA Class III' },
          { value: 'NYHA_IV', labelAr: 'NYHA IV — أعراض أثناء الراحة', labelEn: 'NYHA Class IV' },
        ],
      },
      {
        key: 'ecgRhythm',
        labelAr: 'نظم تخطيط القلب الكهربائي (12-Lead ECG)',
        labelEn: 'ECG Rhythm Findings',
        type: 'select',
        required: true,
        options: [
          { value: 'NORMAL_SINUS', labelAr: 'نظم جيبي طبيعي (Normal Sinus Rhythm)', labelEn: 'Normal Sinus Rhythm' },
          { value: 'SINUS_TACHY', labelAr: 'تسرع جيبي (Sinus Tachycardia)', labelEn: 'Sinus Tachycardia' },
          { value: 'ATRIAL_FIB', labelAr: 'رجفان أذيني (Atrial Fibrillation)', labelEn: 'Atrial Fibrillation' },
          { value: 'LVH_STRAIN', labelAr: 'تضخم بطين أيسر فولتي (LVH Pattern)', labelEn: 'LVH Voltage Pattern' },
          { value: 'ISCHEMIC_STT', labelAr: 'تغيرات ST-T تستدعي استقصاء إقفاري', labelEn: 'ST-T Ischemic Changes' },
        ],
      },
      {
        key: 'bpReading',
        labelAr: 'ضغط الدم (مم زئبق)',
        labelEn: 'Blood Pressure (mmHg)',
        type: 'text',
        unit: 'mmHg',
        placeholderAr: '130/82',
      },
      {
        key: 'heartRateBpm',
        labelAr: 'معدل ضربات القلب',
        labelEn: 'Heart Rate',
        type: 'number',
        min: 30,
        max: 240,
        unit: 'bpm',
      },
      {
        key: 'lvefPercent',
        labelAr: 'كفاءة عضلة القلب بالـ Echo (LVEF %)',
        labelEn: 'Ejection Fraction (LVEF %)',
        type: 'number',
        min: 10,
        max: 85,
        unit: '%',
      },
      {
        key: 'chestPainPattern',
        labelAr: 'نمط ألم الصدر',
        labelEn: 'Chest Pain Characterization',
        type: 'select',
        options: [
          { value: 'NONE', labelAr: 'لا يوجد ألم صدري', labelEn: 'No Chest Pain' },
          { value: 'TYPICAL_ANGINA', labelAr: 'ذبحة صدرية نموذجية مع المجهود', labelEn: 'Typical Exertional Angina' },
          { value: 'ATYPICAL', labelAr: 'ألم صدري غير نموذجي', labelEn: 'Atypical Chest Discomfort' },
          { value: 'NON_CARDIAC', labelAr: 'ألم عضلي/هضمي غير قلبي', labelEn: 'Non-Cardiac Chest Pain' },
        ],
      },
    ],
    aiCapabilities: [
      'قراءة شريط تخطيط القلب 12-Lead ECG وصور الإيكو بالذكاء الاصطناعي',
      'التشخيص التفريقي القلبي وتقييم مخاطر الشرايين التاجية وNYHA',
      'اقتراح البروتوكول الدوائي القلبي وفحص تطاول QTc وكهارل الدم',
    ],
    defaultTemplates: [
      {
        code: 'CARD_HTN_ECG',
        titleAr: 'فحص ارتفاع ضغط الدم وتخطيط القلب الكهربائي',
        titleEn: 'Hypertension & 12-Lead ECG Consultation',
        category: 'HYPERTENSION',
        chiefComplaintTemplate: 'متابعة ضغط الدم المرتفع وخفقان بسيط عند الإجهاد.',
        examinationTemplate: 'ضغط الدم 144/88 مم زئبق، النبض 78/دقيقة منتظم، أصوات القلب S1+S2 طبيعية بدون لغط، لا يوجد احتقان وريدي أو وذمة.',
        assessmentTemplate: 'ارتفاع ضغط الدم الأساسي المرحلة الأولى (I10) مع نظم جيبي مستقر.',
        planTemplate: 'ضبط جرعة مضاد مستقبلات البيتا، تقليل الصوديوم، تسجيل قياسات الضغط المنزلية، وتحليل دهون الدم.',
        structuredDefaults: {
          nyhaClass: 'NYHA_I',
          ecgRhythm: 'NORMAL_SINUS',
          bpReading: '144/88',
          heartRateBpm: 78,
          lvefPercent: 62,
          chestPainPattern: 'NONE',
        },
      },
      {
        code: 'CARD_HF_ECHO_REVIEW',
        titleAr: 'متابعة كفاءة عضلة القلب وفحص الإيكو',
        titleEn: 'Heart Failure & Echocardiography Follow-Up',
        category: 'HEART_FAILURE',
        chiefComplaintTemplate: 'نهجان خفيف عند صعود السلم ومتابعة موجات القلب الصوتية.',
        examinationTemplate: 'ضغط الدم 122/76، نبض 74/دقيقة، الرئتان صافيتان، وذمة خفيفة جداً بالكاحلين.',
        assessmentTemplate: 'قصور عضلة القلب المستقر جزئياً NYHA II مع LVEF 48%.',
        planTemplate: 'الالتزام بالعلاج الرباعي الموجه وقياس الوزن اليومي ومراجعة وظائف الكلى والبوتاسيوم بعد أسبوعين.',
        structuredDefaults: {
          nyhaClass: 'NYHA_II',
          ecgRhythm: 'LVH_STRAIN',
          bpReading: '122/76',
          heartRateBpm: 74,
          lvefPercent: 48,
          chestPainPattern: 'NONE',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'CARDIOLOGY',
      nameAr: 'القلب والأوعية الدموية',
      nameEn: 'Cardiology',
      supportsImaging: true,
      aiImagingToolAr: 'أرشفة ومراجعة تخطيط القلب ECG وصور الإيكو',
      aiImagingToolEn: 'ECG & Echocardiography Study Management',
    }),
  },

  // 5. OPHTHALMOLOGY
  {
    code: 'OPHTHALMOLOGY',
    nameAr: 'طب وجراحة العيون',
    nameEn: 'Ophthalmology',
    category: 'SURGICAL_SENSORY',
    iconKey: 'Eye',
    descriptionAr: 'قياس حدة الإبصار OD/OS، ضغط العين IOP، فحص المصباح الشقي، وتوثيق قاع العين والشبكية.',
    descriptionEn: 'Visual acuity OD/OS, intraocular pressure IOP, slit-lamp biomicroscopy, and fundus examination.',
    defaultDurationMin: 25,
    defaultFee: '550',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 5,
    formSchema: [
      {
        key: 'visualAcuityOD',
        labelAr: 'حدة الإبصار — العين اليمنى (OD)',
        labelEn: 'Visual Acuity — Right Eye (OD)',
        type: 'text',
        required: true,
        placeholderAr: '6/6 أو 6/12',
      },
      {
        key: 'visualAcuityOS',
        labelAr: 'حدة الإبصار — العين اليسرى (OS)',
        labelEn: 'Visual Acuity — Left Eye (OS)',
        type: 'text',
        required: true,
        placeholderAr: '6/6 أو 6/9',
      },
      {
        key: 'iopOdMmHg',
        labelAr: 'ضغط العين اليمنى (IOP OD)',
        labelEn: 'IOP Right Eye (OD)',
        type: 'number',
        min: 4,
        max: 70,
        unit: 'mmHg',
      },
      {
        key: 'iopOsMmHg',
        labelAr: 'ضغط العين اليسرى (IOP OS)',
        labelEn: 'IOP Left Eye (OS)',
        type: 'number',
        min: 4,
        max: 70,
        unit: 'mmHg',
      },
      {
        key: 'slitLampExam',
        labelAr: 'فحص الجزء الأمامي بالمصباح الشقي (Slit-Lamp)',
        labelEn: 'Anterior Segment Slit-Lamp',
        type: 'text',
        placeholderAr: 'القرنية شفافة، الخزانة الأمامية عميقة وهادئة، العدسة صافية...',
      },
      {
        key: 'fundusFindings',
        labelAr: 'فحص قاع العين والعصب البصري (Fundus)',
        labelEn: 'Fundus & Optic Disc Exam',
        type: 'text',
        placeholderAr: 'الشبكية ملتصقة، اللطخة الصفراء سليمة، نسبة C/D 0.3...',
      },
    ],
    aiCapabilities: [
      'قراءة صور قاع العين Fundus ومقاطع OCT الشبكية بالذكاء الاصطناعي',
      'التشخيص التفريقي لأمراض الشبكية والعصب البصري والجلوكوما',
      'اقتراح القطرات العينية وفحص تعارضات الستيرويدات وحاصرات بيتا',
    ],
    defaultTemplates: [
      {
        code: 'OPH_COMP_REFRACTION',
        titleAr: 'فحص شامل للنظر وضغط العين وقاع العين',
        titleEn: 'Comprehensive Ophthalmic & IOP Exam',
        category: 'GENERAL_OPHTHALMOLOGY',
        chiefComplaintTemplate: 'إجهاد بصري مع القراءة ورغبة في فحص النظر وضغط العين.',
        examinationTemplate: 'حدة الإبصار بالتصحيح 6/6 في العينين، القرنية والعدسة شفافتان، ضغط العين 15/16 مم زئبق، قاع العين سليم.',
        assessmentTemplate: 'استجماتيزم بسيط منتظم مع سلامة ضغط العين والشبكية (H52.2).',
        planTemplate: 'وصف النظارة الطبية المحدثة وقطرات ترطيب خالية من المواد الحافظة عند الجلوس أمام الشاشات.',
        structuredDefaults: {
          visualAcuityOD: '6/6',
          visualAcuityOS: '6/6',
          iopOdMmHg: 15,
          iopOsMmHg: 16,
          slitLampExam: 'القرنية شفافة، الخزانة الأمامية هادئة، العدسة صافية ثنائياً',
          fundusFindings: 'العصب البصري سليم الحواف C/D 0.3، أوعية الشبكية واللطخة طبيعية',
        },
      },
      {
        code: 'OPH_DIABETIC_RETINA',
        titleAr: 'فحص قاع العين لاعتلال الشبكية السكري',
        titleEn: 'Diabetic Retinopathy Fundus Screening',
        category: 'RETINA',
        chiefComplaintTemplate: 'فحص دوري للشبكية لمريض سكري من النوع الثاني.',
        examinationTemplate: 'توسيع الحدقة، نقط نزفية دقيقة محدودة خارج مركز الإبصار في العين اليمنى بدون رشح بقعي.',
        assessmentTemplate: 'اعتلال شبكية سكري غير تكاثري خفيف (Mild NPDR - E11.32).',
        planTemplate: 'ضبط صارم للسكر التراكمي والضغط، تصوير قاع عين للمتابعة، وإعادة التقييم بعد 6 أشهر.',
        structuredDefaults: {
          visualAcuityOD: '6/9',
          visualAcuityOS: '6/6',
          iopOdMmHg: 17,
          iopOsMmHg: 16,
          slitLampExam: 'شفافية عدسية مقبولة بدون أوعية مستحدثة بالقزحية',
          fundusFindings: 'تمددات شعيرات دقيقة محدودة خارج مركز الإبصار بدون وذمة بقعية',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'OPHTHALMOLOGY',
      nameAr: 'طب العيون',
      nameEn: 'Ophthalmology',
      supportsImaging: true,
      aiImagingToolAr: 'أرشفة صور قاع العين و OCT الشبكية',
      aiImagingToolEn: 'Retinal Fundus & OCT Imaging Archive',
    }),
  },

  // 6. ORTHOPEDICS
  {
    code: 'ORTHOPEDICS',
    nameAr: 'جراحة العظام والمفاصل والعمود الفقري',
    nameEn: 'Orthopedics',
    category: 'MUSCULOSKELETAL',
    iconKey: 'Bone',
    descriptionAr: 'تقييم المفاصل والعمود الفقري، المدى الحركي ROM، مقياس الألم VAS، والفحص العصبي الوعائي.',
    descriptionEn: 'Joint and spine mechanics, range of motion, VAS pain scoring, and neurovascular status.',
    defaultDurationMin: 25,
    defaultFee: '600',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 6,
    formSchema: [
      {
        key: 'anatomicalRegion',
        labelAr: 'المفصل أو المنطقة التشريحية',
        labelEn: 'Joint / Anatomical Region',
        type: 'select',
        required: true,
        options: [
          { value: 'KNEE', labelAr: 'مفصل الركبة', labelEn: 'Knee Joint' },
          { value: 'LUMBAR_SPINE', labelAr: 'العمود الفقري القطني', labelEn: 'Lumbar Spine' },
          { value: 'CERVICAL_SPINE', labelAr: 'العمود الفقري العنقي', labelEn: 'Cervical Spine' },
          { value: 'SHOULDER', labelAr: 'مفصل الكتف', labelEn: 'Shoulder Joint' },
          { value: 'HIP_PELVIS', labelAr: 'الورك والحوض', labelEn: 'Hip & Pelvis' },
          { value: 'ANKLE_FOOT', labelAr: 'الكاحل والقدم', labelEn: 'Ankle & Foot' },
          { value: 'WRIST_HAND', labelAr: 'الرسغ واليد', labelEn: 'Wrist & Hand' },
        ],
      },
      {
        key: 'laterality',
        labelAr: 'الجهة المصابة',
        labelEn: 'Laterality',
        type: 'select',
        options: [
          { value: 'RIGHT', labelAr: 'الجانب الأيمن', labelEn: 'Right' },
          { value: 'LEFT', labelAr: 'الجانب الأيسر', labelEn: 'Left' },
          { value: 'BILATERAL', labelAr: 'ثنائي الجانب', labelEn: 'Bilateral' },
          { value: 'AXIAL', labelAr: 'محوري / مركزي', labelEn: 'Axial / Midline' },
        ],
      },
      {
        key: 'painVasScore',
        labelAr: 'مقياس شدة الألم (VAS 0–10)',
        labelEn: 'Pain Severity (VAS 0–10)',
        type: 'pain_scale',
        min: 0,
        max: 10,
      },
      {
        key: 'rangeOfMotion',
        labelAr: 'المدى الحركي للمفصل (ROM)',
        labelEn: 'Range of Motion (ROM)',
        type: 'text',
        placeholderAr: 'مثال: ثني الركبة 0–120 درجة بدون تيبس مفصلي...',
      },
      {
        key: 'neurovascularStatus',
        labelAr: 'الفحص العصبي والوعائي الطرفي (NVI)',
        labelEn: 'Distal Neurovascular Status',
        type: 'select',
        options: [
          { value: 'INTACT', labelAr: 'سليم حسياً وحركياً ووعائياً (NVI)', labelEn: 'Neurovascularly Intact' },
          { value: 'RADICULAR_SENSORY', labelAr: 'خدر أو انتشار جذري حسي', labelEn: 'Radicular Sensory Symptoms' },
          { value: 'MOTOR_DEFICIT', labelAr: 'ضعف عضلي موضعي يحتاج تقييم عاجل', labelEn: 'Focal Motor Weakness' },
        ],
      },
    ],
    aiCapabilities: [
      'قراءة أشعة العظام والمفاصل والرنين المغناطيسي MRI بالذكاء الاصطناعي',
      'التشخيص التفريقي لإصابات المفاصل والكسور والانزلاق الغضروفي',
      'اقتراح المسكنات ومضادات الالتهاب وبروتوكول التأهيل بأمان كلوي وهضمي',
    ],
    defaultTemplates: [
      {
        code: 'ORTHO_KNEE_OA',
        titleAr: 'خشونة مفصل الركبة وتقييم المدى الحركي',
        titleEn: 'Knee Osteoarthritis Functional Evaluation',
        category: 'JOINTS',
        chiefComplaintTemplate: 'ألم بمفصل الركبة يزداد مع صعود الدرج والوقوف الطويل.',
        examinationTemplate: 'طقطقة مفصلية خفيفة، لا يوجد ارتشاح حاد، ثبات الأربطة الصليبية والجانبية، المدى الحركي 0–120 درجة.',
        assessmentTemplate: 'خشونة أولية بمفصل الركبة من الدرجة الثانية (M17.1).',
        planTemplate: 'تقوية العضلة الرباعية، تخفيف الوزن، مسكن موضعي، وأشعة سينية في وضع الوقوف للمتابعة.',
        structuredDefaults: {
          anatomicalRegion: 'KNEE',
          laterality: 'RIGHT',
          painVasScore: 5,
          rangeOfMotion: '0° – 120° مع ألم نهاية الثني',
          neurovascularStatus: 'INTACT',
        },
      },
      {
        code: 'ORTHO_LOW_BACK',
        titleAr: 'آلام أسفل الظهر الميكانيكية وفحص الأعصاب',
        titleEn: 'Mechanical Low Back Pain & Sciatica Check',
        category: 'SPINE',
        chiefComplaintTemplate: 'ألم أسفل الظهر منذ 5 أيام بعد حمل جسم ثقيل.',
        examinationTemplate: 'تشنج عضلي قطني بسيط، اختبار رفع الساق المستقيمة SLR سلبي ثنائياً، القوة العضلية والمنعكسات 5/5.',
        assessmentTemplate: 'إجهاد عضلي قطني ميكانيكي بدون انضغاط جذري حاد (M54.5).',
        planTemplate: 'علاج تحفظي، مضاد التهاب قصير الأمد، تمارين إطالة تدريجية وتجنب الانحناء الخاطئ.',
        structuredDefaults: {
          anatomicalRegion: 'LUMBAR_SPINE',
          laterality: 'AXIAL',
          painVasScore: 6,
          rangeOfMotion: 'محدودية انحناء أمامي بسيطة بسبب الشد العضلي',
          neurovascularStatus: 'INTACT',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'ORTHOPEDICS',
      nameAr: 'العظام والمفاصل',
      nameEn: 'Orthopedics',
      supportsImaging: true,
    }),
  },

  // 7. PEDIATRICS
  {
    code: 'PEDIATRICS',
    nameAr: 'طب الأطفال وحديثي الولادة',
    nameEn: 'Pediatrics',
    category: 'PEDIATRIC',
    iconKey: 'Baby',
    descriptionAr: 'منحنيات النمو والوزن والطول، جدول التطعيمات، التغذية، وفحص أمراض الطفولة.',
    descriptionEn: 'Growth percentiles, vaccination tracking, pediatric nutrition, and acute childhood illness care.',
    defaultDurationMin: 20,
    defaultFee: '450',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 7,
    formSchema: [
      {
        key: 'weightKg',
        labelAr: 'وزن الطفل',
        labelEn: 'Child Weight',
        type: 'number',
        required: true,
        min: 1,
        max: 120,
        step: 0.1,
        unit: 'kg',
      },
      {
        key: 'heightCm',
        labelAr: 'طول الطفل',
        labelEn: 'Child Height / Length',
        type: 'number',
        min: 35,
        max: 200,
        step: 0.5,
        unit: 'cm',
      },
      {
        key: 'headCircumferenceCm',
        labelAr: 'محيط الرأس (للرضع)',
        labelEn: 'Head Circumference',
        type: 'number',
        min: 25,
        max: 62,
        step: 0.1,
        unit: 'cm',
      },
      {
        key: 'growthPercentile',
        labelAr: 'شريحة منحنى النمو (WHO Percentile)',
        labelEn: 'Growth Percentile Band',
        type: 'select',
        options: [
          { value: 'BELOW_3RD', labelAr: 'أقل من المئين 3 (يحتاج تقييم تغذوي)', labelEn: '< 3rd Percentile' },
          { value: 'P15_TO_P85', labelAr: 'ضمن النطاق الطبيعي (15th – 85th)', labelEn: '15th – 85th Normal' },
          { value: 'P85_TO_P97', labelAr: 'أعلى المتوسط (85th – 97th)', labelEn: '85th – 97th' },
          { value: 'ABOVE_97TH', labelAr: 'أعلى من المئين 97', labelEn: '> 97th Percentile' },
        ],
      },
      {
        key: 'vaccinationStatus',
        labelAr: 'حالة التطعيمات الأساسية',
        labelEn: 'Vaccination Schedule Status',
        type: 'select',
        options: [
          { value: 'UP_TO_DATE', labelAr: 'مكتملة حسب العمر', labelEn: 'Up to Date for Age' },
          { value: 'CATCH_UP_NEEDED', labelAr: 'تحتاج استكمال جرعات متأخرة', labelEn: 'Catch-Up Needed' },
        ],
      },
      {
        key: 'hydrationActivity',
        labelAr: 'حالة النشاط والإرواء',
        labelEn: 'Activity & Hydration Status',
        type: 'select',
        options: [
          { value: 'WELL_HYDRATED', labelAr: 'نشط ومرتوٍ جيداً', labelEn: 'Alert & Well Hydrated' },
          { value: 'MILD_DEHYDRATION', labelAr: 'جفاف خفيف يعالج فموياً', labelEn: 'Mild Dehydration' },
          { value: 'LETHARGIC_URGENT', labelAr: 'خمول / جفاف يستدعي رعاية فورية', labelEn: 'Lethargic / Urgent' },
        ],
      },
    ],
    aiCapabilities: [
      'قراءة أشعة صدر الأطفال والمجرى الهوائي وعمر العظم بالذكاء الاصطناعي',
      'التشخيص التفريقي لأمراض الطفولة والحمى ومؤشرات النمو',
      'اقتراح الأدوية وحساب الجرعات الوزنية (mg/kg) وحظر الأدوية الممنوعة للأطفال',
    ],
    defaultTemplates: [
      {
        code: 'PEDS_WELL_CHILD',
        titleAr: 'زيارة متابعة نمو وتطعيمات الطفل السليم',
        titleEn: 'Well-Child Growth & Immunization Visit',
        category: 'PREVENTIVE',
        chiefComplaintTemplate: 'متابعة دورية للنمو والوزن ومراجعة جدول التطعيمات.',
        examinationTemplate: 'طفل نشط متفاعل، فحص القلب والصدر والبطن والأذنين طبيعي تماماً، التطور الحركي واللغوي مناسب للعمر.',
        assessmentTemplate: 'نمو جسدي وتطوري سليم متوافق مع العمر (Z00.129).',
        planTemplate: 'إرشادات التغذية المتوازنة وفيتامين د الوقائي ومتابعة موعد التطعيم القادم.',
        structuredDefaults: {
          weightKg: 14.2,
          heightCm: 96,
          growthPercentile: 'P15_TO_P85',
          vaccinationStatus: 'UP_TO_DATE',
          hydrationActivity: 'WELL_HYDRATED',
        },
      },
      {
        code: 'PEDS_URTI_FEVER',
        titleAr: 'نزلة برد حادة وحمى لدى الأطفال',
        titleEn: 'Pediatric Acute Viral URTI Assessment',
        category: 'ACUTE_CARE',
        chiefComplaintTemplate: 'رشح وسعال خفيف مع ارتفاع حرارة منذ يومين.',
        examinationTemplate: 'احتقان بسيط بالبلعوم، طبلة الأذن سليمة ثنائياً، أصوات التنفس صافية بدون صفير أو سحب صدري.',
        assessmentTemplate: 'عدوى فيروسية حادة بالجهاز التنفسي العلوي (J06.9).',
        planTemplate: 'خافض حرارة محسوب حسب الوزن، غسول أنفي ملحي، سوائل دافئة، وتعليمات علامات التحذير للأهل.',
        structuredDefaults: {
          weightKg: 18.5,
          heightCm: 108,
          growthPercentile: 'P15_TO_P85',
          vaccinationStatus: 'UP_TO_DATE',
          hydrationActivity: 'WELL_HYDRATED',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'PEDIATRICS',
      nameAr: 'طب الأطفال',
      nameEn: 'Pediatrics',
      supportsImaging: true,
      aiImagingToolAr: 'قراءة أشعة صدر الأطفال والمجرى الهوائي وعمر العظم AI',
      aiImagingToolEn: 'Pediatric Chest & Bone-Age X-Ray AI Review',
    }),
  },

  // 8. OBSTETRICS & GYNECOLOGY
  {
    code: 'OBGYN',
    nameAr: 'أمراض النساء والتوليد',
    nameEn: 'Obstetrics & Gynecology',
    category: 'WOMEN_HEALTH',
    iconKey: 'HeartHandshake',
    descriptionAr: 'متابعة الحمل وعمر الجنين، السونار التوليدي، وصحة المرأة والغدد التناسلية.',
    descriptionEn: 'Antenatal pregnancy care, gestational tracking, obstetric ultrasound, and gynecologic consultations.',
    defaultDurationMin: 25,
    defaultFee: '600',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 8,
    formSchema: [
      {
        key: 'visitType',
        labelAr: 'نوع الزيارة التخصصية',
        labelEn: 'OB/GYN Visit Category',
        type: 'select',
        required: true,
        options: [
          { value: 'ANTENATAL', labelAr: 'متابعة حمل (Antenatal Care)', labelEn: 'Antenatal Pregnancy Care' },
          { value: 'GYNECOLOGY', labelAr: 'كشف نسائي تخصصي', labelEn: 'Gynecology Consultation' },
          { value: 'POSTPARTUM', labelAr: 'متابعة ما بعد الولادة', labelEn: 'Postpartum Follow-Up' },
        ],
      },
      {
        key: 'gravidaPara',
        labelAr: 'التاريخ التوليدي (Gravida / Para)',
        labelEn: 'Obstetric Formula (G / P / A)',
        type: 'text',
        placeholderAr: 'مثال: G2 P1 A0',
      },
      {
        key: 'gestationalWeeks',
        labelAr: 'عمر الحمل بالأسابيع (إن وجد)',
        labelEn: 'Gestational Age (Weeks)',
        type: 'number',
        min: 0,
        max: 43,
        unit: 'أسبوع',
      },
      {
        key: 'fetalHeartRateBpm',
        labelAr: 'معدل نبض الجنين (FHR)',
        labelEn: 'Fetal Heart Rate (FHR)',
        type: 'number',
        min: 90,
        max: 210,
        unit: 'bpm',
      },
      {
        key: 'ultrasoundNotes',
        labelAr: 'ملخص الموجات الصوتية (Ultrasound)',
        labelEn: 'Pelvic / Obstetric Ultrasound Summary',
        type: 'text',
        placeholderAr: 'وضع الجنين، السائل الأمنيوسي، المشيمة...',
      },
      {
        key: 'highRiskFlag',
        labelAr: 'حمل عالي الخطورة يحتاج متابعة مكثفة',
        labelEn: 'High-Risk Pregnancy Flag',
        type: 'boolean',
      },
    ],
    aiCapabilities: [
      'قراءة سونار الحمل والقياسات الجنينية وسونار الحوض بالذكاء الاصطناعي',
      'التشخيص التفريقي التوليدي والنسائي ومتابعة مخاطر الحمل',
      'اقتراح الأدوية والمكملات الآمنة وحظر الأدوية المشوهة للأجنة تلقائياً',
    ],
    defaultTemplates: [
      {
        code: 'OB_ANTENATAL_ROUTINE',
        titleAr: 'زيارة متابعة الحمل الدورية والسونار',
        titleEn: 'Routine Antenatal & Ultrasound Visit',
        category: 'OBSTETRICS',
        chiefComplaintTemplate: 'زيارة متابعة حمل دورية في الثلث الثاني للاطمئنان على نمو الجنين.',
        examinationTemplate: 'ضغط الدم 114/72، لا توجد وذمة أو زلال، قياسات نمو الجنين متوافقة مع عمر الحمل، السائل الأمنيوسي طبيعي.',
        assessmentTemplate: 'حمل مفرد سليم داخل الرحم بعمر 24 أسبوعاً (Z34.8).',
        planTemplate: 'مكملات الحديد والكالسيوم، تحليل صورة دم وسكر الحمل، وموعد المتابعة بعد 4 أسابيع.',
        structuredDefaults: {
          visitType: 'ANTENATAL',
          gravidaPara: 'G2 P1 A0',
          gestationalWeeks: 24,
          fetalHeartRateBpm: 146,
          ultrasoundNotes: 'جنين مفرد حي، مشيمة علوية غير متقدمة، سائل أمنيوسي مناسب',
          highRiskFlag: false,
        },
      },
      {
        code: 'GYN_CYCLE_EVAL',
        titleAr: 'استشارة اضطراب الدورة الشهرية وتقييم السونار',
        titleEn: 'Menstrual Irregularity & Pelvic Ultrasound',
        category: 'GYNECOLOGY',
        chiefComplaintTemplate: 'عدم انتظام الدورة الشهرية خلال الأشهر الثلاثة الماضية.',
        examinationTemplate: 'الحالة العامة مستقرة، السونار الحوضي يظهر بطانة رحم منتظمة ومبيضين بحجم طبيعي.',
        assessmentTemplate: 'اضطراب دورة وظيفي يحتاج تقييم هرموني (N92.6).',
        planTemplate: 'فحص TSH و Prolactin وصورة دم كاملة ومراجعة النتائج لضبط الخطة العلاجية.',
        structuredDefaults: {
          visitType: 'GYNECOLOGY',
          gravidaPara: 'G0 P0',
          ultrasoundNotes: 'رحم بحجم طبيعي، بطانة منتظمة 7 مم، لا توجد أكياس مبيضية معقدة',
          highRiskFlag: false,
        },
      },
    ],
    modules: buildStandardModules({
      code: 'OBGYN',
      nameAr: 'النساء والتوليد',
      nameEn: 'Obstetrics & Gynecology',
      supportsImaging: true,
    }),
  },

  // 9. RADIOLOGY
  {
    code: 'RADIOLOGY',
    nameAr: 'الأشعة التشخيصية والتصوير الطبي',
    nameEn: 'Radiology',
    category: 'DIAGNOSTIC_IMAGING',
    iconKey: 'Scan',
    descriptionAr: 'تقارير الأشعة المهيكلية، تقييم جودة الفحص، تنبيهات النتائج الحرجة، وتصنيفات التصوير.',
    descriptionEn: 'Structured diagnostic radiology reporting, modality QC, and critical finding alerts.',
    defaultDurationMin: 20,
    defaultFee: '700',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 9,
    formSchema: [
      {
        key: 'modality',
        labelAr: 'تقنية التصوير الطبي (Modality)',
        labelEn: 'Imaging Modality',
        type: 'select',
        required: true,
        options: [
          { value: 'XRAY', labelAr: 'أشعة سينية رقمية (Digital X-Ray)', labelEn: 'Digital X-Ray' },
          { value: 'ULTRASOUND', labelAr: 'موجات فوق صوتية (Ultrasound / Doppler)', labelEn: 'Ultrasound / Doppler' },
          { value: 'CT', labelAr: 'أشعة مقطعية (CT Scan)', labelEn: 'CT Scan' },
          { value: 'MRI', labelAr: 'رنين مغناطيسي (MRI)', labelEn: 'MRI' },
          { value: 'MAMMOGRAPHY', labelAr: 'ماموجرام (Mammography)', labelEn: 'Mammography' },
        ],
      },
      {
        key: 'bodyPart',
        labelAr: 'المنطقة التشريحية المفحوصة',
        labelEn: 'Examined Body Region',
        type: 'text',
        required: true,
        placeholderAr: 'مثال: الصدر PA، البطن والحوض، الفقرات القطنية...',
      },
      {
        key: 'contrastProtocol',
        labelAr: 'بروتوكول الصبغة',
        labelEn: 'Contrast Protocol',
        type: 'select',
        options: [
          { value: 'NON_CONTRAST', labelAr: 'بدون صبغة', labelEn: 'Non-Contrast' },
          { value: 'IV_CONTRAST', labelAr: 'بصبغة وريدية IV', labelEn: 'With IV Contrast' },
          { value: 'ORAL_AND_IV', labelAr: 'صبغة فموية ووريدية', labelEn: 'Oral & IV Contrast' },
        ],
      },
      {
        key: 'technicalQuality',
        labelAr: 'جودة الصورة التشخيصية',
        labelEn: 'Technical Image Quality',
        type: 'select',
        options: [
          { value: 'OPTIMAL', labelAr: 'ممتازة ومستوفية لمعايير التشخيص', labelEn: 'Optimal Diagnostic Quality' },
          { value: 'LIMITED_ARTIFACT', labelAr: 'مقبولة مع تشويش حركي محدود', labelEn: 'Acceptable / Minor Artifact' },
          { value: 'NON_DIAGNOSTIC', labelAr: 'غير كافية — يوصى بإعادة التصوير', labelEn: 'Non-Diagnostic — Repeat Required' },
        ],
      },
      {
        key: 'criticalFinding',
        labelAr: 'نتيجة حرجة تتطلب إبلاغ الطبيب المعالج فوراً',
        labelEn: 'Critical Finding Alert',
        type: 'boolean',
      },
    ],
    aiCapabilities: [
      'القراءة المنهجية للأشعة السينية والمقطعية والرنين والسونار بالذكاء الاصطناعي',
      'تحديد مناطق الاهتمام التشريحية ROI وصياغة الانطباع والتشخيص التفريقي',
      'فحص سلامة الصبغة الوريدية ومعدل الترشيح الكبيبي eGFR قبل التصوير',
    ],
    defaultTemplates: [
      {
        code: 'RAD_CHEST_PA',
        titleAr: 'تقرير أشعة سينية رقمية على الصدر (Chest X-Ray PA)',
        titleEn: 'Structured Chest X-Ray PA Report',
        category: 'THORACIC',
        chiefComplaintTemplate: 'فحص إشعاعي للصدر لاستبعاد التهاب رئوي أو ارتشاح بلوري.',
        examinationTemplate: 'الساحتان الرئويتان صافيتان بدون تكثف بؤري، الزاويتان الضلعيتان الحجابيتان حادتان، حجم ظل القلب ضمن الطبيعي.',
        assessmentTemplate: 'فحص أشعة صدر أمامي خلفي ضمن الحدود الطبيعية بدون ارتشاح أو التهاب رئوي.',
        planTemplate: 'ربط النتيجة بالسياق السريري لدى الطبيب المحيل.',
        structuredDefaults: {
          modality: 'XRAY',
          bodyPart: 'الصدر والقفص الصدري (Chest PA)',
          contrastProtocol: 'NON_CONTRAST',
          technicalQuality: 'OPTIMAL',
          criticalFinding: false,
        },
      },
      {
        code: 'RAD_ABD_US',
        titleAr: 'تقرير موجات صوتية على البطن والحوض',
        titleEn: 'Abdominal & Pelvic Ultrasound Report',
        category: 'ULTRASOUND',
        chiefComplaintTemplate: 'ألم بالربع العلوي الأيمن للبطن وفحص الكبد والمرارة والكليتين.',
        examinationTemplate: 'الكبد بحجم طبيعي وصدى متجانس، المرارة خالية من الحصوات بدون زيادة سمك الجدار، الكليتان بحجم طبيعي بدون استسقاء.',
        assessmentTemplate: 'سونار البطن والحوض سليم بدون حصوات مرارية أو انسداد كلوي.',
        planTemplate: 'اعتماد التقرير وإرساله لملف المريض الإلكتروني.',
        structuredDefaults: {
          modality: 'ULTRASOUND',
          bodyPart: 'البطن والحوض الكامل',
          contrastProtocol: 'NON_CONTRAST',
          technicalQuality: 'OPTIMAL',
          criticalFinding: false,
        },
      },
    ],
    modules: buildStandardModules({
      code: 'RADIOLOGY',
      nameAr: 'الأشعة التشخيصية',
      nameEn: 'Radiology',
      supportsImaging: true,
      aiImagingToolAr: 'عارض دراسات الأشعة والقياسات والتعليقات التوضيحية',
      aiImagingToolEn: 'Radiology Study Viewer & Annotation Suite',
    }),
  },

  // 10. ENT
  {
    code: 'ENT',
    nameAr: 'الأنف والأذن والحنجرة',
    nameEn: 'ENT',
    category: 'SURGICAL_SENSORY',
    iconKey: 'Ear',
    descriptionAr: 'تنظير الأذن Otoscopy، الجيوب الأنفية، البلعوم والحنجرة، وتقييم السمع والدوار.',
    descriptionEn: 'Otoscopy, nasal endoscopy, oropharyngeal exam, audiometry screening, and vestibular care.',
    defaultDurationMin: 20,
    defaultFee: '500',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 10,
    formSchema: [
      {
        key: 'otoscopyRight',
        labelAr: 'فحص الأذن اليمنى (Otoscopy AD)',
        labelEn: 'Right Ear Otoscopy',
        type: 'text',
        required: true,
        placeholderAr: 'القناة السمعية سالكة، طبلة الأذن سليمة مخروط الضوء واضح...',
      },
      {
        key: 'otoscopyLeft',
        labelAr: 'فحص الأذن اليسرى (Otoscopy AS)',
        labelEn: 'Left Ear Otoscopy',
        type: 'text',
        required: true,
        placeholderAr: 'القناة السمعية سالكة، طبلة الأذن سليمة...',
      },
      {
        key: 'nasalSinusExam',
        labelAr: 'فحص الأنف والجيوب الأنفية',
        labelEn: 'Nasal & Sinus Examination',
        type: 'text',
        placeholderAr: 'الحاجز الأنفي بمنتصف الخط، القرينات غير متضخمة...',
      },
      {
        key: 'throatLarynxExam',
        labelAr: 'فحص البلعوم واللوزتين والحنجرة',
        labelEn: 'Oropharynx & Larynx Exam',
        type: 'text',
        placeholderAr: 'اللوزتان بحجم طبيعي بدون إفرازات صديدية...',
      },
      {
        key: 'hearingScreening',
        labelAr: 'التقييم السمعي الأولي',
        labelEn: 'Hearing Screening Status',
        type: 'select',
        options: [
          { value: 'NORMAL', labelAr: 'سمع طبيعي سريرياً', labelEn: 'Clinically Normal Hearing' },
          { value: 'CONDUCTIVE_SUSPECTED', labelAr: 'نقص سمع توصيلي محتمل', labelEn: 'Suspected Conductive Loss' },
          { value: 'AUDIOMETRY_ORDERED', labelAr: 'محول لتخطيط السمع وضغط الأذن', labelEn: 'Audiometry & Tympanometry Ordered' },
        ],
      },
    ],
    aiCapabilities: [
      'قراءة مقطعية الجيوب الأنفية وصور منظار الأذن والحنجرة بالذكاء الاصطناعي',
      'التشخيص التفريقي لأمراض الأذن الوسطى والجيوب والبلعوم والسمع',
      'اقتراح البخاخات والقطرات والمضادات الحيوية الآمنة مع فحص الحساسيات',
    ],
    defaultTemplates: [
      {
        code: 'ENT_OTITIS_MEDIA',
        titleAr: 'التهاب الأذن الوسطى الحاد وفحص الطبلة',
        titleEn: 'Acute Otitis Media Evaluation',
        category: 'OTOLOGY',
        chiefComplaintTemplate: 'ألم بالأذن اليمنى مع شعور بانسداد بعد نزلة برد.',
        examinationTemplate: 'احمرار وانتفاخ بسيط في غشاء الطبل الأيمن بدون انثقاب، الأذن اليسرى سليمة، احتقان أنفي خفيف.',
        assessmentTemplate: 'التهاب أذن وسطى حاد بالجانب الأيمن (H66.91).',
        planTemplate: 'علاج دوائي مناسب، مزيل احتقان أنفي قصير الأمد، ومتابعة فحص الطبلة بعد 7 أيام.',
        structuredDefaults: {
          otoscopyRight: 'احمرار وانتفاخ بسيط بغشاء الطبل الأيمن بدون انثقاب',
          otoscopyLeft: 'قناة سمعية نظيفة وطبلة سليمة',
          nasalSinusExam: 'احتقان خفيف بالغشاء المخاطي للأنف',
          throatLarynxExam: 'بلعوم هادئ بدون إفرازات',
          hearingScreening: 'CONDUCTIVE_SUSPECTED',
        },
      },
      {
        code: 'ENT_RHINOSINUSITIS',
        titleAr: 'التهاب الجيوب الأنفية التحسسي المزمن',
        titleEn: 'Allergic Rhinosinusitis Consultation',
        category: 'RHINOLOGY',
        chiefComplaintTemplate: 'انسداد أنفي متكرر وعطاس صباحي وصداع جبهي.',
        examinationTemplate: 'تضخم شاحب بالقرينات الأنفية السفلية ثنائياً مع انحراف بسيط غير ساد بالحاجز الأنفي.',
        assessmentTemplate: 'التهاب أنف وجيوب تحسسي موسمي (J30.9).',
        planTemplate: 'بخاخ كورتيكوستيرويد أنفي موضعي، غسول ملحي يومي، وتجنب مسببات الحساسية.',
        structuredDefaults: {
          otoscopyRight: 'طبيعية',
          otoscopyLeft: 'طبيعية',
          nasalSinusExam: 'تضخم بالقرينات الأنفية السفلية مع إفرازات رائقة',
          throatLarynxExam: 'تقاطر أنفي خلفي خفيف',
          hearingScreening: 'NORMAL',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'ENT',
      nameAr: 'الأنف والأذن والحنجرة',
      nameEn: 'ENT',
      supportsImaging: true,
    }),
  },

  // 11. PHYSIOTHERAPY
  {
    code: 'PHYSIOTHERAPY',
    nameAr: 'العلاج الطبيعي والتأهيل الحركي',
    nameEn: 'Physiotherapy',
    category: 'REHABILITATION',
    iconKey: 'Activity',
    descriptionAr: 'خطط التأهيل الحركي، قياس القوة العضلية MRC، تطور مقياس الألم، وجلسات العلاج الطبيعي.',
    descriptionEn: 'Rehabilitation protocols, MRC muscle grading, functional mobility tracking, and therapy sessions.',
    defaultDurationMin: 40,
    defaultFee: '450',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 11,
    formSchema: [
      {
        key: 'rehabRegion',
        labelAr: 'المنطقة المستهدفة بالتأهيل',
        labelEn: 'Target Rehabilitation Area',
        type: 'text',
        required: true,
        placeholderAr: 'مثال: تأهيل الركبة اليمنى، الفقرات العنقية والكتف...',
      },
      {
        key: 'painVasBaseline',
        labelAr: 'مستوى الألم الحالي (VAS 0–10)',
        labelEn: 'Current Pain Score (VAS 0–10)',
        type: 'pain_scale',
        min: 0,
        max: 10,
      },
      {
        key: 'muscleStrengthMrc',
        labelAr: 'القوة العضلية (مقياس MRC 0–5)',
        labelEn: 'Muscle Strength (MRC Scale)',
        type: 'select',
        options: [
          { value: 'MRC_5', labelAr: '5/5 — قوة كاملة ضد المقاومة القصوى', labelEn: '5/5 Full Strength' },
          { value: 'MRC_4', labelAr: '4/5 — حركة ضد مقاومة متوسطة', labelEn: '4/5 Good Strength' },
          { value: 'MRC_3', labelAr: '3/5 — حركة كاملة ضد الجاذبية فقط', labelEn: '3/5 Against Gravity' },
          { value: 'MRC_2', labelAr: '2/5 — حركة مع إلغاء الجاذبية', labelEn: '2/5 Gravity Eliminated' },
          { value: 'MRC_1', labelAr: '1/5 — انقباض عضلي بسيط', labelEn: '1/5 Trace Contraction' },
        ],
      },
      {
        key: 'plannedSessions',
        labelAr: 'عدد الجلسات المقررة في البرنامج',
        labelEn: 'Planned Rehab Sessions',
        type: 'number',
        min: 1,
        max: 48,
        unit: 'جلسة',
      },
      {
        key: 'therapyModalities',
        labelAr: 'وسائل العلاج الطبيعي المطبقة',
        labelEn: 'Applied Therapy Modalities',
        type: 'text',
        placeholderAr: 'مثال: علاج يدوي Manual Therapy + TENS + تمارين تقوية...',
      },
    ],
    aiCapabilities: [
      'مراجعة أشعة القوام والعمود الفقري والمفاصل لخطة التأهيل بالذكاء الاصطناعي',
      'التقييم الوظيفي الحركي وتحديد موانع التحريك اليدوي وعلامات الخطورة',
      'اقتراح برنامج جلسات التأهيل والوسائل العلاجية والمسكنات الموضعية الداعمة',
    ],
    defaultTemplates: [
      {
        code: 'PHYSIO_LUMBAR_REHAB',
        titleAr: 'برنامج تأهيل آلام أسفل الظهر وتقوية الجذع',
        titleEn: 'Lumbar Core Stabilization Rehab Plan',
        category: 'SPINE_REHAB',
        chiefComplaintTemplate: 'تحويل لتأهيل عضلات أسفل الظهر وتحسين المرونة الحركية.',
        examinationTemplate: 'شد بالعضلات المحاذية للفقرات القطنية، ضعف بسيط بعضلات الجذع العميقة، المشي متوازن.',
        assessmentTemplate: 'حالة مناسبة لبرنامج تأهيل حركي مكثف من 8 جلسات.',
        planTemplate: 'جلسات علاج يدوي وتهدئة عضلية مع برنامج تمارين تثبيت الجذع التدريجي مرتين أسبوعياً.',
        structuredDefaults: {
          rehabRegion: 'الفقرات القطنية وعضلات الجذع',
          painVasBaseline: 5,
          muscleStrengthMrc: 'MRC_4',
          plannedSessions: 8,
          therapyModalities: 'Manual Therapy + TENS + Core Stabilization Exercises',
        },
      },
      {
        code: 'PHYSIO_SHOULDER_ROM',
        titleAr: 'تأهيل الكتف واستعادة المدى الحركي',
        titleEn: 'Shoulder Mobility & Rotator Cuff Rehab',
        category: 'UPPER_LIMB',
        chiefComplaintTemplate: 'تحدد في رفع الذراع اليمنى فوق مستوى الكتف.',
        examinationTemplate: 'تبعيد الكتف 110 درجة مع شد بالمحفظة المفصلية، قوة الكفة المدورة 4/5.',
        assessmentTemplate: 'تيبس جزئي بمفصل الكتف يستجيب للتأهيل الحركي التدريجي.',
        planTemplate: 'تحريك مفصلي لطيف، موجات فوق صوتية علاجية، وتمارين بندولية يومية بالمنزل.',
        structuredDefaults: {
          rehabRegion: 'مفصل الكتف الأيمن والكفة المدورة',
          painVasBaseline: 4,
          muscleStrengthMrc: 'MRC_4',
          plannedSessions: 12,
          therapyModalities: 'Joint Mobilization + Therapeutic Ultrasound + Resistance Bands',
        },
      },
    ],
    modules: buildStandardModules({
      code: 'PHYSIOTHERAPY',
      nameAr: 'العلاج الطبيعي',
      nameEn: 'Physiotherapy',
      supportsImaging: true,
      aiImagingToolAr: 'مراجعة أشعة القوام والعمود الفقري والمفاصل لخطة التأهيل AI',
      aiImagingToolEn: 'Postural Spine & Joint Imaging Review for Rehab AI',
    }),
  },

  // 12. COSMETIC MEDICINE
  {
    code: 'COSMETIC_MEDICINE',
    nameAr: 'الطب التجميلي والليزر',
    nameEn: 'Cosmetic Medicine',
    category: 'AESTHETIC',
    iconKey: 'Sparkles',
    descriptionAr: 'تقييم المناطق التجميلية، توثيق المواد والتشغيلات، الليزر الجلدي، وإقرارات الموافقة المستنيرة.',
    descriptionEn: 'Aesthetic facial/body zone mapping, injectable batch tracking, laser parameters, and informed consent.',
    defaultDurationMin: 30,
    defaultFee: '850',
    supportsImaging: true,
    supportsVisualSimulation: false,
    sortOrder: 12,
    formSchema: [
      {
        key: 'procedureType',
        labelAr: 'نوع الإجراء التجميلي غير الجراحي',
        labelEn: 'Aesthetic Procedure Type',
        type: 'select',
        required: true,
        options: [
          { value: 'LASER_THERAPY', labelAr: 'جلسة ليزر علاجي / تجميلي', labelEn: 'Dermatologic Laser Session' },
          { value: 'DERMAL_FILLER', labelAr: 'حقن فيلر تجميلي (HA Filler)', labelEn: 'Hyaluronic Acid Filler' },
          { value: 'BOTULINUM_TOXIN', labelAr: 'حقن البوتوكس التعبيري', labelEn: 'Botulinum Toxin' },
          { value: 'CHEMICAL_PEEL', labelAr: 'تقشير كيميائي / تجديد البشرة', labelEn: 'Chemical Peel' },
          { value: 'PRP_MESOTHERAPY', labelAr: 'بلازما غنية بالصفائح PRP / ميزوثيرابي', labelEn: 'PRP / Mesotherapy' },
        ],
      },
      {
        key: 'targetZone',
        labelAr: 'المنطقة التشريحية المستهدفة',
        labelEn: 'Target Facial / Body Zone',
        type: 'text',
        required: true,
        placeholderAr: 'مثال: الجبهة وحول العينين، الوجنتين، نضارة الوجه الكامل...',
      },
      {
        key: 'skinConditionType',
        labelAr: 'طبيعة البشرة وحساسيتها',
        labelEn: 'Skin Type & Sensitivity',
        type: 'select',
        options: [
          { value: 'COMBINATION', labelAr: 'مختلطة متوازنة', labelEn: 'Combination' },
          { value: 'OILY_ACNE_PRONE', labelAr: 'دهنية قابلة للحبوب', labelEn: 'Oily / Acne-Prone' },
          { value: 'DRY_SENSITIVE', labelAr: 'جافة أو حساسة', labelEn: 'Dry / Sensitive' },
        ],
      },
      {
        key: 'productLotAndDose',
        labelAr: 'المادة المستخدمة / رقم التشغيلة / الجرعة أو الطاقة',
        labelEn: 'Product Batch / Units / Laser Fluence',
        type: 'text',
        placeholderAr: 'مثال: تشغيلة LOT-2026، عدد الوحدات أو إعدادات الجهاز...',
      },
      {
        key: 'informedConsentSigned',
        labelAr: 'تم شرح النتائج الواقعية وتوقيع الموافقة المستنيرة',
        labelEn: 'Realistic Expectations Explained & Informed Consent Signed',
        type: 'boolean',
        required: true,
      },
      {
        key: 'aftercareProvided',
        labelAr: 'تم تسليم تعليمات العناية بعد الجلسة',
        labelEn: 'Post-Procedure Aftercare Instructions Provided',
        type: 'boolean',
      },
    ],
    aiCapabilities: [
      'تحليل صور البشرة والتصبغات ومناطق الحقن والليزر بالذكاء الاصطناعي',
      'تقييم ملائمة الإجراءات التجميلية غير الجراحية ونمط البشرة Fitzpatrick',
      'اقتراح بروتوكول التحضير والعناية بعد الجلسات وفحص موانع الإيزوتريتينوين',
    ],
    defaultTemplates: [
      {
        code: 'COSM_LASER_SESSION',
        titleAr: 'جلسة ليزر تجميلي وتوثيق إعدادات الأمان',
        titleEn: 'Aesthetic Laser Session & Safety Documentation',
        category: 'LASER',
        chiefComplaintTemplate: 'جلسة ليزر لتحسين ملمس البشرة وتوحيد اللون.',
        examinationTemplate: 'بشرة مختلطة سليمة خالية من أي التهاب نشط أو حروق شمسية حديثة، تم إجراء اختبار نبضة تجريبي بنجاح.',
        assessmentTemplate: 'ملائمة لإجراء الجلسة بإعدادات محافظة مناسبة لنمط البشرة.',
        planTemplate: 'تنفيذ الجلسة مع التبريد الموضعي، كريم مهدئ وواقي شمس SPF 50+، ومراجعة بعد 4 أسابيع.',
        structuredDefaults: {
          procedureType: 'LASER_THERAPY',
          targetZone: 'الوجه الكامل',
          skinConditionType: 'COMBINATION',
          productLotAndDose: 'نبضة قياسية منخفضة التدرج مع تبريد هوائي',
          informedConsentSigned: true,
          aftercareProvided: true,
        },
      },
      {
        code: 'COSM_PRP_REJUVENATION',
        titleAr: 'جلسة نضارة البلازما الغنية بالصفائح (PRP)',
        titleEn: 'Facial PRP Rejuvenation Protocol',
        category: 'REGENERATIVE',
        chiefComplaintTemplate: 'رغبة في استعادة نضارة البشرة وعلاج الإجهاد السطحي.',
        examinationTemplate: 'لا توجد موانع دموية أو عدوى جلدية بموضع الحقن، تعقيم قياسي كامل.',
        assessmentTemplate: 'مرشح مناسب لجلسة PRP ذاتية التحضير تحت تعقيم طبي صارم.',
        planTemplate: 'تحضير وحقن البلازما الموضعي، تجنب التعرض المباشر للشمس لمدة 48 ساعة، وجلسة ثانية بعد شهر.',
        structuredDefaults: {
          procedureType: 'PRP_MESOTHERAPY',
          targetZone: 'الوجه وحول العينين',
          skinConditionType: 'DRY_SENSITIVE',
          productLotAndDose: 'أنابيب PRP معقمة معتمدة — جلسة رقم 1',
          informedConsentSigned: true,
          aftercareProvided: true,
        },
      },
    ],
    modules: buildStandardModules({
      code: 'COSMETIC_MEDICINE',
      nameAr: 'الطب التجميلي والليزر',
      nameEn: 'Cosmetic Medicine',
      supportsImaging: true,
    }),
  },
];

export const SPECIALTY_CODES: readonly MedicalSpecialtyCode[] = MEDICAL_SPECIALTY_REGISTRY.map(
  (s) => s.code,
);

export function getSpecialtyDescriptor(code: string): SpecialtyDescriptor | null {
  const normalized = code.trim().toUpperCase();
  return MEDICAL_SPECIALTY_REGISTRY.find((s) => s.code === normalized) ?? null;
}

/**
 * Pure deterministic validator & sanitizer for specialty structured form payloads.
 * Decoupled for unit testing and server-side validation.
 */
export function validateAndSanitizeSpecialtyData(
  specialtyCode: string,
  rawPayload: unknown,
): {
  ok: boolean;
  errors: string[];
  sanitized: Record<string, unknown>;
} {
  const descriptor = getSpecialtyDescriptor(specialtyCode);
  if (!descriptor) {
    return {
      ok: false,
      errors: [`التخصص الطبي غير معروف: ${specialtyCode}`],
      sanitized: {},
    };
  }

  const input =
    rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
      ? (rawPayload as Record<string, unknown>)
      : {};

  const errors: string[] = [];
  const sanitized: Record<string, unknown> = {};

  for (const field of descriptor.formSchema) {
    const val = input[field.key];

    if (field.type === 'tooth_selector') {
      const arr = Array.isArray(val)
        ? val
            .map((t) => String(t).trim())
            .filter((t) => FDI_PERMANENT_TEETH.includes(t))
        : [];
      const uniqueTeeth = Array.from(new Set(arr));
      if (field.required && uniqueTeeth.length === 0) {
        errors.push(`يرجى اختيار سن واحد على الأقل في حقل (${field.labelAr}).`);
      }
      sanitized[field.key] = uniqueTeeth;
      continue;
    }

    if (field.type === 'boolean') {
      const boolVal = Boolean(val);
      if (field.required && !boolVal) {
        errors.push(`يجب تأكيد الحقل الإلزامي (${field.labelAr}).`);
      }
      sanitized[field.key] = boolVal;
      continue;
    }

    if (field.type === 'number' || field.type === 'pain_scale') {
      if (val === undefined || val === null || val === '') {
        if (field.required) {
          errors.push(`الحقل الرقمي (${field.labelAr}) مطلوب.`);
        }
        continue;
      }
      const num = typeof val === 'number' ? val : Number(val);
      if (!Number.isFinite(num)) {
        errors.push(`قيمة غير رقمية في حقل (${field.labelAr}).`);
        continue;
      }
      if (field.min !== undefined && num < field.min) {
        errors.push(`قيمة (${field.labelAr}) يجب ألا تقل عن ${field.min}.`);
        continue;
      }
      if (field.max !== undefined && num > field.max) {
        errors.push(`قيمة (${field.labelAr}) يجب ألا تتجاوز ${field.max}.`);
        continue;
      }
      sanitized[field.key] = num;
      continue;
    }

    if (field.type === 'select') {
      const str = typeof val === 'string' ? val.trim() : '';
      if (!str) {
        if (field.required) {
          errors.push(`يرجى اختيار قيمة في حقل (${field.labelAr}).`);
        }
        continue;
      }
      if (field.options && field.options.length > 0) {
        const validOpt = field.options.some((o) => o.value === str);
        if (!validOpt) {
          errors.push(`القيمة المختارة في حقل (${field.labelAr}) غير معتمدة.`);
          continue;
        }
      }
      sanitized[field.key] = str;
      continue;
    }

    // text / textarea
    const strVal = typeof val === 'string' ? val.trim().slice(0, 2000) : '';
    if (!strVal) {
      if (field.required) {
        errors.push(`الحقل (${field.labelAr}) مطلوب.`);
      }
      continue;
    }
    sanitized[field.key] = strVal;
  }

  return {
    ok: errors.length === 0,
    errors,
    sanitized,
  };
}

/**
 * Formats structured specialty measurements into human-readable clinical report lines
 * in Arabic and English for unified EMR records and printable specialty reports.
 */
export function buildSpecialtyStructuredReportLines(
  specialtyCode: string,
  structuredData: Record<string, unknown>,
  lang: 'ar' | 'en' = 'ar',
): string[] {
  const descriptor = getSpecialtyDescriptor(specialtyCode);
  if (!descriptor) return [];

  const lines: string[] = [];
  for (const field of descriptor.formSchema) {
    const raw = structuredData[field.key];
    if (raw === undefined || raw === null || raw === '') continue;

    const label = lang === 'ar' ? field.labelAr : field.labelEn;

    if (field.type === 'tooth_selector' && Array.isArray(raw)) {
      if (raw.length > 0) {
        lines.push(`${label}: ${raw.join(', ')}`);
      }
      continue;
    }

    if (field.type === 'boolean') {
      const text = raw
        ? lang === 'ar'
          ? 'نعم'
          : 'Yes'
        : lang === 'ar'
        ? 'لا'
        : 'No';
      lines.push(`${label}: ${text}`);
      continue;
    }

    if (field.type === 'select' && field.options) {
      const found = field.options.find((o) => o.value === raw);
      const display = found ? (lang === 'ar' ? found.labelAr : found.labelEn) : String(raw);
      lines.push(`${label}: ${display}`);
      continue;
    }

    const unitSuffix = field.unit ? ` ${field.unit}` : '';
    lines.push(`${label}: ${String(raw)}${unitSuffix}`);
  }

  return lines;
}
