import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FlaskConical,
  ImagePlus,
  MessageCircle,
  Pill,
  Plus,
  Printer,
  ScanLine,
  Send,
  ShieldAlert,
  Stethoscope,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage, MedicalSpecialtyCode } from '../types/hakeem';
import { MEDICAL_SPECIALTY_REGISTRY } from '../specialties/registry';
import type { ImagingModalityCode } from '../utils/aiGovernanceLogic';
import {
  evaluateDermLaserAndIsotretinoin,
  evaluateEntCentorAndAudiometry,
  evaluateObgynAntenatalMetrics,
  evaluatePediatricDosingAndGrowth,
  evaluatePhysioRehabRecovery,
  evaluateRadiologyContrastSafety,
  getSpecialtyAiSuiteProfile,
  type EnrichedMedicationSuggestion,
  type SpecialtyClinicalCasePreset,
  type SpecialtyStudioSubMode,
} from '../utils/specialtyAiClinicalSuiteLogic';
import { generateSpecialtyDemoScanDataUrl } from '../utils/specialtyDemoScanCanvas';
import type { PrintableImageBlock } from './DentalSmileStudio';
import { SpecialtyAiWorkbenchPanel } from './SpecialtyAiWorkbenchPanel';
import { WhatsAppShareModal, type WhatsAppSharePayload } from './WhatsAppShareModal';

interface PatientBasicOption {
  id: number;
  fullName: string;
  mrn: string;
  gender?: string;
  phone?: string | null;
}

interface DoctorBasicOption {
  id: number;
  fullName: string;
  specialty?: string;
}

interface PatientImagingStudyOption {
  id: number;
  studyUid: string;
  modality: ImagingModalityCode;
  bodyRegion: string;
  studyTitle: string;
  clinicalIndication: string | null;
  createdAt: string;
  primaryImage: {
    id: number;
    fileName: string;
    mimeType: string;
    contentDataUrl: string;
    widthPx: number | null;
    heightPx: number | null;
  } | null;
}

interface ImagingReadResponse {
  aiRequest: { id: number };
  aiResult: { id: number };
  study: {
    id: number;
    studyUid: string;
    modality: string;
    bodyRegion: string;
    studyTitle: string;
  };
  signedStreamUrl: string | null;
  confidence: {
    normalizedScore: number;
    band: string;
  };
  imagingAnalysis: {
    technicalQualityAssessment: string;
    anatomicalFindings: Array<{
      region: string;
      observation: string;
      status: 'NORMAL' | 'ATTENTION' | 'ABNORMAL';
    }>;
    roiHighlights: Array<{
      label: string;
      severity: 'NORMAL' | 'ATTENTION' | 'URGENT';
      xPercent: number;
      yPercent: number;
      clinicalNote: string;
    }>;
    preliminaryImpression: string;
    differentialDiagnoses: Array<{
      diagnosisText: string;
      icd10Code: string;
      likelihood: 'HIGH' | 'MODERATE' | 'LOW';
    }>;
    recommendedNextSteps: string[];
    uncertaintyDisclaimer: string;
  };
}

interface DiagnosisAndRxResponse {
  aiRequest: { id: number };
  aiResult: { id: number };
  recommendationId: number;
  confidence: {
    normalizedScore: number;
    band: string;
  };
  patientSafetyContext: {
    ageYears: number | null;
    gender: string | null;
    knownAllergies: string[];
    chronicConditions: string[];
    currentMedications: string[];
  };
  clinicalPlan: {
    primaryDiagnosis: {
      diagnosisText: string;
      icd10Code: string;
      confidenceScore: number;
      clinicalReasoning: string;
    };
    differentialDiagnoses: Array<{
      diagnosisText: string;
      icd10Code: string;
      likelihood: 'HIGH' | 'MODERATE' | 'LOW';
      distinguishingFeatures: string;
      confirmatoryTests: string;
    }>;
    redFlags: string[];
    suggestedMedications: EnrichedMedicationSuggestion[];
    hasCriticalContraindication: boolean;
    totalSafetyAlertsCount: number;
    recommendedInvestigations: string[];
    nonPharmacologicalPlan: string[];
    followUpSchedule: string;
    uncertaintyDisclaimer: string;
  };
}

interface EditablePrescriptionDraftRow extends EnrichedMedicationSuggestion {
  rowKey: string;
  selectedForRx: boolean;
  customInstructions: string;
}

interface SpecialtyClinicalAiStudioProps {
  language: AppLanguage;
  canWriteEmr: boolean;
  canUseAi: boolean;
  initialSpecialtyCode?: MedicalSpecialtyCode;
  initialPatientId?: number;
  initialSubMode?: SpecialtyStudioSubMode;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  onRequestPrint: (
    title: string,
    lines: string[],
    images?: PrintableImageBlock[],
  ) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onDataChanged?: () => void;
}

export function SpecialtyClinicalAiStudio({
  language,
  canWriteEmr,
  canUseAi,
  initialSpecialtyCode,
  initialPatientId,
  initialSubMode,
  enabledSpecialtyCodes,
  onRequestPrint,
  onNotify,
  onDataChanged,
}: SpecialtyClinicalAiStudioProps) {
  const isAr = language === 'ar';

  const availableSpecialties = useMemo(() => {
    if (enabledSpecialtyCodes && enabledSpecialtyCodes.length > 0) {
      return MEDICAL_SPECIALTY_REGISTRY.filter((sp) => enabledSpecialtyCodes.includes(sp.code));
    }
    return MEDICAL_SPECIALTY_REGISTRY;
  }, [enabledSpecialtyCodes]);

  const isSingleSpecialtyClinic = availableSpecialties.length === 1;

  const resolveValidSpecialty = (preferred?: MedicalSpecialtyCode): MedicalSpecialtyCode => {
    if (preferred && availableSpecialties.some((sp) => sp.code === preferred)) {
      return preferred;
    }
    const nonDentalFirst = availableSpecialties.find((sp) => sp.code !== 'DENTISTRY');
    return nonDentalFirst?.code ?? availableSpecialties[0]?.code ?? 'INTERNAL_MEDICINE';
  };

  const [selectedSpecialty, setSelectedSpecialty] = useState<MedicalSpecialtyCode>(() =>
    resolveValidSpecialty(initialSpecialtyCode),
  );
  const [subMode, setSubMode] = useState<SpecialtyStudioSubMode>(
    initialSubMode ?? 'DIAGNOSIS_RX',
  );

  const [patients, setPatients] = useState<PatientBasicOption[]>([]);
  const [doctors, setDoctors] = useState<DoctorBasicOption[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number>(initialPatientId ?? 0);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number>(0);

  const profile = useMemo(
    () => getSpecialtyAiSuiteProfile(selectedSpecialty),
    [selectedSpecialty],
  );
  const specialtyMeta = useMemo(
    () =>
      availableSpecialties.find((sp) => sp.code === selectedSpecialty) ??
      availableSpecialties[0],
    [availableSpecialties, selectedSpecialty],
  );

  // =========================================================================
  // SUB-MODE 1 STATE: SPECIALTY MEDICAL IMAGING AI READER
  // =========================================================================
  const [patientStudies, setPatientStudies] = useState<PatientImagingStudyOption[]>([]);
  const [loadingStudies, setLoadingStudies] = useState(false);
  const [selectedStudyId, setSelectedStudyId] = useState<number>(0);
  const [uploadedScan, setUploadedScan] = useState<{
    fileName: string;
    mimeType: string;
    contentDataUrl: string;
    widthPx: number | null;
    heightPx: number | null;
  } | null>(null);
  const [imagingModality, setImagingModality] = useState<ImagingModalityCode>(
    profile.defaultModality,
  );
  const [bodyRegion, setBodyRegion] = useState<string>(profile.defaultBodyRegionAr);
  const [studyTitle, setStudyTitle] = useState<string>(profile.defaultStudyTitleAr);
  const [clinicalIndication, setClinicalIndication] = useState<string>(
    profile.clinicalPresets[0]?.sampleIndicationAr ?? profile.defaultStudyTitleAr,
  );
  const [saveRoiAnnotations, setSaveRoiAnnotations] = useState<boolean>(true);
  const [runningImagingRead, setRunningImagingRead] = useState<boolean>(false);
  const [imagingResult, setImagingResult] = useState<ImagingReadResponse | null>(null);
  const [activeRoiIndex, setActiveRoiIndex] = useState<number | null>(null);

  // =========================================================================
  // SUB-MODE 2 STATE: DIFFERENTIAL DIAGNOSIS & SMART PRESCRIPTION AI
  // =========================================================================
  const [chiefComplaint, setChiefComplaint] = useState<string>(
    profile.clinicalPresets[0]?.chiefComplaintAr ?? '',
  );
  const [clinicalFindings, setClinicalFindings] = useState<string>(
    profile.clinicalPresets[0]?.clinicalFindingsAr ?? '',
  );
  const [measurementsSummary, setMeasurementsSummary] = useState<string>(
    profile.clinicalPresets[0]?.measurementsSummaryAr ?? '',
  );

  // Clinical Safety Numeric Context
  const [weightKgInput, setWeightKgInput] = useState<string>(
    profile.clinicalPresets[0]?.numericContext?.weightKg
      ? String(profile.clinicalPresets[0].numericContext.weightKg)
      : '',
  );
  const [isPregnantInput, setIsPregnantInput] = useState<boolean>(
    Boolean(profile.clinicalPresets[0]?.numericContext?.isPregnant),
  );
  const [creatinineInput, setCreatinineInput] = useState<string>(
    profile.clinicalPresets[0]?.numericContext?.creatinineMgDl
      ? String(profile.clinicalPresets[0].numericContext.creatinineMgDl)
      : '',
  );
  const [potassiumInput, setPotassiumInput] = useState<string>(
    profile.clinicalPresets[0]?.numericContext?.potassiumMeqL
      ? String(profile.clinicalPresets[0].numericContext.potassiumMeqL)
      : '',
  );
  const [iopInput, setIopInput] = useState<string>(
    profile.clinicalPresets[0]?.numericContext?.iopMaxMmHg
      ? String(profile.clinicalPresets[0].numericContext.iopMaxMmHg)
      : '',
  );
  const [qtcInput, setQtcInput] = useState<string>(
    profile.clinicalPresets[0]?.numericContext?.qtcMs
      ? String(profile.clinicalPresets[0].numericContext.qtcMs)
      : '',
  );

  const [runningDiagnosisRx, setRunningDiagnosisRx] = useState<boolean>(false);
  const [diagnosisRxResult, setDiagnosisRxResult] = useState<DiagnosisAndRxResponse | null>(null);

  // Physician-Editable Diagnosis & Prescription Approval State
  const [editableDiagnosisText, setEditableDiagnosisText] = useState<string>('');
  const [editableIcd10, setEditableIcd10] = useState<string>('');
  const [editableAssessment, setEditableAssessment] = useState<string>('');
  const [editablePlanText, setEditablePlanText] = useState<string>('');
  const [editableGeneralRxInstructions, setEditableGeneralRxInstructions] = useState<string>('');
  const [editableMedRows, setEditableMedRows] = useState<EditablePrescriptionDraftRow[]>([]);
  const [physicianOverrideNote, setPhysicianOverrideNote] = useState<string>('');
  const [approvingToEmr, setApprovingToEmr] = useState<boolean>(false);
  const [approvedConfirmation, setApprovedConfirmation] = useState<{
    specialtyExaminationId: number;
    visitId: number;
    prescriptionId: number | null;
    diagnosisText: string;
    medsCount: number;
  } | null>(null);
  const [dispatchingOrders, setDispatchingOrders] = useState<boolean>(false);
  const [dispatchedSummary, setDispatchedSummary] = useState<{
    labCount: number;
    radCount: number;
  } | null>(null);
  const [whatsAppPayload, setWhatsAppPayload] = useState<WhatsAppSharePayload | null>(null);

  // =========================================================================
  // SUB-MODE 3 STATE: EXTENDED SPECIALTY QUANTITATIVE CALCULATORS
  // =========================================================================
  const [pedsCalcWeight, setPedsCalcWeight] = useState<number>(16);
  const [pedsCalcHeight, setPedsCalcHeight] = useState<number>(103);
  const [pedsCalcAge, setPedsCalcAge] = useState<number>(4);
  const [pedsCalcTemp, setPedsCalcTemp] = useState<number>(38.8);

  const [obCalcWeeks, setObCalcWeeks] = useState<number>(24);
  const [obCalcFhr, setObCalcFhr] = useState<number>(148);
  const [obCalcSbp, setObCalcSbp] = useState<number>(118);
  const [obCalcDbp, setObCalcDbp] = useState<number>(74);
  const [obCalcHgb, setObCalcHgb] = useState<number>(10.6);

  const [radCalcCreatinine, setRadCalcCreatinine] = useState<number>(1.25);
  const [radCalcAge, setRadCalcAge] = useState<number>(58);
  const [radCalcFemale, setRadCalcFemale] = useState<boolean>(false);
  const [radCalcMetformin, setRadCalcMetformin] = useState<boolean>(true);
  const [radCalcAllergy, setRadCalcAllergy] = useState<boolean>(false);

  // ENT Centor & Pure-Tone Audiometry Calculator
  const [entAge, setEntAge] = useState<number>(11);
  const [entExudate, setEntExudate] = useState<boolean>(true);
  const [entNodes, setEntNodes] = useState<boolean>(true);
  const [entFever, setEntFever] = useState<boolean>(true);
  const [entNoCough, setEntNoCough] = useState<boolean>(true);
  const [entPta500, setEntPta500] = useState<number>(30);
  const [entPta1000, setEntPta1000] = useState<number>(35);
  const [entPta2000, setEntPta2000] = useState<number>(40);
  const [entPta4000, setEntPta4000] = useState<number>(45);

  // Dermatology & Cosmetic Laser / Isotretinoin Calculator
  const [dermFitz, setDermFitz] = useState<1 | 2 | 3 | 4 | 5 | 6>(4);
  const [dermTanned, setDermTanned] = useState<boolean>(false);
  const [dermWeight, setDermWeight] = useState<number>(62);
  const [dermDailyMg, setDermDailyMg] = useState<number>(40);
  const [dermDays, setDermDays] = useState<number>(75);

  // Physiotherapy & Orthopedics ROM / Rehab Recovery Calculator
  const [physioActiveRom, setPhysioActiveRom] = useState<number>(105);
  const [physioTargetRom, setPhysioTargetRom] = useState<number>(135);
  const [physioVasInit, setPhysioVasInit] = useState<number>(8);
  const [physioVasCurr, setPhysioVasCurr] = useState<number>(3);
  const [physioMmt, setPhysioMmt] = useState<number>(4);
  const [physioAge, setPhysioAge] = useState<number>(38);
  const [physioRestingHr, setPhysioRestingHr] = useState<number>(70);

  const pedsCalcOutput = useMemo(
    () =>
      evaluatePediatricDosingAndGrowth({
        weightKg: pedsCalcWeight,
        heightCm: pedsCalcHeight,
        ageYears: pedsCalcAge,
        temperatureC: pedsCalcTemp,
      }),
    [pedsCalcWeight, pedsCalcHeight, pedsCalcAge, pedsCalcTemp],
  );

  const obCalcOutput = useMemo(
    () =>
      evaluateObgynAntenatalMetrics({
        gestationalWeeks: obCalcWeeks,
        fetalHeartRateBpm: obCalcFhr,
        systolicBp: obCalcSbp,
        diastolicBp: obCalcDbp,
        hemoglobinGDl: obCalcHgb,
      }),
    [obCalcWeeks, obCalcFhr, obCalcSbp, obCalcDbp, obCalcHgb],
  );

  const radCalcOutput = useMemo(
    () =>
      evaluateRadiologyContrastSafety({
        creatinineMgDl: radCalcCreatinine,
        ageYears: radCalcAge,
        isFemale: radCalcFemale,
        onMetformin: radCalcMetformin,
        hasContrastAllergyHistory: radCalcAllergy,
      }),
    [radCalcCreatinine, radCalcAge, radCalcFemale, radCalcMetformin, radCalcAllergy],
  );

  const entCalcOutput = useMemo(
    () =>
      evaluateEntCentorAndAudiometry({
        ageYears: entAge,
        hasTonsillarExudate: entExudate,
        hasTenderAnteriorCervicalNodes: entNodes,
        hasFeverOver38: entFever,
        absenceOfCough: entNoCough,
        pta500HzDb: entPta500,
        pta1000HzDb: entPta1000,
        pta2000HzDb: entPta2000,
        pta4000HzDb: entPta4000,
      }),
    [
      entAge,
      entExudate,
      entNodes,
      entFever,
      entNoCough,
      entPta500,
      entPta1000,
      entPta2000,
      entPta4000,
    ],
  );

  const dermCalcOutput = useMemo(
    () =>
      evaluateDermLaserAndIsotretinoin({
        fitzpatrickType: dermFitz,
        isTannedOrRecentSun: dermTanned,
        weightKg: dermWeight,
        dailyDoseMg: dermDailyMg,
        completedDays: dermDays,
      }),
    [dermFitz, dermTanned, dermWeight, dermDailyMg, dermDays],
  );

  const physioCalcOutput = useMemo(
    () =>
      evaluatePhysioRehabRecovery({
        activeRomDeg: physioActiveRom,
        normalTargetRomDeg: physioTargetRom,
        vasPainInitial: physioVasInit,
        vasPainCurrent: physioVasCurr,
        mmtStrengthGrade: physioMmt,
        patientAgeYears: physioAge,
        restingHrBpm: physioRestingHr,
      }),
    [
      physioActiveRom,
      physioTargetRom,
      physioVasInit,
      physioVasCurr,
      physioMmt,
      physioAge,
      physioRestingHr,
    ],
  );

  // Sync external deep-link props
  useEffect(() => {
    if (initialSpecialtyCode && availableSpecialties.some((s) => s.code === initialSpecialtyCode)) {
      applySpecialtyDefaults(initialSpecialtyCode);
    }
  }, [initialSpecialtyCode, availableSpecialties]);

  useEffect(() => {
    if (initialSubMode) {
      setSubMode(initialSubMode);
    }
  }, [initialSubMode]);

  useEffect(() => {
    if (initialPatientId) {
      setSelectedPatientId(initialPatientId);
    }
  }, [initialPatientId]);

  // Load clinic patients & doctors directory
  useEffect(() => {
    let cancelled = false;
    const loadBaseLists = async () => {
      try {
        const [patRes, dirRes] = await Promise.all([
          apiFetch<{ patients: PatientBasicOption[] }>('/api/patients?pageSize=60'),
          apiFetch<{ doctors: DoctorBasicOption[] }>('/api/directory').catch(() => ({
            doctors: [],
          })),
        ]);
        if (cancelled) return;

        const patList = patRes.patients ?? [];
        setPatients(patList);
        if (initialPatientId && patList.some((p) => p.id === initialPatientId)) {
          setSelectedPatientId(initialPatientId);
        } else if (patList[0] && selectedPatientId === 0) {
          setSelectedPatientId(patList[0].id);
        }

        const docList = dirRes.doctors ?? [];
        setDoctors(docList);
        if (docList[0] && selectedDoctorId === 0) {
          setSelectedDoctorId(docList[0].id);
        }
      } catch (err) {
        if (!cancelled) {
          onNotify(
            err instanceof Error ? err.message : 'تعذر تحميل قائمة المرضى والأطباء.',
            'error',
          );
        }
      }
    };

    void loadBaseLists();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load patient imaging studies whenever patient changes
  useEffect(() => {
    if (!selectedPatientId) {
      setPatientStudies([]);
      setSelectedStudyId(0);
      return;
    }

    let cancelled = false;
    const fetchPatientStudies = async () => {
      setLoadingStudies(true);
      try {
        const res = await apiFetch<{ studies: PatientImagingStudyOption[] }>(
          `/api/imaging/studies?patientId=${selectedPatientId}`,
        );
        if (cancelled) return;
        const list = res.studies ?? [];
        setPatientStudies(list);
        const matchingModalityStudy = list.find((st) =>
          profile.supportedModalities.includes(st.modality),
        );
        if (matchingModalityStudy && !uploadedScan) {
          setSelectedStudyId(matchingModalityStudy.id);
        } else {
          setSelectedStudyId(0);
        }
      } catch {
        if (!cancelled) {
          setPatientStudies([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingStudies(false);
        }
      }
    };

    void fetchPatientStudies();
    return () => {
      cancelled = true;
    };
  }, [selectedPatientId, selectedSpecialty]);

  const applyPresetToForm = (preset: SpecialtyClinicalCasePreset) => {
    setChiefComplaint(preset.chiefComplaintAr);
    setClinicalFindings(preset.clinicalFindingsAr);
    setMeasurementsSummary(preset.measurementsSummaryAr);
    setClinicalIndication(preset.sampleIndicationAr);
    setWeightKgInput(
      preset.numericContext?.weightKg ? String(preset.numericContext.weightKg) : '',
    );
    setIsPregnantInput(Boolean(preset.numericContext?.isPregnant));
    setCreatinineInput(
      preset.numericContext?.creatinineMgDl ? String(preset.numericContext.creatinineMgDl) : '',
    );
    setPotassiumInput(
      preset.numericContext?.potassiumMeqL ? String(preset.numericContext.potassiumMeqL) : '',
    );
    setIopInput(
      preset.numericContext?.iopMaxMmHg ? String(preset.numericContext.iopMaxMmHg) : '',
    );
    setQtcInput(preset.numericContext?.qtcMs ? String(preset.numericContext.qtcMs) : '');
    setApprovedConfirmation(null);
    setDispatchedSummary(null);
  };

  const applySpecialtyDefaults = (nextCode: MedicalSpecialtyCode) => {
    setSelectedSpecialty(nextCode);
    const nextProfile = getSpecialtyAiSuiteProfile(nextCode);
    setImagingModality(nextProfile.defaultModality);
    setBodyRegion(nextProfile.defaultBodyRegionAr);
    setStudyTitle(nextProfile.defaultStudyTitleAr);
    setUploadedScan(null);
    setImagingResult(null);
    setActiveRoiIndex(null);
    setDiagnosisRxResult(null);
    setApprovedConfirmation(null);
    setDispatchedSummary(null);
    if (nextProfile.clinicalPresets[0]) {
      applyPresetToForm(nextProfile.clinicalPresets[0]);
    }
  };

  const handleFileUploadChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onNotify('يرجى اختيار صورة بصيغة PNG أو JPEG أو WEBP فقط.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        setUploadedScan({
          fileName: file.name,
          mimeType: file.type,
          contentDataUrl: dataUrl,
          widthPx: img.naturalWidth || null,
          heightPx: img.naturalHeight || null,
        });
        setSelectedStudyId(0);
        setImagingResult(null);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleLoadSpecialtyDemoScan = () => {
    try {
      const generated = generateSpecialtyDemoScanDataUrl(selectedSpecialty);
      setUploadedScan({
        fileName: generated.fileName,
        mimeType: generated.mimeType,
        contentDataUrl: generated.dataUrl,
        widthPx: generated.widthPx,
        heightPx: generated.heightPx,
      });
      setSelectedStudyId(0);
      setImagingModality(profile.defaultModality);
      setBodyRegion(profile.defaultBodyRegionAr);
      setStudyTitle(profile.defaultStudyTitleAr);
      setImagingResult(null);
      setActiveRoiIndex(null);
      onNotify(
        isAr
          ? `تم تجهيز نموذج صورة الفحص التخصصي (${specialtyMeta?.nameAr ?? selectedSpecialty}) للقراءة بالذكاء الاصطناعي.`
          : 'Loaded specialty clinical scan sample ready for AI inspection.',
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تحميل نموذج الأشعة التجريبي.',
        'error',
      );
    }
  };

  const activePreviewImageUrl = useMemo(() => {
    if (uploadedScan) return uploadedScan.contentDataUrl;
    if (selectedStudyId > 0) {
      const st = patientStudies.find((s) => s.id === selectedStudyId);
      if (st?.primaryImage?.contentDataUrl) return st.primaryImage.contentDataUrl;
    }
    return null;
  }, [uploadedScan, selectedStudyId, patientStudies]);

  const handleRunImagingAiReader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) {
      onNotify('يرجى اختيار المريض أولاً.', 'error');
      return;
    }
    if (!uploadedScan && !selectedStudyId) {
      onNotify('يرجى اختيار أشعة مسجلة للمريض أو رفع/توليد صورة فحص طبي أولاً.', 'error');
      return;
    }
    if (!clinicalIndication.trim()) {
      onNotify('يرجى كتابة الداعي السريري لفحص الأشعة.', 'error');
      return;
    }

    setRunningImagingRead(true);
    setActiveRoiIndex(null);
    try {
      const payload: Record<string, unknown> = {
        patientId: selectedPatientId,
        specialtyCode: selectedSpecialty,
        clinicalIndication: clinicalIndication.trim(),
        saveRoiAnnotations: canWriteEmr && saveRoiAnnotations,
        language,
      };

      if (uploadedScan) {
        payload.inlineImage = {
          fileName: uploadedScan.fileName,
          mimeType: uploadedScan.mimeType,
          contentDataUrl: uploadedScan.contentDataUrl,
          modality: imagingModality,
          bodyRegion: bodyRegion.trim() || profile.defaultBodyRegionAr,
          studyTitle: studyTitle.trim() || profile.defaultStudyTitleAr,
          widthPx: uploadedScan.widthPx,
          heightPx: uploadedScan.heightPx,
        };
      } else {
        payload.studyId = selectedStudyId;
      }

      const res = await apiFetch<ImagingReadResponse>(
        '/api/ai-engine/specialty-suite/imaging-read',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );

      setImagingResult(res);
      if (res.imagingAnalysis.roiHighlights.length > 0) {
        setActiveRoiIndex(0);
      }
      onNotify(
        isAr
          ? 'اكتملت القراءة الاسترشادية للأشعة وتحديد مناطق الاهتمام (ROI) لمراجعة الطبيب.'
          : 'Completed multimodal AI medical scan analysis with ROI highlights.',
      );
      onDataChanged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر قراءة الأشعة بالذكاء الاصطناعي.',
        'error',
      );
    } finally {
      setRunningImagingRead(false);
    }
  };

  const handleBridgeImagingToDiagnosis = () => {
    if (!imagingResult) return;
    const summaryBlock = `[نتائج فحص الأشعة AI - ${imagingResult.study.modality}]: ${imagingResult.imagingAnalysis.preliminaryImpression}`;
    setClinicalFindings((prev) =>
      prev.includes(imagingResult.imagingAnalysis.preliminaryImpression)
        ? prev
        : `${prev.trim()}\n${summaryBlock}`.trim(),
    );
    setSubMode('DIAGNOSIS_RX');
    onNotify(
      isAr
        ? 'تم إرفاق خلاصة قراءة الأشعة بموجودات الفحص السريري لاستكمال التشخيص واقتراح الأدوية.'
        : 'Attached imaging impression to clinical findings for diagnosis and prescription.',
    );
  };

  const handlePrintImagingReport = () => {
    if (!imagingResult) return;
    const pat = patients.find((p) => p.id === selectedPatientId);
    const lines: string[] = [
      `التخصص الطبي: ${isAr ? specialtyMeta?.nameAr : specialtyMeta?.nameEn}`,
      `المريض: ${pat ? `${pat.fullName} (${pat.mrn})` : `#${selectedPatientId}`}`,
      `نوع الفحص والمنطقة: ${imagingResult.study.modality} · ${imagingResult.study.bodyRegion}`,
      `الداعي السريري: ${clinicalIndication}`,
      `تقييم جودة الصورة: ${imagingResult.imagingAnalysis.technicalQualityAssessment}`,
      `الانطباع الإشعاعي الأولي: ${imagingResult.imagingAnalysis.preliminaryImpression}`,
      ...imagingResult.imagingAnalysis.anatomicalFindings.map(
        (f) => `ملاحظة تشريحية (${f.region}) [${f.status}]: ${f.observation}`,
      ),
      ...imagingResult.imagingAnalysis.differentialDiagnoses.map(
        (d) => `تشخيص تفريقي إشعاعي: ${d.diagnosisText} (${d.icd10Code}) — الاحتمال: ${d.likelihood}`,
      ),
      ...imagingResult.imagingAnalysis.recommendedNextSteps.map((s) => `توصية متابعة: ${s}`),
      `تنويه حوكمة: ${imagingResult.imagingAnalysis.uncertaintyDisclaimer}`,
    ];

    const imgs: PrintableImageBlock[] = activePreviewImageUrl
      ? [
          {
            caption: `${imagingResult.study.studyTitle} (${imagingResult.study.modality})`,
            url: activePreviewImageUrl,
          },
        ]
      : [];

    onRequestPrint(
      isAr
        ? `تقرير قراءة وفحص الأشعة التخصصية — ${specialtyMeta?.nameAr ?? ''}`
        : `Specialty Medical Imaging AI Report — ${specialtyMeta?.nameEn ?? ''}`,
      lines,
      imgs,
    );
  };

  const handleRunDiagnosisAndPrescriptionAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) {
      onNotify('يرجى اختيار ملف المريض أولاً.', 'error');
      return;
    }
    if (chiefComplaint.trim().length < 3 || clinicalFindings.trim().length < 3) {
      onNotify('يرجى إدخال الشكوى الرئيسية وموجودات الفحص السريري قبل التحليل.', 'error');
      return;
    }

    setRunningDiagnosisRx(true);
    setApprovedConfirmation(null);
    setDispatchedSummary(null);
    try {
      const numericContext: Record<string, unknown> = {
        isPregnant: isPregnantInput,
      };
      if (weightKgInput && Number(weightKgInput) > 0) numericContext.weightKg = Number(weightKgInput);
      if (creatinineInput && Number(creatinineInput) > 0)
        numericContext.creatinineMgDl = Number(creatinineInput);
      if (potassiumInput && Number(potassiumInput) > 0)
        numericContext.potassiumMeqL = Number(potassiumInput);
      if (iopInput && Number(iopInput) > 0) numericContext.iopMaxMmHg = Number(iopInput);
      if (qtcInput && Number(qtcInput) > 0) numericContext.qtcMs = Number(qtcInput);

      const res = await apiFetch<DiagnosisAndRxResponse>(
        '/api/ai-engine/specialty-suite/diagnose-and-prescribe',
        {
          method: 'POST',
          body: JSON.stringify({
            patientId: selectedPatientId,
            specialtyCode: selectedSpecialty,
            chiefComplaint: chiefComplaint.trim(),
            clinicalFindings: clinicalFindings.trim(),
            measurementsSummary: measurementsSummary.trim() || undefined,
            numericContext,
            language,
          }),
        },
      );

      setDiagnosisRxResult(res);
      setEditableDiagnosisText(res.clinicalPlan.primaryDiagnosis.diagnosisText);
      setEditableIcd10(res.clinicalPlan.primaryDiagnosis.icd10Code);
      setEditableAssessment(res.clinicalPlan.primaryDiagnosis.clinicalReasoning);
      setEditablePlanText(
        [
          ...res.clinicalPlan.nonPharmacologicalPlan,
          res.clinicalPlan.followUpSchedule
            ? `جدول المتابعة: ${res.clinicalPlan.followUpSchedule}`
            : '',
        ]
          .filter(Boolean)
          .join(' · ') || 'خطة علاجية ومتابعة تخصصية وفق تقييم الطبيب.',
      );
      setEditableGeneralRxInstructions(res.clinicalPlan.followUpSchedule || '');
      setEditableMedRows(
        res.clinicalPlan.suggestedMedications.map((m, idx) => ({
          ...m,
          rowKey: `ai-med-${idx}-${Date.now()}`,
          // Critical contraindications default to UNCHECKED so dangerous drugs are never auto-prescribed
          selectedForRx: m.safetyStatus !== 'CRITICAL_BLOCKED',
          customInstructions: [m.indication, m.precautions].filter(Boolean).join(' — '),
        })),
      );
      setPhysicianOverrideNote('');

      onNotify(
        isAr
          ? 'تم توليد التشخيص التفريقي واقتراح الأدوية مع فحص الحساسيات والتعارضات ومخزون الصيدلية.'
          : 'Generated differential diagnosis and safety-verified medication plan.',
      );
      onDataChanged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر توليد التشخيص وخطة الأدوية.',
        'error',
      );
    } finally {
      setRunningDiagnosisRx(false);
    }
  };

  const handleAddManualMedicationRow = () => {
    setEditableMedRows((prev) => [
      ...prev,
      {
        rowKey: `manual-med-${Date.now()}`,
        drugName: '',
        genericName: '',
        dosage: 'قرص واحد',
        frequency: 'مرتين يومياً',
        duration: '5 أيام',
        route: 'عن طريق الفم',
        indication: editableDiagnosisText || 'حسب توجيه الطبيب',
        precautions: '',
        safetyStatus: 'SAFE_CLEARED',
        safetyAlerts: [],
        matchedClinicMedication: null,
        pediatricWeightCheckAr: null,
        selectedForRx: true,
        customInstructions: 'بعد الطعام',
      },
    ]);
  };

  const handleUpdateMedRow = (
    rowKey: string,
    patch: Partial<EditablePrescriptionDraftRow>,
  ) => {
    setEditableMedRows((prev) =>
      prev.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row)),
    );
  };

  const handleRemoveMedRow = (rowKey: string) => {
    setEditableMedRows((prev) => prev.filter((row) => row.rowKey !== rowKey));
  };

  const selectedBlockedCount = editableMedRows.filter(
    (r) => r.selectedForRx && r.safetyStatus === 'CRITICAL_BLOCKED',
  ).length;

  const handleApproveAndSyncToEmr = async () => {
    if (!canWriteEmr || !selectedPatientId) return;
    if (!editableDiagnosisText.trim()) {
      onNotify('يرجى التأكد من كتابة التشخيص الطبي قبل الاعتماد.', 'error');
      return;
    }

    const chosenMeds = editableMedRows.filter(
      (r) => r.selectedForRx && r.drugName.trim().length >= 2,
    );

    if (selectedBlockedCount > 0 && physicianOverrideNote.trim().length < 8) {
      onNotify(
        'يوجد دواء محدد عليه تعارض سلامة حرج؛ يرجى إلغاء تحديده أو كتابة مبرر التجاوز الطبي المعتمد (8 أحرف على الأقل).',
        'error',
      );
      return;
    }

    setApprovingToEmr(true);
    try {
      const res = await apiFetch<{
        visit: { id: number };
        specialtyExamination: { id: number };
        prescription: { id: number } | null;
      }>('/api/ai-engine/specialty-suite/approve-to-emr', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          doctorId: selectedDoctorId || null,
          specialtyCode: selectedSpecialty,
          aiResultId: diagnosisRxResult?.aiResult.id ?? null,
          chiefComplaint: chiefComplaint.trim(),
          clinicalExamination: [clinicalFindings.trim(), measurementsSummary.trim()]
            .filter(Boolean)
            .join(' | '),
          diagnosisCode: editableIcd10.trim(),
          diagnosisText: editableDiagnosisText.trim(),
          clinicalAssessment: editableAssessment.trim() || undefined,
          treatmentPlanText: editablePlanText.trim() || editableDiagnosisText.trim(),
          generalPrescriptionInstructions:
            editableGeneralRxInstructions.trim() || undefined,
          selectedMedications: chosenMeds.map((m) => ({
            medicationId: m.matchedClinicMedication?.medicationId ?? null,
            drugName: m.drugName.trim(),
            genericName: m.genericName.trim() || undefined,
            concentration: m.matchedClinicMedication?.concentration ?? null,
            dosage: m.dosage.trim() || 'حسب الإرشاد',
            frequency: m.frequency.trim() || 'يومياً',
            duration: m.duration.trim() || '5 أيام',
            route: m.route.trim() || 'عن طريق الفم',
            instructions: m.customInstructions.trim() || undefined,
          })),
          physicianOverrideNote: physicianOverrideNote.trim() || undefined,
          isPregnant: isPregnantInput,
          pediatricWeightKg:
            weightKgInput && Number(weightKgInput) > 0 ? Number(weightKgInput) : null,
        }),
      });

      setApprovedConfirmation({
        specialtyExaminationId: res.specialtyExamination.id,
        visitId: res.visit.id,
        prescriptionId: res.prescription?.id ?? null,
        diagnosisText: editableDiagnosisText.trim(),
        medsCount: chosenMeds.length,
      });

      onNotify(
        isAr
          ? `تم اعتماد التشخيص وحفظ الفحص التخصصي #${res.specialtyExamination.id}${
              res.prescription ? ` وإصدار الروشتة الرسمية #${res.prescription.id}` : ''
            } في ملف المريض.`
          : 'Approved specialty diagnosis and issued official prescription to patient EMR.',
      );
      onDataChanged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر اعتماد التشخيص وإصدار الروشتة.',
        'error',
      );
    } finally {
      setApprovingToEmr(false);
    }
  };

  const handlePrintDiagnosisAndPrescription = () => {
    const pat = patients.find((p) => p.id === selectedPatientId);
    const doc = doctors.find((d) => d.id === selectedDoctorId);
    const chosenMeds = editableMedRows.filter(
      (r) => r.selectedForRx && r.drugName.trim().length >= 2,
    );

    const lines: string[] = [
      `التخصص الطبي: ${isAr ? specialtyMeta?.nameAr : specialtyMeta?.nameEn}`,
      `المريض: ${pat ? `${pat.fullName} (${pat.mrn})` : `#${selectedPatientId}`}`,
      `الطبيب المعالج: ${doc ? doc.fullName : 'طبيب العيادة المختص'}`,
      `الشكوى الرئيسية: ${chiefComplaint}`,
      `موجودات الفحص والقياسات: ${clinicalFindings} ${measurementsSummary ? `· ${measurementsSummary}` : ''}`,
      `التشخيص المعتمد: ${editableDiagnosisText} ${editableIcd10 ? `(${editableIcd10})` : ''}`,
      `التقييم السريري: ${editableAssessment}`,
      `--- الأدوية الموصوفة بالروشتة (${chosenMeds.length}) ---`,
      ...chosenMeds.map(
        (m, i) =>
          `${i + 1}. ${m.drugName}${m.genericName ? ` (${m.genericName})` : ''} — الجرعة: ${m.dosage} · التكرار: ${m.frequency} · المدة: ${m.duration} (${m.route})${
            m.customInstructions ? ` — ملاحظات: ${m.customInstructions}` : ''
          }`,
      ),
      `الخطة غير الدوائية والمتابعة: ${editablePlanText}`,
    ];

    onRequestPrint(
      isAr
        ? `تقرير التشخيص والروشتة الطبية — ${specialtyMeta?.nameAr ?? ''}`
        : `Clinical Diagnosis & Prescription — ${specialtyMeta?.nameEn ?? ''}`,
      lines,
    );
  };

  const handleDispatchRecommendedInvestigations = async () => {
    if (!canWriteEmr || !selectedPatientId || !diagnosisRxResult) return;
    const items = diagnosisRxResult.clinicalPlan.recommendedInvestigations;
    if (!items || items.length === 0) return;

    setDispatchingOrders(true);
    try {
      const res = await apiFetch<{
        totalDispatched: number;
        createdLabOrders: Array<{ id: number }>;
        createdRadiologyOrders: Array<{ id: number }>;
      }>('/api/ai-engine/specialty-suite/order-investigations', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          doctorId: selectedDoctorId || null,
          specialtyCode: selectedSpecialty,
          investigations: items,
          priority: diagnosisRxResult.clinicalPlan.redFlags.length > 0 ? 'URGENT' : 'NORMAL',
          clinicalNotes: `التشخيص المرتبط: ${editableDiagnosisText || diagnosisRxResult.clinicalPlan.primaryDiagnosis.diagnosisText}`,
        }),
      });

      setDispatchedSummary({
        labCount: res.createdLabOrders.length,
        radCount: res.createdRadiologyOrders.length,
      });
      onNotify(
        isAr
          ? `تم إرسال ${res.createdLabOrders.length} طلب تحليل و${res.createdRadiologyOrders.length} طلب أشعة إلى قسم المختبر والأشعة بنجاح.`
          : `Dispatched ${res.createdLabOrders.length} lab orders and ${res.createdRadiologyOrders.length} radiology orders.`,
      );
      onDataChanged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر إرسال طلبات التحاليل والأشعة للمختبر.',
        'error',
      );
    } finally {
      setDispatchingOrders(false);
    }
  };

  const handleOpenPrescriptionWhatsApp = () => {
    const pat = patients.find((p) => p.id === selectedPatientId);
    const doc = doctors.find((d) => d.id === selectedDoctorId);
    const chosenMeds = editableMedRows.filter(
      (r) => r.selectedForRx && r.drugName.trim().length >= 2,
    );

    const medLines =
      chosenMeds.length > 0
        ? chosenMeds.map(
            (m, idx) =>
              `${idx + 1}. ${m.drugName} — ${m.dosage} · ${m.frequency} · لمدة ${m.duration} (${m.route})${
                m.customInstructions ? `\n   • تعليمات: ${m.customInstructions}` : ''
              }`,
          )
        : ['• خطة علاجية ومتابعة غير دوائية حسب إرشادات الطبيب'];

    const message = [
      `مرحباً ${pat?.fullName ?? 'عزيزي المراجع'}،`,
      `ملخص الزيارة والروشتة الطبية من عيادة ${specialtyMeta?.nameAr ?? 'التخصص الطبي'} (HAKEEM AI):`,
      doc ? `الطبيب المعالج: ${doc.fullName}` : '',
      `التشخيص الطبي: ${editableDiagnosisText}${editableIcd10 ? ` (${editableIcd10})` : ''}`,
      approvedConfirmation?.prescriptionId
        ? `رقم الروشتة المعتمدة: #${approvedConfirmation.prescriptionId}`
        : '',
      '',
      'الأدوية والجرعات الموصوفة:',
      ...medLines,
      '',
      editablePlanText ? `تعليمات المتابعة: ${editablePlanText}` : '',
      'مع تمنياتنا لكم بالشفاء العاجل.',
    ]
      .filter(Boolean)
      .join('\n');

    setWhatsAppPayload({
      title: isAr
        ? 'إرسال الروشتة والتعليمات العلاجية عبر واتساب'
        : 'Send Prescription & Care Plan via WhatsApp',
      recipientName: pat?.fullName ?? `#${selectedPatientId}`,
      phone: pat?.phone ?? '',
      message,
    });
  };

  return (
    <div className="space-y-6">
      {/* Studio Context Bar: Specialty, Patient, Doctor & 3-Mode Switcher */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span>{selectedSpecialty}</span>
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              <span>
                {isAr
                  ? 'قراءة الأشعة والصور الطبية · التشخيص التفريقي ICD-10 · اقتراح الأدوية والروشتة الذكية'
                  : 'Multimodal Scan Reader · ICD-10 Differential Diagnosis · Smart Rx Safety'}
              </span>
            </div>
            <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
              {isAr ? profile.studioTitleAr : profile.studioTitleEn}
            </h2>
          </div>

          {/* 3-Mode Segmented Control */}
          <div
            role="tablist"
            aria-label={isAr ? 'أوضاع استوديو الذكاء التخصصي' : 'Specialty AI Studio Modes'}
            className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'DIAGNOSIS_RX'}
              onClick={() => setSubMode('DIAGNOSIS_RX')}
              className={`px-3 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                subMode === 'DIAGNOSIS_RX'
                  ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Pill className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isAr ? 'التشخيص واقتراح الأدوية والروشتة AI' : 'AI Diagnosis & Smart Rx'}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'IMAGING_READER'}
              onClick={() => setSubMode('IMAGING_READER')}
              className={`px-3 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                subMode === 'IMAGING_READER'
                  ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isAr ? 'قراءة وفحص الأشعة والصور AI' : 'AI Medical Scan Reader'}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'CALCULATORS'}
              onClick={() => setSubMode('CALCULATORS')}
              className={`px-3 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                subMode === 'CALCULATORS'
                  ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'الحاسبات والمقاييس التخصصية' : 'Specialty Calculators'}</span>
            </button>
          </div>
        </div>

        {/* Global Selectors: Specialty + Patient + Doctor */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <label
              htmlFor="studio-specialty-select"
              className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
            >
              {isAr ? 'التخصص الطبي النشط' : 'Active Medical Specialty'}
            </label>
            <select
              id="studio-specialty-select"
              value={selectedSpecialty}
              disabled={isSingleSpecialtyClinic}
              onChange={(e) => applySpecialtyDefaults(e.target.value as MedicalSpecialtyCode)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-90"
            >
              {availableSpecialties.map((sp) => (
                <option key={sp.code} value={sp.code}>
                  {isAr ? sp.nameAr : sp.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="studio-patient-select"
              className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
            >
              {isAr ? 'ملف المريض (لفحص الحساسيات والسجل)' : 'Patient Record (EMR & Allergies)'}
            </label>
            <select
              id="studio-patient-select"
              value={selectedPatientId}
              onChange={(e) => {
                setSelectedPatientId(Number(e.target.value));
                setApprovedConfirmation(null);
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value={0}>{isAr ? '— اختر المريض —' : '— Select Patient —'}</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} · {p.mrn}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="studio-doctor-select"
              className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
            >
              {isAr ? 'الطبيب المعتمد للتشخيص والروشتة' : 'Attending / Approving Doctor'}
            </label>
            <select
              id="studio-doctor-select"
              value={selectedDoctorId}
              onChange={(e) => setSelectedDoctorId(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value={0}>{isAr ? 'الطبيب المناوب بالعيادة' : 'Default Clinic Physician'}</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName} {d.specialty ? `· ${d.specialty}` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SUB-MODE 1: MULTIMODAL SPECIALTY MEDICAL IMAGING AI READER            */}
      {/* ===================================================================== */}
      {subMode === 'IMAGING_READER' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: Scan Selection, Upload / Demo Generator & Clinical Indication (5 cols) */}
          <form
            onSubmit={handleRunImagingAiReader}
            className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr ? profile.imagingToolLabelAr : profile.imagingToolLabelEn}
              </h3>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {isAr
                  ? 'قراءة متعددة الوسائط تحدد جودة الصورة، الملاحظات التشريحية، نقاط الاهتمام التفاعلية (ROI)، والتشخيص التفريقي ICD-10.'
                  : 'Multimodal inspection returning technical quality, anatomical observations, ROI pins, and ICD-10 differentials.'}
              </p>
            </div>

            {/* Existing Patient Studies Selector */}
            <div>
              <label
                htmlFor="studio-existing-study"
                className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                {isAr
                  ? `دراسات الأشعة المحفوظة للمريض (${patientStudies.length})`
                  : `Saved Patient Imaging Studies (${patientStudies.length})`}
              </label>
              <select
                id="studio-existing-study"
                value={selectedStudyId}
                disabled={loadingStudies}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  setSelectedStudyId(nextId);
                  if (nextId > 0) {
                    setUploadedScan(null);
                    setImagingResult(null);
                  }
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value={0}>
                  {isAr
                    ? '— رفع صورة أشعة جديدة أو نموذج فحص سريري —'
                    : '— Upload New Scan or Clinical Sample —'}
                </option>
                {patientStudies.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.modality} · {st.studyTitle} ({st.bodyRegion})
                  </option>
                ))}
              </select>
            </div>

            {/* Upload or 1-Click Specialty Demo Scan */}
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isAr ? 'مصدر صورة الفحص الطبي' : 'Medical Scan Image Source'}
                </span>
                <button
                  type="button"
                  onClick={handleLoadSpecialtyDemoScan}
                  className="h-8 px-3 rounded-lg border border-[#4DB7BD] text-[#173D5A] dark:text-[#4DB7BD] hover:bg-[#4DB7BD]/10 font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>
                    {isAr ? 'تحميل نموذج أشعة سريري للتخصص' : 'Load Specialty Demo Scan'}
                  </span>
                </button>
              </div>

              <label
                htmlFor="studio-scan-file-input"
                className="flex items-center justify-center gap-2 w-full h-10 px-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer font-medium"
              >
                <Upload className="w-3.5 h-3.5 text-[#4DB7BD]" />
                <span className="truncate">
                  {uploadedScan
                    ? `${uploadedScan.fileName} (${uploadedScan.widthPx ?? '?'}×${uploadedScan.heightPx ?? '?'} px)`
                    : isAr
                    ? 'اختر ملف أشعة / تخطيط / سونار (PNG, JPEG, WEBP)'
                    : 'Choose Scan Image File (PNG, JPEG, WEBP)'}
                </span>
                <input
                  id="studio-scan-file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileUploadChange}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="studio-modality-select"
                  className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
                >
                  {isAr ? 'تقنية التصوير (Modality)' : 'Imaging Modality'}
                </label>
                <select
                  id="studio-modality-select"
                  value={imagingModality}
                  onChange={(e) => setImagingModality(e.target.value as ImagingModalityCode)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {profile.supportedModalities.map((mod) => (
                    <option key={mod} value={mod}>
                      {mod}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="studio-body-region"
                  className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
                >
                  {isAr ? 'المنطقة التشريحية' : 'Anatomical Region'}
                </label>
                <input
                  id="studio-body-region"
                  type="text"
                  value={bodyRegion}
                  onChange={(e) => setBodyRegion(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="studio-clinical-indication"
                className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                {isAr ? 'الداعي السريري وسؤال الطبيب للفحص *' : 'Clinical Indication *'}
              </label>
              <textarea
                id="studio-clinical-indication"
                rows={3}
                value={clinicalIndication}
                onChange={(e) => setClinicalIndication(e.target.value)}
                className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Specialty Inspection Checklist Preview */}
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {isAr ? 'نقاط الفحص المنهجية للتخصص:' : 'Structured Specialty Inspection Focus:'}
              </div>
              <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                {profile.imagingFocusPointsAr.map((pt, i) => (
                  <li key={i}>
                    {i + 1}. {pt}
                  </li>
                ))}
              </ul>
            </div>

            {canWriteEmr && (
              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveRoiAnnotations}
                  onChange={(e) => setSaveRoiAnnotations(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  {isAr
                    ? 'حفظ الدراسة ومؤشرات مناطق الاهتمام (ROI) تلقائياً في أرشيف PACS للمريض'
                    : 'Save study & AI ROI annotations to patient PACS archive'}
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={
                runningImagingRead ||
                !canUseAi ||
                !selectedPatientId ||
                (!uploadedScan && !selectedStudyId)
              }
              className="w-full h-11 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <ScanLine className="w-4 h-4 text-[#4DB7BD]" />
              <span>
                {runningImagingRead
                  ? isAr
                    ? 'جاري الفحص والقراءة متعددة الوسائط عبر HAKEEM AI...'
                    : 'Running Multimodal Medical Scan Analysis...'
                  : isAr
                  ? 'تحليل وقراءة الأشعة بالذكاء الاصطناعي'
                  : 'Analyze & Read Medical Scan with AI'}
              </span>
            </button>
          </form>

          {/* Right Column: Dark-Room PACS ROI Viewer & Structured Radiology/Specialty Report (7 cols) */}
          <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'عارض الأشعة التفاعلي وتقرير القراءة الاسترشادية'
                    : 'Interactive PACS ROI Viewer & Preliminary AI Report'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'قراءة أولية لدعم قرار الطبيب (Preliminary Decision Support) تتطلب مراجعة واعتماد الطبيب المختص'
                    : 'Preliminary clinical decision support requiring attending physician correlation'}
                </p>
              </div>

              {imagingResult && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBridgeImagingToDiagnosis}
                    className="h-9 px-3 rounded-lg bg-[#4DB7BD] text-[#0F293D] hover:bg-[#38989E] hover:text-white font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>
                      {isAr ? 'نقل الانطباع للتشخيص والروشتة' : 'Send to Diagnosis & Rx'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintImagingReport}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isAr ? 'طباعة التقرير' : 'Print Report'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Dark-Room Medical Viewer Canvas */}
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3">
              {activePreviewImageUrl ? (
                <div className="relative w-full max-h-[400px] flex items-center justify-center overflow-hidden rounded-lg bg-black">
                  <img
                    src={activePreviewImageUrl}
                    alt={studyTitle || 'Medical Imaging Scan'}
                    referrerPolicy="no-referrer"
                    className="max-h-[380px] w-auto object-contain select-none"
                  />

                  {/* Interactive Numbered ROI Pins */}
                  {imagingResult?.imagingAnalysis.roiHighlights.map((roi, idx) => {
                    const isSelected = activeRoiIndex === idx;
                    const pinColor =
                      roi.severity === 'URGENT'
                        ? 'bg-[#DC2626] border-red-200 text-white'
                        : roi.severity === 'ATTENTION'
                        ? 'bg-[#D97706] border-amber-200 text-white'
                        : 'bg-[#16A34A] border-emerald-200 text-white';
                    return (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`ROI ${idx + 1}: ${roi.label}`}
                        onClick={() => setActiveRoiIndex(idx)}
                        style={{
                          left: `${roi.xPercent}%`,
                          top: `${roi.yPercent}%`,
                        }}
                        className={`-translate-x-1/2 -translate-y-1/2 absolute w-7 h-7 rounded-full border-2 font-mono tabular-nums text-[11px] font-bold flex items-center justify-center shadow-md transition-transform ${pinColor} ${
                          isSelected ? 'scale-125 ring-2 ring-white' : 'hover:scale-110'
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="py-16 text-center text-slate-400 space-y-3">
                  <ScanLine className="w-8 h-8 mx-auto text-[#4DB7BD]" />
                  <p>
                    {isAr
                      ? 'لا توجد صورة معروضة حالياً. ارفع صورة أشعة أو اضغط "تحميل نموذج أشعة سريري للتخصص" للمعاينة والفحص الفوري.'
                      : 'No scan loaded yet. Upload a medical image or load the specialty clinical sample.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleLoadSpecialtyDemoScan}
                    className="h-9 px-4 rounded-lg bg-[#173D5A] hover:bg-[#1f5178] text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>
                      {isAr ? 'تحميل نموذج أشعة سريري للتخصص' : 'Load Specialty Demo Scan'}
                    </span>
                  </button>
                </div>
              )}

              {/* Selected ROI Detail Bar */}
              {imagingResult &&
                activeRoiIndex !== null &&
                imagingResult.imagingAnalysis.roiHighlights[activeRoiIndex] && (
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-bold text-white">
                        #{activeRoiIndex + 1}{' '}
                        {imagingResult.imagingAnalysis.roiHighlights[activeRoiIndex].label}
                        <span className="mx-1.5 text-slate-500">·</span>
                        <span className="font-mono tabular-nums text-[11px] text-[#4DB7BD]">
                          ({imagingResult.imagingAnalysis.roiHighlights[activeRoiIndex].xPercent}%,{' '}
                          {imagingResult.imagingAnalysis.roiHighlights[activeRoiIndex].yPercent}%)
                        </span>
                      </div>
                      <p className="text-slate-300">
                        {imagingResult.imagingAnalysis.roiHighlights[activeRoiIndex].clinicalNote}
                      </p>
                    </div>
                    <span className="font-semibold text-amber-300">
                      {imagingResult.imagingAnalysis.roiHighlights[activeRoiIndex].severity ===
                      'URGENT'
                        ? isAr
                          ? 'أولوية عاجلة'
                          : 'Urgent'
                        : imagingResult.imagingAnalysis.roiHighlights[activeRoiIndex].severity ===
                          'ATTENTION'
                        ? isAr
                          ? 'تستوجب الانتباه'
                          : 'Attention'
                        : isAr
                        ? 'مظهر طبيعي'
                        : 'Normal'}
                    </span>
                  </div>
                )}
            </div>

            {/* Structured Imaging Findings Output */}
            {imagingResult && (
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                    <span>
                      {imagingResult.study.studyUid} · {imagingResult.study.modality}
                    </span>
                    <span className="font-mono tabular-nums">
                      {isAr ? 'درجة الثقة الاسترشادية:' : 'Confidence:'}{' '}
                      {Math.round(imagingResult.confidence.normalizedScore * 100)}%
                    </span>
                  </div>
                  <div className="font-bold text-sm text-[#173D5A] dark:text-white">
                    {isAr ? 'الانطباع الإشعاعي الأولي:' : 'Preliminary Impression:'}
                  </div>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                    {imagingResult.imagingAnalysis.preliminaryImpression}
                  </p>
                  <div className="text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <strong>{isAr ? 'الجودة التقنية للصورة: ' : 'Technical Quality: '}</strong>
                    {imagingResult.imagingAnalysis.technicalQualityAssessment}
                  </div>
                </div>

                {/* Anatomical Findings Table */}
                {imagingResult.imagingAnalysis.anatomicalFindings.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-start border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-3 text-start font-semibold">
                            {isAr ? 'التركيب / المنطقة' : 'Anatomical Region'}
                          </th>
                          <th className="py-2.5 px-3 text-start font-semibold">
                            {isAr ? 'الملاحظة الإشعاعية' : 'Observation'}
                          </th>
                          <th className="py-2.5 px-3 text-start font-semibold">
                            {isAr ? 'التصنيف' : 'Status'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {imagingResult.imagingAnalysis.anatomicalFindings.map((f, i) => (
                          <tr key={i} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                              {f.region}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                              {f.observation}
                            </td>
                            <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                              {f.status === 'ABNORMAL' ? (
                                <span className="text-[#DC2626]">
                                  {isAr ? 'غير طبيعي' : 'Abnormal'}
                                </span>
                              ) : f.status === 'ATTENTION' ? (
                                <span className="text-[#D97706]">
                                  {isAr ? 'للمتابعة' : 'Attention'}
                                </span>
                              ) : (
                                <span className="text-[#16A34A]">
                                  {isAr ? 'طبيعي' : 'Normal'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Differential Diagnoses & Next Steps */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="font-bold text-[#173D5A] dark:text-white">
                      {isAr
                        ? 'التشخيصات التفريقية الإشعاعية (ICD-10)'
                        : 'Radiological Differentials (ICD-10)'}
                    </div>
                    <div className="space-y-1.5">
                      {imagingResult.imagingAnalysis.differentialDiagnoses.map((d, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300"
                        >
                          <span>
                            {i + 1}. {d.diagnosisText}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 shrink-0">
                            {d.icd10Code} · {d.likelihood}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="font-bold text-[#173D5A] dark:text-white">
                      {isAr ? 'الخطوات السريرية الموصى بها' : 'Recommended Next Steps'}
                    </div>
                    <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                      {imagingResult.imagingAnalysis.recommendedNextSteps.map((step, i) => (
                        <li key={i}>• {step}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-MODE 2: AI DIFFERENTIAL DIAGNOSIS & SMART PRESCRIPTION ENGINE     */}
      {/* ===================================================================== */}
      {subMode === 'DIAGNOSIS_RX' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Form: Clinical Findings, Specialty Presets & Safety Inputs (5 cols) */}
          <form
            onSubmit={handleRunDiagnosisAndPrescriptionAi}
            className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? 'محرك التشخيص التفريقي واقتراح الأدوية وفحص السلامة'
                  : 'AI Differential Diagnosis & Smart Prescription Engine'}
              </h3>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {profile.prescriptionGuidanceAr}
              </p>
            </div>

            {/* Quick Clinical Case Presets for Instant Specialty Workflow */}
            {profile.clinicalPresets.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-700 dark:text-slate-300">
                  {isAr
                    ? 'نماذج حالات سريرية تخصصية سريعة (قابلة للتعديل):'
                    : 'Quick Specialty Clinical Case Presets:'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profile.clinicalPresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPresetToForm(preset)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium transition-colors text-start"
                    >
                      {isAr ? preset.titleAr : preset.titleEn}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="studio-rx-complaint"
                className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                {isAr ? 'الشكوى الرئيسية وتاريخ الأعراض *' : 'Chief Complaint & History *'}
              </label>
              <textarea
                id="studio-rx-complaint"
                rows={3}
                value={chiefComplaint}
                onChange={(e) => setChiefComplaint(e.target.value)}
                className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="studio-rx-findings"
                className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                {isAr ? 'موجودات الفحص السريري التخصصي *' : 'Clinical Examination Findings *'}
              </label>
              <textarea
                id="studio-rx-findings"
                rows={3}
                value={clinicalFindings}
                onChange={(e) => setClinicalFindings(e.target.value)}
                className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="studio-rx-measurements"
                className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                {isAr ? 'ملخص القياسات والمؤشرات الحيوية / التخصصية' : 'Specialty Measurements'}
              </label>
              <input
                id="studio-rx-measurements"
                type="text"
                dir="ltr"
                value={measurementsSummary}
                onChange={(e) => setMeasurementsSummary(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums text-left"
              />
            </div>

            {/* Quantitative Drug-Safety Guardrail Parameters */}
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {isAr
                  ? 'محددات فحص السلامة الدوائية الحتمية (اختياري حسب التخصص)'
                  : 'Deterministic Medication Safety Parameters'}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="safety-weight-kg"
                    className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                  >
                    {isAr ? 'الوزن (كجم - لجرعات الأطفال)' : 'Weight (kg)'}
                  </label>
                  <input
                    id="safety-weight-kg"
                    type="number"
                    step="0.1"
                    value={weightKgInput}
                    onChange={(e) => setWeightKgInput(e.target.value)}
                    placeholder="16.0"
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="safety-creatinine"
                    className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                  >
                    {isAr ? 'الكرياتينين (mg/dL)' : 'Serum Creatinine'}
                  </label>
                  <input
                    id="safety-creatinine"
                    type="number"
                    step="0.05"
                    value={creatinineInput}
                    onChange={(e) => setCreatinineInput(e.target.value)}
                    placeholder="1.0"
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                  />
                </div>

                {selectedSpecialty === 'OPHTHALMOLOGY' && (
                  <div>
                    <label
                      htmlFor="safety-iop"
                      className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                    >
                      {isAr ? 'أعلى ضغط عين IOP (mmHg)' : 'Max IOP (mmHg)'}
                    </label>
                    <input
                      id="safety-iop"
                      type="number"
                      value={iopInput}
                      onChange={(e) => setIopInput(e.target.value)}
                      placeholder="24"
                      className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                    />
                  </div>
                )}

                {selectedSpecialty === 'CARDIOLOGY' && (
                  <>
                    <div>
                      <label
                        htmlFor="safety-qtc"
                        className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                      >
                        {isAr ? 'فترة QTc (ms)' : 'QTc Interval (ms)'}
                      </label>
                      <input
                        id="safety-qtc"
                        type="number"
                        value={qtcInput}
                        onChange={(e) => setQtcInput(e.target.value)}
                        placeholder="430"
                        className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="safety-potassium"
                        className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                      >
                        {isAr ? 'البوتاسيوم K+ (mEq/L)' : 'Potassium (mEq/L)'}
                      </label>
                      <input
                        id="safety-potassium"
                        type="number"
                        step="0.1"
                        value={potassiumInput}
                        onChange={(e) => setPotassiumInput(e.target.value)}
                        placeholder="4.4"
                        className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                      />
                    </div>
                  </>
                )}
              </div>

              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={isPregnantInput}
                  onChange={(e) => setIsPregnantInput(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  {isAr
                    ? 'المريضة حامل حالياً (تفعيل حظر الأدوية المشوهة للأجنة Teratogens)'
                    : 'Patient is currently pregnant (enforce teratogen guardrail)'}
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={
                runningDiagnosisRx ||
                !canUseAi ||
                !selectedPatientId ||
                chiefComplaint.trim().length < 3 ||
                clinicalFindings.trim().length < 3
              }
              className="w-full h-11 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Stethoscope className="w-4 h-4 text-[#4DB7BD]" />
              <span>
                {runningDiagnosisRx
                  ? isAr
                    ? 'جاري تحليل التشخيص وفحص الأدوية ومخزون الصيدلية...'
                    : 'Generating Differential Diagnosis & Checking Drug Safety...'
                  : isAr
                  ? 'توليد التشخيص التفريقي واقتراح الأدوية وفحص السلامة AI'
                  : 'Generate AI Diagnosis & Safety-Checked Prescription'}
              </span>
            </button>
          </form>

          {/* Right Workspace: Diagnosis Review, Smart Medication Table & 1-Click EMR/Rx Sync (7 cols) */}
          <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'مراجعة التشخيص التفريقي والروشتة الطبية الذكية واعتماد الطبيب'
                    : 'Differential Diagnosis, Smart Prescription & Physician Sign-Off'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'يمكن للطبيب تعديل التشخيص والجرعات بحرية قبل الاعتماد النهائي وإصدار الروشتة الرسمية'
                    : 'Edit diagnosis and medication dosages freely before official EMR & prescription sign-off'}
                </p>
              </div>

              {diagnosisRxResult && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenPrescriptionWhatsApp}
                    className="h-9 px-3 rounded-lg border border-emerald-300 dark:border-emerald-800 text-[#16A34A] dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إرسال الروشتة عبر واتساب' : 'WhatsApp Rx'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintDiagnosisAndPrescription}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isAr ? 'طباعة التشخيص والروشتة' : 'Print Diagnosis & Rx'}</span>
                  </button>
                </div>
              )}
            </div>

            {approvedConfirmation && (
              <div
                role="status"
                className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold flex items-center gap-2 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                    <span>
                      {isAr
                        ? 'تم اعتماد الطبيب وحفظ السجل السريري والروشتة بنجاح'
                        : 'Physician Approved & Synced to Unified EMR'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePrintDiagnosisAndPrescription}
                      className="h-8 px-3 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>
                        {isAr ? 'طباعة الروشتة والتقرير المعتمد' : 'Print Official Rx'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenPrescriptionWhatsApp}
                      className="h-8 px-3 rounded-lg bg-[#22A06B] hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>
                        {isAr ? 'إرسال الروشتة والتعليمات عبر واتساب' : 'Send via WhatsApp'}
                      </span>
                    </button>
                  </div>
                </div>
                <p className="font-mono tabular-nums">
                  {isAr
                    ? `رقم الفحص التخصصي: #${approvedConfirmation.specialtyExaminationId} · رقم الزيارة: #${approvedConfirmation.visitId}${
                        approvedConfirmation.prescriptionId
                          ? ` · رقم الروشتة الرسمية الصادرة: #${approvedConfirmation.prescriptionId} (${approvedConfirmation.medsCount} أدوية)`
                          : ''
                      }`
                    : `Specialty Exam #${approvedConfirmation.specialtyExaminationId} · Visit #${approvedConfirmation.visitId}${
                        approvedConfirmation.prescriptionId
                          ? ` · Prescription #${approvedConfirmation.prescriptionId}`
                          : ''
                      }`}
                </p>
              </div>
            )}

            {!diagnosisRxResult ? (
              <div className="py-16 px-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-2 text-slate-500 dark:text-slate-400">
                <Pill className="w-8 h-8 mx-auto text-[#4DB7BD]" />
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  {isAr
                    ? 'جاهز لتحليل الحالة السريرية واقتراح الأدوية المناسبة'
                    : 'Ready for Specialty Clinical Analysis & Medication Suggestion'}
                </p>
                <p className="max-w-lg mx-auto">
                  {isAr
                    ? 'اختر نموذج حالة سريرية أو أدخل شكوى المريض وموجودات الفحص على اليمين، ثم اضغط زر التوليد للحصول على التشخيص التفريقي بأكواد ICD-10 وقائمة الأدوية المفحوصة ضد الحساسيات ومخزون الصيدلية.'
                    : 'Enter patient complaint and clinical findings on the left to generate ICD-10 differential diagnoses and safety-checked prescriptions.'}
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Patient Safety Context Summary */}
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {isAr
                      ? 'سجل الأمان الدوائي المفحوص للمريض:'
                      : 'Verified Patient Medication Safety Context:'}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      {isAr ? 'الحساسيات المسجلة:' : 'Allergies:'}{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {diagnosisRxResult.patientSafetyContext.knownAllergies.join('، ') ||
                          (isAr ? 'لا توجد حساسية دوائية مسجلة' : 'None recorded')}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {isAr ? 'الأمراض المزمنة:' : 'Chronic:'}{' '}
                      <strong>
                        {diagnosisRxResult.patientSafetyContext.chronicConditions.join('، ') ||
                          (isAr ? 'لا يوجد' : 'None')}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {isAr ? 'الأدوية الحالية:' : 'Current Meds:'}{' '}
                      <strong>
                        {diagnosisRxResult.patientSafetyContext.currentMedications.join('، ') ||
                          (isAr ? 'لا يوجد' : 'None')}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Editable Primary Diagnosis + ICD-10 */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#173D5A] dark:text-white">
                      {isAr
                        ? 'التشخيص السريري الأولي المرجح (قابل للتعديل قبل الاعتماد)'
                        : 'Primary Suggested Diagnosis (Physician Editable)'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      ICD-10 · {Math.round(diagnosisRxResult.confidence.normalizedScore * 100)}%
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      aria-label="ICD-10 Code"
                      value={editableIcd10}
                      onChange={(e) => setEditableIcd10(e.target.value)}
                      placeholder="ICD-10"
                      className="sm:w-28 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono font-bold text-[#173D5A] dark:text-[#4DB7BD]"
                    />
                    <input
                      type="text"
                      aria-label={isAr ? 'التشخيص الطبي المعتمد' : 'Primary Diagnosis'}
                      value={editableDiagnosisText}
                      onChange={(e) => setEditableDiagnosisText(e.target.value)}
                      className="flex-1 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="editable-clinical-reasoning"
                      className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isAr ? 'المبرر والتقييم الإكلينيكي:' : 'Clinical Reasoning & Assessment:'}
                    </label>
                    <textarea
                      id="editable-clinical-reasoning"
                      rows={2}
                      value={editableAssessment}
                      onChange={(e) => setEditableAssessment(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>

                {/* Differential Diagnoses Table */}
                {diagnosisRxResult.clinicalPlan.differentialDiagnoses.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-[#173D5A] dark:text-white">
                      {isAr
                        ? 'التشخيصات التفريقية المرتبة والفحوصات المفرقة'
                        : 'Ranked Differential Diagnoses'}
                    </div>
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                      <table className="w-full text-start border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                            <th className="py-2 px-3 text-start font-semibold">
                              {isAr ? 'التشخيص التفريقي' : 'Differential'}
                            </th>
                            <th className="py-2 px-3 text-start font-semibold">ICD-10</th>
                            <th className="py-2 px-3 text-start font-semibold">
                              {isAr ? 'علامات التمييز والفحص التأكيدي' : 'Distinguishing & Tests'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {diagnosisRxResult.clinicalPlan.differentialDiagnoses.map((d, idx) => (
                            <tr
                              key={idx}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                                <div>{d.diagnosisText}</div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditableDiagnosisText(d.diagnosisText);
                                    setEditableIcd10(d.icd10Code);
                                  }}
                                  className="text-[11px] text-[#173D5A] dark:text-[#4DB7BD] underline mt-0.5"
                                >
                                  {isAr ? 'اعتماد كتشخيص رئيسي' : 'Set as Primary'}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {d.icd10Code} · {d.likelihood}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                                <div>{d.distinguishingFeatures}</div>
                                <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                  {isAr ? 'تأكيد بـ: ' : 'Confirm: '}
                                  {d.confirmatoryTests}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Red Flags & Recommended Investigations */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {diagnosisRxResult.clinicalPlan.redFlags.length > 0 && (
                    <div className="p-3.5 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-1.5">
                      <div className="font-bold text-red-900 dark:text-red-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                        <span>
                          {isAr
                            ? 'علامات الخطورة التي تستوجب التدخل الفوري (Red Flags)'
                            : 'Clinical Red Flags'}
                        </span>
                      </div>
                      <ul className="space-y-1 text-red-800 dark:text-red-200">
                        {diagnosisRxResult.clinicalPlan.redFlags.map((rf, i) => (
                          <li key={i}>• {rf}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {diagnosisRxResult.clinicalPlan.recommendedInvestigations.length > 0 && (
                    <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#173D5A] dark:text-white flex items-center gap-1.5">
                          <ClipboardCheck className="w-3.5 h-3.5 text-[#4DB7BD] shrink-0" />
                          <span>
                            {isAr
                              ? 'التحاليل والفحوصات الاستكمالية المقترحة'
                              : 'Recommended Labs & Imaging'}
                          </span>
                        </div>

                        {canWriteEmr && (
                          <button
                            type="button"
                            disabled={dispatchingOrders || Boolean(dispatchedSummary)}
                            onClick={() => void handleDispatchRecommendedInvestigations()}
                            className="h-7 px-2.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center gap-1 disabled:opacity-55 whitespace-nowrap"
                          >
                            <Send className="w-3 h-3 text-[#4DB7BD]" />
                            <span>
                              {dispatchingOrders
                                ? isAr
                                  ? 'جاري الإرسال...'
                                  : 'Sending...'
                                : dispatchedSummary
                                ? isAr
                                  ? 'تم الإرسال للمختبر والأشعة'
                                  : 'Dispatched'
                                : isAr
                                ? 'إرسال الفحوصات والأشعة للمختبر'
                                : 'Order All in Lab/Rad'}
                            </span>
                          </button>
                        )}
                      </div>
                      <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                        {diagnosisRxResult.clinicalPlan.recommendedInvestigations.map((inv, i) => (
                          <li key={i}>• {inv}</li>
                        ))}
                      </ul>
                      {dispatchedSummary && (
                        <div className="text-[#16A34A] dark:text-emerald-300 font-semibold pt-1 border-t border-slate-100 dark:border-slate-800 font-mono tabular-nums">
                          {isAr
                            ? `تم إنشاء ${dispatchedSummary.labCount} طلب تحليل مخبري و ${dispatchedSummary.radCount} طلب أشعة تشخيصية في قسم المختبر والأشعة.`
                            : `Created ${dispatchedSummary.labCount} lab orders and ${dispatchedSummary.radCount} radiology orders.`}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Smart Medication & Prescription Builder Table */}
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-[#173D5A] dark:text-white">
                        {isAr
                          ? `الأدوية المقترحة والروشتة الطبية الذكية (${editableMedRows.length})`
                          : `Suggested Medications & Smart Prescription (${editableMedRows.length})`}
                      </h4>
                      <p className="text-slate-500 dark:text-slate-400">
                        {isAr
                          ? 'الأدوية المفحوصة تلقائياً ضد الحساسيات، الحمل، جرعات وزن الطفل، ومخزون صيدلية العيادة'
                          : 'Automatically screened against patient allergies, pregnancy, pediatric weight, and clinic stock'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddManualMedicationRow}
                      className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#4DB7BD]" />
                      <span>{isAr ? 'إضافة دواء يدوي' : 'Add Medication'}</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {editableMedRows.map((med) => {
                      const isBlocked = med.safetyStatus === 'CRITICAL_BLOCKED';
                      const isCaution = med.safetyStatus === 'CAUTION_REVIEW';

                      return (
                        <div
                          key={med.rowKey}
                          className={`p-3.5 rounded-xl border space-y-2.5 ${
                            isBlocked
                              ? 'border-red-300 dark:border-red-900 bg-red-50/40 dark:bg-red-950/25'
                              : isCaution
                              ? 'border-amber-300 dark:border-amber-800 bg-amber-50/30 dark:bg-amber-950/20'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={med.selectedForRx}
                                onChange={(e) =>
                                  handleUpdateMedRow(med.rowKey, {
                                    selectedForRx: e.target.checked,
                                  })
                                }
                                className="rounded border-slate-300"
                              />
                              <span>
                                {isAr ? 'إدراج في الروشتة الرسمية' : 'Include in Prescription'}
                              </span>
                            </label>

                            <div className="flex flex-wrap items-center gap-3">
                              {/* Pharmacy Stock Status (Clean Unboxed Text) */}
                              {med.matchedClinicMedication ? (
                                <span className="text-[#16A34A] font-semibold">
                                  {isAr
                                    ? `متوفر بصيدلية العيادة (${med.matchedClinicMedication.name}${
                                        med.matchedClinicMedication.inStockQty !== null
                                          ? ` · رصيد: ${med.matchedClinicMedication.inStockQty}`
                                          : ''
                                      })`
                                    : `In Clinic Stock (${med.matchedClinicMedication.name})`}
                                </span>
                              ) : (
                                <span className="text-slate-500 dark:text-slate-400">
                                  {isAr ? 'صرف خارجي (وصفة عامة)' : 'External Pharmacy'}
                                </span>
                              )}

                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                ·
                              </span>

                              {/* Safety Status Label */}
                              {isBlocked ? (
                                <span className="font-bold text-[#DC2626] inline-flex items-center gap-1">
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  <span>
                                    {isAr ? 'تعارض حرج — ممنوع' : 'Contraindicated'}
                                  </span>
                                </span>
                              ) : isCaution ? (
                                <span className="font-bold text-[#D97706] inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  <span>
                                    {isAr ? 'تنبيه سريري للمراجعة' : 'Clinical Caution'}
                                  </span>
                                </span>
                              ) : (
                                <span className="font-semibold text-[#16A34A] inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isAr ? 'آمن للتوصيف' : 'Safety Cleared'}</span>
                                </span>
                              )}

                              <button
                                type="button"
                                aria-label={isAr ? 'حذف الدواء' : 'Remove medication'}
                                onClick={() => handleRemoveMedRow(med.rowKey)}
                                className="p-1 rounded text-slate-400 hover:text-[#DC2626]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Editable Drug Fields */}
                          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                            <input
                              type="text"
                              value={med.drugName}
                              onChange={(e) =>
                                handleUpdateMedRow(med.rowKey, { drugName: e.target.value })
                              }
                              placeholder={isAr ? 'اسم الدواء والتركيز' : 'Drug Name & Strength'}
                              aria-label={isAr ? 'اسم الدواء' : 'Drug Name'}
                              className="sm:col-span-2 h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="text"
                              value={med.dosage}
                              onChange={(e) =>
                                handleUpdateMedRow(med.rowKey, { dosage: e.target.value })
                              }
                              placeholder={isAr ? 'الجرعة' : 'Dosage'}
                              aria-label={isAr ? 'الجرعة' : 'Dosage'}
                              className="h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                            <input
                              type="text"
                              value={med.frequency}
                              onChange={(e) =>
                                handleUpdateMedRow(med.rowKey, { frequency: e.target.value })
                              }
                              placeholder={isAr ? 'التكرار' : 'Frequency'}
                              aria-label={isAr ? 'التكرار' : 'Frequency'}
                              className="h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                            <input
                              type="text"
                              value={med.duration}
                              onChange={(e) =>
                                handleUpdateMedRow(med.rowKey, { duration: e.target.value })
                              }
                              placeholder={isAr ? 'المدة' : 'Duration'}
                              aria-label={isAr ? 'المدة' : 'Duration'}
                              className="h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                            <input
                              type="text"
                              value={med.route}
                              onChange={(e) =>
                                handleUpdateMedRow(med.rowKey, { route: e.target.value })
                              }
                              placeholder={isAr ? 'طريقة الإعطاء' : 'Route'}
                              aria-label={isAr ? 'طريقة الإعطاء' : 'Route'}
                              className="h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                          </div>

                          <input
                            type="text"
                            value={med.customInstructions}
                            onChange={(e) =>
                              handleUpdateMedRow(med.rowKey, {
                                customInstructions: e.target.value,
                              })
                            }
                            placeholder={
                              isAr
                                ? 'تعليمات الاستخدام للمريض (قبل/بعد الطعام، التحذيرات)...'
                                : 'Patient instructions...'
                            }
                            aria-label={isAr ? 'تعليمات الدواء' : 'Medication instructions'}
                            className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                          />

                          {/* Pediatric Weight Verification Note */}
                          {med.pediatricWeightCheckAr && (
                            <div className="text-[#173D5A] dark:text-[#4DB7BD] font-medium">
                              {med.pediatricWeightCheckAr}
                            </div>
                          )}

                          {/* Explicit Safety Alerts */}
                          {med.safetyAlerts.length > 0 && (
                            <div className="space-y-1 pt-1">
                              {med.safetyAlerts.map((al, aIdx) => (
                                <div
                                  key={aIdx}
                                  className={
                                    isBlocked
                                      ? 'text-red-800 dark:text-red-300 font-semibold'
                                      : 'text-amber-900 dark:text-amber-300 font-medium'
                                  }
                                >
                                  • [{al.triggerAr}] {al.warningAr}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Non-Pharmacological Plan & Optional Physician Override */}
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="editable-plan-text"
                      className="block font-semibold text-slate-700 dark:text-slate-200 mb-1"
                    >
                      {isAr
                        ? 'الخطة العلاجية غير الدوائية وتعليمات المتابعة:'
                        : 'Non-Pharmacological Plan & Follow-Up:'}
                    </label>
                    <textarea
                      id="editable-plan-text"
                      rows={2}
                      value={editablePlanText}
                      onChange={(e) => setEditablePlanText(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    />
                  </div>

                  {selectedBlockedCount > 0 && (
                    <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 space-y-1.5">
                      <label
                        htmlFor="physician-override-note"
                        className="block font-bold text-red-900 dark:text-red-200"
                      >
                        {isAr
                          ? 'مبرر التجاوز الطبي الإلزامي (مطلوب لأنك اخترت دواءً عليه تحذير تعارض حرج):'
                          : 'Mandatory Physician Override Justification:'}
                      </label>
                      <input
                        id="physician-override-note"
                        type="text"
                        value={physicianOverrideNote}
                        onChange={(e) => setPhysicianOverrideNote(e.target.value)}
                        placeholder={
                          isAr
                            ? 'اكتب المبرر السريري لتحمل المسؤولية الطبية أو ألغِ تحديد الدواء المتعارض...'
                            : 'Enter clinical override rationale or uncheck the contraindicated drug...'
                        }
                        className="w-full h-9 px-3 rounded border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  )}
                </div>

                {/* Primary Physician Sign-Off CTA */}
                {canWriteEmr && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400">
                      {diagnosisRxResult.clinicalPlan.uncertaintyDisclaimer}
                    </span>

                    <button
                      type="button"
                      disabled={approvingToEmr || !editableDiagnosisText.trim()}
                      onClick={() => void handleApproveAndSyncToEmr()}
                      className="h-11 px-5 rounded-lg bg-[#22A06B] hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-2 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <FileCheck2 className="w-4 h-4 shrink-0" />
                      <span>
                        {approvingToEmr
                          ? isAr
                            ? 'جاري الحفظ وإصدار الروشتة الرسمية...'
                            : 'Saving to EMR & Issuing Prescription...'
                          : isAr
                          ? 'اعتماد الطبيب وحفظ التشخيص وإصدار الروشتة في ملف المريض'
                          : 'Doctor Approve, Sync to EMR & Issue Official Prescription'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-MODE 3: EXTENDED SPECIALTY QUANTITATIVE CALCULATORS               */}
      {/* ===================================================================== */}
      {subMode === 'CALCULATORS' && (
        <div className="space-y-6">
          {/* New Dedicated Quantitative Calculators for Pediatrics, OB/GYN & Radiology Contrast */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* 1. Pediatrics Weight-Based Dosing & Holliday-Segar Fluid Calculator */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs">
              <div>
                <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'حاسبة جرعات طب الأطفال بالوزن والسوائل (mg/kg)'
                    : 'Pediatrics Weight-Based Dosing & Fluids'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'حساب فوري لجرعات خافضات الحرارة والمضادات الحيوية وسوائل Holliday-Segar'
                    : 'Instant mg/kg antipyretic, antibiotic & Holliday-Segar fluid calculation'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="peds-calc-w" className="block font-semibold mb-1">
                    {isAr ? 'الوزن (كجم)' : 'Weight (kg)'}
                  </label>
                  <input
                    id="peds-calc-w"
                    type="number"
                    step="0.5"
                    value={pedsCalcWeight}
                    onChange={(e) => setPedsCalcWeight(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="peds-calc-h" className="block font-semibold mb-1">
                    {isAr ? 'الطول (سم)' : 'Height (cm)'}
                  </label>
                  <input
                    id="peds-calc-h"
                    type="number"
                    value={pedsCalcHeight}
                    onChange={(e) => setPedsCalcHeight(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="peds-calc-age" className="block font-semibold mb-1">
                    {isAr ? 'العمر (سنوات)' : 'Age (years)'}
                  </label>
                  <input
                    id="peds-calc-age"
                    type="number"
                    step="0.5"
                    value={pedsCalcAge}
                    onChange={(e) => setPedsCalcAge(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="peds-calc-temp" className="block font-semibold mb-1">
                    {isAr ? 'الحرارة (°C)' : 'Temp (°C)'}
                  </label>
                  <input
                    id="peds-calc-temp"
                    type="number"
                    step="0.1"
                    value={pedsCalcTemp}
                    onChange={(e) => setPedsCalcTemp(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 font-mono tabular-nums">
                <div>
                  Paracetamol (15 mg/kg):{' '}
                  <strong className="text-[#173D5A] dark:text-[#4DB7BD]">
                    {pedsCalcOutput.paracetamolSingleDoseMg} mg
                  </strong>{' '}
                  / 6h
                </div>
                <div>
                  Ibuprofen (10 mg/kg):{' '}
                  <strong className="text-[#173D5A] dark:text-[#4DB7BD]">
                    {pedsCalcOutput.ibuprofenSingleDoseMg} mg
                  </strong>{' '}
                  / 8h
                </div>
                <div>
                  Amoxicillin (45–85 mg/kg/d):{' '}
                  <strong className="text-[#173D5A] dark:text-[#4DB7BD]">
                    {pedsCalcOutput.amoxicillinStandardDailyMg}–{pedsCalcOutput.amoxicillinHighDailyMg} mg/day
                  </strong>
                </div>
                <div>
                  {isAr ? 'سوائل الإدامة اليومية:' : 'Daily Fluids:'}{' '}
                  <strong>{pedsCalcOutput.maintenanceFluidMlPerDay} mL/day</strong> · BMI{' '}
                  {pedsCalcOutput.bmi}
                </div>
              </div>
            </section>

            {/* 2. OB/GYN Antenatal & Preeclampsia Guardrail */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs">
              <div>
                <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'حاسبة متابعة الحمل ومخاطر تسمم الحمل والأنيميا'
                    : 'OB/GYN Antenatal & Preeclampsia Check'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'تقييم عمر الحمل، نبض الجنين FHR، ضغط الأم، وهيموجلوبين الحمل'
                    : 'Evaluates trimester, fetal heart rate, maternal BP, and hemoglobin'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="ob-calc-weeks" className="block font-semibold mb-1">
                    {isAr ? 'عمر الحمل (أسابيع)' : 'GA (Weeks)'}
                  </label>
                  <input
                    id="ob-calc-weeks"
                    type="number"
                    value={obCalcWeeks}
                    onChange={(e) => setObCalcWeeks(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ob-calc-fhr" className="block font-semibold mb-1">
                    {isAr ? 'نبض الجنين (bpm)' : 'Fetal HR (bpm)'}
                  </label>
                  <input
                    id="ob-calc-fhr"
                    type="number"
                    value={obCalcFhr}
                    onChange={(e) => setObCalcFhr(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ob-calc-sbp" className="block font-semibold mb-1">
                    {isAr ? 'الضغط الانقباضي / الانبساطي' : 'SBP / DBP'}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="ob-calc-sbp"
                      type="number"
                      value={obCalcSbp}
                      onChange={(e) => setObCalcSbp(Number(e.target.value))}
                      className="w-1/2 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                    <input
                      type="number"
                      aria-label="Diastolic BP"
                      value={obCalcDbp}
                      onChange={(e) => setObCalcDbp(Number(e.target.value))}
                      className="w-1/2 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="ob-calc-hgb" className="block font-semibold mb-1">
                    {isAr ? 'الهيموجلوبين (g/dL)' : 'Hemoglobin (g/dL)'}
                  </label>
                  <input
                    id="ob-calc-hgb"
                    type="number"
                    step="0.1"
                    value={obCalcHgb}
                    onChange={(e) => setObCalcHgb(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                  {obCalcOutput.trimesterAr} · متبقي {obCalcOutput.remainingWeeksToTerm} أسبوعاً
                </div>
                {obCalcOutput.summaryNotesAr.map((n, idx) => (
                  <div key={idx} className="text-slate-700 dark:text-slate-300">
                    • {n}
                  </div>
                ))}
              </div>
            </section>

            {/* 3. Radiology Contrast Safety & CKD-EPI eGFR Calculator */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs">
              <div>
                <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'حاسبة أمان الصبغة الوريدية ومعدل الترشيح الكلوي (eGFR)'
                    : 'Radiology IV Contrast Safety (CKD-EPI eGFR)'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'فحص أمان حقن صبغة الأشعة المقطعية والرنين وتنبيه إيقاف الميتفورمين'
                    : 'Pre-CT/MRI contrast nephropathy & Metformin hold verification'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="rad-calc-scr" className="block font-semibold mb-1">
                    {isAr ? 'الكرياتينين (mg/dL)' : 'Creatinine (mg/dL)'}
                  </label>
                  <input
                    id="rad-calc-scr"
                    type="number"
                    step="0.05"
                    value={radCalcCreatinine}
                    onChange={(e) => setRadCalcCreatinine(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="rad-calc-age" className="block font-semibold mb-1">
                    {isAr ? 'عمر المريض' : 'Age (years)'}
                  </label>
                  <input
                    id="rad-calc-age"
                    type="number"
                    value={radCalcAge}
                    onChange={(e) => setRadCalcAge(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={radCalcFemale}
                    onChange={(e) => setRadCalcFemale(e.target.checked)}
                  />
                  <span>{isAr ? 'أنثى' : 'Female'}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={radCalcMetformin}
                    onChange={(e) => setRadCalcMetformin(e.target.checked)}
                  />
                  <span>{isAr ? 'يتناول Metformin' : 'On Metformin'}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={radCalcAllergy}
                    onChange={(e) => setRadCalcAllergy(e.target.checked)}
                  />
                  <span>{isAr ? 'حساسية صبغة سابقة' : 'Contrast Allergy'}</span>
                </label>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-mono tabular-nums font-bold text-sm text-[#173D5A] dark:text-[#4DB7BD]">
                  eGFR: {radCalcOutput.estimatedEgfr} mL/min/1.73m²
                </div>
                {radCalcOutput.recommendationsAr.map((rec, idx) => (
                  <div key={idx} className="text-slate-700 dark:text-slate-300">
                    • {rec}
                  </div>
                ))}
              </div>
            </section>

            {/* 4. ENT Modified Centor / McIsaac & Pure-Tone Audiometry (PTA) Calculator */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs">
              <div>
                <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'حاسبة الأنف والأذن (Modified Centor وتخطيط السمع PTA)'
                    : 'ENT Modified Centor & Audiometry PTA'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'ترشيد المضادات لالتهاب اللوز العقدي وتصنيف درجة السمع WHO (500–4000 Hz)'
                    : 'Strep pharyngitis antibiotic stewardship & WHO Pure-Tone Average'}
                </p>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                <div>
                  <label htmlFor="ent-age" className="block font-semibold mb-1">
                    {isAr ? 'العمر' : 'Age'}
                  </label>
                  <input
                    id="ent-age"
                    type="number"
                    value={entAge}
                    onChange={(e) => setEntAge(Number(e.target.value))}
                    className="w-full h-8 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ent-500" className="block font-semibold mb-1">
                    500Hz
                  </label>
                  <input
                    id="ent-500"
                    type="number"
                    value={entPta500}
                    onChange={(e) => setEntPta500(Number(e.target.value))}
                    className="w-full h-8 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ent-1000" className="block font-semibold mb-1">
                    1kHz
                  </label>
                  <input
                    id="ent-1000"
                    type="number"
                    value={entPta1000}
                    onChange={(e) => setEntPta1000(Number(e.target.value))}
                    className="w-full h-8 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ent-2000" className="block font-semibold mb-1">
                    2kHz
                  </label>
                  <input
                    id="ent-2000"
                    type="number"
                    value={entPta2000}
                    onChange={(e) => setEntPta2000(Number(e.target.value))}
                    className="w-full h-8 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ent-4000" className="block font-semibold mb-1">
                    4kHz
                  </label>
                  <input
                    id="ent-4000"
                    type="number"
                    value={entPta4000}
                    onChange={(e) => setEntPta4000(Number(e.target.value))}
                    className="w-full h-8 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={entExudate}
                    onChange={(e) => setEntExudate(e.target.checked)}
                  />
                  <span>{isAr ? 'إفرازات صديدية باللوز' : 'Tonsillar Exudate'}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={entNodes}
                    onChange={(e) => setEntNodes(e.target.checked)}
                  />
                  <span>{isAr ? 'تضخم عقد عنقية مؤلمة' : 'Tender Nodes'}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={entFever}
                    onChange={(e) => setEntFever(e.target.checked)}
                  />
                  <span>{isAr ? 'حرارة > 38°C' : 'Fever > 38°C'}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={entNoCough}
                    onChange={(e) => setEntNoCough(e.target.checked)}
                  />
                  <span>{isAr ? 'غياب السعال' : 'No Cough'}</span>
                </label>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-mono tabular-nums font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                  Centor: {entCalcOutput.modifiedCentorScore}/5 · PTA: {entCalcOutput.ptaAverageDbHl} dB HL
                </div>
                <div className="text-slate-700 dark:text-slate-300">
                  • {entCalcOutput.strepAntibioticGuidanceAr}
                </div>
                <div className="text-slate-700 dark:text-slate-300">
                  • {entCalcOutput.hearingClassificationAr}
                </div>
              </div>
            </section>

            {/* 5. Dermatology & Cosmetic Fitzpatrick Laser Safety + Isotretinoin Cumulative Target */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs">
              <div>
                <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'حاسبة الجلدية والتجميل (طول موجة الليزر وجرعة Isotretinoin)'
                    : 'Derm & Cosmetic Laser + Isotretinoin Target'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'اختيار ليزر آمن حسب Fitzpatrick I–VI وحساب الجرعة التراكمية 120–150 mg/kg'
                    : 'Fitzpatrick I–VI PIH guardrail & Isotretinoin 120–150 mg/kg duration'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="derm-fitz" className="block font-semibold mb-1">
                    {isAr ? 'نمط البشرة Fitzpatrick' : 'Fitzpatrick Type'}
                  </label>
                  <select
                    id="derm-fitz"
                    value={dermFitz}
                    onChange={(e) =>
                      setDermFitz(Number(e.target.value) as 1 | 2 | 3 | 4 | 5 | 6)
                    }
                    className="w-full h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  >
                    <option value={1}>Type I (فاتحة جداً)</option>
                    <option value={2}>Type II (فاتحة)</option>
                    <option value={3}>Type III (حنطية فاتحة)</option>
                    <option value={4}>Type IV (حنطية متوسطة)</option>
                    <option value={5}>Type V (سمراء داكنة)</option>
                    <option value={6}>Type VI (داكنة جداً)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="derm-w" className="block font-semibold mb-1">
                    {isAr ? 'الوزن (كجم)' : 'Weight (kg)'}
                  </label>
                  <input
                    id="derm-w"
                    type="number"
                    value={dermWeight}
                    onChange={(e) => setDermWeight(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="derm-dose" className="block font-semibold mb-1">
                    {isAr ? 'جرعة يومية (mg)' : 'Daily Dose (mg)'}
                  </label>
                  <input
                    id="derm-dose"
                    type="number"
                    value={dermDailyMg}
                    onChange={(e) => setDermDailyMg(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="derm-days" className="block font-semibold mb-1">
                    {isAr ? 'أيام مكتملة' : 'Completed Days'}
                  </label>
                  <input
                    id="derm-days"
                    type="number"
                    value={dermDays}
                    onChange={(e) => setDermDays(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
              </div>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dermTanned}
                  onChange={(e) => setDermTanned(e.target.checked)}
                />
                <span>
                  {isAr ? 'تعرض شمسي أو اسمرار حديث (Active Tan)' : 'Recent Sun Exposure / Tan'}
                </span>
              </label>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                  {dermCalcOutput.recommendedLaserWavelengthAr}
                </div>
                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  Isotretinoin: {dermCalcOutput.achievedCumulativeMg} /{' '}
                  {dermCalcOutput.targetCumulativeMinMg}–{dermCalcOutput.targetCumulativeMaxMg} mg ·{' '}
                  {isAr
                    ? `متبقي ${dermCalcOutput.remainingDaysTo120MgKg} يوماً`
                    : `${dermCalcOutput.remainingDaysTo120MgKg}d left`}
                </div>
                {dermCalcOutput.laserSafetyNotesAr.map((note, idx) => (
                  <div key={idx} className="text-slate-600 dark:text-slate-400">
                    • {note}
                  </div>
                ))}
              </div>
            </section>

            {/* 6. Physiotherapy & Orthopedics Joint ROM Recovery & Karvonen Rehab Zone */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs">
              <div>
                <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'حاسبة العلاج الطبيعي والعظام (تعافي المدى الحركي ROM و Karvonen)'
                    : 'Physio & Ortho Joint ROM & Rehab HR Zone'}
                </h3>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'قياس نسبة استعادة حركة المفصل وتحسن الألم VAS والقوة العضلية MMT 0–5'
                    : 'Goniometric ROM recovery %, VAS pain delta, MMT 0–5 & Karvonen HR'}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="phy-rom" className="block font-semibold mb-1">
                    {isAr ? 'ROM الحالي°' : 'Active ROM°'}
                  </label>
                  <input
                    id="phy-rom"
                    type="number"
                    value={physioActiveRom}
                    onChange={(e) => setPhysioActiveRom(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="phy-target" className="block font-semibold mb-1">
                    {isAr ? 'الطبيعي°' : 'Target ROM°'}
                  </label>
                  <input
                    id="phy-target"
                    type="number"
                    value={physioTargetRom}
                    onChange={(e) => setPhysioTargetRom(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="phy-mmt" className="block font-semibold mb-1">
                    MMT (0–5)
                  </label>
                  <input
                    id="phy-mmt"
                    type="number"
                    min={0}
                    max={5}
                    value={physioMmt}
                    onChange={(e) => setPhysioMmt(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="phy-vas0" className="block font-semibold mb-1">
                    {isAr ? 'ألم أولي VAS' : 'Initial VAS'}
                  </label>
                  <input
                    id="phy-vas0"
                    type="number"
                    min={0}
                    max={10}
                    value={physioVasInit}
                    onChange={(e) => setPhysioVasInit(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="phy-vas1" className="block font-semibold mb-1">
                    {isAr ? 'ألم حالي VAS' : 'Current VAS'}
                  </label>
                  <input
                    id="phy-vas1"
                    type="number"
                    min={0}
                    max={10}
                    value={physioVasCurr}
                    onChange={(e) => setPhysioVasCurr(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="phy-rhr" className="block font-semibold mb-1">
                    {isAr ? 'نبض الراحة' : 'Resting HR'}
                  </label>
                  <input
                    id="phy-rhr"
                    type="number"
                    value={physioRestingHr}
                    onChange={(e) => setPhysioRestingHr(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-mono tabular-nums font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                  ROM Recovery: {physioCalcOutput.romRecoveryPercent}% (عجز {physioCalcOutput.romDeficitDeg}°) · تحسن VAS:{' '}
                  {physioCalcOutput.vasImprovementDelta >= 0 ? `+${physioCalcOutput.vasImprovementDelta}` : physioCalcOutput.vasImprovementDelta}
                </div>
                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {isAr ? 'نطاق نبض التأهيل الهوائي:' : 'Karvonen Aerobic HR:'}{' '}
                  {physioCalcOutput.aerobicTargetHrMinBpm}–{physioCalcOutput.aerobicTargetHrMaxBpm} bpm
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  • {physioCalcOutput.functionalPhaseAr}
                </div>
              </div>
            </section>
          </div>

          {/* Existing Comprehensive Quantitative Workbenches (Internal Med, Cardiology, Ophthalmology, Ortho, Derm & Manual Rx Guard) */}
          <SpecialtyAiWorkbenchPanel
            language={language}
            canUseAi={canUseAi}
            initialPatientId={selectedPatientId || initialPatientId}
            initialSpecialtyCode={selectedSpecialty}
            enabledSpecialtyCodes={enabledSpecialtyCodes}
            onRequestPrint={(title, lines) => onRequestPrint(title, lines)}
            onNotify={onNotify}
            onDataChanged={onDataChanged}
          />
        </div>
      )}

      <WhatsAppShareModal
        payload={whatsAppPayload}
        onClose={() => setWhatsAppPayload(null)}
      />
    </div>
  );
}
