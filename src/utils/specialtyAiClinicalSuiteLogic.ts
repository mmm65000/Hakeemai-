import type { MedicalSpecialtyCode } from '../types/hakeem';
import type { ImagingModalityCode } from './aiGovernanceLogic';

export type SpecialtyStudioSubMode =
  | 'IMAGING_READER'
  | 'DIAGNOSIS_RX'
  | 'CALCULATORS';

export interface SpecialtyClinicalCasePreset {
  id: string;
  titleAr: string;
  titleEn: string;
  chiefComplaintAr: string;
  clinicalFindingsAr: string;
  measurementsSummaryAr: string;
  sampleIndicationAr: string;
  numericContext?: {
    weightKg?: number;
    ageYears?: number;
    creatinineMgDl?: number;
    potassiumMeqL?: number;
    iopMaxMmHg?: number;
    qtcMs?: number;
    isPregnant?: boolean;
    gestationalWeeks?: number;
  };
}

export interface SpecialtyAiSuiteProfile {
  code: MedicalSpecialtyCode;
  studioTitleAr: string;
  studioTitleEn: string;
  imagingToolLabelAr: string;
  imagingToolLabelEn: string;
  shortImagingPillAr: string;
  shortImagingPillEn: string;
  defaultModality: ImagingModalityCode;
  supportedModalities: ImagingModalityCode[];
  defaultBodyRegionAr: string;
  defaultStudyTitleAr: string;
  imagingFocusPointsAr: string[];
  prescriptionGuidanceAr: string;
  clinicalPresets: SpecialtyClinicalCasePreset[];
}

export const SPECIALTY_AI_SUITE_PROFILES: Record<MedicalSpecialtyCode, SpecialtyAiSuiteProfile> = {
  INTERNAL_MEDICINE: {
    code: 'INTERNAL_MEDICINE',
    studioTitleAr: 'استوديو الذكاء السريري — الباطنة العامة والغدد الصماء',
    studioTitleEn: 'Internal Medicine & Endocrinology AI Clinical Studio',
    imagingToolLabelAr: 'قراءة أشعة الصدر وسونار البطن والمقطعية AI',
    imagingToolLabelEn: 'Chest X-Ray & Abdominal Ultrasound/CT AI Reader',
    shortImagingPillAr: 'أشعة صدر وبطن AI',
    shortImagingPillEn: 'Chest/Abd Scan AI',
    defaultModality: 'XRAY',
    supportedModalities: ['XRAY', 'ULTRASOUND', 'CT', 'MRI'],
    defaultBodyRegionAr: 'الصدر والرئتين / البطن والكبد والكليتين',
    defaultStudyTitleAr: 'فحص أشعة الصدر PA وتقييم الساحتين الرئويتين وظل القلب',
    imagingFocusPointsAr: [
      'فحص الساحتين الرئويتين ورصد أي تكثف سنخي أو ارتشاح خلالي',
      'تقييم الزاويتين الضلعيتين الحجابيتين لاستبعاد الانصباب البلوري',
      'قياس النسبة القلبية الصدرية (CTR) ومحيط المنصف والرغامى',
      'في سونار البطن: تقييم صدى الكبد، المرارة، القنوات الصفراوية، وحجم الكليتين',
    ],
    prescriptionGuidanceAr:
      'ضبط أدوية السكري وضغط الدم والغدد والعدوى التنفسية/الهضمية مع مراجعة وظائف الكلى (Creatinine/eGFR) والبوتاسيوم والحساسيات الدوائية.',
    clinicalPresets: [
      {
        id: 'im_cap_dm',
        titleAr: 'عدوى تنفسية سفلية لمريض سكري وضغط',
        titleEn: 'Lower Respiratory Infection in T2DM & HTN',
        chiefComplaintAr: 'سعال مصحوب ببلغم وحمى 38.4°C وضيق تنفس خفيف منذ 4 أيام.',
        clinicalFindingsAr:
          'ضغط الدم 138/86 mmHg، النبض 96 bpm، تشبع الأكسجين SpO2 95%، خراخر رطبة بقاعدة الرئة اليمنى، السكر العشوائي 215 mg/dL.',
        measurementsSummaryAr: 'BP 138/86 mmHg · SpO2 95% · HbA1c 7.9% · Creatinine 1.1 mg/dL',
        sampleIndicationAr: 'حمى وسعال مع خراخر قاعدية يمني لاستبعاد التهاب رئوي مكتسب من المجتمع',
        numericContext: { creatinineMgDl: 1.1, potassiumMeqL: 4.4 },
      },
      {
        id: 'im_gerd_dyspepsia',
        titleAr: 'التهاب معدة وارتجاع مريئي مع متابعة دهون وكبد',
        titleEn: 'GERD / Gastritis & Metabolic Fatty Liver Review',
        chiefComplaintAr: 'حموضة وحرقان خلف القص وألم شرسوفي يزداد بعد الوجبات منذ 3 أسابيع.',
        clinicalFindingsAr:
          'إيلام بسيط بمنطقة الشرسوف بدون دفاع عضلي، ضغط الدم 126/80، تحليل LDL 158 mg/dL وإنزيمات كبد مرتفعة طفيفاً.',
        measurementsSummaryAr: 'BP 126/80 · FBS 108 mg/dL · LDL 158 mg/dL · ALT 52 U/L',
        sampleIndicationAr: 'سونار البطن لتقييم الكبد الدهني والمرارة واستبعاد الحصوات المرارية',
        numericContext: { creatinineMgDl: 0.9 },
      },
    ],
  },

  CARDIOLOGY: {
    code: 'CARDIOLOGY',
    studioTitleAr: 'استوديو الذكاء السريري — القلب والأوعية الدموية',
    studioTitleEn: 'Cardiology & Hemodynamics AI Clinical Studio',
    imagingToolLabelAr: 'قراءة تخطيط القلب 12-Lead ECG وصور الإيكو وأشعة القلب AI',
    imagingToolLabelEn: '12-Lead ECG, Echocardiography & Cardiac X-Ray AI Reader',
    shortImagingPillAr: 'ECG وإيكو AI',
    shortImagingPillEn: 'ECG & Echo AI',
    defaultModality: 'ECG',
    supportedModalities: ['ECG', 'ULTRASOUND', 'XRAY', 'CT'],
    defaultBodyRegionAr: 'تخطيط القلب 12-Lead / حجرات وصمامات القلب (Echo)',
    defaultStudyTitleAr: 'تحليل شريط تخطيط القلب 12-Lead ECG والإيقاع والوصلة ST-T',
    imagingFocusPointsAr: [
      'تحديد النظم القلبي، انتظام المسافات R-R، ومعدل ضربات القلب ومحور القلب',
      'فحص فترات PR ومركب QRS وفترة QTc لرصد اضطرابات التوصيل أو تطاول QT',
      'تحليل قطعة ST وموجة T عبر الاتجاهات الـ 12 لرصد أي علامات إقفار أو تضخم بطيني',
      'في صور الإيكو: مراجعة أبعاد البطين الأيسر وكفاءة الضخ LVEF وحركة الجدران والصمامات',
    ],
    prescriptionGuidanceAr:
      'اقتراح البروتوكول الدوائي القلبي (خافضات الضغط، حاصرات بيتا، مضادات الصفائح/التخثر، الستاتين، مدرات البول) مع فحص تطاول QTc والبوتاسيوم والربو.',
    clinicalPresets: [
      {
        id: 'card_htn_lvh',
        titleAr: 'ارتفاع ضغط غير مضبوط مع خفقان وتضخم بطين أيسر',
        titleEn: 'Uncontrolled Stage 2 HTN with Palpitations',
        chiefComplaintAr: 'صداع قفوي وخفقان متقطع عند المجهود مع قراءات ضغط منزلية مرتفعة.',
        clinicalFindingsAr:
          'ضغط الدم 158/96 mmHg، النبض 88 bpm منتظم، أصوات القلب S1+S2 مع S4 خفيفة، لا توجد وذمة طرفية، LVEF 58%، NYHA I.',
        measurementsSummaryAr: 'BP 158/96 mmHg · HR 88 bpm · LVEF 58% · QTc 428 ms · NYHA I',
        sampleIndicationAr: 'تخطيط قلب 12-Lead ECG لتقييم فولطية البطين الأيسر LVH ونظم القلب',
        numericContext: { qtcMs: 428, potassiumMeqL: 4.3, creatinineMgDl: 1.0 },
      },
      {
        id: 'card_hfref',
        titleAr: 'قصور عضلة القلب الانقباضي NYHA II وضبط العلاج الموجه',
        titleEn: 'HFrEF NYHA II Guideline-Directed Therapy Optimization',
        chiefComplaintAr: 'نهجان عند صعود طابقين وتورم خفيف حول الكاحلين مساءً.',
        clinicalFindingsAr:
          'ضغط الدم 118/74 mmHg، النبض 76 bpm، وذمة انطباعية خفيفة بالكاحلين، الإيكو يظهر LVEF 38% مع توسع بسيط بالبطين الأيسر.',
        measurementsSummaryAr: 'BP 118/74 mmHg · HR 76 bpm · LVEF 38% · NYHA II · K+ 4.7 mEq/L',
        sampleIndicationAr: 'مراجعة إيكو القلب وأشعة الصدر لتقييم الاحتقان الرئوي وحجم حجرات القلب',
        numericContext: { qtcMs: 446, potassiumMeqL: 4.7, creatinineMgDl: 1.2 },
      },
    ],
  },

  OPHTHALMOLOGY: {
    code: 'OPHTHALMOLOGY',
    studioTitleAr: 'استوديو الذكاء السريري — طب وجراحة العيون والشبكية',
    studioTitleEn: 'Ophthalmology, Fundus & OCT AI Clinical Studio',
    imagingToolLabelAr: 'قراءة صور قاع العين Fundus ومقاطع OCT الشبكية AI',
    imagingToolLabelEn: 'Retinal Fundus & Macular OCT AI Reader',
    shortImagingPillAr: 'قاع العين وOCT AI',
    shortImagingPillEn: 'Fundus & OCT AI',
    defaultModality: 'FUNDUS',
    supportedModalities: ['FUNDUS', 'ULTRASOUND', 'CT', 'MRI'],
    defaultBodyRegionAr: 'شبكية العين والقرص البصري واللطخة الصفراء (OD / OS)',
    defaultStudyTitleAr: 'تصوير قاع العين الرقمي وتقييم العصب البصري واللطخة الصفراء',
    imagingFocusPointsAr: [
      'تقييم حواف ولون القرص البصري ونسبة التقعر للقرص (Cup-to-Disc Ratio C/D)',
      'فحص اللطخة الصفراء والمنعكس النقري لرصد أي وذمة بقعية أو إفرازات صلبة',
      'فحص الشرايين والأوردة الشبكية لرصد النزوف النقطية أو التمددات المجهرية السكرية',
      'في مقاطع OCT: تقييم انتظام طبقات الشبكية وسماكة النقرة المركزية',
    ],
    prescriptionGuidanceAr:
      'اقتراح القطرات العينية والعلاجات الموضعية/الجهازية مع التحذير التلقائي من الستيرويدات ومضادات الكولين لمرضى الجلوكوما وحاصرات بيتا الموضعية لمرضى الربو.',
    clinicalPresets: [
      {
        id: 'oph_glaucoma_iop',
        titleAr: 'ارتفاع ضغط العين واشتباه جلوكوما الزاوية المفتوحة',
        titleEn: 'Ocular Hypertension / Primary Open-Angle Glaucoma Suspect',
        chiefComplaintAr: 'فحص دوري للعين مع ثقل خفيف حول الحجاج وعدم وضوح عابر.',
        clinicalFindingsAr:
          'حدة الإبصار 6/6 بالعينين، ضغط العين IOP OD 25 mmHg و OS 23 mmHg، القرنية شفافة والخزانة الأمامية عميقة، نسبة التقعر C/D 0.65 يميناً و0.60 يساراً.',
        measurementsSummaryAr: 'VA OD 6/6 · OS 6/6 · IOP OD 25 / OS 23 mmHg · C/D 0.65 / 0.60',
        sampleIndicationAr: 'تحليل صورة قاع العين لتقييم حواف العصب البصري ونسبة C/D وطبقة الألياف العصبية',
        numericContext: { iopMaxMmHg: 25 },
      },
      {
        id: 'oph_dry_allergic',
        titleAr: 'التهاب ملتحمة تحسسي وجفاف بسطح العين',
        titleEn: 'Allergic Conjunctivitis & Ocular Surface Dryness',
        chiefComplaintAr: 'حكة واحمرار بالعينين مع إحساس بجسم غريب ودموع عند التعرض للشاشات.',
        clinicalFindingsAr:
          'حدة الإبصار 6/6، احتقان ملتحمي بسيط وحليمات جفنية خفيفة بالمصباح الشقي، القرنية سليمة بصبغة الفلوريسين، ضغط العين 15/15 mmHg.',
        measurementsSummaryAr: 'VA 6/6 OU · IOP 15/15 mmHg · TBUT 6 sec · Clear Cornea',
        sampleIndicationAr: 'توثيق الجزء الأمامي وقاع العين الروتيني لاستبعاد أي إصابة قرنية أو خلفية',
        numericContext: { iopMaxMmHg: 15 },
      },
    ],
  },

  DERMATOLOGY: {
    code: 'DERMATOLOGY',
    studioTitleAr: 'استوديو الذكاء السريري — الجلدية والديرموسكوب والليزر',
    studioTitleEn: 'Dermatology & Dermoscopy AI Clinical Studio',
    imagingToolLabelAr: 'فحص صور الديرموسكوب والآفات الجلدية والتصبغات AI',
    imagingToolLabelEn: 'Dermoscopy & Cutaneous Lesion Morphology AI Reader',
    shortImagingPillAr: 'ديرموسكوب AI',
    shortImagingPillEn: 'Dermoscopy AI',
    defaultModality: 'DERMOSCOPY',
    supportedModalities: ['DERMOSCOPY'],
    defaultBodyRegionAr: 'الجلد والأغشية المخاطية / فحص الديرموسكوب الموضعي',
    defaultStudyTitleAr: 'تصوير ديرموسكوبي عالي الدقة وتقييم معايير ABCDE والشبكة الصبغية',
    imagingFocusPointsAr: [
      'تقييم التناظر الهندسي للآفة وانتظام الحواف الخارجية (Asymmetry & Border)',
      'رصد تجانس أو تعدد الألوان وتوزيع الشبكة الصبغية أو النقاط والكريات',
      'فحص النمط الوعائي السطحي والقشور أو التقرن أو التقرح',
      'تحديد المناطق الجديرة بالمتابعة المصورة أو الخزعة التشخيصية بواسطة طبيب الجلدية',
    ],
    prescriptionGuidanceAr:
      'اقتراح البروتوكول الجلدي الموضعي والجهازي (مضادات الالتهاب الموضعية، الريتينويد، مضادات الهيستامين، المضادات الحيوية/الفطرية) مع فحص موانع الحمل والتداخلات.',
    clinicalPresets: [
      {
        id: 'derm_acne_mod',
        titleAr: 'حب شباب التهابي متوسط بالوجه والظهر',
        titleEn: 'Moderate Inflammatory Papulopustular Acne Vulgaris',
        chiefComplaintAr: 'حبوب ملتهبة ورؤوس سوداء بالوجنتين والجبين منذ 4 أشهر مع آثار تصبغ بعد الحبوب.',
        clinicalFindingsAr:
          'بشرة دهنية Fitzpatrick IV، حطاطات وبثرات التهابية متعددة بالوجه بدون عقد كيسية عميقة، شدة التهيج 4/10.',
        measurementsSummaryAr: 'Fitzpatrick IV · Papulopustular lesions · Facial cheeks & forehead',
        sampleIndicationAr: 'توثيق فوتوغرافي وديرموسكوبي لتوزيع الحطاطات الالتهابية وفرط التصبغ التالي للالتهاب',
      },
      {
        id: 'derm_eczema_psoriasis',
        titleAr: 'لويحات حمامية متقشرة حاكة بالمرفقين واليدين',
        titleEn: 'Pruritic Erythematous Scaly Plaques (Eczema / Psoriasis)',
        chiefComplaintAr: 'بقع حمراء متقشرة مصحوبة بحكة شديدة 7/10 تزداد مع الجفاف والمنظفات.',
        clinicalFindingsAr:
          'لويحات حمامية محددة جزئياً مع قشور جافة على السطوح الباسطة وثنايا اليدين بدون علامات عدوى صديدية ثانوية.',
        measurementsSummaryAr: 'Fitzpatrick III · Plaque 28 mm · Pruritus 7/10',
        sampleIndicationAr: 'فحص ديرموسكوبي للنمط الوعائي النقطي وتوزيع القشور للتمييز المورفولوجي',
      },
    ],
  },

  ORTHOPEDICS: {
    code: 'ORTHOPEDICS',
    studioTitleAr: 'استوديو الذكاء السريري — جراحة العظام والمفاصل والعمود الفقري',
    studioTitleEn: 'Orthopedics, Joints & Spine AI Clinical Studio',
    imagingToolLabelAr: 'قراءة أشعة العظام والمفاصل والعمود الفقري والرنين MRI AI',
    imagingToolLabelEn: 'Musculoskeletal X-Ray, CT & Spine/Joint MRI AI Reader',
    shortImagingPillAr: 'أشعة عظام وMRI AI',
    shortImagingPillEn: 'MSK X-Ray/MRI AI',
    defaultModality: 'XRAY',
    supportedModalities: ['XRAY', 'MRI', 'CT', 'ULTRASOUND'],
    defaultBodyRegionAr: 'مفصل الركبة / العمود الفقري القطني والعنقي / الكتف',
    defaultStudyTitleAr: 'أشعة سينية رقمية للمفصل وتقييم استمرارية القشرة العظمية والمسافة المفصلية',
    imagingFocusPointsAr: [
      'فحص استمرارية القشرة العظمية والترابيق لاستبعاد خطوط الكسور أو الانخساف',
      'تقييم عرض المسافة المفصلية والتصلب تحت الغضروفي والزوائد العظمية (Kellgren-Lawrence)',
      'فحص المحاذاة التشريحية للفقرات أو المفصل واستبعاد الخلع أو الانزلاق الفقاري',
      'في الرنين المغناطيسي: تقييم الغضاريف الهلالية، الأربطة، والأقراص الفقرية وجذور الأعصاب',
    ],
    prescriptionGuidanceAr:
      'اقتراح مضادات الالتهاب والمسكنات وباسطات العضلات وحماية المعدة ومكملات المفاصل مع فحص مخاطر الكلى والقرحة وضغط الدم وموانع التخثر.',
    clinicalPresets: [
      {
        id: 'ortho_knee_oa',
        titleAr: 'خشونة مفصل الركبة مع ألم ميكانيكي عند صعود الدرج',
        titleEn: 'Symptomatic Medial Compartment Knee Osteoarthritis',
        chiefComplaintAr: 'ألم بالركبة اليمنى 6/10 يزداد مع الوقوف وصعود السلم وتيبس صباحي أقل من 20 دقيقة.',
        clinicalFindingsAr:
          'إيلام على خط المفصل الإنسي للركبة اليمنى، طقطقة مفصلية خفيفة، الأربطة مستقرة، المدى الحركي 0–115 درجة، الفحص العصبي الوعائي سليم.',
        measurementsSummaryAr: 'Right Knee · VAS 6/10 · ROM 0–115° · NVI Intact',
        sampleIndicationAr: 'أشعة ركبة أمامية خلفية وجانبية بوضع الوقوف لتقييم ضيق المسافة المفصلية الإنسية والزوائد العظمية',
      },
      {
        id: 'ortho_lumbar_radic',
        titleAr: 'ألم أسفل الظهر الحاد مع انتشار جذري للساق',
        titleEn: 'Acute Lumbosacral Radiculopathy / Disc Herniation Suspect',
        chiefComplaintAr: 'ألم حاد بأسفل الظهر 7/10 يمتد لخلف الفخذ والساق اليسرى بعد رفع وزن ثقيل.',
        clinicalFindingsAr:
          'تشنج بالعضلات القطنية، اختبار رفع الساق المستقيمة SLR إيجابي عند 50 درجة يساراً، القوة العضلية لمفصل الكاحل 5/5، لا توجد علامات ذيل الفرس.',
        measurementsSummaryAr: 'Lumbar Spine · VAS 7/10 · Left SLR +50° · Motor 5/5',
        sampleIndicationAr: 'فحص العمود الفقري القطني العجزي لتقييم استقامة الفقرات والمسافات القرصية L4-L5 وL5-S1',
      },
    ],
  },

  PEDIATRICS: {
    code: 'PEDIATRICS',
    studioTitleAr: 'استوديو الذكاء السريري — طب الأطفال وحديثي الولادة',
    studioTitleEn: 'Pediatrics & Weight-Based Dosing AI Clinical Studio',
    imagingToolLabelAr: 'قراءة أشعة صدر الأطفال والمجرى الهوائي وعمر العظم AI',
    imagingToolLabelEn: 'Pediatric Chest, Airway & Bone-Age X-Ray AI Reader',
    shortImagingPillAr: 'أشعة أطفال AI',
    shortImagingPillEn: 'Peds X-Ray AI',
    defaultModality: 'XRAY',
    supportedModalities: ['XRAY', 'ULTRASOUND'],
    defaultBodyRegionAr: 'صدر الطفل والمجرى الهوائي / المعصم لعمر العظم',
    defaultStudyTitleAr: 'أشعة صدر أمامية للطفل وتقييم التهوية الرئوية والقصبات',
    imagingFocusPointsAr: [
      'تقييم تهوية الرئتين، فرط الانتفاخ القصبي، أو التكثفات البؤرية حول السرة الرئوية',
      'فحص المجرى الهوائي العلوي وظل الغدة الزعترية الطبيعي لدى الرضع والأطفال',
      'تقييم الأضلاع والحجاب الحاجز وحجم ظل القلب بالنسبة لعمر الطفل',
      'في أشعة المعصم: مراجعة مراكز التعظم مقارنة بالعمر الزمني للطفل',
    ],
    prescriptionGuidanceAr:
      'حساب الجرعات الدوائية بدقة حسب وزن الطفل (mg/kg/dose) للشراب والمعلقات مع حظر الأسبرين والفلوروكينولونات والتتراسيكلين للأطفال.',
    clinicalPresets: [
      {
        id: 'peds_otitis_tonsillitis',
        titleAr: 'التهاب لوزتين وأذن وسطى حاد لطفل وزن 16 كجم',
        titleEn: 'Acute Exudative Tonsillopharyngitis / Otitis Media (16 kg Child)',
        chiefComplaintAr: 'حمى 38.9°C وألم بالحلق والأذن اليمنى وضعف شهية منذ يومين لدى طفل عمره 4 سنوات.',
        clinicalFindingsAr:
          'وزن الطفل 16 كجم، الطول 103 سم، احتقان شديد باللوزتين مع نقط إفرازية واحمرار بطبلة الأذن اليمنى، الصدر صافٍ والطفل مرتوٍ جيداً.',
        measurementsSummaryAr: 'Age 4 yrs · Weight 16.0 kg · Height 103 cm · Temp 38.9°C · Well Hydrated',
        sampleIndicationAr: 'تقييم المجرى الهوائي العلوي والصدر لاستبعاد أي امتداد تنفسي سفلي مصاحب للحمى',
        numericContext: { weightKg: 16, ageYears: 4 },
      },
      {
        id: 'peds_bronchiolitis_wheeze',
        titleAr: 'سعال وصفير صدري حاد لطفل وزن 11.5 كجم',
        titleEn: 'Pediatric Reactive Airway / Bronchiolitis Wheeze (11.5 kg)',
        chiefComplaintAr: 'سعال متكرر مع صفير بالصدر وتسارع بسيط بالتنفس بعد رشح فيروسي.',
        clinicalFindingsAr:
          'وزن الطفل 11.5 كجم (عمر سنتين)، معدل التنفس 34/دقيقة، تشبع الأكسجين 96%، أزيز زفيري ثنائي خفيف بدون زرقة أو خمول.',
        measurementsSummaryAr: 'Age 2 yrs · Weight 11.5 kg · SpO2 96% · RR 34/min',
        sampleIndicationAr: 'أشعة صدر للأطفال لتقييم فرط الانتفاخ واستبعاد انخماص رئوي أو ذات رئة بؤرية',
        numericContext: { weightKg: 11.5, ageYears: 2 },
      },
    ],
  },

  OBGYN: {
    code: 'OBGYN',
    studioTitleAr: 'استوديو الذكاء السريري — النساء والتوليد وسلامة أدوية الحمل',
    studioTitleEn: 'OB/GYN, Fetal Ultrasound & Pregnancy Rx Safety AI Studio',
    imagingToolLabelAr: 'قراءة سونار الحمل والقياسات الجنينية وسونار الحوض AI',
    imagingToolLabelEn: 'Obstetric Fetal Biometry & Pelvic Ultrasound AI Reader',
    shortImagingPillAr: 'سونار الجنين AI',
    shortImagingPillEn: 'OB Ultrasound AI',
    defaultModality: 'ULTRASOUND',
    supportedModalities: ['ULTRASOUND', 'MRI'],
    defaultBodyRegionAr: 'الرحم والجنين والمشيمة / المبيضين والحوض',
    defaultStudyTitleAr: 'فحص الموجات فوق الصوتية التوليدي وتقييم القياسات الحيوية للجنين والمشيمة',
    imagingFocusPointsAr: [
      'مراجعة وجود كيس الحمل/الجنين داخل الرحم، المجيء، والنشاط القلبي الجنيني',
      'تقييم القياسات الحيوية الجنينية (CRL / BPD / HC / AC / FL) ومقارنتها بعمر الحمل',
      'فحص موضع المشيمة واستبعاد المشيمة المتقدمة وتقييم كمية السائل الأمنيوسي',
      'في السونار النسائي: قياس سماكة وانتظام بطانة الرحم وفحص المبيضين ورتج دوغلاس',
    ],
    prescriptionGuidanceAr:
      'اقتراح المكملات والعلاجات الآمنة تماماً في الحمل والرضاعة مع حظر فوري للأدوية المشوهة للأجنة (Isotretinoin، ACEi/ARBs، Tetracyclines، Fluoroquinolones، NSAIDs).',
    clinicalPresets: [
      {
        id: 'ob_antenatal_anemia_uti',
        titleAr: 'متابعة حمل بالأسبوع 24 مع أنيميا حمل وعدوى بولية بسيطة',
        titleEn: '24-Week Antenatal Care with Iron Deficiency Anemia & Mild UTI',
        chiefComplaintAr: 'حامل بالأسبوع 24 (G2P1) تشكو من إجهاد وحرقان بسيط بالتبول بدون حمى أو ألم خاصرة.',
        clinicalFindingsAr:
          'ضغط الدم 116/74 mmHg، نبض الجنين 148 bpm منتظم، الهيموجلوبين 10.1 g/dL، تحليل البول يظهر صديداً بسيطاً، السونار يظهر نمواً متوافقاً مع 24 أسبوعاً.',
        measurementsSummaryAr: 'G2P1 · 24 Weeks · FHR 148 bpm · BP 116/74 · Hgb 10.1 g/dL',
        sampleIndicationAr: 'سونار توليدي بالثلث الثاني لتوثيق القياسات الجنينية وموضع المشيمة العلوية والسائل الأمنيوسي',
        numericContext: { isPregnant: true, gestationalWeeks: 24 },
      },
      {
        id: 'gyn_pcos_eval',
        titleAr: 'اضطراب الدورة الشهرية وتقييم تكيس المبايض بالسونار',
        titleEn: 'Oligomenorrhea & Polycystic Ovary Morphology Evaluation',
        chiefComplaintAr: 'تأخر وتباعد الدورة الشهرية كل 45–50 يوماً مع زيادة وزن وحبوب بسيطة بالذقن.',
        clinicalFindingsAr:
          'غير حامل (اختبار حمل سلبي)، ضغط الدم 120/78، مؤشر كتلة الجسم 28.4، السونار الحوضي يظهر جريبات محيطية صغيرة متعددة بالمبيضين وبطانة رحم 7 مم.',
        measurementsSummaryAr: 'G0P0 · Non-Pregnant · BMI 28.4 · Endometrium 7 mm',
        sampleIndicationAr: 'سونار الحوض لتقييم حجم المبيضين وتوزيع الجريبات المحيطية وسماكة بطانة الرحم',
        numericContext: { isPregnant: false },
      },
    ],
  },

  RADIOLOGY: {
    code: 'RADIOLOGY',
    studioTitleAr: 'استوديو الذكاء السريري — الأشعة التشخيصية والتقارير المهيكلة',
    studioTitleEn: 'Diagnostic Radiology Multi-Modality AI Reporting Studio',
    imagingToolLabelAr: 'القراءة المنهجية متعددة التقنيات (X-Ray · CT · MRI · US) AI',
    imagingToolLabelEn: 'Multi-Modality Structured Radiology Report & ROI AI Engine',
    shortImagingPillAr: 'قراءة الأشعة AI',
    shortImagingPillEn: 'Radiology AI',
    defaultModality: 'CT',
    supportedModalities: ['XRAY', 'CT', 'MRI', 'ULTRASOUND', 'DICOM', 'CBCT'],
    defaultBodyRegionAr: 'الصدر / البطن والحوض / الدماغ والعمود الفقري',
    defaultStudyTitleAr: 'فحص إشعاعي تشخيصي مهيكل وتقييم الجودة والنتائج الحرجة',
    imagingFocusPointsAr: [
      'فحص الجودة التقنية للصورة، التمركز، التباين، ووجود أي تشويش حركي أو معدني',
      'المسح التشريحي المنظم لكل الأعضاء والتراكيب المشمولة في مجال التصوير',
      'توصيف أي بؤرة غير طبيعية بدقة (الموقع، الأبعاد، الكثافة/الإشارة، الحواف، التأثير المجاور)',
      'صياغة الانطباع الإشعاعي المهيكل وتنبيه الطبيب المحيل في حال وجود نتيجة حرجة',
    ],
    prescriptionGuidanceAr:
      'فحص سلامة الصبغة الوريدية قبل الفحص (Creatinine / eGFR وتاريخ الحساسية أو الميتفورمين) وتوصيات التحضير الدوائي للصبغة.',
    clinicalPresets: [
      {
        id: 'rad_chest_ct',
        titleAr: 'فحص أشعة صدر وتقييم عقيدة رئوية أو التهاب',
        titleEn: 'Thoracic X-Ray / CT Pulmonary Parenchymal Evaluation',
        chiefComplaintAr: 'إحالة للتصوير الصدري بسبب سعال مستمر منذ 3 أسابيع لدى مدخن سابق.',
        clinicalFindingsAr:
          'العلامات الحيوية مستقرة، SpO2 97%، مطلوب تقييم الساحتين الرئويتين والمنصف وغشاء الجنب وصياغة تقرير إشعاعي مهيكل.',
        measurementsSummaryAr: 'Modality: Chest X-Ray / CT · Non-Contrast · Creatinine 1.0 mg/dL',
        sampleIndicationAr: 'سعال مستمر منذ 3 أسابيع — فحص النسيج الرئوي والمنصف والزاويتين الضلعيتين الحجابيتين',
        numericContext: { creatinineMgDl: 1.0 },
      },
      {
        id: 'rad_renal_colic_us_ct',
        titleAr: 'مغص كلوي حاد وفحص المسالك البولية بالسونار/المقطعية',
        titleEn: 'Acute Flank Pain — KUB Ultrasound / Non-Contrast CT Protocol',
        chiefComplaintAr: 'ألم حاد بالخاصرة اليمنى يمتد للمغبن مع اشتباه حصوة حالبية.',
        clinicalFindingsAr:
          'إيلام بزاوية الضلع والفقرات اليمنى، كرياتينين 1.35 mg/dL، مطلوب تقييم استسقاء حوض الكلية ووجود حصوات ظليلة.',
        measurementsSummaryAr: 'Right Flank Pain · Non-Contrast Protocol · Creatinine 1.35 mg/dL',
        sampleIndicationAr: 'مغص كلوي أيمن — البحث عن حصوات المسالك البولية وتقييم درجة توسع حوض الكلية والحالب',
        numericContext: { creatinineMgDl: 1.35 },
      },
    ],
  },

  ENT: {
    code: 'ENT',
    studioTitleAr: 'استوديو الذكاء السريري — الأنف والأذن والحنجرة',
    studioTitleEn: 'ENT, Sinus CT & Otoscopy AI Clinical Studio',
    imagingToolLabelAr: 'قراءة مقطعية الجيوب الأنفية وصور منظار الأذن والحنجرة AI',
    imagingToolLabelEn: 'Paranasal Sinus CT & Otoscopy Imaging AI Reader',
    shortImagingPillAr: 'جيوب ومنظار AI',
    shortImagingPillEn: 'Sinus/Otoscopy AI',
    defaultModality: 'CT',
    supportedModalities: ['CT', 'XRAY', 'MRI'],
    defaultBodyRegionAr: 'الجيوب الأنفية والحاجز الأنفي / الأذن الوسطى والخشاء',
    defaultStudyTitleAr: 'أشعة مقطعية للجيوب الأنفية وتقييم المعقد الفوهي الصماخي (OMC)',
    imagingFocusPointsAr: [
      'تقييم تهوية الجيوب الفكية والجبهية والغربالية والوتدية وسماكة الغشاء المخاطي',
      'فحص سالكية المعقد الفوهي الصماخي (Ostiomeatal Complex) وانحراف الحاجز الأنفي والقرينات',
      'في صور منظار الأذن: تقييم سلامة ولون غشاء الطبل ومخروط الضوء ووجود انصباب خلف الطبلة',
      'فحص خلايا الخشاء والبلعوم الأنفي والناميات لدى الأطفال والبالغين',
    ],
    prescriptionGuidanceAr:
      'اقتراح بخاخات الأنف الستيرويدية، الغسول الملحي، مضادات الهيستامين، القطرات الأذنية الآمنة (تجنب الأمينوغليكوزيد عند انثقاب الطبلة)، والمضادات الحيوية الموجهة.',
    clinicalPresets: [
      {
        id: 'ent_acute_sinusitis',
        titleAr: 'التهاب جيوب أنفية حاد/مزمن مع صداع وضغط وجهي',
        titleEn: 'Rhinosinusitis with Facial Pressure & Nasal Obstruction',
        chiefComplaintAr: 'انسداد أنفي ثنائي وإفرازات خلف أنفية وصداع ضاغط بالجبهة والوجنتين منذ 12 يوماً.',
        clinicalFindingsAr:
          'تضخم واحتقان بالقرينات الأنفية السفلية مع مفرزات مخاطية في الصماخ الأوسط، طبلة الأذن سليمة ثنائياً، البلعوم به تقاطر خلفي.',
        measurementsSummaryAr: 'Otoscopy: Intact TM · Middle Meatus Congestion · Hearing Normal',
        sampleIndicationAr: 'مقطعية الجيوب الأنفية لتقييم الجيبين الفكيين وسالكية المعقد الفوهي الصماخي والحاجز الأنفي',
      },
      {
        id: 'ent_otitis_externa_media',
        titleAr: 'ألم حاد بالأذن اليمنى وضعف سمع توصيلي بسيط',
        titleEn: 'Acute Otalgia & Middle Ear Effusion / Otitis Media',
        chiefComplaintAr: 'ألم نابض بالأذن اليمنى مع إحساس بامتلاء وضعف سمع بسيط منذ 3 أيام بعد نزلة برد.',
        clinicalFindingsAr:
          'منظار الأذن اليمنى يظهر احمراراً وانتباجاً بغشاء الطبل مع غياب مخروط الضوء بدون انثقاب أو إفراز خارجي، الأذن اليسرى طبيعية.',
        measurementsSummaryAr: 'AD: Bulging Erythematous Intact TM · AS: Normal · Conductive Mild Loss',
        sampleIndicationAr: 'توثيق وتقييم علامات التهاب الأذن الوسطى والخشاء وسلامة غشاء الطبل',
      },
    ],
  },

  PHYSIOTHERAPY: {
    code: 'PHYSIOTHERAPY',
    studioTitleAr: 'استوديو الذكاء السريري — العلاج الطبيعي والتأهيل الحركي',
    studioTitleEn: 'Physiotherapy, Biomechanics & Rehab AI Studio',
    imagingToolLabelAr: 'مراجعة أشعة القوام والعمود الفقري والمفاصل لخطة التأهيل AI',
    imagingToolLabelEn: 'Postural Spine & Joint Imaging Review for Rehab Planning AI',
    shortImagingPillAr: 'أشعة القوام والتأهيل AI',
    shortImagingPillEn: 'Rehab Scan AI',
    defaultModality: 'XRAY',
    supportedModalities: ['XRAY', 'MRI', 'ULTRASOUND'],
    defaultBodyRegionAr: 'العمود الفقري العنقي والقطني / مفصل الكتف والركبة',
    defaultStudyTitleAr: 'مراجعة أشعة المحاذاة الفقارية والمفصلية لتحديد محاذير وخطة التأهيل الحركي',
    imagingFocusPointsAr: [
      'مراجعة المحاذاة القوامية وانحناءات العمود الفقري العنقية والقطنية (استقامة التشنج العضلي)',
      'رصد أي موانع إشعاعية للتحريك اليدوي القوي (عدم ثبات فقاري، كسر غير ملتئم، هشاشة شديدة)',
      'تقييم المسافة تحت الأخرمية بالكتف أو درجة خشونة الركبة لتدرج التمارين العلاجية',
      'ربط الموجودات الإشعاعية بالقصور الوظيفي والمدى الحركي ROM والقوة العضلية MRC',
    ],
    prescriptionGuidanceAr:
      'تصميم برنامج التأهيل الحركي المهيكل (عدد الجلسات، الوسائل الفيزيائية، التمارين المنزلية) والمسكنات الموضعية الداعمة بالتنسيق مع الطبيب المعالج.',
    clinicalPresets: [
      {
        id: 'physio_cervical_shoulder',
        titleAr: 'متلازمة الألم العنقي الكتفي وتيبس الكفة المدورة',
        titleEn: 'Cervicogenic Neck Pain & Shoulder Impingement Rehab',
        chiefComplaintAr: 'ألم وتيبس بالرقبة والكتف الأيمن 5/10 يزداد مع العمل المكتبي ورفع الذراع فوق 110 درجات.',
        clinicalFindingsAr:
          'نقاط زنادية بالعضلة شبه المنحرفة العلوية، تبعيد الكتف الأيمن 115 درجة، القوة العضلية MRC 4/5، الإحساس والمنعكسات سليمة.',
        measurementsSummaryAr: 'Right Shoulder/Cervical · VAS 5/10 · Abduction 115° · MRC 4/5',
        sampleIndicationAr: 'مراجعة أشعة الفقرات العنقية والكتف لاستبعاد عدم الثبات وتقييم المسافة تحت الأخرمية قبل التحريك المفصلي',
      },
      {
        id: 'physio_acl_knee_rehab',
        titleAr: 'تأهيل مفصل الركبة واستعادة القوة والمدى الحركي',
        titleEn: 'Knee Functional Rehabilitation & Quadriceps Strengthening',
        chiefComplaintAr: 'ضعف بالعضلة الرباعية وتحدد بسيط في نهاية ثني الركبة بعد إصابة رياضية.',
        clinicalFindingsAr:
          'لا يوجد تورم ساخن حاد، مدى الحركة النشط 5–120 درجة، قوة العضلة الرباعية 4/5، الألم مع التحميل 3/10.',
        measurementsSummaryAr: 'Knee Rehab · VAS 3/10 · ROM 5–120° · MRC 4/5 · 12 Sessions',
        sampleIndicationAr: 'مراجعة صورة الركبة للتأكد من سلامة السطوح المفصلية وتحديد تدرج تمارين المقاومة المغلقة',
      },
    ],
  },

  COSMETIC_MEDICINE: {
    code: 'COSMETIC_MEDICINE',
    studioTitleAr: 'استوديو الذكاء السريري — الطب التجميلي والليزر والعناية بالبشرة',
    studioTitleEn: 'Aesthetic Medicine, Skin Analysis & Laser Safety AI Studio',
    imagingToolLabelAr: 'تحليل صور البشرة والتصبغات ومناطق الحقن والليزر AI',
    imagingToolLabelEn: 'Facial Skin Photoaging, Pigmentation & Aesthetic Zone AI Analyzer',
    shortImagingPillAr: 'تحليل البشرة AI',
    shortImagingPillEn: 'Skin & Laser AI',
    defaultModality: 'DERMOSCOPY',
    supportedModalities: ['DERMOSCOPY', 'ULTRASOUND'],
    defaultBodyRegionAr: 'مناطق الوجه التجميلية / سطح البشرة والتصبغات',
    defaultStudyTitleAr: 'تحليل سريري لصورة البشرة وتقييم نمط Fitzpatrick والتصبغات والخطوط التعبيرية',
    imagingFocusPointsAr: [
      'تقييم نمط البشرة الضوئي Fitzpatrick ودرجة الشيخوخة الضوئية وتوزيع المسام',
      'رصد مناطق فرط التصبغ (كلف، تصبغ تالي للالتهاب) أو الاحمرار الوعائي السطحي',
      'تقييم تناسق الثلث العلوي والأوسط والسفلي للوجه والخطوط الحركية مقابل الثابتة',
      'التحقق من خلو موضع الإجراء من أي عدوى نشطة أو التهاب جلدي يمنع الليزر أو الحقن',
    ],
    prescriptionGuidanceAr:
      'اقتراح بروتوكول التحضير والعناية بعد الجلسات (واقيات الشمس، الكريمات المهدئة والمفتحة، الوقاية من الهربس عند اللزوم) وفحص موانع الإيزوتريتينوين ومميعات الدم.',
    clinicalPresets: [
      {
        id: 'cosm_melasma_peel_laser',
        titleAr: 'تصبغات وكلف بالوجنتين وتحضير بروتوكول تقشير/ليزر آمن',
        titleEn: 'Malar Melasma & Safe PIH-Preventive Aesthetic Protocol',
        chiefComplaintAr: 'تصبغات بنية متناظرة على الوجنتين وأعلى الشفة ورغبة في توحيد لون البشرة ونضارتها.',
        clinicalFindingsAr:
          'بشرة مختلطة Fitzpatrick IV، بقع كلف بشروي سطحي بدون التهاب نشط، لا تستخدم إيزوتريتينوين حالياً، تم توقيع الموافقة المستنيرة.',
        measurementsSummaryAr: 'Fitzpatrick IV · Malar Zone · Combination Skin · Consent Signed',
        sampleIndicationAr: 'تحليل صورة الوجه لتقييم عمق وتوزيع التصبغ واختيار بروتوكول منخفض الخطورة للتصبغ العكسي PIH',
      },
      {
        id: 'cosm_botox_prp',
        titleAr: 'تقييم الخطوط التعبيرية بالجبهة وجلسة نضارة PRP',
        titleEn: 'Upper-Face Dynamic Lines & PRP Skin Rejuvenation',
        chiefComplaintAr: 'خطوط تعبيرية بالجبهة وحول العينين مع إجهاد وجفاف سطحي بالبشرة.',
        clinicalFindingsAr:
          'خطوط حركية واضحة مع رفع الحاجبين وتبسم العينين بدون تهدل جفني، لا توجد موانع عصبية عضلية أو عدوى موضعية.',
        measurementsSummaryAr: 'Forehead & Periorbital · Dynamic Lines · Dry-Sensitive Skin',
        sampleIndicationAr: 'توثيق فوتوغرافي سريري قياسي قبل الجلسة وتقييم توزيع الخطوط التعبيرية وجودة الجلد',
      },
    ],
  },

  DENTISTRY: {
    code: 'DENTISTRY',
    studioTitleAr: 'استوديو الذكاء السريري — طب وجراحة الأسنان والروشتة السنية',
    studioTitleEn: 'Dental Clinical Diagnosis, Radiograph & Smart Prescription Studio',
    imagingToolLabelAr: 'قراءة أشعة البانوراما والأشعة الذروية السنية AI',
    imagingToolLabelEn: 'Panoramic OPG & Periapical Dental X-Ray AI Reader',
    shortImagingPillAr: 'أشعة أسنان AI',
    shortImagingPillEn: 'Dental X-Ray AI',
    defaultModality: 'PANORAMIC_XRAY',
    supportedModalities: ['PANORAMIC_XRAY', 'PERIAPICAL_XRAY', 'BITEWING_XRAY', 'CBCT', 'DENTAL_PHOTO'],
    defaultBodyRegionAr: 'الفكين العلوي والسفلي ومخطط الأسنان FDI 11–48',
    defaultStudyTitleAr: 'فحص أشعة البانوراما والأشعة الذروية وتقييم الجذور والعظم السنخي',
    imagingFocusPointsAr: [
      'رصد مناطق الشفافية الإشعاعية بالتاج أو حول الذروة (التسوس والآفات الذروية)',
      'تقييم مستوى العظم السنخي الداعم وحشوات العصب والتركيبات السابقة',
      'فحص أضراس العقل وعلاقتها بالقناة الفكية السفلية والجيب الفكي',
    ],
    prescriptionGuidanceAr:
      'اقتراح المضادات الحيوية السنية والمسكنات ومضامض الفم مع فحص حساسية البنسلين ومخاطر المسكنات على المعدة والكلى والضغط.',
    clinicalPresets: [
      {
        id: 'dent_pulpitis_abscess',
        titleAr: 'التهاب عصب حاد وخراج ذروي أولي بالضرس 16',
        titleEn: 'Acute Apical Periodontitis / Dental Abscess Tooth #16',
        chiefComplaintAr: 'ألم نابض شديد بالفك العلوي الأيمن مع تورم لثوي موضعي وحساسية للعض.',
        clinicalFindingsAr:
          'تسوس عميق بالضرس 16، ألم واضح عند القرع العمودي، تورم بسيط بالدهليز اللثوي بدون صعوبة بلع أو تنفس.',
        measurementsSummaryAr: 'FDI #16 · Percussion + · Mild Localized Swelling',
        sampleIndicationAr: 'أشعة ذروية للضرس 16 لتقييم الآفة حول الذروية وطول القنوات الجذرية',
      },
    ],
  },
};

export function getSpecialtyAiSuiteProfile(code: MedicalSpecialtyCode): SpecialtyAiSuiteProfile {
  return SPECIALTY_AI_SUITE_PROFILES[code] ?? SPECIALTY_AI_SUITE_PROFILES.INTERNAL_MEDICINE;
}

// ============================================================================
// MULTI-SPECIALTY DETERMINISTIC MEDICATION SAFETY & CLINIC STOCK GUARDRAIL
// ============================================================================

export type MedicationSafetyAlertSeverity =
  | 'CONTRAINDICATED_ALLERGY'
  | 'CONTRAINDICATED_PREGNANCY'
  | 'PEDIATRIC_CONTRAINDICATION'
  | 'HIGH_CAUTION_DISEASE'
  | 'ELECTROLYTE_RENAL_CAUTION';

export interface MedicationSafetyAlert {
  severity: MedicationSafetyAlertSeverity;
  triggerAr: string;
  warningAr: string;
}

export interface ClinicMedicationCatalogEntry {
  id: number;
  name: string;
  activeIngredient?: string | null;
  concentration?: string | null;
  form?: string | null;
  quantityAvailable?: number | null;
}

export interface ProposedAiMedicationDraft {
  drugName: string;
  genericName: string;
  dosage: string;
  frequency: string;
  duration: string;
  route: string;
  indication: string;
  precautions?: string;
}

export interface EnrichedMedicationSuggestion extends ProposedAiMedicationDraft {
  safetyStatus: 'SAFE_CLEARED' | 'CAUTION_REVIEW' | 'CRITICAL_BLOCKED';
  safetyAlerts: MedicationSafetyAlert[];
  matchedClinicMedication: {
    medicationId: number;
    name: string;
    concentration: string | null;
    inStockQty: number | null;
  } | null;
  pediatricWeightCheckAr?: string | null;
}

const PENICILLIN_FAMILY = [
  'amoxicillin',
  'augmentin',
  'ampicillin',
  'penicillin',
  'piperacillin',
  'co-amoxiclav',
  'اموكسيسيلين',
  'أموكسيسيلين',
  'أوجمنتين',
  'اوجمنتين',
  'بنسلين',
];

const CEPHALOSPORIN_FAMILY = [
  'ceftriaxone',
  'cefixime',
  'cefuroxime',
  'cephalexin',
  'cefdinir',
  'سيفترياكسون',
  'سيفيكسيم',
  'سيفوروكسيم',
];

const SULFA_FAMILY = [
  'sulfamethoxazole',
  'trimethoprim-sulfamethoxazole',
  'cotrimoxazole',
  'bactrim',
  'septrin',
  'sulfasalazine',
  'سلفا',
  'سبترين',
];

const NSAID_FAMILY = [
  'ibuprofen',
  'diclofenac',
  'voltaren',
  'cataflam',
  'ketoprofen',
  'naproxen',
  'meloxicam',
  'celecoxib',
  'etoricoxib',
  'ketorolac',
  'piroxicam',
  'بروفين',
  'إيبوبروفين',
  'ايبوبروفين',
  'فولتارين',
  'كتافلام',
  'ديكلوفيناك',
  'نابروكسين',
  'ميلوكسيكام',
];

const ASPIRIN_KEYWORDS = ['aspirin', 'acetylsalicylic', 'jusprin', 'aspocid', 'أسبرين', 'اسبرين'];

const FLUOROQUINOLONE_FAMILY = [
  'ciprofloxacin',
  'levofloxacin',
  'moxifloxacin',
  'ofloxacin',
  'سيبروفلوكساسين',
  'ليفوفلوكساسين',
  'موكسيفلوكساسين',
];

const TETRACYCLINE_FAMILY = [
  'doxycycline',
  'tetracycline',
  'minocycline',
  'دوكسيسيكلين',
  'تتراسيكلين',
  'مينوسيكلين',
];

const RETINOID_TERATOGENS = [
  'isotretinoin',
  'roaccutane',
  'netlook',
  'acitretin',
  'tretinoin',
  'adapalene',
  'ايزوتريتينوين',
  'إيزوتريتينوين',
  'روأكيوتان',
  'نت لوك',
  'أدابالين',
];

const ACEI_ARB_FAMILY = [
  'ramipril',
  'enalapril',
  'lisinopril',
  'captopril',
  'perindopril',
  'valsartan',
  'losartan',
  'candesartan',
  'telmisartan',
  'irbesartan',
  'olmesartan',
  'sacubitril',
  'entresto',
  'راميبريل',
  'ليزينوبريل',
  'كابتوبريل',
  'فالسارتان',
  'لوسارتان',
  'كانديسارتان',
  'تلميسارتان',
];

const WARFARIN_MTX_TERATOGENS = [
  'warfarin',
  'marevan',
  'methotrexate',
  'valproate',
  'valproic',
  'وارفارين',
  'ماريفان',
  'ميثوتريكسات',
];

const QTC_PROLONGING_MEDS = [
  'azithromycin',
  'clarithromycin',
  'erythromycin',
  'levofloxacin',
  'ciprofloxacin',
  'moxifloxacin',
  'ondansetron',
  'domperidone',
  'amiodarone',
  'sotalol',
  'أزيثرومايسين',
  'ازيثرومايسين',
  'كلاريثرومايسين',
  'دومبيريدون',
  'أميودارون',
];

const NON_SELECTIVE_BETA_BLOCKERS = [
  'propranolol',
  'timolol',
  'carvedilol',
  'nadolol',
  'بروبرانولول',
  'تيمولول',
  'إندرال',
  'اندرال',
];

const STEROID_OCULAR_OR_SYSTEMIC = [
  'dexamethasone',
  'prednisolone',
  'fluorometholone',
  'betamethasone',
  'loteprednol',
  'ديكساميثازون',
  'بريدنيزولون',
  'فلوروميثولون',
];

const ANTICHOLINERGIC_MYDRIATIC = [
  'atropine',
  'cyclopentolate',
  'tropicamide',
  'oxybutynin',
  'amitriptyline',
  'أتروبين',
  'تروبيكاميد',
];

const METFORMIN_CONTRAST_FAMILY = [
  'metformin',
  'glucophage',
  'contrast',
  'iohexol',
  'iodixanol',
  'ميتفورمين',
  'جلوكوفاج',
  'صبغة',
];

const MACROLIDE_FAMILY = ['azithromycin', 'clarithromycin', 'erythromycin', 'أزيثرومايسين', 'كلاريثرومايسين'];

function containsAny(haystack: string, needles: string[]): boolean {
  const norm = haystack.toLowerCase();
  return needles.some((kw) => norm.includes(kw.toLowerCase()));
}

export interface EvaluateSpecialtyMedicationsParams {
  specialtyCode: MedicalSpecialtyCode;
  medications: ProposedAiMedicationDraft[];
  knownAllergies: string[];
  chronicConditions: string[];
  currentMedications?: string[];
  patientAgeYears?: number | null;
  patientGender?: string | null;
  isPregnant?: boolean;
  pediatricWeightKg?: number | null;
  creatinineMgDl?: number | null;
  potassiumMeqL?: number | null;
  iopMaxMmHg?: number | null;
  qtcMs?: number | null;
  clinicCatalog?: ClinicMedicationCatalogEntry[];
}

export function evaluateSpecialtyMedicationSafety(
  params: EvaluateSpecialtyMedicationsParams,
): {
  enrichedMedications: EnrichedMedicationSuggestion[];
  hasCriticalContraindication: boolean;
  totalSafetyAlertsCount: number;
} {
  const allergiesBlob = params.knownAllergies.join(' | ');
  const conditionsBlob = params.chronicConditions.join(' | ');
  const currentMedsBlob = (params.currentMedications ?? []).join(' | ');

  const hasPenicillinAllergy = containsAny(allergiesBlob, [
    'penicillin',
    'amoxicillin',
    'augmentin',
    'بنسلين',
    'اموكسيسيلين',
    'أموكسيسيلين',
  ]);
  const hasSulfaAllergy = containsAny(allergiesBlob, ['sulfa', 'سلفا', 'septrin']);
  const hasNsaidAllergy = containsAny(allergiesBlob, [
    'nsaid',
    'aspirin',
    'ibuprofen',
    'diclofenac',
    'أسبرين',
    'اسبرين',
    'مسكنات',
    'بروفين',
    'فولتارين',
  ]);
  const hasMacrolideAllergy = containsAny(allergiesBlob, ['macrolide', 'azithromycin', 'clarithromycin', 'ماكروليد']);
  const hasQuinoloneAllergy = containsAny(allergiesBlob, ['ciprofloxacin', 'levofloxacin', 'quinolone', 'كينولون']);

  const effectivePregnant =
    Boolean(params.isPregnant) ||
    containsAny(conditionsBlob, ['pregnant', 'pregnancy', 'antenatal', 'حامل', 'حمل']);

  const effectivePediatric =
    params.specialtyCode === 'PEDIATRICS' ||
    (typeof params.patientAgeYears === 'number' && params.patientAgeYears >= 0 && params.patientAgeYears < 14);

  const ageYears = typeof params.patientAgeYears === 'number' ? params.patientAgeYears : null;

  const hasRenalImpairment =
    (typeof params.creatinineMgDl === 'number' && params.creatinineMgDl >= 1.5) ||
    containsAny(conditionsBlob, ['ckd', 'renal', 'kidney', 'قصور كلوي', 'فشل كلوي', 'اعتلال كلوي']);

  const hasPepticUlcer = containsAny(conditionsBlob, ['ulcer', 'gastritis', 'gi bleed', 'قرحة', 'نزيف معدي']);
  const hasAsthmaOrCopd = containsAny(conditionsBlob, ['asthma', 'copd', 'bronchospasm', 'ربو', 'حساسية صدر']);
  const hasHeartFailureOrHtn = containsAny(conditionsBlob, [
    'hypertension',
    'heart failure',
    'hfref',
    'ضغط',
    'فشل القلب',
    'قصور القلب',
  ]);
  const hasGlaucomaOrHighIop =
    (typeof params.iopMaxMmHg === 'number' && params.iopMaxMmHg > 21) ||
    containsAny(conditionsBlob, ['glaucoma', 'ocular hypertension', 'جلوكوما', 'مياه زرقاء', 'ارتفاع ضغط العين']);
  const hasProlongedQt =
    (typeof params.qtcMs === 'number' && params.qtcMs >= 460) ||
    containsAny(conditionsBlob, ['long qt', 'qtc', 'تطاول qt']);
  const hasHyperkalemia = typeof params.potassiumMeqL === 'number' && params.potassiumMeqL >= 5.2;
  const onAnticoagulant = containsAny(currentMedsBlob, ['warfarin', 'apixaban', 'rivaroxaban', 'وارفارين', 'ماريفان']);
  const onIsotretinoin = containsAny(currentMedsBlob, ['isotretinoin', 'roaccutane', 'روأكيوتان', 'ايزوتريتينوين']);

  const catalog = params.clinicCatalog ?? [];

  const enrichedMedications: EnrichedMedicationSuggestion[] = params.medications.map((med) => {
    const combinedDrugText = `${med.drugName} ${med.genericName} ${med.route}`;
    const alerts: MedicationSafetyAlert[] = [];

    // 1. Drug Allergy Checks
    if (hasPenicillinAllergy && containsAny(combinedDrugText, PENICILLIN_FAMILY)) {
      alerts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        triggerAr: 'حساسية مسجلة للبنسلين',
        warningAr: `ممنوع الوصف: المريض لديه حساسية مسجلة للبنسلين ومشتقاته (${med.drugName}). استبدله ببديل غير بيتا-لاكتام.`,
      });
    } else if (hasPenicillinAllergy && containsAny(combinedDrugText, CEPHALOSPORIN_FAMILY)) {
      alerts.push({
        severity: 'HIGH_CAUTION_DISEASE',
        triggerAr: 'حساسية بنسلين (احتمال تفاعل متصالب مع السيفالوسبورين)',
        warningAr: `تنبيه حساسية متصالبة: تحقق من عدم وجود تاريخ تأق شديد للبنسلين قبل وصف (${med.drugName}).`,
      });
    }

    if (hasSulfaAllergy && containsAny(combinedDrugText, SULFA_FAMILY)) {
      alerts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        triggerAr: 'حساسية مسجلة لمركبات السلفا',
        warningAr: `ممنوع الوصف: تعارض مباشر مع حساسية السلفا المسجلة في ملف المريض (${med.drugName}).`,
      });
    }

    if (
      hasNsaidAllergy &&
      (containsAny(combinedDrugText, NSAID_FAMILY) || containsAny(combinedDrugText, ASPIRIN_KEYWORDS))
    ) {
      alerts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        triggerAr: 'حساسية مسجلة لمضادات الالتهاب / الأسبرين',
        warningAr: `ممنوع الوصف: المريض مسجل بحساسية لمسكنات NSAIDs/الأسبرين (${med.drugName}).`,
      });
    }

    if (hasMacrolideAllergy && containsAny(combinedDrugText, MACROLIDE_FAMILY)) {
      alerts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        triggerAr: 'حساسية مسجلة للماكروليد',
        warningAr: `ممنوع الوصف: تعارض حساسية مع عائلة الماكروليد (${med.drugName}).`,
      });
    }

    if (hasQuinoloneAllergy && containsAny(combinedDrugText, FLUOROQUINOLONE_FAMILY)) {
      alerts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        triggerAr: 'حساسية مسجلة للكينولونات',
        warningAr: `ممنوع الوصف: تعارض حساسية مع الفلوروكينولونات (${med.drugName}).`,
      });
    }

    // 2. Pregnancy / OBGYN Teratogenic Safety Checks
    if (effectivePregnant) {
      if (
        containsAny(combinedDrugText, RETINOID_TERATOGENS) ||
        containsAny(combinedDrugText, ACEI_ARB_FAMILY) ||
        containsAny(combinedDrugText, TETRACYCLINE_FAMILY) ||
        containsAny(combinedDrugText, FLUOROQUINOLONE_FAMILY) ||
        containsAny(combinedDrugText, WARFARIN_MTX_TERATOGENS)
      ) {
        alerts.push({
          severity: 'CONTRAINDICATED_PREGNANCY',
          triggerAr: 'حالة حمل مسجلة — خطر تشوه أجنة أو سمية جنينية',
          warningAr: `ممنوع أثناء الحمل: الدواء (${med.drugName}) مصنف خطر على الجنين ويُحظر وصفه للحامل.`,
        });
      } else if (containsAny(combinedDrugText, NSAID_FAMILY)) {
        alerts.push({
          severity: 'CONTRAINDICATED_PREGNANCY',
          triggerAr: 'حالة حمل — مضادات الالتهاب غير الستيرويدية',
          warningAr: `تحذير توليدي حرج: تجنب مضادات الالتهاب NSAIDs (${med.drugName}) في الحمل لمخاطر الانغلاق المبكر للقناة الشريانية ونقص السائل الأمنيوسي.`,
        });
      }
    }

    // 3. Pediatric Contraindications & Weight-Based Dose Verification
    let pediatricWeightCheckAr: string | null = null;
    if (effectivePediatric) {
      if (containsAny(combinedDrugText, ASPIRIN_KEYWORDS)) {
        alerts.push({
          severity: 'PEDIATRIC_CONTRAINDICATION',
          triggerAr: 'مريض أطفال — خطر متلازمة راي (Reye Syndrome)',
          warningAr: `ممنوع في طب الأطفال: يُحظر وصف الأسبرين (${med.drugName}) للأطفال في العدوى الفيروسية والحمى.`,
        });
      }
      if (containsAny(combinedDrugText, TETRACYCLINE_FAMILY) && (ageYears === null || ageYears < 8)) {
        alerts.push({
          severity: 'PEDIATRIC_CONTRAINDICATION',
          triggerAr: 'طفل أقل من 8 سنوات — التتراسيكلينات',
          warningAr: `ممنوع للأطفال دون 8 سنوات: (${med.drugName}) يسبب تصبغاً دائماً بالأسنان وتثبيط نمو الميناء.`,
        });
      }
      if (containsAny(combinedDrugText, FLUOROQUINOLONE_FAMILY)) {
        alerts.push({
          severity: 'PEDIATRIC_CONTRAINDICATION',
          triggerAr: 'طب الأطفال — الفلوروكينولونات',
          warningAr: `تنبيه طب أطفال حرج: تجنب الفلوروكينولونات (${med.drugName}) روتينياً لدى الأطفال لمخاطر المفاصل والغضاريف النامية.`,
        });
      }

      if (typeof params.pediatricWeightKg === 'number' && params.pediatricWeightKg > 0) {
        const w = params.pediatricWeightKg;
        if (containsAny(combinedDrugText, ['paracetamol', 'acetaminophen', 'باراسيتامول', 'سيتال'])) {
          const singleDoseMg = Math.round(w * 15);
          pediatricWeightCheckAr = `مرجع الجرعة الوزنية (${w} كجم): باراسيتامول ${singleDoseMg} مجم للجرعة (15 mg/kg) كل 6 ساعات (بحد أقصى 60 mg/kg/يوم).`;
        } else if (containsAny(combinedDrugText, ['amoxicillin', 'اموكسيسيلين', 'أموكسيسيلين', 'augmentin', 'أوجمنتين'])) {
          const dailyStandardMg = Math.round(w * 45);
          const dailyHighMg = Math.round(w * 80);
          pediatricWeightCheckAr = `مرجع الجرعة الوزنية (${w} كجم): أموكسيسيلين ${dailyStandardMg}–${dailyHighMg} مجم/يوم مقسمة على جرعتين أو ثلاث (45–80 mg/kg/day).`;
        } else if (containsAny(combinedDrugText, ['ibuprofen', 'بروفين', 'إيبوبروفين'])) {
          const singleDoseMg = Math.round(w * 10);
          pediatricWeightCheckAr = `مرجع الجرعة الوزنية (${w} كجم): إيبوبروفين ${singleDoseMg} مجم للجرعة (10 mg/kg) كل 8 ساعات بعد الطعام.`;
        } else if (containsAny(combinedDrugText, ['azithromycin', 'أزيثرومايسين', 'ازيثرومايسين'])) {
          const day1Mg = Math.round(w * 10);
          pediatricWeightCheckAr = `مرجع الجرعة الوزنية (${w} كجم): أزيثرومايسين ${day1Mg} مجم مرة يومياً (10 mg/kg/day).`;
        } else {
          pediatricWeightCheckAr = `يرجى مطابقة الجرعة الموصوفة مع وزن الطفل المسجل (${w} كجم).`;
        }
      }
    }

    // 4. Renal, GI, Asthma, Cardiac, Ophthalmic & Drug-Drug Guardrails
    if (containsAny(combinedDrugText, NSAID_FAMILY)) {
      if (hasRenalImpairment || hasPepticUlcer) {
        alerts.push({
          severity: 'ELECTROLYTE_RENAL_CAUTION',
          triggerAr: hasRenalImpairment ? 'اعتلال كلوي / ارتفاع الكرياتينين' : 'تاريخ قرحة معدية',
          warningAr: `تحذير سلامة: مضادات الالتهاب (${med.drugName}) قد تسبب تدهوراً كلوياً حاداً أو نزفاً هضمياً.`,
        });
      } else if (hasHeartFailureOrHtn) {
        alerts.push({
          severity: 'HIGH_CAUTION_DISEASE',
          triggerAr: 'ارتفاع ضغط الدم / قصور القلب',
          warningAr: `تنبيه قلبي: (${med.drugName}) يسبب احتباس الصوديوم ويرفع ضغط الدم؛ يفضل بديل آمن أو أقل مدة ممكنة.`,
        });
      }
      if (onAnticoagulant) {
        alerts.push({
          severity: 'HIGH_CAUTION_DISEASE',
          triggerAr: 'تداخل مع مميعات الدم الحالية',
          warningAr: `تداخل دوائي: الجمع بين (${med.drugName}) ومضادات التخثر يضاعف خطر النزف.`,
        });
      }
    }

    if (hasAsthmaOrCopd && containsAny(combinedDrugText, NON_SELECTIVE_BETA_BLOCKERS)) {
      alerts.push({
        severity: 'HIGH_CAUTION_DISEASE',
        triggerAr: 'تاريخ ربو شعبي / حساسية صدر',
        warningAr: `تحذير تنفسي: حاصرات بيتا غير الانتقائية بما فيها قطرات التيمولول (${med.drugName}) قد تثير تشنجاً قصبياً.`,
      });
    }

    if (hasGlaucomaOrHighIop) {
      if (containsAny(combinedDrugText, STEROID_OCULAR_OR_SYSTEMIC)) {
        alerts.push({
          severity: 'HIGH_CAUTION_DISEASE',
          triggerAr: 'ارتفاع ضغط العين / جلوكوما',
          warningAr: `تنبيه عيون: الستيرويدات (${med.drugName}) قد ترفع ضغط العين الداخلي IOP وتستوجب مراقبة دقيقة.`,
        });
      }
      if (containsAny(combinedDrugText, ANTICHOLINERGIC_MYDRIATIC)) {
        alerts.push({
          severity: 'HIGH_CAUTION_DISEASE',
          triggerAr: 'جلوكوما / ارتفاع ضغط العين',
          warningAr: `تحذير عيون: مضادات الكولين والموسعات الحدقية (${med.drugName}) قد تفاقم انغلاق الزاوية وارتفاع ضغط العين.`,
        });
      }
    }

    if (hasProlongedQt && containsAny(combinedDrugText, QTC_PROLONGING_MEDS)) {
      alerts.push({
        severity: 'HIGH_CAUTION_DISEASE',
        triggerAr: 'تطاول فترة QTc على تخطيط القلب',
        warningAr: `تنبيه نظم القلب: الدواء (${med.drugName}) قد يطيل فترة QTc ويزيد خطر اضطراب النظم البطيني.`,
      });
    }

    if (hasHyperkalemia && (containsAny(combinedDrugText, ACEI_ARB_FAMILY) || containsAny(combinedDrugText, ['spironolactone', 'سبيرونولاكتون']))) {
      alerts.push({
        severity: 'ELECTROLYTE_RENAL_CAUTION',
        triggerAr: `ارتفاع بوتاسيوم الدم (${params.potassiumMeqL} mEq/L)`,
        warningAr: `تنبيه كهارل: (${med.drugName}) قد يرفع مستوى البوتاسيوم بشكل خطير؛ يلزم متابعة K+ ووظائف الكلى.`,
      });
    }

    if (hasRenalImpairment && containsAny(combinedDrugText, METFORMIN_CONTRAST_FAMILY)) {
      alerts.push({
        severity: 'ELECTROLYTE_RENAL_CAUTION',
        triggerAr: 'ارتفاع الكرياتينين / قصور كلوي',
        warningAr: `تنبيه كلوي: راجع معدل الترشيح eGFR قبل إعطاء (${med.drugName}) لتفادي الحماض اللبني أو اعتلال الكلى بالصبغة.`,
      });
    }

    if (onIsotretinoin && containsAny(combinedDrugText, TETRACYCLINE_FAMILY)) {
      alerts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        triggerAr: 'تداخل دوائي حرج مع الإيزوتريتينوين الحالي',
        warningAr: `تداخل دوائي ممنوع: الجمع بين الإيزوتريتينوين والتتراسيكلينات (${med.drugName}) يسبب ارتفاع الضغط داخل القحف.`,
      });
    }

    // 5. Match against Clinic Pharmacy Catalog
    const normDrug = med.drugName.trim().toLowerCase();
    const normGen = med.genericName.trim().toLowerCase();
    let matchedClinicMedication: EnrichedMedicationSuggestion['matchedClinicMedication'] = null;

    for (const item of catalog) {
      const catName = item.name.trim().toLowerCase();
      const catIng = (item.activeIngredient ?? '').trim().toLowerCase();
      const nameHit =
        (normDrug.length >= 3 && (catName.includes(normDrug) || normDrug.includes(catName))) ||
        (normGen.length >= 3 &&
          ((catIng.length >= 3 && (catIng.includes(normGen) || normGen.includes(catIng))) ||
            catName.includes(normGen)));
      if (nameHit) {
        matchedClinicMedication = {
          medicationId: item.id,
          name: item.name,
          concentration: item.concentration ?? null,
          inStockQty: typeof item.quantityAvailable === 'number' ? item.quantityAvailable : null,
        };
        break;
      }
    }

    const hasCritical = alerts.some(
      (a) =>
        a.severity === 'CONTRAINDICATED_ALLERGY' ||
        a.severity === 'CONTRAINDICATED_PREGNANCY' ||
        a.severity === 'PEDIATRIC_CONTRAINDICATION',
    );

    const safetyStatus: EnrichedMedicationSuggestion['safetyStatus'] = hasCritical
      ? 'CRITICAL_BLOCKED'
      : alerts.length > 0
      ? 'CAUTION_REVIEW'
      : 'SAFE_CLEARED';

    return {
      ...med,
      safetyStatus,
      safetyAlerts: alerts,
      matchedClinicMedication,
      pediatricWeightCheckAr,
    };
  });

  const hasCriticalContraindication = enrichedMedications.some(
    (m) => m.safetyStatus === 'CRITICAL_BLOCKED',
  );
  const totalSafetyAlertsCount = enrichedMedications.reduce(
    (acc, m) => acc + m.safetyAlerts.length,
    0,
  );

  return {
    enrichedMedications,
    hasCriticalContraindication,
    totalSafetyAlertsCount,
  };
}

// ============================================================================
// EXTENDED SPECIALTY QUANTITATIVE CALCULATORS (PEDIATRICS, OBGYN, RADIOLOGY, ENT, COSMETIC)
// ============================================================================

export function evaluatePediatricDosingAndGrowth(input: {
  weightKg: number;
  heightCm: number;
  ageYears: number;
  temperatureC?: number;
}): {
  bmi: number;
  paracetamolSingleDoseMg: number;
  ibuprofenSingleDoseMg: number;
  amoxicillinStandardDailyMg: number;
  amoxicillinHighDailyMg: number;
  maintenanceFluidMlPerDay: number;
  alertsAr: string[];
} {
  const w = Math.max(2, Math.min(120, Number(input.weightKg) || 15));
  const hMeters = Math.max(0.4, Math.min(2.1, (Number(input.heightCm) || 100) / 100));
  const age = Math.max(0.1, Math.min(18, Number(input.ageYears) || 4));
  const bmi = Number((w / (hMeters * hMeters)).toFixed(1));

  // Holliday-Segar 4-2-1 daily fluid formula
  let maintenanceFluidMlPerDay = 0;
  if (w <= 10) {
    maintenanceFluidMlPerDay = Math.round(w * 100);
  } else if (w <= 20) {
    maintenanceFluidMlPerDay = Math.round(1000 + (w - 10) * 50);
  } else {
    maintenanceFluidMlPerDay = Math.round(1500 + (w - 20) * 20);
  }

  const alertsAr: string[] = [];
  if (typeof input.temperatureC === 'number' && input.temperatureC >= 38.5) {
    alertsAr.push(
      `حمى مرتفعة (${input.temperatureC}°C) — يوصى بخافض حرارة محسوب بالوزن وإرواء فموي ومراقبة علامات الخمول.`,
    );
  }
  if (age < 0.5) {
    alertsAr.push('رضيع أقل من 6 أشهر: تجنب الإيبوبروفين واستخدم الباراسيتامول فقط عند اللزوم بإشراف الطبيب.');
  }

  return {
    bmi,
    paracetamolSingleDoseMg: Math.round(w * 15),
    ibuprofenSingleDoseMg: age < 0.5 ? 0 : Math.round(w * 10),
    amoxicillinStandardDailyMg: Math.round(w * 45),
    amoxicillinHighDailyMg: Math.round(w * 85),
    maintenanceFluidMlPerDay,
    alertsAr,
  };
}

export function evaluateObgynAntenatalMetrics(input: {
  gestationalWeeks: number;
  fetalHeartRateBpm: number;
  systolicBp: number;
  diastolicBp: number;
  hemoglobinGDl: number;
}): {
  trimesterAr: string;
  remainingWeeksToTerm: number;
  fhrStatus: 'NORMAL' | 'FETAL_BRADY_OR_TACHY_ALERT';
  preeclampsiaBpAlert: boolean;
  maternalAnemiaAlert: boolean;
  summaryNotesAr: string[];
} {
  const weeks = Math.max(4, Math.min(42, Number(input.gestationalWeeks) || 24));
  const fhr = Math.max(60, Math.min(220, Number(input.fetalHeartRateBpm) || 145));
  const sbp = Math.max(70, Math.min(250, Number(input.systolicBp) || 115));
  const dbp = Math.max(40, Math.min(160, Number(input.diastolicBp) || 74));
  const hgb = Math.max(5, Math.min(18, Number(input.hemoglobinGDl) || 11.5));

  const trimesterAr =
    weeks < 14 ? 'الثلث الأول (1–13 أسبوعاً)' : weeks < 28 ? 'الثلث الثاني (14–27 أسبوعاً)' : 'الثلث الثالث (28–40+ أسبوعاً)';
  const remainingWeeksToTerm = Math.max(0, 40 - weeks);
  const fhrStatus = fhr < 110 || fhr > 160 ? 'FETAL_BRADY_OR_TACHY_ALERT' : 'NORMAL';
  const preeclampsiaBpAlert = sbp >= 140 || dbp >= 90;
  const maternalAnemiaAlert = hgb < 11.0;

  const summaryNotesAr: string[] = [];
  if (preeclampsiaBpAlert) {
    summaryNotesAr.push(
      `تنبيه ضغط الحمل (${sbp}/${dbp} mmHg >= 140/90) — يلزم فحص زلال البول ووظائف الكبد والصفائح لاستبعاد ما قبل تسمم الحمل.`,
    );
  }
  if (fhrStatus !== 'NORMAL') {
    summaryNotesAr.push(
      `نبض الجنين خارج النطاق المرجعي 110–160 bpm (${fhr} bpm) — يستوجب تخطيط قلب جنيني CTG وتقييماً توليدياً فورياً.`,
    );
  }
  if (maternalAnemiaAlert) {
    summaryNotesAr.push(`انخفاض هيموجلوبين الأم (${hgb} g/dL < 11.0 g/dL) — يستدعي دعم الحديد ومتابعة صورة الدم.`);
  }
  if (summaryNotesAr.length === 0) {
    summaryNotesAr.push('المؤشرات الحيوية للأم ونبض الجنين ضمن الحدود الطبيعية لعمر الحمل الحالي.');
  }

  return {
    trimesterAr,
    remainingWeeksToTerm,
    fhrStatus,
    preeclampsiaBpAlert,
    maternalAnemiaAlert,
    summaryNotesAr,
  };
}

export function evaluateRadiologyContrastSafety(input: {
  creatinineMgDl: number;
  ageYears: number;
  isFemale: boolean;
  onMetformin: boolean;
  hasContrastAllergyHistory: boolean;
}): {
  estimatedEgfr: number;
  contrastSafetyTier: 'SAFE_STANDARD' | 'HYDRATION_PRECAUTION' | 'CONTRAINDICATED_OR_NEPHROLOGY';
  recommendationsAr: string[];
} {
  const scr = Math.max(0.3, Math.min(12, Number(input.creatinineMgDl) || 1.0));
  const age = Math.max(18, Math.min(100, Number(input.ageYears) || 45));
  // CKD-EPI 2021 race-free simplified estimation
  const kappa = input.isFemale ? 0.7 : 0.9;
  const alpha = input.isFemale ? -0.241 : -0.302;
  const minRatio = Math.min(scr / kappa, 1);
  const maxRatio = Math.max(scr / kappa, 1);
  const sexFactor = input.isFemale ? 1.012 : 1.0;
  const estimatedEgfr = Math.round(
    142 * Math.pow(minRatio, alpha) * Math.pow(maxRatio, -1.2) * Math.pow(0.9938, age) * sexFactor,
  );

  let contrastSafetyTier: 'SAFE_STANDARD' | 'HYDRATION_PRECAUTION' | 'CONTRAINDICATED_OR_NEPHROLOGY' =
    'SAFE_STANDARD';
  const recommendationsAr: string[] = [];

  if (input.hasContrastAllergyHistory) {
    contrastSafetyTier = 'CONTRAINDICATED_OR_NEPHROLOGY';
    recommendationsAr.push('تاريخ حساسية للصبغة: يُمنع الحقن الروتيني ويفضل بديل بدون صبغة (MRI/US) أو بروتوكول تحضير تحسسي معتمد.');
  }

  if (estimatedEgfr < 30) {
    contrastSafetyTier = 'CONTRAINDICATED_OR_NEPHROLOGY';
    recommendationsAr.push(`انخفاض حاد في معدل الترشيح (eGFR ${estimatedEgfr} mL/min) — تجنب الصبغة الوريدية اليودية إلا لضرورة قصوى بعد استشارة الكلى.`);
  } else if (estimatedEgfr < 45) {
    if (contrastSafetyTier === 'SAFE_STANDARD') contrastSafetyTier = 'HYDRATION_PRECAUTION';
    recommendationsAr.push(`معدل الترشيح متوسط الانخفاض (eGFR ${estimatedEgfr} mL/min) — يوصى بإماهة وريدية بمحلول ملحي متساوي التوتر قبل وبعد الصبغة.`);
  } else {
    recommendationsAr.push(`وظيفة الكلى المقدرة مناسبة لبروتوكول الصبغة القياسي (eGFR ${estimatedEgfr} mL/min/1.73m²).`);
  }

  if (input.onMetformin && estimatedEgfr < 45) {
    recommendationsAr.push('المريض يتناول Metformin مع eGFR < 45: يُوقف الميتفورمين مؤقتاً وقت الصبغة ولمدة 48 ساعة مع إعادة قياس الكرياتينين.');
  }

  return {
    estimatedEgfr,
    contrastSafetyTier,
    recommendationsAr,
  };
}

export function evaluateEntCentorAndAudiometry(input: {
  ageYears: number;
  hasTonsillarExudate: boolean;
  hasTenderAnteriorCervicalNodes: boolean;
  hasFeverOver38: boolean;
  absenceOfCough: boolean;
  pta500HzDb: number;
  pta1000HzDb: number;
  pta2000HzDb: number;
  pta4000HzDb: number;
}): {
  modifiedCentorScore: number;
  strepAntibioticGuidanceAr: string;
  ptaAverageDbHl: number;
  hearingClassificationAr: string;
  hearingGradeCode: 'NORMAL' | 'MILD' | 'MODERATE' | 'MODERATELY_SEVERE' | 'SEVERE_PROFOUND';
} {
  const age = Math.max(1, Math.min(100, Number(input.ageYears) || 25));
  let centor = 0;
  if (input.hasTonsillarExudate) centor += 1;
  if (input.hasTenderAnteriorCervicalNodes) centor += 1;
  if (input.hasFeverOver38) centor += 1;
  if (input.absenceOfCough) centor += 1;
  if (age >= 3 && age <= 14) centor += 1;
  else if (age >= 45) centor -= 1;

  let strepAntibioticGuidanceAr = '';
  if (centor <= 1) {
    strepAntibioticGuidanceAr =
      'احتمال التهاب اللوز العقدي منخفض (<10%) — لا يوصى بمضاد حيوي روتيني ولا بمسحة بلعوم؛ يُكتفى بالعلاج الداعم والمسكنات.';
  } else if (centor <= 3) {
    strepAntibioticGuidanceAr =
      'احتمال متوسط لالتهاب البلعوم العقدي GAS (15–35%) — يوصى بإجراء اختبار المستضد السريع RADT أو مزرعة حلق والبدء بالمضاد فقط عند الإيجابية.';
  } else {
    strepAntibioticGuidanceAr =
      'احتمال مرتفع لالتهاب اللوز البكتيري العقدي (>50%) — يوصى بفحص RADT أو البدء التجريبي بالبنسلين / أموكسيسيلين (أو بديل آمن عند الحساسية).';
  }

  const f500 = Math.max(-10, Math.min(120, Number(input.pta500HzDb) || 15));
  const f1000 = Math.max(-10, Math.min(120, Number(input.pta1000HzDb) || 15));
  const f2000 = Math.max(-10, Math.min(120, Number(input.pta2000HzDb) || 20));
  const f4000 = Math.max(-10, Math.min(120, Number(input.pta4000HzDb) || 20));
  const ptaAverageDbHl = Number(((f500 + f1000 + f2000 + f4000) / 4).toFixed(1));

  let hearingGradeCode: 'NORMAL' | 'MILD' | 'MODERATE' | 'MODERATELY_SEVERE' | 'SEVERE_PROFOUND' =
    'NORMAL';
  let hearingClassificationAr = 'سمع طبيعي ضمن الحدود المرجعية (<= 25 dB HL)';

  if (ptaAverageDbHl > 70) {
    hearingGradeCode = 'SEVERE_PROFOUND';
    hearingClassificationAr =
      'ضعف سمع شديد إلى عميق (> 70 dB HL) — يستوجب تقييم معينات سمعية متقدمة أو زراعة قوقعة وتصوير عظم الصدغ.';
  } else if (ptaAverageDbHl > 55) {
    hearingGradeCode = 'MODERATELY_SEVERE';
    hearingClassificationAr =
      'ضعف سمع متوسط إلى شديد (56–70 dB HL) — يوصى بتأهيل سمعي ومعينة سمعية رقمية مع قياس ضغط الأذن الوسطى.';
  } else if (ptaAverageDbHl > 40) {
    hearingGradeCode = 'MODERATE';
    hearingClassificationAr =
      'ضعف سمع متوسط (41–55 dB HL) — يؤثر على تمييز الكلام اليومي ويستدعي تحديد النوع (توصيلي أم حسي عصبي).';
  } else if (ptaAverageDbHl > 25) {
    hearingGradeCode = 'MILD';
    hearingClassificationAr =
      'ضعف سمع خفيف (26–40 dB HL) — متابعة مخطط السمع وضغط الأذن Tympanometry لاستبعاد انصباب الأذن الوسطى.';
  }

  return {
    modifiedCentorScore: centor,
    strepAntibioticGuidanceAr,
    ptaAverageDbHl,
    hearingClassificationAr,
    hearingGradeCode,
  };
}

export function evaluateDermLaserAndIsotretinoin(input: {
  fitzpatrickType: 1 | 2 | 3 | 4 | 5 | 6;
  isTannedOrRecentSun: boolean;
  weightKg: number;
  dailyDoseMg: number;
  completedDays: number;
}): {
  recommendedLaserWavelengthAr: string;
  pihRiskLevel: 'LOW' | 'MODERATE' | 'HIGH';
  laserSafetyNotesAr: string[];
  targetCumulativeMinMg: number;
  targetCumulativeMaxMg: number;
  achievedCumulativeMg: number;
  remainingDaysTo120MgKg: number;
} {
  const fitz = Math.max(1, Math.min(6, Math.round(Number(input.fitzpatrickType) || 3))) as
    | 1
    | 2
    | 3
    | 4
    | 5
    | 6;
  const weight = Math.max(25, Math.min(180, Number(input.weightKg) || 65));
  const dailyDose = Math.max(5, Math.min(120, Number(input.dailyDoseMg) || 40));
  const days = Math.max(0, Math.min(730, Math.round(Number(input.completedDays) || 0)));

  let recommendedLaserWavelengthAr = 'Alexandrite 755nm أو Diode 810nm مع تبريد قياسي';
  let pihRiskLevel: 'LOW' | 'MODERATE' | 'HIGH' = 'LOW';
  const laserSafetyNotesAr: string[] = [];

  if (fitz >= 5) {
    recommendedLaserWavelengthAr = 'Long-Pulsed Nd:YAG 1064nm حصرياً بنبضة طويلة وتبريد نشط';
    pihRiskLevel = 'HIGH';
    laserSafetyNotesAr.push(
      'بشرة داكنة (Fitzpatrick V–VI): تجنب Alexandrite 755nm و IPL تماماً لخطر الحروق والتصبغ التالي للالتهاب PIH.',
    );
  } else if (fitz === 4) {
    recommendedLaserWavelengthAr = 'Nd:YAG 1064nm أو Diode 810nm بطاقة محافظة ونبضة ممتدة';
    pihRiskLevel = 'MODERATE';
    laserSafetyNotesAr.push(
      'بشرة حنطية متوسط/داكنة (Fitzpatrick IV): يلزم اختبار نبضة تجريبية (Test Spot) وواقي شمس SPF 50+ منتظم.',
    );
  } else {
    laserSafetyNotesAr.push('بشرة فاتحة إلى متوسطة (Fitzpatrick I–III): استجابة ممتازة مع التزام التبريد الموضعي.');
  }

  if (input.isTannedOrRecentSun) {
    pihRiskLevel = 'HIGH';
    laserSafetyNotesAr.push(
      'تنبيه اسمرار شمسي حديث: يُؤجل إجراء الليزر 2–4 أسابيع لتفادي امتصاص الميلانين السطحي وحدوث تصبغات أو حروق.',
    );
  }

  const targetCumulativeMinMg = Math.round(weight * 120);
  const targetCumulativeMaxMg = Math.round(weight * 150);
  const achievedCumulativeMg = Math.round(dailyDose * days);
  const remainingMg = Math.max(0, targetCumulativeMinMg - achievedCumulativeMg);
  const remainingDaysTo120MgKg = Math.ceil(remainingMg / dailyDose);

  return {
    recommendedLaserWavelengthAr,
    pihRiskLevel,
    laserSafetyNotesAr,
    targetCumulativeMinMg,
    targetCumulativeMaxMg,
    achievedCumulativeMg,
    remainingDaysTo120MgKg,
  };
}

export function evaluatePhysioRehabRecovery(input: {
  activeRomDeg: number;
  normalTargetRomDeg: number;
  vasPainInitial: number;
  vasPainCurrent: number;
  mmtStrengthGrade: number;
  patientAgeYears: number;
  restingHrBpm: number;
}): {
  romRecoveryPercent: number;
  romDeficitDeg: number;
  vasImprovementDelta: number;
  functionalPhaseAr: string;
  aerobicTargetHrMinBpm: number;
  aerobicTargetHrMaxBpm: number;
} {
  const targetRom = Math.max(15, Math.min(220, Number(input.normalTargetRomDeg) || 135));
  const activeRom = Math.max(0, Math.min(220, Number(input.activeRomDeg) || 95));
  const romRecoveryPercent = Math.min(100, Math.round((activeRom / targetRom) * 100));
  const romDeficitDeg = Math.max(0, Math.round(targetRom - activeRom));

  const vasInit = Math.max(0, Math.min(10, Number(input.vasPainInitial) || 7));
  const vasCurr = Math.max(0, Math.min(10, Number(input.vasPainCurrent) || 3));
  const vasImprovementDelta = Number((vasInit - vasCurr).toFixed(1));

  const mmt = Math.max(0, Math.min(5, Math.round(Number(input.mmtStrengthGrade) || 4)));
  const age = Math.max(12, Math.min(95, Number(input.patientAgeYears) || 40));
  const rhr = Math.max(40, Math.min(120, Number(input.restingHrBpm) || 72));

  let functionalPhaseAr = '';
  if (romRecoveryPercent >= 85 && mmt >= 4 && vasCurr <= 2) {
    functionalPhaseAr =
      'مرحلة التقوية الوظيفية المتقدمة والعودة التدريجية للنشاط الكامل (ROM >= 85% و MMT >= 4/5).';
  } else if (romRecoveryPercent >= 60 && mmt >= 3) {
    functionalPhaseAr =
      'مرحلة استعادة المدى الحركي النشط والتقوية متدرجة المقاومة (Active-Assisted to Isotonic Phase).';
  } else {
    functionalPhaseAr =
      'المرحلة الحادة / الحماية والتحكم بالألم والوذمة مع تمارين مدى حركي سلبي لطيف (Protection & PROM).';
  }

  // Karvonen target aerobic rehab heart rate zone (50% - 70% HR Reserve)
  const maxHr = Math.max(rhr + 20, 220 - age);
  const hrReserve = maxHr - rhr;
  const aerobicTargetHrMinBpm = Math.round(rhr + hrReserve * 0.5);
  const aerobicTargetHrMaxBpm = Math.round(rhr + hrReserve * 0.7);

  return {
    romRecoveryPercent,
    romDeficitDeg,
    vasImprovementDelta,
    functionalPhaseAr,
    aerobicTargetHrMinBpm,
    aerobicTargetHrMaxBpm,
  };
}

export function classifyInvestigationOrderType(rawItem: string):
  | {
      orderType: 'RADIOLOGY';
      modality: string;
      bodyRegion: string;
    }
  | {
      orderType: 'LAB';
      testName: string;
      category: string;
    } {
  const cleaned = rawItem.trim().replace(/^[•\-*\d.)\s]+/, '').trim();
  const lower = cleaned.toLowerCase();

  const isMri = /\bmri\b|رنين مغناطيسي|اشعة رنين|أشعة رنين/.test(lower);
  const isCt = /\bct\b|مقطعية|اشعة مقطعية|أشعة مقطعية|\bcbct\b/.test(lower);
  const isUs =
    /ultrasound|سونار|موجات فوق صوتية|دوبلر|doppler|ايكو|إيكو|\becho\b|echocardiogra/.test(lower);
  const isOctOrFundus = /\boct\b|قاع العين|تصوير شبكية|fundus/.test(lower);
  const isXray =
    /x-ray|xray|أشعة سينية|اشعة سينية|أشعة عادية|اشعة عادية|بانوراما|panoram|mammogra|ماموجرام|اشعة صدر|أشعة صدر|chest radiograph/.test(
      lower,
    );

  if (isMri || isCt || isUs || isOctOrFundus || isXray) {
    let modality = 'X-Ray (أشعة عادية)';
    if (isMri) modality = 'MRI (رنين مغناطيسي)';
    else if (isCt) modality = 'CT (أشعة مقطعية)';
    else if (isUs) modality = 'Ultrasound (سونار / إيكو)';
    else if (isOctOrFundus) modality = 'OCT / Fundus (تصوير شبكية)';

    return {
      orderType: 'RADIOLOGY',
      modality,
      bodyRegion: cleaned.slice(0, 140) || 'المنطقة المحددة سريرياً',
    };
  }

  let category = 'تحاليل الدم والكيمياء';
  if (/بول|urine|زلال/.test(lower)) category = 'تحاليل البول والكلى';
  else if (/مزرعة|culture|مسحة|swab|\bpcr\b/.test(lower)) category = 'ميكروبيولوجي ومزارع';
  else if (/هرمون|tsh|ft4|hba1c|سكر|غدة|فيتامين/.test(lower)) category = 'هرمونات وغدد صماء';
  else if (/تخطيط|ecg|سمع|audiomet/.test(lower)) category = 'فحوصات تشخيصية تخصصية';

  return {
    orderType: 'LAB',
    testName: cleaned.slice(0, 180) || 'تحليل مخبري تخصصي',
    category,
  };
}

