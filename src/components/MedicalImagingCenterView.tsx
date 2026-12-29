import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Columns2,
  Crosshair,
  FilePlus2,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage, MedicalSpecialtyCode } from '../types/hakeem';
import type { PrintableImageBlock } from './DentalSmileStudio';

interface ImagingStudyListItem {
  id: number;
  patientId: number;
  patientName: string;
  patientMrn: string;
  doctorId: number | null;
  doctorName: string | null;
  specialtyCode: string | null;
  specialtyNameAr: string | null;
  specialtyNameEn: string | null;
  studyUid: string;
  modality: string;
  bodyRegion: string;
  studyTitle: string;
  clinicalIndication: string | null;
  status: 'UPLOADED' | 'UNDER_REVIEW' | 'REVIEWED';
  qualityStatus: string;
  studyDate: string;
  imagesCount: number;
  annotationsCount: number;
  simulationsCount: number;
  primaryImage: {
    id: number;
    imageCategory: string;
    fileName: string;
    mimeType: string;
    widthPx: number | null;
    heightPx: number | null;
    contentDataUrl: string | null;
    qualityScore: string | null;
    qualityPassed: boolean;
    isOriginal: boolean;
    sha256Checksum: string | null;
  } | null;
}

interface AnnotationRow {
  id: number;
  imageId: number;
  authorType: string;
  label: string;
  annotationType: 'ROI_BOX' | 'POLYGON' | 'MEASUREMENT' | 'TOOTH_MARKER' | 'POINT';
  coordinatesJson: {
    xPercent?: number;
    yPercent?: number;
    widthPercent?: number;
    heightPercent?: number;
  };
  measurementValue: string | null;
  measurementUnit: string | null;
  notes: string | null;
  createdAt: string;
}

interface StudyDetailPayload {
  study: ImagingStudyListItem;
  images: Array<{
    id: number;
    imageCategory: string;
    fileName: string;
    mimeType: string;
    widthPx: number | null;
    heightPx: number | null;
    contentDataUrl: string | null;
    qualityScore: string | null;
    qualityPassed: boolean;
    isOriginal: boolean;
    sha256Checksum: string | null;
  }>;
  annotations: AnnotationRow[];
}

interface PatientBasicOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface MedicalImagingCenterViewProps {
  language: AppLanguage;
  canWriteEmr: boolean;
  canUseAi: boolean;
  initialSpecialtyFilter?: string;
  initialPatientId?: number;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  dentalXrayOnly?: boolean;
  defaultSplitOriginalAnnotated?: boolean;
  onRequestPrint: (
    title: string,
    lines: string[],
    images?: PrintableImageBlock[],
  ) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const DENTAL_XRAY_MODALITIES = [
  'PANORAMIC_XRAY',
  'PERIAPICAL_XRAY',
  'BITEWING_XRAY',
  'CBCT',
  'DICOM',
] as const;

const DENTAL_XRAY_MODALITY_SET = new Set<string>(DENTAL_XRAY_MODALITIES);
const DENTAL_ONLY_MODALITY_SET = new Set<string>([
  'PANORAMIC_XRAY',
  'PERIAPICAL_XRAY',
  'BITEWING_XRAY',
  'CBCT',
  'DENTAL_PHOTO',
]);

function getDefaultImagingPreset(
  enabledCodes?: MedicalSpecialtyCode[],
  initialFilter?: string,
  dentalXrayOnly?: boolean,
): { modality: string; specialtyCode: string; bodyRegion: string } {
  if (dentalXrayOnly) {
    return {
      modality: 'PANORAMIC_XRAY',
      specialtyCode: 'DENTISTRY',
      bodyRegion: 'الفكين والقوس السني الكامل',
    };
  }
  const primary =
    initialFilter && (!enabledCodes?.length || enabledCodes.includes(initialFilter as MedicalSpecialtyCode))
      ? initialFilter
      : enabledCodes?.[0] ?? 'DENTISTRY';

  switch (primary) {
    case 'DENTISTRY':
      return {
        modality: 'PANORAMIC_XRAY',
        specialtyCode: 'DENTISTRY',
        bodyRegion: 'الفكين والقوس السني الكامل',
      };
    case 'OPHTHALMOLOGY':
      return {
        modality: 'FUNDUS',
        specialtyCode: 'OPHTHALMOLOGY',
        bodyRegion: 'الشبكية وقاع العين',
      };
    case 'DERMATOLOGY':
    case 'COSMETIC_MEDICINE':
      return {
        modality: 'DERMOSCOPY',
        specialtyCode: primary,
        bodyRegion: 'سطح الجلد والآفة الصبغية',
      };
    case 'CARDIOLOGY':
      return {
        modality: 'ECG',
        specialtyCode: 'CARDIOLOGY',
        bodyRegion: 'تخطيط كهربائية القلب 12-Lead',
      };
    case 'OBGYN':
      return {
        modality: 'ULTRASOUND',
        specialtyCode: 'OBGYN',
        bodyRegion: 'الحوض والموجات فوق الصوتية',
      };
    case 'ORTHOPEDICS':
    case 'PHYSIOTHERAPY':
      return {
        modality: 'XRAY',
        specialtyCode: primary,
        bodyRegion: 'العظام والمفاصل',
      };
    default:
      return {
        modality: 'XRAY',
        specialtyCode: primary,
        bodyRegion: 'الصدر والمنطقة التشريحية',
      };
  }
}

const MODALITY_OPTIONS: Array<{ code: string; labelAr: string; labelEn: string }> = [
  { code: 'PANORAMIC_XRAY', labelAr: 'أشعة بانوراما الأسنان (OPG)', labelEn: 'Dental Panoramic X-Ray' },
  { code: 'PERIAPICAL_XRAY', labelAr: 'أشعة ذروية للأسنان (Periapical)', labelEn: 'Periapical X-Ray' },
  { code: 'BITEWING_XRAY', labelAr: 'أشعة إطباقية (Bitewing)', labelEn: 'Bitewing X-Ray' },
  { code: 'CBCT', labelAr: 'أشعة مقطعية مخروطية (CBCT)', labelEn: 'Dental CBCT' },
  { code: 'DICOM', labelAr: 'إطار DICOM طبي قياسي', labelEn: 'DICOM Medical Frame' },
  { code: 'DENTAL_PHOTO', labelAr: 'تصوير فوتوغرافي للأسنان والابتسامة', labelEn: 'Clinical Dental Photo' },
  { code: 'XRAY', labelAr: 'أشعة سينية عامة (X-Ray)', labelEn: 'Diagnostic X-Ray' },
  { code: 'CT', labelAr: 'أشعة مقطعية (CT)', labelEn: 'CT Scan Frame' },
  { code: 'MRI', labelAr: 'رنين مغناطيسي (MRI)', labelEn: 'MRI Frame' },
  { code: 'ULTRASOUND', labelAr: 'موجات فوق صوتية (Ultrasound)', labelEn: 'Ultrasound' },
  { code: 'DERMOSCOPY', labelAr: 'تصوير ديرموسكوب جلدي', labelEn: 'Dermoscopy' },
  { code: 'FUNDUS', labelAr: 'تصوير قاع العين والشبكية', labelEn: 'Retinal Fundus' },
  { code: 'ECG', labelAr: 'تخطيط كهربائية القلب (ECG)', labelEn: '12-Lead ECG Image' },
];

export function MedicalImagingCenterView({
  language,
  canWriteEmr,
  canUseAi,
  initialSpecialtyFilter,
  initialPatientId,
  enabledSpecialtyCodes,
  dentalXrayOnly = false,
  defaultSplitOriginalAnnotated = false,
  onRequestPrint,
  onNotify,
}: MedicalImagingCenterViewProps) {
  const isAr = language === 'ar';
  const isDentistryEnabled =
    dentalXrayOnly ||
    !enabledSpecialtyCodes ||
    enabledSpecialtyCodes.length === 0 ||
    enabledSpecialtyCodes.includes('DENTISTRY');
  const defaultUploadPreset = getDefaultImagingPreset(
    enabledSpecialtyCodes,
    initialSpecialtyFilter,
    dentalXrayOnly,
  );

  const [studies, setStudies] = useState<ImagingStudyListItem[]>([]);
  const [patients, setPatients] = useState<PatientBasicOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalityFilter, setModalityFilter] = useState<string>('ALL');
  const [selectedStudyId, setSelectedStudyId] = useState<number>(0);
  const [studyDetail, setStudyDetail] = useState<StudyDetailPayload | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Dark-Room Viewer State
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(105);
  const [invertRadiograph, setInvertRadiograph] = useState<boolean>(false);
  const [splitOriginalAnnotated, setSplitOriginalAnnotated] = useState<boolean>(
    Boolean(defaultSplitOriginalAnnotated || dentalXrayOnly),
  );
  const [compareStudyId, setCompareStudyId] = useState<number>(0);
  const [comparisonPayload, setComparisonPayload] = useState<{
    daysBetween?: number;
    sameModality?: boolean;
    annotationsDelta?: number;
    measurementDeltaMm?: number | null;
    signedStreamUrlA?: string | null;
    signedStreamUrlB?: string | null;
  } | null>(null);

  // Temporary Protected Signed Medical Image Stream State
  const [issuingSignedUrl, setIssuingSignedUrl] = useState<boolean>(false);
  const [signedLinkState, setSignedLinkState] = useState<{
    imageId: number;
    signedStreamUrl: string;
    expiresAtIso: string;
    ttlSeconds: number;
    sha256Checksum: string | null;
  } | null>(null);

  // Interactive ROI Annotation Placement State
  const [placingAnnotation, setPlacingAnnotation] = useState<boolean>(false);
  const [annType, setAnnType] = useState<'ROI_BOX' | 'TOOTH_MARKER' | 'MEASUREMENT'>('ROI_BOX');
  const [annLabel, setAnnLabel] = useState<string>('');
  const [annMeasurement, setAnnMeasurement] = useState<string>('');
  const [annNotes, setAnnNotes] = useState<string>('');
  const [clickedCoords, setClickedCoords] = useState<{ xPercent: number; yPercent: number }>({
    xPercent: 50,
    yPercent: 45,
  });
  const [savingAnnotation, setSavingAnnotation] = useState<boolean>(false);

  // Governed Imaging AI Output State
  const [runningAiCheck, setRunningAiCheck] = useState<boolean>(false);
  const [aiGovernanceResult, setAiGovernanceResult] = useState<{
    blockedByGovernance: boolean;
    messageAr: string;
    checklistItems?: string[];
    draftStructure?: string;
    disclaimer?: string;
  } | null>(null);

  // Upload New Imaging Study Modal State
  const [uploadModalOpen, setUploadModalOpen] = useState<boolean>(false);
  const [upPatientId, setUpPatientId] = useState<number>(0);
  const [upModality, setUpModality] = useState<string>(defaultUploadPreset.modality);
  const [upSpecialtyCode, setUpSpecialtyCode] = useState<string>(defaultUploadPreset.specialtyCode);
  const [upBodyRegion, setUpBodyRegion] = useState<string>(defaultUploadPreset.bodyRegion);
  const [upTitle, setUpTitle] = useState<string>('');
  const [upIndication, setUpIndication] = useState<string>('');
  const [upFileData, setUpFileData] = useState<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
    widthPx: number;
    heightPx: number;
  } | null>(null);
  const [submittingUpload, setSubmittingUpload] = useState<boolean>(false);

  const loadStudiesAndPatients = async (preserveStudyId?: number) => {
    setLoading(true);
    try {
      const [studiesRes, patRes] = await Promise.all([
        apiFetch<{ studies: ImagingStudyListItem[] }>('/api/imaging/studies'),
        apiFetch<{ patients: PatientBasicOption[] }>('/api/patients?pageSize=60'),
      ]);

      const rawList = studiesRes.studies ?? [];
      const list = dentalXrayOnly
        ? rawList.filter((s) => DENTAL_XRAY_MODALITY_SET.has(s.modality))
        : rawList;
      setStudies(list);
      setPatients(patRes.patients ?? []);
      if (patRes.patients?.[0] && upPatientId === 0) {
        setUpPatientId(patRes.patients[0].id);
      }

      const preferred =
        preserveStudyId && list.some((s) => s.id === preserveStudyId)
          ? preserveStudyId
          : initialPatientId && list.some((s) => s.patientId === initialPatientId)
          ? list.find((s) => s.patientId === initialPatientId)!.id
          : list.find((s) => s.modality === 'PANORAMIC_XRAY')?.id ?? list[0]?.id ?? 0;

      setSelectedStudyId(preferred);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل مركز الصور والأشعة الطبية.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadStudyDetail = async (id: number) => {
    if (!id) {
      setStudyDetail(null);
      return;
    }
    setLoadingDetail(true);
    try {
      const detail = await apiFetch<StudyDetailPayload>(`/api/imaging/studies/${id}`);
      setStudyDetail(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل دراسة التصوير.', 'error');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    void loadStudiesAndPatients();
  }, [initialPatientId]);

  useEffect(() => {
    if (selectedStudyId > 0) {
      setAiGovernanceResult(null);
      setSignedLinkState(null);
      setCompareStudyId(0);
      setComparisonPayload(null);
      void loadStudyDetail(selectedStudyId);
    }
  }, [selectedStudyId]);

  useEffect(() => {
    let cancelled = false;
    const fetchComparison = async () => {
      if (!studyDetail || !compareStudyId || compareStudyId === studyDetail.study.id) {
        setComparisonPayload(null);
        return;
      }
      try {
        const res = await apiFetch<{
          comparison: {
            daysBetween?: number;
            sameModality?: boolean;
            annotationsDelta?: number;
            measurementDeltaMm?: number | null;
          };
          studyA: { signedStreamUrl: string | null };
          studyB: { signedStreamUrl: string | null };
        }>(`/api/imaging/studies/${studyDetail.study.id}/compare/${compareStudyId}`);
        if (!cancelled) {
          setComparisonPayload({
            ...res.comparison,
            signedStreamUrlA: res.studyA.signedStreamUrl,
            signedStreamUrlB: res.studyB.signedStreamUrl,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setCompareStudyId(0);
          setComparisonPayload(null);
          onNotify(
            err instanceof Error ? err.message : 'تعذر إجراء المقارنة الزمنية للدراستين.',
            'error',
          );
        }
      }
    };
    void fetchComparison();
    return () => {
      cancelled = true;
    };
  }, [compareStudyId, studyDetail?.study.id]);

  const handleIssueSignedImageLink = async () => {
    if (!primaryImage) return;
    setIssuingSignedUrl(true);
    try {
      const res = await apiFetch<{
        imageId: number;
        signedStreamUrl: string;
        expiresAtIso: string;
        ttlSeconds: number;
        sha256Checksum: string | null;
      }>(`/api/imaging/images/${primaryImage.id}/signed-url`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSignedLinkState(res);
      onNotify(
        isAr
          ? 'تم إصدار وتفعيل رابط المعاينة المؤقت والموقع رقمياً (صالح لمدة 5 دقائق) وتوثيقه في سجل التدقيق.'
          : 'Issued 5-minute HMAC-SHA256 protected image stream URL and logged in audit trail.',
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر إصدار رابط الصورة المؤقت والمحمي.',
        'error',
      );
    } finally {
      setIssuingSignedUrl(false);
    }
  };

  const filteredStudies = useMemo(() => {
    if (modalityFilter === 'ALL') return studies;
    return studies.filter((s) => s.modality === modalityFilter);
  }, [studies, modalityFilter]);

  const visibleModalityOptions = useMemo(() => {
    if (dentalXrayOnly) {
      return MODALITY_OPTIONS.filter((m) => DENTAL_XRAY_MODALITY_SET.has(m.code));
    }
    if (!isDentistryEnabled) {
      return MODALITY_OPTIONS.filter((m) => !DENTAL_ONLY_MODALITY_SET.has(m.code));
    }
    return MODALITY_OPTIONS;
  }, [dentalXrayOnly, isDentistryEnabled]);

  const primaryImage = studyDetail?.images?.[0] ?? null;
  const samePatientComparableStudies = useMemo(
    () =>
      studyDetail
        ? studies.filter(
            (s) =>
              s.patientId === studyDetail.study.patientId && s.id !== studyDetail.study.id,
          )
        : [],
    [studies, studyDetail],
  );
  const comparisonStudy = useMemo(
    () => samePatientComparableStudies.find((s) => s.id === compareStudyId) ?? null,
    [samePatientComparableStudies, compareStudyId],
  );

  const resetViewerTransform = () => {
    setZoomPercent(100);
    setBrightness(100);
    setContrast(105);
    setInvertRadiograph(false);
  };

  const handleImageCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!placingAnnotation) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPercent = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const yPercent = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    setClickedCoords({
      xPercent: Math.max(4, Math.min(96, xPercent)),
      yPercent: Math.max(4, Math.min(96, yPercent)),
    });
  };

  const handleSaveAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryImage || !annLabel.trim()) return;
    setSavingAnnotation(true);
    try {
      await apiFetch(`/api/imaging/images/${primaryImage.id}/annotations`, {
        method: 'POST',
        body: JSON.stringify({
          label: annLabel.trim(),
          annotationType: annType,
          coordinatesJson: {
            xPercent: clickedCoords.xPercent,
            yPercent: clickedCoords.yPercent,
            widthPercent: annType === 'ROI_BOX' ? 18 : 8,
            heightPercent: annType === 'ROI_BOX' ? 18 : 8,
          },
          measurementValue:
            annMeasurement.trim() !== '' && !Number.isNaN(Number(annMeasurement))
              ? Number(annMeasurement)
              : null,
          measurementUnit: annMeasurement.trim() !== '' ? 'mm' : null,
          notes: annNotes.trim() || null,
        }),
      });

      setAnnLabel('');
      setAnnMeasurement('');
      setAnnNotes('');
      setPlacingAnnotation(false);
      onNotify(isAr ? 'تم حفظ العلامة التشريحية والقياس على الصورة.' : 'Saved ROI annotation.');
      await loadStudyDetail(selectedStudyId);
      await loadStudiesAndPatients(selectedStudyId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ العلامة.', 'error');
    } finally {
      setSavingAnnotation(false);
    }
  };

  const handleDeleteAnnotation = async (annotationId: number) => {
    try {
      await apiFetch(`/api/imaging/annotations/${annotationId}`, { method: 'DELETE' });
      onNotify(isAr ? 'تم حذف العلامة.' : 'Annotation deleted.');
      await loadStudyDetail(selectedStudyId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حذف العلامة.', 'error');
    }
  };

  const handleMarkStudyReviewed = async () => {
    if (!studyDetail) return;
    try {
      await apiFetch(`/api/imaging/studies/${studyDetail.study.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'REVIEWED' }),
      });
      onNotify(
        isAr ? 'تم تحديث حالة الدراسة إلى تمت المراجعة السريرية.' : 'Study marked as Clinically Reviewed.',
      );
      await loadStudyDetail(studyDetail.study.id);
      await loadStudiesAndPatients(studyDetail.study.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحديث حالة الدراسة.', 'error');
    }
  };

  const handleRunGovernedImagingAi = async (
    mode: 'SPECIALIST_DIAGNOSTIC' | 'ASSISTIVE_CHECKLIST',
  ) => {
    if (!studyDetail) return;
    setRunningAiCheck(true);
    try {
      const res = await apiFetch<{
        blockedByGovernance: boolean;
        gateDecision?: { reasonAr: string; reasonEn: string };
        model?: { name: string; validationStatus: string; knownLimitationsAr: string };
        checklist?: {
          technicalQualityNote?: string;
          systematicChecklist?: string[];
          draftReportStructure?: string;
          uncertaintyDisclaimer?: string;
        };
      }>('/api/ai-engine/imaging-assist', {
        method: 'POST',
        body: JSON.stringify({
          studyId: studyDetail.study.id,
          mode,
          language,
        }),
      });

      if (res.blockedByGovernance) {
        setAiGovernanceResult({
          blockedByGovernance: true,
          messageAr: `${res.gateDecision?.reasonAr ?? ''} (${res.model?.name ?? ''} — ${res.model?.validationStatus ?? 'UNVALIDATED_BLOCKED'}). ${res.model?.knownLimitationsAr ?? ''}`,
        });
        onNotify(
          isAr
            ? 'بوابة الحوكمة: تم منع التشخيص التلقائي للنموذج غير المتحقق منه سريرياً وتوثيقه في سجل التدقيق.'
            : 'Governance Gate: Blocked unvalidated autonomous pathology diagnosis and logged in AI Audit Trail.',
        );
      } else {
        setAiGovernanceResult({
          blockedByGovernance: false,
          messageAr:
            res.checklist?.technicalQualityNote ??
            'قائمة مراجعة أولية غير تشخيصية خاضعة لمراجعة الطبيب المعالج.',
          checklistItems: res.checklist?.systematicChecklist ?? [],
          draftStructure: res.checklist?.draftReportStructure,
          disclaimer: res.checklist?.uncertaintyDisclaimer,
        });
        onNotify(
          isAr
            ? 'تم توليد قائمة المراجعة المنهجية الأولية بنجاح لمراجعة الطبيب.'
            : 'Generated preliminary physician reporting checklist.',
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تشغيل فحص التصوير.', 'error');
    } finally {
      setRunningAiCheck(false);
    }
  };

  const handleSelectUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onNotify(
        isAr
          ? 'صيغة الملف غير مدعومة أمنياً. يُسمح بصور JPEG وPNG وWEBP فقط.'
          : 'Only JPEG, PNG, and WEBP clinical images are allowed.',
        'error',
      );
      return;
    }

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الملف.'));
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => reject(new Error('ملف الصورة تالف.'));
        img.src = dataUrl;
      });

      setUpFileData({
        fileName: file.name,
        mimeType: file.type,
        dataUrl,
        widthPx: dims.w,
        heightPx: dims.h,
      });
      if (!upTitle.trim()) {
        setUpTitle(`دراسة ${upModality} — ${file.name}`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تجهيز ملف الصورة.', 'error');
    }
  };

  const handleSubmitNewStudy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upPatientId || !upFileData || !upTitle.trim()) return;
    setSubmittingUpload(true);
    try {
      const res = await apiFetch<{ study: { id: number } }>('/api/imaging/studies', {
        method: 'POST',
        body: JSON.stringify({
          patientId: upPatientId,
          specialtyCode: upSpecialtyCode || null,
          modality: upModality,
          bodyRegion: upBodyRegion.trim() || 'منطقة فحص سريري',
          studyTitle: upTitle.trim(),
          clinicalIndication: upIndication.trim() || null,
          imageCategory:
            upModality === 'DENTAL_PHOTO'
              ? 'SMILE_PHOTO'
              : upModality === 'DICOM'
              ? 'DICOM_FRAME'
              : 'RADIOGRAPH',
          fileName: upFileData.fileName,
          mimeType: upFileData.mimeType,
          contentDataUrl: upFileData.dataUrl,
          widthPx: upFileData.widthPx,
          heightPx: upFileData.heightPx,
        }),
      });

      setUploadModalOpen(false);
      setUpFileData(null);
      setUpTitle('');
      setUpIndication('');
      onNotify(
        isAr
          ? 'تم حفظ دراسة التصوير الطبي الأصلية والتحقق من الجودة والبصمة الرقمية.'
          : 'Uploaded original medical imaging study with SHA-256 checksum.',
      );
      await loadStudiesAndPatients(res.study.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر رفع دراسة التصوير.', 'error');
    } finally {
      setSubmittingUpload(false);
    }
  };

  const handlePrintImagingStudy = () => {
    if (!studyDetail || !primaryImage?.contentDataUrl) return;
    const st = studyDetail.study;
    const annLines =
      studyDetail.annotations.length > 0
        ? studyDetail.annotations.map(
            (a, idx) =>
              `علامة #${idx + 1} [${a.annotationType}]: ${a.label}${
                a.measurementValue ? ` (${a.measurementValue} ${a.measurementUnit ?? ''})` : ''
              }${a.notes ? ` — ${a.notes}` : ''}`,
          )
        : ['لا توجد علامات تشريحية مسجلة على الدراسة.'];

    onRequestPrint(
      isAr ? `تقرير دراسة تصوير طبي — ${st.studyTitle}` : `Medical Imaging Study Report — ${st.studyTitle}`,
      [
        `المريض: ${st.patientName} · رقم الملف: ${st.patientMrn}`,
        `معرف الدراسة: ${st.studyUid} · النوع: ${st.modality} · المنطقة: ${st.bodyRegion}`,
        `الداعي السريري: ${st.clinicalIndication || '—'}`,
        `حالة المراجعة: ${st.status} · فحص الجودة التقنية: ${st.qualityStatus}`,
        ...annLines,
      ],
      [
        {
          caption: `${st.studyTitle} (${st.modality})`,
          url: primaryImage.contentDataUrl,
        },
      ],
    );
  };

  if (loading) {
    return (
      <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
        {isAr ? 'جاري تحميل مركز الصور والأشعة الطبية...' : 'Loading Medical Imaging Center...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {dentalXrayOnly && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-3xl">
            <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? 'B. تحليل ومراجعة أشعة الأسنان — Dental X-Ray AI (الأصل المحمي بجانب طبقة العلامات والقياسات)'
                : 'B. Dental X-Ray AI — Protected Original Side-by-Side with Annotated ROI Review'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isAr
                ? 'يدعم Panoramic X-Ray · Periapical X-Ray · Bitewing X-Ray · CBCT · DICOM لتحديد المناطق التي تحتاج لمراجعة سريرية (اشتباه تسوس، فقدان عظم سنخي، آفات ذروة الجذر) وعرض القياسات المساعدة بالمليمتر مع ربط النتائج بالصورة الأصلية تحت حوكمة النماذج المعتمدة.'
                : 'Supports Panoramic, Periapical, Bitewing, CBCT, and DICOM dental radiographs with side-by-side Original vs Annotated ROI comparison.'}
            </p>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Panoramic · Periapical · Bitewing · CBCT · DICOM
          </div>
        </div>
      )}

      {/* Toolbar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="imaging-modality-filter" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            {isAr ? 'تصفية حسب نوع التصوير:' : 'Filter by Modality:'}
          </label>
          <select
            id="imaging-modality-filter"
            value={modalityFilter}
            onChange={(e) => setModalityFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="ALL">
              {dentalXrayOnly
                ? isAr
                  ? 'جميع أشعة الأسنان (Panoramic / Periapical / Bitewing / CBCT)'
                  : 'All Dental Radiographs'
                : isAr
                ? 'جميع الدراسات والصور الطبية'
                : 'All Modalities'}
            </option>
            {visibleModalityOptions.map((m) => (
              <option key={m.code} value={m.code}>
                {isAr ? m.labelAr : m.labelEn}
              </option>
            ))}
          </select>

          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {filteredStudies.length} {isAr ? 'دراسة' : 'studies'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStudiesAndPatients(selectedStudyId)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isAr ? 'تحديث' : 'Refresh'}</span>
          </button>

          {canWriteEmr && (
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="h-9 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#4DB7BD]" />
              <span>{isAr ? 'رفع دراسة تصوير / أشعة جديدة' : 'Upload Imaging Study'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 12-Col Imaging Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Directory (4 cols) */}
        <section className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
            {isAr ? 'قائمة دراسات التصوير الطبي بالعيادة' : 'Clinic Imaging Studies'}
          </h3>

          {filteredStudies.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              {isAr ? 'لا توجد دراسات مطابقة للتصفية الحالية.' : 'No imaging studies match the filter.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
              {filteredStudies.map((st) => {
                const active = st.id === selectedStudyId;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStudyId(st.id)}
                    className={`w-full text-start py-3 px-2.5 first:pt-2 rounded-lg transition-colors space-y-1 ${
                      active
                        ? 'bg-slate-100 dark:bg-slate-800/80'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#173D5A] dark:text-white line-clamp-1">
                      {st.studyTitle}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {st.patientName} · <span className="font-mono">{st.patientMrn}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>{st.modality}</span>
                      <span className="mx-1.5">·</span>
                      <span>{st.status}</span>
                      <span className="mx-1.5">·</span>
                      <span>ROI: {st.annotationsCount}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Interactive Viewer & ROI Annotations (8 cols) */}
        <section className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          {loadingDetail ? (
            <div className="py-16 text-center text-xs text-slate-500">
              {isAr ? 'جاري فتح عارض الأشعة...' : 'Opening clinical viewer...'}
            </div>
          ) : !studyDetail || !primaryImage ? (
            <div className="py-16 text-center text-xs text-slate-500">
              {isAr ? 'اختر دراسة تصوير من القائمة لمعاينتها.' : 'Select an imaging study to inspect.'}
            </div>
          ) : (
            <>
              {/* Study Metadata & Primary Actions */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {studyDetail.study.studyUid} · {studyDetail.study.modality} · Quality:{' '}
                    {studyDetail.study.qualityStatus}
                  </div>
                  <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                    {studyDetail.study.studyTitle}
                  </h3>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    {studyDetail.study.patientName} ({studyDetail.study.patientMrn}) ·{' '}
                    {studyDetail.study.clinicalIndication || (isAr ? 'تقييم سريري' : 'Clinical review')}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={issuingSignedUrl}
                    onClick={() => void handleIssueSignedImageLink()}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {issuingSignedUrl
                        ? isAr
                          ? 'جاري التوقيع...'
                          : 'Signing...'
                        : isAr
                        ? 'إصدار رابط معاينة مؤقت ومحمي (5 دقائق)'
                        : 'Issue 5-Min Protected Signed Link'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintImagingStudy}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isAr ? 'طباعة التقرير' : 'Print'}</span>
                  </button>

                  {canWriteEmr && studyDetail.study.status !== 'REVIEWED' && (
                    <button
                      type="button"
                      onClick={() => void handleMarkStudyReviewed()}
                      className="h-9 px-3 rounded-lg bg-[#22A06B] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'اعتماد كمُراجع سريرياً' : 'Mark Reviewed'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Protected Signed Stream Verification Banner */}
              {signedLinkState && signedLinkState.imageId === primaryImage.id && (
                <div className="p-3 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Lock className="w-3.5 h-3.5 text-[#22A06B] shrink-0" />
                    <strong className="font-semibold">
                      {isAr
                        ? 'بث محمي بتوقيع HMAC-SHA256 نشط:'
                        : 'Active HMAC-SHA256 Protected Stream:'}
                    </strong>
                    <span className="font-mono text-[11px]">
                      {signedLinkState.signedStreamUrl.slice(0, 42)}...
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-[11px]">
                    TTL: {signedLinkState.ttlSeconds}s · Expires:{' '}
                    {new Date(signedLinkState.expiresAtIso).toLocaleTimeString(
                      isAr ? 'ar-EG' : 'en-US',
                    )}
                    {signedLinkState.sha256Checksum
                      ? ` · SHA256: ${signedLinkState.sha256Checksum.slice(0, 12)}`
                      : ''}
                  </div>
                </div>
              )}

              {/* Dark-Room Windowing Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-label={isAr ? 'تصغير الصورة' : 'Zoom out'}
                    onClick={() => setZoomPercent((z) => Math.max(50, z - 20))}
                    className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono tabular-nums font-semibold w-12 text-center">
                    {zoomPercent}%
                  </span>
                  <button
                    type="button"
                    aria-label={isAr ? 'تكبير الصورة' : 'Zoom in'}
                    onClick={() => setZoomPercent((z) => Math.min(240, z + 20))}
                    className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>

                  <label className="inline-flex items-center gap-1.5 ms-2">
                    <span>{isAr ? 'السطوع' : 'Bright'}</span>
                    <input
                      type="range"
                      aria-label={isAr ? 'سطوع الأشعة' : 'Image brightness'}
                      min={60}
                      max={160}
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-20 accent-[#173D5A]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 ms-2">
                    <span>{isAr ? 'التباين' : 'Contrast'}</span>
                    <input
                      type="range"
                      aria-label={isAr ? 'تباين الأشعة' : 'Image contrast'}
                      min={60}
                      max={190}
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-20 accent-[#173D5A]"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setInvertRadiograph((inv) => !inv)}
                    className={`px-2.5 py-1 rounded border font-medium ${
                      invertRadiograph
                        ? 'bg-[#173D5A] text-white border-[#173D5A]'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {isAr ? 'عكس سلبي X-Ray' : 'Invert'}
                  </button>

                  <button
                    type="button"
                    onClick={resetViewerTransform}
                    className="p-1.5 rounded border border-slate-200 dark:border-slate-700"
                    title={isAr ? 'إعادة ضبط العرض' : 'Reset'}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Original-vs-Annotated Split + Longitudinal Same-Patient Comparison + Add ROI Toggle */}
                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setCompareStudyId(0);
                      setSplitOriginalAnnotated((prev) => !prev);
                    }}
                    aria-pressed={splitOriginalAnnotated && !comparisonStudy}
                    className={`h-8 px-2.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      splitOriginalAnnotated && !comparisonStudy
                        ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Columns2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isAr
                        ? 'الأصل بجانب طبقة التحليل'
                        : 'Original vs Annotated'}
                    </span>
                  </button>

                  <div className="inline-flex items-center gap-1.5 min-w-0">
                    <select
                      aria-label={isAr ? 'مقارنة زمنية لنفس المريض' : 'Same-patient longitudinal comparison'}
                      value={compareStudyId}
                      onChange={(e) => setCompareStudyId(Number(e.target.value))}
                      className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs max-w-[175px] sm:max-w-[200px]"
                    >
                      <option value={0}>
                        {samePatientComparableStudies.length > 0
                          ? isAr
                            ? 'مقارنة بدراسة أخرى لنفس المريض'
                            : 'Compare Prior Study'
                          : isAr
                          ? 'لا توجد دراسة أخرى لنفس المريض'
                          : 'No other study for patient'}
                      </option>
                      {samePatientComparableStudies.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.studyTitle} ({s.modality})
                        </option>
                      ))}
                    </select>
                  </div>

                  {canWriteEmr && (
                    <button
                      type="button"
                      onClick={() => setPlacingAnnotation((p) => !p)}
                      className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                        placingAnnotation
                          ? 'bg-[#4DB7BD] text-slate-950'
                          : 'bg-[#173D5A] text-white'
                      }`}
                    >
                      <Crosshair className="w-3.5 h-3.5 shrink-0" />
                      <span>{isAr ? 'إضافة علامة / قياس ROI' : 'Add ROI / Measure'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Governed Same-Patient Longitudinal Comparison Metrics Bar */}
              {comparisonStudy && comparisonPayload && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-[#4DB7BD]/60 text-xs text-slate-700 dark:text-slate-200 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <strong className="text-[#173D5A] dark:text-[#4DB7BD]">
                    {isAr
                      ? 'مقارنة زمنية محكومة (نفس المريض — منع خلط المرضى محقق):'
                      : 'Governed Same-Patient Longitudinal Comparison:'}
                  </strong>
                  <span>
                    {isAr ? 'الفاصل الزمني:' : 'Elapsed:'}{' '}
                    <strong className="font-mono tabular-nums">
                      {comparisonPayload.daysBetween ?? 0} {isAr ? 'يوم' : 'days'}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {comparisonPayload.sameModality
                      ? isAr
                        ? 'تطابق نوع التصوير'
                        : 'Same Modality'
                      : isAr
                      ? 'مقارنة متعددة الوسائط (Cross-Modality)'
                      : 'Cross-Modality'}
                  </span>
                  {comparisonPayload.measurementDeltaMm !== null &&
                    comparisonPayload.measurementDeltaMm !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {isAr ? 'فرق القياس المسجل (Δ ROI):' : 'Measurement Delta:'}{' '}
                          <strong className="font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD]">
                            {comparisonPayload.measurementDeltaMm > 0 ? '+' : ''}
                            {comparisonPayload.measurementDeltaMm} mm
                          </strong>
                        </span>
                      </>
                    )}
                </div>
              )}

              {/* Interactive Dark-Room Canvas Viewport (Original vs Annotated Side-by-Side, Prior Study Compare, or Single View) */}
              <div
                className={`grid gap-3 ${
                  comparisonStudy?.primaryImage?.contentDataUrl || splitOriginalAnnotated
                    ? 'grid-cols-1 md:grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                {/* Pane 1 (When splitOriginalAnnotated is active without prior-study comparison): Clean Protected Original Image */}
                {splitOriginalAnnotated && !comparisonStudy && (
                  <div
                    data-testid="xray-original-pane"
                    className="rounded-xl bg-slate-950 border border-slate-800 overflow-auto max-h-[450px] p-2 flex flex-col items-center justify-center"
                  >
                    <div className="w-full flex items-center justify-between px-2 pb-1.5 text-[11px] font-medium text-slate-300">
                      <span>
                        {isAr
                          ? '01. الصورة الأصلية المحمية (بدون علامات تحليل)'
                          : '01. Protected Original Radiograph (Unmodified)'}
                      </span>
                      <span className="font-mono text-[10px] text-emerald-400">is_original=true</span>
                    </div>
                    <div
                      className="relative inline-block"
                      style={{
                        width: `${zoomPercent}%`,
                        filter: `brightness(${brightness}%) contrast(${contrast}%) ${
                          invertRadiograph ? 'invert(1)' : ''
                        }`,
                      }}
                    >
                      {(signedLinkState?.imageId === primaryImage.id
                        ? signedLinkState.signedStreamUrl
                        : primaryImage.contentDataUrl) && (
                        <img
                          src={
                            (signedLinkState?.imageId === primaryImage.id
                              ? signedLinkState.signedStreamUrl
                              : primaryImage.contentDataUrl) ?? ''
                          }
                          alt={`${studyDetail.study.studyTitle} (Original)`}
                          referrerPolicy="no-referrer"
                          className="w-full h-auto rounded block select-none"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* Pane 2 (or Single Main Pane): Annotated ROI & Measurements Layer */}
                <div
                  data-testid="xray-annotated-pane"
                  className="rounded-xl bg-slate-950 border border-slate-800 overflow-auto max-h-[450px] p-2 flex flex-col items-center justify-center"
                >
                  {splitOriginalAnnotated && !comparisonStudy && (
                    <div className="w-full flex items-center justify-between px-2 pb-1.5 text-[11px] font-medium text-[#4DB7BD]">
                      <span>
                        {isAr
                          ? '02. طبقة التحليل ومناطق المراجعة والقياسات (Annotated ROI)'
                          : '02. Annotated Analysis & Measurements Layer'}
                      </span>
                      <span className="font-mono tabular-nums text-[10px] text-slate-300">
                        ROI: {studyDetail.annotations.length}
                      </span>
                    </div>
                  )}
                  <div
                    onClick={handleImageCanvasClick}
                    className={`relative inline-block transition-transform ${
                      placingAnnotation ? 'cursor-crosshair' : 'cursor-default'
                    }`}
                    style={{
                      width: `${zoomPercent}%`,
                      filter: `brightness(${brightness}%) contrast(${contrast}%) ${
                        invertRadiograph ? 'invert(1)' : ''
                      }`,
                    }}
                  >
                    {(signedLinkState?.imageId === primaryImage.id
                      ? signedLinkState.signedStreamUrl
                      : primaryImage.contentDataUrl) && (
                      <img
                        src={
                          (signedLinkState?.imageId === primaryImage.id
                            ? signedLinkState.signedStreamUrl
                            : comparisonPayload?.signedStreamUrlA || primaryImage.contentDataUrl) ??
                          ''
                        }
                        alt={studyDetail.study.studyTitle}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto rounded block select-none"
                      />
                    )}

                    {/* Render Persisted ROI Boxes & Tooth Markers */}
                    {studyDetail.annotations.map((ann, idx) => {
                      const x = Number(ann.coordinatesJson?.xPercent ?? 50);
                      const y = Number(ann.coordinatesJson?.yPercent ?? 50);
                      const w = Number(ann.coordinatesJson?.widthPercent ?? 16);
                      const h = Number(ann.coordinatesJson?.heightPercent ?? 16);
                      const isBox = ann.annotationType === 'ROI_BOX';
                      return (
                        <div
                          key={ann.id}
                          style={{
                            left: isBox ? `${Math.max(2, x - w / 2)}%` : `${x}%`,
                            top: isBox ? `${Math.max(6, y - h / 2)}%` : `${y}%`,
                            width: isBox ? `${w}%` : 'auto',
                            height: isBox ? `${h}%` : 'auto',
                          }}
                          className={`absolute pointer-events-none ${
                            isBox
                              ? 'border-2 border-[#4DB7BD] bg-[#4DB7BD]/10 rounded'
                              : '-translate-y-1/2 flex items-center gap-1.5'
                          }`}
                        >
                          {!isBox && (
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-950 shrink-0" />
                          )}
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded bg-slate-950/90 border text-[10px] font-mono whitespace-nowrap ${
                              isBox
                                ? 'absolute -top-6 left-0 text-[#4DB7BD] border-[#4DB7BD]/60'
                                : 'text-amber-300 border-amber-400/60'
                            }`}
                          >
                            #{idx + 1} {ann.label}
                            {ann.measurementValue ? ` (${ann.measurementValue}${ann.measurementUnit ?? ''})` : ''}
                          </span>
                        </div>
                      );
                    })}

                    {/* Preview Crosshair When Placing a New Annotation */}
                    {placingAnnotation && (
                      <div
                        style={{
                          left: `${clickedCoords.xPercent}%`,
                          top: `${clickedCoords.yPercent}%`,
                        }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 border-amber-400 bg-amber-400/20 pointer-events-none"
                      />
                    )}
                  </div>
                </div>

                {comparisonStudy?.primaryImage?.contentDataUrl && (
                  <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-auto max-h-[450px] p-2 flex flex-col items-center justify-center">
                    <div className="text-[11px] text-slate-300 mb-1.5 font-medium">
                      {isAr ? 'دراسة المقارنة (نفس المريض):' : 'Same-Patient Comparison:'}{' '}
                      {comparisonStudy.studyTitle}
                    </div>
                    <img
                      src={
                        comparisonPayload?.signedStreamUrlB ||
                        comparisonStudy.primaryImage.contentDataUrl
                      }
                      alt={comparisonStudy.studyTitle}
                      referrerPolicy="no-referrer"
                      className="w-full h-auto rounded object-contain"
                    />
                  </div>
                )}
              </div>

              {/* New ROI / Tooth Marker / Measurement Form */}
              {placingAnnotation && canWriteEmr && (
                <form
                  onSubmit={handleSaveAnnotation}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                      {isAr
                        ? `توثيق علامة جديدة على الصورة (الموقع المحدد: X=${clickedCoords.xPercent}%, Y=${clickedCoords.yPercent}%) — انقر على الصورة لتغيير الموضع`
                        : `New Image Annotation (Position X=${clickedCoords.xPercent}%, Y=${clickedCoords.yPercent}%)`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPlacingAnnotation(false)}
                      className="text-slate-500 hover:text-slate-800"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Quick Dental Radiographic Review ROI Templates */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">
                      {isAr ? 'قوالب مراجعة سريعة:' : 'Quick Dental Review:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAnnType('ROI_BOX');
                        setAnnLabel(isAr ? 'منطقة مراجعة اشتباه تسوس سني' : 'Suspected Caries Review ROI');
                        setAnnNotes(isAr ? 'منطقة تتطلب فحصاً سريرياً مباشراً بالمسبار' : 'Requires direct clinical examination');
                      }}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                    >
                      {isAr ? 'مراجعة اشتباه تسوس' : 'Suspected Caries ROI'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAnnType('MEASUREMENT');
                        setAnnLabel(isAr ? 'قياس مستوى العظم السنخي' : 'Alveolar Bone Level');
                        setAnnMeasurement('3.2');
                        setAnnNotes(isAr ? 'قياس مساعد بالمليمتر لمراجعة الطبيب' : 'Assistive mm measurement for dentist review');
                      }}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                    >
                      {isAr ? 'قياس فقدان العظم (mm)' : 'Bone Loss Measure (mm)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAnnType('TOOTH_MARKER');
                        setAnnLabel(isAr ? 'مراجعة ذروة الجذر Periapical' : 'Root Apex Review Marker');
                        setAnnNotes(isAr ? 'فحص شفافية حول ذروية محتملة' : 'Inspect periapical radiolucency');
                      }}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                    >
                      {isAr ? 'مراجعة ذروة الجذر' : 'Root Apex Marker'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="ann-type-select" className="block font-semibold mb-1">
                        {isAr ? 'نوع التحديد' : 'Type'}
                      </label>
                      <select
                        id="ann-type-select"
                        value={annType}
                        onChange={(e) => setAnnType(e.target.value as any)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="ROI_BOX">{isAr ? 'منطقة اهتمام (ROI Box)' : 'ROI Box'}</option>
                        <option value="TOOTH_MARKER">{isAr ? 'مؤشر سن / بنية تشريحية' : 'Tooth / Structure Marker'}</option>
                        <option value="MEASUREMENT">{isAr ? 'قياس مسافة (mm)' : 'Linear Measurement (mm)'}</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="ann-label-input" className="block font-semibold mb-1">
                        {isAr ? 'الوصف التشريحي / السن *' : 'Label *'}
                      </label>
                      <input
                        id="ann-label-input"
                        type="text"
                        required
                        value={annLabel}
                        onChange={(e) => setAnnLabel(e.target.value)}
                        placeholder={isAr ? 'مثال: ذروة جذر السن 21 أو عرض العظم' : 'e.g. Tooth 21 Apex'}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>

                    <div>
                      <label htmlFor="ann-measure-input" className="block font-semibold mb-1">
                        {isAr ? 'القياس بالمليمتر (اختياري)' : 'Measurement (mm)'}
                      </label>
                      <input
                        id="ann-measure-input"
                        type="number"
                        step="0.1"
                        min="0"
                        value={annMeasurement}
                        onChange={(e) => setAnnMeasurement(e.target.value)}
                        placeholder="2.5"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <input
                      type="text"
                      value={annNotes}
                      onChange={(e) => setAnnNotes(e.target.value)}
                      placeholder={isAr ? 'ملاحظة سريرية إضافية للطبيب...' : 'Optional clinical note...'}
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="submit"
                      disabled={savingAnnotation || !annLabel.trim()}
                      className="h-9 px-4 rounded-lg bg-[#173D5A] text-white font-semibold disabled:opacity-50 whitespace-nowrap"
                    >
                      {savingAnnotation ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ العلامة' : 'Save ROI'}
                    </button>
                  </div>
                </form>
              )}

              {/* Annotations List & Governed Imaging AI Actions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                {/* Saved ROI Annotations */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isAr
                      ? `العلامات والقياسات الموثقة (${studyDetail.annotations.length})`
                      : `Recorded Annotations (${studyDetail.annotations.length})`}
                  </div>
                  {studyDetail.annotations.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {isAr
                        ? 'لا توجد علامات محددة بعد. اضغط "إضافة علامة / قياس ROI" لتحديد منطقة اهتمام.'
                        : 'No ROI annotations yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {studyDetail.annotations.map((ann, i) => (
                        <div key={ann.id} className="py-2 flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              #{i + 1} · {ann.label}{' '}
                              {ann.measurementValue && (
                                <span className="font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD]">
                                  ({ann.measurementValue} {ann.measurementUnit})
                                </span>
                              )}
                            </div>
                            {ann.notes && (
                              <div className="text-slate-500 dark:text-slate-400">{ann.notes}</div>
                            )}
                          </div>
                          {canWriteEmr && (
                            <button
                              type="button"
                              aria-label={isAr ? `حذف العلامة ${ann.label}` : `Delete ${ann.label}`}
                              onClick={() => void handleDeleteAnnotation(ann.id)}
                              className="p-1 text-slate-400 hover:text-[#DC5252]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Governed AI Imaging Integration Panel */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isAr
                      ? 'مساعد مراجعة التصوير وحوكمة النماذج التخصصية'
                      : 'Governed Imaging AI Review'}
                  </div>

                  {canUseAi && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={runningAiCheck}
                        onClick={() => void handleRunGovernedImagingAi('ASSISTIVE_CHECKLIST')}
                        className="px-3 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#4DB7BD]" />
                        <span>
                          {isAr
                            ? 'توليد قائمة مراجعة منهجية للطبيب'
                            : 'Generate Preliminary Checklist'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={runningAiCheck}
                        onClick={() => void handleRunGovernedImagingAi('SPECIALIST_DIAGNOSTIC')}
                        className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>
                          {isAr
                            ? 'اختبار بوابة التشخيص التخصصي'
                            : 'Check Specialist Diagnostic Gate'}
                        </span>
                      </button>
                    </div>
                  )}

                  {aiGovernanceResult && (
                    <div
                      className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                        aiGovernanceResult.blockedByGovernance
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="font-semibold">{aiGovernanceResult.messageAr}</div>
                      {aiGovernanceResult.checklistItems &&
                        aiGovernanceResult.checklistItems.length > 0 && (
                          <ul className="list-disc ps-4 space-y-0.5">
                            {aiGovernanceResult.checklistItems.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        )}
                      {aiGovernanceResult.draftStructure && (
                        <div className="pt-1 whitespace-pre-line text-slate-600 dark:text-slate-300">
                          {aiGovernanceResult.draftStructure}
                        </div>
                      )}
                      {aiGovernanceResult.disclaimer && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 pt-1">
                          {aiGovernanceResult.disclaimer}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Upload New Medical Imaging Study Modal */}
      {uploadModalOpen && canWriteEmr && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isAr ? 'رفع دراسة تصوير طبي جديدة' : 'Upload Medical Imaging Study'}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr ? 'رفع وحفظ دراسة تصوير / أشعة طبية أصلية' : 'Upload Original Medical Imaging Study'}
              </h3>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => setUploadModalOpen(false)}
                className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitNewStudy} className="space-y-3 text-xs">
              <div>
                <label htmlFor="up-img-patient" className="block font-semibold mb-1">
                  {isAr ? 'المريض *' : 'Patient *'}
                </label>
                <select
                  id="up-img-patient"
                  required
                  value={upPatientId}
                  onChange={(e) => setUpPatientId(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} · {p.mrn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="up-img-modality" className="block font-semibold mb-1">
                    {isAr ? 'نوع الأشعة / الصورة *' : 'Modality *'}
                  </label>
                  <select
                    id="up-img-modality"
                    value={upModality}
                    onChange={(e) => setUpModality(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {visibleModalityOptions.map((m) => (
                      <option key={m.code} value={m.code}>
                        {isAr ? m.labelAr : m.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="up-img-region" className="block font-semibold mb-1">
                    {isAr ? 'المنطقة التشريحية *' : 'Anatomical Region *'}
                  </label>
                  <input
                    id="up-img-region"
                    type="text"
                    required
                    value={upBodyRegion}
                    onChange={(e) => setUpBodyRegion(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="up-img-title" className="block font-semibold mb-1">
                  {isAr ? 'عنوان الدراسة *' : 'Study Title *'}
                </label>
                <input
                  id="up-img-title"
                  type="text"
                  required
                  value={upTitle}
                  onChange={(e) => setUpTitle(e.target.value)}
                  placeholder={isAr ? 'مثال: أشعة بانوراما قبل زرع الأسنان' : 'e.g. Pre-implant Panoramic OPG'}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="up-img-indication" className="block font-semibold mb-1">
                  {isAr ? 'الداعي السريري للفحص' : 'Clinical Indication'}
                </label>
                <input
                  id="up-img-indication"
                  type="text"
                  value={upIndication}
                  onChange={(e) => setUpIndication(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {isAr ? 'ملف الصورة الطبية (JPEG / PNG / WEBP) *' : 'Image File (JPEG / PNG / WEBP) *'}
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleSelectUploadFile}
                  className="w-full text-xs file:me-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-[#173D5A] file:text-white file:font-semibold"
                />
                {upFileData && (
                  <div className="mt-1.5 text-[11px] font-mono tabular-nums text-[#22A06B]">
                    {upFileData.fileName} · {upFileData.widthPx}×{upFileData.heightPx}px
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setUploadModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submittingUpload || !upFileData || !upTitle.trim()}
                  className="px-4 py-2 rounded-lg bg-[#173D5A] text-white font-semibold disabled:opacity-50"
                >
                  {submittingUpload ? (isAr ? 'جاري الحفظ...' : 'Uploading...') : isAr ? 'حفظ الدراسة الأصلية' : 'Save Study'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
