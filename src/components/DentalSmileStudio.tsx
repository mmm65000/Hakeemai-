import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Columns2,
  FileCheck2,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage } from '../types/hakeem';
import { DentalChartAndPlanner } from './DentalChartAndPlanner';
import { MedicalImagingCenterView } from './MedicalImagingCenterView';
import { OrthodonticSimulationStudio } from './OrthodonticSimulationStudio';

export type DentalSubMode =
  | 'SMILE_STUDIO'
  | 'DENTAL_XRAY_AI'
  | 'FDI_CHART_PLANNER'
  | 'ORTHO_SIMULATION';

export const MANDATORY_WATERMARK_TEXT =
  'AI GENERATED SIMULATION — NOT A CLINICAL RESULT';

export type SmileProcedureCode =
  | 'TEETH_WHITENING'
  | 'VENEERS'
  | 'SMILE_MAKEOVER'
  | 'TOOTH_SHAPE'
  | 'GUM_AESTHETIC'
  | 'ORTHODONTIC_SIMULATION';

interface SmileVariationSpec {
  variationKey: 'NATURAL_CONSERVATIVE' | 'BALANCED_VENEER' | 'BRIGHT_HOLLYWOOD';
  labelAr: string;
  labelEn: string;
  targetShade: string;
  whiteningIntensity: number;
  warmthReduction: number;
  diastemaClosureStrength: number;
  incisalContourRefinement: number;
  gumSymmetryLift: number;
  clinicalNoteAr: string;
}

interface GeneratedVariationPreview extends SmileVariationSpec {
  dataUrl: string;
}

interface DentalPhotoStudyOption {
  studyId: number;
  studyTitle: string;
  patientId: number;
  patientName: string;
  patientMrn: string;
  qualityStatus: string;
  imageId: number;
  imageCategory: string;
  fileName: string;
  imageUrl: string;
  widthPx: number | null;
  heightPx: number | null;
  sha256Checksum: string | null;
}

interface SavedSmileSimulationRow {
  id: number;
  patientId: number;
  patientName: string;
  patientMrn: string;
  sourceImageId: number;
  sourceImageUrl: string | null;
  sourceFileName: string;
  simulationType: SmileProcedureCode;
  targetTeethJson: string[];
  parametersJson: Record<string, unknown>;
  modelUsed: string;
  modelVersion: string;
  watermarkText: string;
  generatedDataUrl: string | null;
  doctorNotes: string | null;
  approvalStatus: string;
  approvedDoctorName: string | null;
  createdAt: string;
}

interface PatientBasicOption {
  id: number;
  fullName: string;
  mrn: string;
}

export interface PrintableImageBlock {
  caption: string;
  url: string;
}

interface DentalSmileStudioProps {
  language: AppLanguage;
  canWriteEmr: boolean;
  canUseAi?: boolean;
  initialPatientId?: number;
  initialSubMode?: DentalSubMode;
  onOpenDentalCopilot?: (patientId?: number) => void;
  onRequestPrint: (
    title: string,
    lines: string[],
    images?: PrintableImageBlock[],
  ) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onDataChanged?: () => void;
}

const SMILE_PROCEDURES: Array<{
  code: SmileProcedureCode;
  labelAr: string;
  labelEn: string;
}> = [
  { code: 'SMILE_MAKEOVER', labelAr: 'تجميل الابتسامة الشامل (Smile Makeover)', labelEn: 'Full Smile Makeover' },
  { code: 'VENEERS', labelAr: 'القشور الخزفية التجميلية (Veneers)', labelEn: 'Porcelain Veneers' },
  { code: 'TEETH_WHITENING', labelAr: 'تبييض الأسنان الاحترافي', labelEn: 'Teeth Whitening' },
  { code: 'TOOTH_SHAPE', labelAr: 'تعديل شكل وحواف الأسنان وإغلاق الفراغات', labelEn: 'Tooth Shape & Diastema Modification' },
  { code: 'GUM_AESTHETIC', labelAr: 'تجميل وتناسق خط اللثة', labelEn: 'Gum Aesthetic Simulation' },
  { code: 'ORTHODONTIC_SIMULATION', labelAr: 'محاكاة مظهر الاصطفاف التقويمي', labelEn: 'Orthodontic Appearance Simulation' },
];

const SMILE_ARCH_UPPER = ['15', '14', '13', '12', '11', '21', '22', '23', '24', '25'];
const SMILE_ARCH_LOWER = ['45', '44', '43', '42', '41', '31', '32', '33', '34', '35'];
const SHADE_OPTIONS = ['BL1', 'BL2', 'B1', 'A1', 'A2'];

/**
 * Preserves patient facial identity, lip contour, and oral anatomy while applying
 * targeted dental enamel shade brightening, chroma neutralization, subtle midline
 * gap/incisal harmonization inside the oral smile zone, and a permanent clinical
 * disclaimer watermark banner.
 */
async function renderWatermarkedSmileVariation(
  sourceUrl: string,
  spec: SmileVariationSpec,
  procedureLabel: string,
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('تعذر تحميل الصورة الأصلية للمعالجة البصرية.'));
    el.src = sourceUrl;
  });

  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 800, img.naturalHeight || 600));
  const width = Math.max(320, Math.round((img.naturalWidth || 800) * scale));
  const height = Math.max(240, Math.round((img.naturalHeight || 600) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة محرك معالجة الصور (Canvas 2D).');
  }

  ctx.drawImage(img, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const originalCopy = new Uint8ClampedArray(data);

  // Smile oral zone spatial envelope (preserves outer skin, cheeks, and chin untouched)
  const cx = width * 0.5;
  const cy = height * 0.5;
  const rx = width * 0.37;
  const ry = height * 0.27;

  for (let y = Math.floor(height * 0.2); y < Math.floor(height * 0.8); y++) {
    for (let x = Math.floor(width * 0.12); x < Math.floor(width * 0.88); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const radialDistSq = dx * dx + dy * dy;
      if (radialDistSq > 1.0) continue;

      const spatialWeight = Math.max(0, 1 - radialDistSq * 0.82);
      const idx = (y * width + x) * 4;
      const r = originalCopy[idx];
      const g = originalCopy[idx + 1];
      const b = originalCopy[idx + 2];

      // Detect enamel pixels vs red/pink lip & gingival tissue:
      // Enamel has relatively balanced R/G/B with moderate-to-high brightness, whereas lips/gums have strong R - G dominance.
      const redOverGreen = r - g;
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const isLipOrGum = redOverGreen > 34 && r > b + 36;

      if (!isLipOrGum && luminance > 92) {
        const enamelConfidence = Math.min(
          1,
          Math.max(0, ((luminance - 92) / 95) * (1 - Math.max(0, redOverGreen - 10) / 30)),
        );
        const effect = enamelConfidence * spatialWeight;

        if (effect > 0.04) {
          // Neutralize yellowish dental shade (boost blue & green towards neutral ivory/bleach shade)
          const avg = (r + g + b) / 3;
          const lift = 46 * spec.whiteningIntensity * effect;
          const coolShift = 22 * spec.warmthReduction * effect;

          const targetR = r * (1 - 0.35 * spec.warmthReduction * effect) + avg * (0.35 * spec.warmthReduction * effect) + lift * 0.82;
          const targetG = g + lift * 0.96 + coolShift * 0.28;
          const targetB = b + lift * 1.05 + coolShift * 0.92;

          data[idx] = Math.min(250, Math.round(targetR));
          data[idx + 1] = Math.min(250, Math.round(targetG));
          data[idx + 2] = Math.min(252, Math.round(targetB));
        }
      } else if (isLipOrGum && spec.gumSymmetryLift > 0.5 && y < cy - height * 0.04) {
        // Gentle gingival harmony brightening along upper gingival margin when GUM_AESTHETIC is selected
        const gumEffect = 0.14 * spec.gumSymmetryLift * spatialWeight;
        data[idx] = Math.min(245, Math.round(r + 12 * gumEffect));
        data[idx + 1] = Math.min(220, Math.round(g + 16 * gumEffect));
        data[idx + 2] = Math.min(220, Math.round(b + 16 * gumEffect));
      }
    }
  }

  // Subtle midline diastema / interdental dark-gap visual softening for Veneers & Smile Makeover
  if (spec.diastemaClosureStrength > 0.25) {
    const midXStart = Math.floor(width * 0.465);
    const midXEnd = Math.ceil(width * 0.535);
    const midYStart = Math.floor(height * 0.35);
    const midYEnd = Math.ceil(height * 0.61);
    const sampleOffset = Math.max(6, Math.round(width * 0.028));

    for (let y = midYStart; y <= midYEnd; y++) {
      for (let x = midXStart; x <= midXEnd; x++) {
        const idx = (y * width + x) * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        const leftIdx = (y * width + Math.max(0, x - sampleOffset)) * 4;
        const rightIdx = (y * width + Math.min(width - 1, x + sampleOffset)) * 4;

        const leftLum = 0.299 * data[leftIdx] + 0.587 * data[leftIdx + 1] + 0.114 * data[leftIdx + 2];
        const rightLum = 0.299 * data[rightIdx] + 0.587 * data[rightIdx + 1] + 0.114 * data[rightIdx + 2];

        // Only bridge dark interdental gap pixels flanked on BOTH sides by bright adjacent central incisor enamel
        if (lum < 118 && leftLum > 150 && rightLum > 150) {
          const blend = 0.82 * spec.diastemaClosureStrength;
          const enamelR = (data[leftIdx] + data[rightIdx]) * 0.5;
          const enamelG = (data[leftIdx + 1] + data[rightIdx + 1]) * 0.5;
          const enamelB = (data[leftIdx + 2] + data[rightIdx + 2]) * 0.5;

          data[idx] = Math.round(data[idx] * (1 - blend) + enamelR * blend);
          data[idx + 1] = Math.round(data[idx + 1] * (1 - blend) + enamelG * blend);
          data[idx + 2] = Math.round(data[idx + 2] * (1 - blend) + enamelB * blend);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Mandatory Clinical Safety Watermark Banner (Burned Permanently into Simulated Output)
  const bannerHeight = Math.max(38, Math.round(height * 0.075));
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.fillRect(0, height - bannerHeight, width, bannerHeight);

  ctx.fillStyle = '#4DB7BD';
  ctx.fillRect(0, height - bannerHeight, width, 3);

  const fontSize = Math.max(12, Math.round(width * 0.019));
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    MANDATORY_WATERMARK_TEXT,
    width / 2,
    height - bannerHeight * 0.58,
  );

  const subFontSize = Math.max(10, Math.round(width * 0.0135));
  ctx.font = `500 ${subFontSize}px monospace`;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(
    `HAKEEM DENTAL AI · ${procedureLabel} · Shade ${spec.targetShade}`,
    width / 2,
    height - bannerHeight * 0.22,
  );

  return canvas.toDataURL('image/jpeg', 0.9);
}

export function DentalSmileStudio({
  language,
  canWriteEmr,
  canUseAi = true,
  initialPatientId,
  initialSubMode,
  onOpenDentalCopilot,
  onRequestPrint,
  onNotify,
  onDataChanged,
}: DentalSmileStudioProps) {
  const isAr = language === 'ar';

  const [patients, setPatients] = useState<PatientBasicOption[]>([]);
  const [dentalPhotos, setDentalPhotos] = useState<DentalPhotoStudyOption[]>([]);
  const [savedSimulations, setSavedSimulations] = useState<SavedSmileSimulationRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedPatientId, setSelectedPatientId] = useState<number>(0);
  const [selectedPhotoImageId, setSelectedPhotoImageId] = useState<number>(0);
  const [photoCategoryUpload, setPhotoCategoryUpload] = useState<'SMILE_PHOTO' | 'INTRAORAL_PHOTO'>('SMILE_PHOTO');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Smile Design Controls
  const [procedure, setProcedure] = useState<SmileProcedureCode>('SMILE_MAKEOVER');
  const [targetTeeth, setTargetTeeth] = useState<string[]>(['13', '12', '11', '21', '22', '23']);
  const [requestedShade, setRequestedShade] = useState<string>('BL2');
  const [customWhiteningBoost, setCustomWhiteningBoost] = useState<number>(100); // % multiplier
  const [clinicalGoals, setClinicalGoals] = useState<string>('');
  const [useAiClinicalNotes, setUseAiClinicalNotes] = useState<boolean>(false);
  const [consentVerified, setConsentVerified] = useState<boolean>(true);

  // Generated Variations & Comparison State
  const [generating, setGenerating] = useState<boolean>(false);
  const [activeAiRequestId, setActiveAiRequestId] = useState<number | null>(null);
  const [planningSummary, setPlanningSummary] = useState<string | null>(null);
  const [planningConsiderations, setPlanningConsiderations] = useState<string[]>([]);
  const [planningLimitations, setPlanningLimitations] = useState<string | null>(null);
  const [variations, setVariations] = useState<GeneratedVariationPreview[]>([]);
  const [activeVariationIdx, setActiveVariationIdx] = useState<number>(1);
  const [compareMode, setCompareMode] = useState<'SLIDER' | 'SIDE_BY_SIDE'>('SLIDER');
  const [sliderPosition, setSliderPosition] = useState<number>(54);

  // Save & Doctor Notes State
  const [doctorNotes, setDoctorNotes] = useState<string>('');
  const [savingVariation, setSavingVariation] = useState<boolean>(false);
  const [approvingSimId, setApprovingSimId] = useState<number | null>(null);
  const [dentalSubMode, setDentalSubMode] = useState<DentalSubMode>(
    initialSubMode ?? 'SMILE_STUDIO',
  );

  const loadDentalWorkspace = async (preservePatientId?: number, preserveImageId?: number) => {
    setLoading(true);
    try {
      const [patRes, studiesRes, simsRes] = await Promise.all([
        apiFetch<{ patients: PatientBasicOption[] }>('/api/patients?pageSize=60'),
        apiFetch<{
          studies: Array<{
            id: number;
            studyTitle: string;
            modality: string;
            patientId: number;
            patientName: string;
            patientMrn: string;
            qualityStatus: string;
            primaryImage: {
              id: number;
              imageCategory: string;
              fileName: string;
              contentDataUrl: string | null;
              widthPx: number | null;
              heightPx: number | null;
              sha256Checksum: string | null;
            } | null;
          }>;
        }>('/api/imaging/studies'),
        apiFetch<{ simulations: SavedSmileSimulationRow[] }>('/api/ai-engine/smile-design/simulations'),
      ]);

      const patList = patRes.patients ?? [];
      setPatients(patList);
      setSavedSimulations(simsRes.simulations ?? []);

      const smileEligible: DentalPhotoStudyOption[] = (studiesRes.studies ?? [])
        .filter(
          (st) =>
            st.primaryImage?.contentDataUrl &&
            (st.modality === 'DENTAL_PHOTO' ||
              st.primaryImage.imageCategory === 'SMILE_PHOTO' ||
              st.primaryImage.imageCategory === 'INTRAORAL_PHOTO'),
        )
        .map((st) => ({
          studyId: st.id,
          studyTitle: st.studyTitle,
          patientId: st.patientId,
          patientName: st.patientName,
          patientMrn: st.patientMrn,
          qualityStatus: st.qualityStatus,
          imageId: st.primaryImage!.id,
          imageCategory: st.primaryImage!.imageCategory,
          fileName: st.primaryImage!.fileName,
          imageUrl: st.primaryImage!.contentDataUrl!,
          widthPx: st.primaryImage!.widthPx,
          heightPx: st.primaryImage!.heightPx,
          sha256Checksum: st.primaryImage!.sha256Checksum,
        }));

      setDentalPhotos(smileEligible);

      const targetPatId =
        preservePatientId && patList.some((p) => p.id === preservePatientId)
          ? preservePatientId
          : smileEligible[0]?.patientId ?? patList[0]?.id ?? 0;

      setSelectedPatientId(targetPatId);

      const patientPhotos = smileEligible.filter((ph) => ph.patientId === targetPatId);
      const targetImgId =
        preserveImageId && patientPhotos.some((ph) => ph.imageId === preserveImageId)
          ? preserveImageId
          : patientPhotos[0]?.imageId ?? 0;

      setSelectedPhotoImageId(targetImgId);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تحميل استوديو تصميم الابتسامة الرقمي.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDentalWorkspace(initialPatientId);
  }, [initialPatientId]);

  useEffect(() => {
    if (initialSubMode) {
      setDentalSubMode(initialSubMode);
    }
  }, [initialSubMode]);

  const patientDentalPhotos = useMemo(
    () => dentalPhotos.filter((ph) => ph.patientId === selectedPatientId),
    [dentalPhotos, selectedPatientId],
  );

  const selectedOriginalPhoto = useMemo(
    () =>
      patientDentalPhotos.find((ph) => ph.imageId === selectedPhotoImageId) ??
      patientDentalPhotos[0] ??
      null,
    [patientDentalPhotos, selectedPhotoImageId],
  );

  const patientSavedSimulations = useMemo(
    () =>
      selectedPatientId > 0
        ? savedSimulations.filter((s) => s.patientId === selectedPatientId)
        : savedSimulations,
    [savedSimulations, selectedPatientId],
  );

  const handlePatientChange = (nextPatientId: number) => {
    setSelectedPatientId(nextPatientId);
    const matchingPhotos = dentalPhotos.filter((ph) => ph.patientId === nextPatientId);
    setSelectedPhotoImageId(matchingPhotos[0]?.imageId ?? 0);
    setVariations([]);
    setPlanningSummary(null);
  };

  const toggleTooth = (toothCode: string) => {
    setTargetTeeth((prev) =>
      prev.includes(toothCode) ? prev.filter((t) => t !== toothCode) : [...prev, toothCode],
    );
  };

  const handleUploadDentalPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!selectedPatientId) {
      onNotify(isAr ? 'يرجى اختيار المريض أولاً قبل رفع صورة الأسنان.' : 'Select a patient first.', 'error');
      return;
    }

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onNotify(
        isAr
          ? 'صيغة الملف غير مدعومة. يرجى رفع صورة JPEG أو PNG أو WEBP.'
          : 'Only JPEG, PNG, and WEBP dental photos are supported.',
        'error',
      );
      return;
    }

    setUploadingPhoto(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => reject(new Error('ملف الصورة تالف.'));
        img.src = dataUrl;
      });

      const res = await apiFetch<{
        study: { id: number };
        image: { id: number };
      }>('/api/imaging/studies', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          specialtyCode: 'DENTISTRY',
          modality: 'DENTAL_PHOTO',
          bodyRegion:
            photoCategoryUpload === 'SMILE_PHOTO'
              ? 'ANTERIOR_SMILE_PHOTO'
              : 'INTRAORAL_ARCH_PHOTO',
          studyTitle:
            photoCategoryUpload === 'SMILE_PHOTO'
              ? `صورة ابتسامة أمامية — ${file.name}`
              : `صورة داخل الفم — ${file.name}`,
          clinicalIndication: 'توثيق فوتوغرافي أصلي قبل محاكاة تصميم الابتسامة الرقمي (AI Smile Design).',
          imageCategory: photoCategoryUpload,
          fileName: file.name,
          mimeType: file.type,
          contentDataUrl: dataUrl,
          widthPx: dims.w,
          heightPx: dims.h,
        }),
      });

      onNotify(
        isAr
          ? 'تم رفع وحفظ الصورة الأصلية للمريض بنجاح وإجراء فحص الجودة.'
          : 'Original patient dental photo uploaded and verified.',
      );
      await loadDentalWorkspace(selectedPatientId, res.image.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'فشل رفع صورة الأسنان.', 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleGenerateSmileVariations = async () => {
    if (!selectedOriginalPhoto) {
      onNotify(
        isAr
          ? 'يرجى اختيار أو رفع صورة ابتسامة أصلية للمريض أولاً.'
          : 'Please upload or select an original patient smile photo first.',
        'error',
      );
      return;
    }

    if (targetTeeth.length === 0) {
      onNotify(
        isAr ? 'يرجى تحديد سن واحد على الأقل من مخطط الأسنان.' : 'Select at least one target tooth.',
        'error',
      );
      return;
    }

    if (!consentVerified) {
      onNotify(
        isAr
          ? 'يلزم تأكيد إقرار وموافقة المريض بأن المحاكاة توضيحية وغير مضمونة سريرياً.'
          : 'Patient non-clinical simulation consent is required.',
        'error',
      );
      return;
    }

    setGenerating(true);
    try {
      const planRes = await apiFetch<{
        aiRequest: { id: number };
        aestheticSummary: string;
        clinicalConsiderations: string[];
        limitationsText: string;
        variations: SmileVariationSpec[];
      }>('/api/ai-engine/smile-design/analyze', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedOriginalPhoto.patientId,
          sourceImageId: selectedOriginalPhoto.imageId,
          simulationType: procedure,
          targetTeeth,
          requestedShade,
          clinicalGoals: clinicalGoals.trim() || undefined,
          consentVerified,
          useAiClinicalNotes,
          language,
        }),
      });

      const boostFactor = customWhiteningBoost / 100;
      const renderedVariations: GeneratedVariationPreview[] = [];

      for (const v of planRes.variations) {
        const adjustedSpec: SmileVariationSpec = {
          ...v,
          whiteningIntensity: Math.min(0.96, Math.max(0.15, v.whiteningIntensity * boostFactor)),
        };
        const dataUrl = await renderWatermarkedSmileVariation(
          selectedOriginalPhoto.imageUrl,
          adjustedSpec,
          procedure,
        );
        renderedVariations.push({
          ...adjustedSpec,
          dataUrl,
        });
      }

      setActiveAiRequestId(planRes.aiRequest.id);
      setPlanningSummary(planRes.aestheticSummary);
      setPlanningConsiderations(planRes.clinicalConsiderations ?? []);
      setPlanningLimitations(planRes.limitationsText);
      setVariations(renderedVariations);
      setActiveVariationIdx(Math.min(1, renderedVariations.length - 1));

      onNotify(
        isAr
          ? 'تم إنشاء 3 تصميمات بديلة للابتسامة مع العلامة المائية الإلزامية بنجاح.'
          : 'Generated 3 watermarked AI Smile Design variations.',
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر توليد محاكاة تصميم الابتسامة.',
        'error',
      );
    } finally {
      setGenerating(false);
    }
  };

  const activeVariation = variations[activeVariationIdx] ?? null;

  const handleSaveActiveVariation = async () => {
    if (!selectedOriginalPhoto || !activeVariation) return;
    setSavingVariation(true);
    try {
      await apiFetch('/api/ai-engine/smile-design/save-simulation', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedOriginalPhoto.patientId,
          sourceImageId: selectedOriginalPhoto.imageId,
          aiRequestId: activeAiRequestId,
          simulationType: procedure,
          targetTeeth,
          parametersJson: {
            variationKey: activeVariation.variationKey,
            variationLabelAr: activeVariation.labelAr,
            targetShade: activeVariation.targetShade,
            whiteningIntensity: activeVariation.whiteningIntensity,
            diastemaClosureStrength: activeVariation.diastemaClosureStrength,
          },
          generatedDataUrl: activeVariation.dataUrl,
          doctorNotes: doctorNotes.trim() || activeVariation.clinicalNoteAr,
          consentVerified,
        }),
      });

      onNotify(
        isAr
          ? 'تم حفظ تصميم الابتسامة في سجل المحاكاة المستقل بملف المريض دون المساس بالصورة الأصلية.'
          : 'Saved Smile Design variation separately in patient file.',
      );
      await loadDentalWorkspace(selectedPatientId, selectedOriginalPhoto.imageId);
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ التصميم.', 'error');
    } finally {
      setSavingVariation(false);
    }
  };

  const handleApproveSavedSimulation = async (sim: SavedSmileSimulationRow) => {
    setApprovingSimId(sim.id);
    try {
      await apiFetch(`/api/ai-engine/smile-design/simulations/${sim.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          doctorNotes:
            doctorNotes.trim() ||
            sim.doctorNotes ||
            'تمت مراجعة واعتماد التصور التوضيحي المبدئي لمناقشته مع المريض (غير مضمون سريرياً).',
        }),
      });
      onNotify(
        isAr
          ? 'تم اعتماد التصميم كتصور مبدئي للمريض بتوقيع الطبيب.'
          : 'Approved Smile Design as a preliminary patient preview.',
      );
      await loadDentalWorkspace(selectedPatientId, selectedOriginalPhoto?.imageId);
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر اعتماد التصميم.', 'error');
    } finally {
      setApprovingSimId(null);
    }
  };

  const handlePrintSmileReport = (params: {
    patientName: string;
    patientMrn: string;
    procedureCode: SmileProcedureCode;
    teeth: string[];
    shade: string;
    modelInfo: string;
    notes: string;
    beforeUrl: string;
    afterUrl: string;
  }) => {
    const procLabel =
      SMILE_PROCEDURES.find((p) => p.code === params.procedureCode)?.[
        isAr ? 'labelAr' : 'labelEn'
      ] ?? params.procedureCode;

    onRequestPrint(
      isAr
        ? `تقرير تصميم الابتسامة التوضيحي (AI Smile Design) — ${params.patientName}`
        : `AI Smile Design Preview Report — ${params.patientName}`,
      [
        `المريض: ${params.patientName} · رقم الملف: ${params.patientMrn}`,
        `الإجراء التجميلي المحاكى: ${procLabel}`,
        `الأسنان المستهدفة (FDI): ${params.teeth.join(', ')} · الدرجة اللونية: ${params.shade}`,
        `سجل المحرك والنموذج: ${params.modelInfo}`,
        `ملاحظات طبيب الأسنان المعالج: ${params.notes || 'تصور تجميلي مبدئي للمناقشة مع المريض.'}`,
        `تنبيه وإخلاء مسؤولية إلزامي: ${MANDATORY_WATERMARK_TEXT}`,
        'هذه الصورة المولدة هي محاكاة بصرية تقريبية لأغراض التواصل التوضيحي فقط، وليست ضماناً لنتيجة طبية أو تعويضية مطابقة.',
      ],
      [
        {
          caption: isAr ? 'الصورة السريرية الأصلية (Before — Original Clinical Photo)' : 'Before — Original Clinical Photo',
          url: params.beforeUrl,
        },
        {
          caption: isAr
            ? `المحاكاة البصرية المولدة (${MANDATORY_WATERMARK_TEXT})`
            : `After — ${MANDATORY_WATERMARK_TEXT}`,
          url: params.afterUrl,
        },
      ],
    );
  };

  if (loading) {
    return (
      <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
        {isAr ? 'جاري تهيئة وحدة HAKEEM Dental AI واستوديو تصميم الابتسامة...' : 'Loading HAKEEM Dental AI Smile Studio...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-Pillar HAKEEM Dental AI Workspace Switcher: A. Smile Design | B. Dental X-Ray AI | C. FDI 32 & Planner | D. AI Orthodontic Simulation */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div
          role="tablist"
          aria-label={isAr ? 'وحدات الذكاء الاصطناعي لطب الأسنان' : 'HAKEEM Dental AI Modules'}
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={dentalSubMode === 'SMILE_STUDIO'}
            onClick={() => setDentalSubMode('SMILE_STUDIO')}
            className={`px-3 py-2 rounded-md font-semibold transition-colors whitespace-nowrap ${
              dentalSubMode === 'SMILE_STUDIO'
                ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isAr
              ? 'A. تصميم الابتسامة (AI Smile Design)'
              : 'A. AI Smile Design'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dentalSubMode === 'DENTAL_XRAY_AI'}
            onClick={() => setDentalSubMode('DENTAL_XRAY_AI')}
            className={`px-3 py-2 rounded-md font-semibold transition-colors whitespace-nowrap ${
              dentalSubMode === 'DENTAL_XRAY_AI'
                ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isAr
              ? 'B. تحليل أشعة الأسنان (Dental X-Ray AI)'
              : 'B. Dental X-Ray AI'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dentalSubMode === 'FDI_CHART_PLANNER'}
            onClick={() => setDentalSubMode('FDI_CHART_PLANNER')}
            className={`px-3 py-2 rounded-md font-semibold transition-colors whitespace-nowrap ${
              dentalSubMode === 'FDI_CHART_PLANNER'
                ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isAr
              ? 'C. مخطط FDI وخطط العلاج (FDI 32)'
              : 'C. FDI 32 & Treatment Planner'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dentalSubMode === 'ORTHO_SIMULATION'}
            onClick={() => setDentalSubMode('ORTHO_SIMULATION')}
            className={`px-3 py-2 rounded-md font-semibold transition-colors whitespace-nowrap ${
              dentalSubMode === 'ORTHO_SIMULATION'
                ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isAr
              ? 'D. محاكاة تقويم الأسنان (AI Orthodontic Simulation)'
              : 'D. AI Orthodontic Simulation'}
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {onOpenDentalCopilot && (
            <button
              type="button"
              onClick={() => onOpenDentalCopilot(selectedPatientId || undefined)}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isAr ? 'مساعد التشخيص السني (Dental Copilot)' : 'Dental Clinical Copilot'}</span>
            </button>
          )}
          <div className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block whitespace-nowrap">
            {isAr ? 'HAKEEM Dental AI' : 'HAKEEM Dental AI'}
          </div>
        </div>
      </div>

      {dentalSubMode === 'DENTAL_XRAY_AI' ? (
        <MedicalImagingCenterView
          language={language}
          canWriteEmr={canWriteEmr}
          canUseAi={canUseAi}
          initialSpecialtyFilter="DENTISTRY"
          initialPatientId={selectedPatientId || undefined}
          dentalXrayOnly={true}
          defaultSplitOriginalAnnotated={true}
          onRequestPrint={onRequestPrint}
          onNotify={onNotify}
        />
      ) : dentalSubMode === 'FDI_CHART_PLANNER' ? (
        <DentalChartAndPlanner
          language={language}
          canWriteEmr={canWriteEmr}
          initialPatientId={selectedPatientId || undefined}
          onRequestPrint={(title, lines) => onRequestPrint(title, lines)}
          onNotify={onNotify}
        />
      ) : dentalSubMode === 'ORTHO_SIMULATION' ? (
        <OrthodonticSimulationStudio
          language={language}
          canWriteEmr={canWriteEmr}
          initialPatientId={selectedPatientId || undefined}
          onRequestPrint={onRequestPrint}
          onNotify={onNotify}
          onDataChanged={onDataChanged}
        />
      ) : (
        <>
          {/* Mandatory Clinical Safety & Watermark Governance Notice */}
          <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
              <strong className="font-semibold">
                {isAr ? 'ضوابط السلامة السريرية لـ AI Smile Design:' : 'AI Smile Design Clinical Governance:'}
              </strong>{' '}
              {isAr
                ? `تُحفظ الصور الأصلية للمريض في جدول مستقل محمي دون أي تعديل، وتُوسم جميع التصميمات المولدة تلقائياً بالعلامة المائية الإلزامية (${MANDATORY_WATERMARK_TEXT}) مع اشتراط موافقة المريض واعتماد الطبيب قبل عرضها كتصور مبدئي.`
                : `Original clinical photos are never altered. Every simulated image is stored separately with mandatory watermark (${MANDATORY_WATERMARK_TEXT}) and requires patient consent.`}
            </div>
          </div>

          {/* Main 12-Column Studio Split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols): Patient Photo Source, Procedure, FDI Teeth & Parameters */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr ? '01. إعدادات حالة تصميم الابتسامة' : '01. Smile Design Configuration'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'اختر المريض والصورة الأصلية وحدد الأسنان والإجراء التجميلي'
                  : 'Select patient, original smile photo, target FDI teeth, and procedure'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadDentalWorkspace(selectedPatientId, selectedOriginalPhoto?.imageId)}
              aria-label={isAr ? 'تحديث بيانات الأسنان' : 'Refresh dental photos'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Patient Selector */}
          <div className="space-y-1.5">
            <label
              htmlFor="smile-patient-select"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {isAr ? 'ملف المريض' : 'Patient Record'}
            </label>
            <select
              id="smile-patient-select"
              value={selectedPatientId}
              onChange={(e) => handlePatientChange(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value={0}>{isAr ? '— اختر المريض —' : '— Select Patient —'}</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} · {p.mrn}
                </option>
              ))}
            </select>
          </div>

          {/* Original Dental Photo Selector + Upload */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="smile-source-photo"
                className="text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'الصورة السريرية الأصلية (Before)' : 'Original Dental Photo (Before)'}
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label={isAr ? 'نوع الصورة المراد رفعها' : 'Upload photo category'}
                  value={photoCategoryUpload}
                  onChange={(e) =>
                    setPhotoCategoryUpload(e.target.value as 'SMILE_PHOTO' | 'INTRAORAL_PHOTO')
                  }
                  className="h-8 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-700 dark:text-slate-300"
                >
                  <option value="SMILE_PHOTO">{isAr ? 'صورة ابتسامة' : 'Smile Photo'}</option>
                  <option value="INTRAORAL_PHOTO">{isAr ? 'داخل الفم' : 'Intraoral'}</option>
                </select>
                {canWriteEmr && (
                  <label className="h-8 px-2.5 rounded-md bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>{uploadingPhoto ? (isAr ? 'جاري الرفع...' : 'Uploading...') : isAr ? 'رفع صورة' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadDentalPhoto}
                      disabled={uploadingPhoto}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
            </div>

            {patientDentalPhotos.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400 text-center">
                {isAr
                  ? 'لا توجد صور ابتسامة أصلية مرفوعة لهذا المريض بعد. ارفع صورة ابتسامة أمامية أو اختر المريضة التجريبية (فاطمة حسن المنياوي).'
                  : 'No original dental photos uploaded for this patient yet. Upload a JPEG/PNG photo above.'}
              </div>
            ) : (
              <select
                id="smile-source-photo"
                value={selectedOriginalPhoto?.imageId ?? 0}
                onChange={(e) => {
                  setSelectedPhotoImageId(Number(e.target.value));
                  setVariations([]);
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                {patientDentalPhotos.map((ph) => (
                  <option key={ph.imageId} value={ph.imageId}>
                    {ph.studyTitle} ({ph.imageCategory})
                  </option>
                ))}
              </select>
            )}

            {selectedOriginalPhoto && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                <span>
                  {isAr ? 'فحص الجودة:' : 'Quality:'} {selectedOriginalPhoto.qualityStatus}
                </span>
                {selectedOriginalPhoto.widthPx && selectedOriginalPhoto.heightPx && (
                  <>
                    <span className="mx-1.5">·</span>
                    <span>
                      {selectedOriginalPhoto.widthPx}×{selectedOriginalPhoto.heightPx}px
                    </span>
                  </>
                )}
                <span className="mx-1.5">·</span>
                <span>{isAr ? 'نسخة أصلية محمية' : 'Protected Original'}</span>
              </div>
            )}
          </div>

          {/* Cosmetic Procedure Selector */}
          <div className="space-y-1.5">
            <label
              htmlFor="smile-procedure-select"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {isAr ? 'نوع الإجراء التجميلي' : 'Cosmetic Dental Procedure'}
            </label>
            <select
              id="smile-procedure-select"
              value={procedure}
              onChange={(e) => setProcedure(e.target.value as SmileProcedureCode)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            >
              {SMILE_PROCEDURES.map((proc) => (
                <option key={proc.code} value={proc.code}>
                  {isAr ? proc.labelAr : proc.labelEn}
                </option>
              ))}
            </select>
          </div>

          {/* Target FDI Teeth Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {isAr ? 'الأسنان المستهدفة (FDI)' : 'Target Teeth (FDI)'}{' '}
                <span className="font-mono tabular-nums text-slate-500">({targetTeeth.length})</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTargetTeeth(['13', '12', '11', '21', '22', '23'])}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {isAr ? 'القوس الأمامي 13–23' : 'Anterior 13–23'}
                </button>
                <button
                  type="button"
                  onClick={() => setTargetTeeth([...SMILE_ARCH_UPPER])}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {isAr ? 'القوس العلوي كامل 15–25' : 'Full Smile 15–25'}
                </button>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2" dir="ltr">
              <div className="grid grid-cols-10 gap-1">
                {SMILE_ARCH_UPPER.map((t) => {
                  const selected = targetTeeth.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTooth(t)}
                      aria-pressed={selected}
                      className={`h-8 rounded text-[11px] font-mono tabular-nums font-semibold border transition-colors ${
                        selected
                          ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-10 gap-1">
                {SMILE_ARCH_LOWER.map((t) => {
                  const selected = targetTeeth.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTooth(t)}
                      aria-pressed={selected}
                      className={`h-8 rounded text-[11px] font-mono tabular-nums font-semibold border transition-colors ${
                        selected
                          ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Shade & Aesthetic Intensity Adjustments */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                {isAr ? 'الدرجة اللونية المستهدفة (VITA)' : 'Target VITA Shade'}
              </label>
              <div className="flex items-center gap-1" dir="ltr">
                {SHADE_OPTIONS.map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setRequestedShade(sh)}
                    className={`flex-1 h-9 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                      requestedShade === sh
                        ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {sh}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="smile-intensity-range"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'شدة المعالجة اللونية:' : 'Shade Intensity:'}{' '}
                <span className="font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD]">
                  {customWhiteningBoost}%
                </span>
              </label>
              <input
                id="smile-intensity-range"
                type="range"
                min={65}
                max={130}
                step={5}
                value={customWhiteningBoost}
                onChange={(e) => setCustomWhiteningBoost(Number(e.target.value))}
                className="w-full accent-[#173D5A] dark:accent-[#4DB7BD] h-9"
              />
            </div>
          </div>

          {/* Optional Doctor Goals & Gemini Clinical Planning Note */}
          <div className="space-y-2">
            <label
              htmlFor="smile-clinical-goals"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {isAr ? 'التعديلات السريرية المطلوبة وملاحظات التصميم' : 'Requested Aesthetic Modifications'}
            </label>
            <input
              id="smile-clinical-goals"
              type="text"
              value={clinicalGoals}
              onChange={(e) => setClinicalGoals(e.target.value)}
              placeholder={
                isAr
                  ? 'مثال: إغلاق الفراغ الوسطي 11–21 مع الحفاظ على شفافية الحافة القاطعة...'
                  : 'e.g. Close midline diastema 11–21 while keeping natural incisal translucency...'
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={useAiClinicalNotes}
                onChange={(e) => setUseAiClinicalNotes(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#173D5A]"
              />
              <span>
                {isAr
                  ? 'تضمين تحليل ملاحظات الجدوى التجميلية عبر محرك Gemini متعدد الوسائط'
                  : 'Include multimodal Gemini aesthetic planning notes'}
              </span>
            </label>
          </div>

          {/* Mandatory Patient Consent Checkbox */}
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={consentVerified}
                onChange={(e) => setConsentVerified(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#173D5A]"
              />
              <span className="leading-relaxed">
                {isAr
                  ? 'تأكيد إقرار وموافقة المريض: تم إبلاغ المريض أن الصور المولدة هي محاكاة بصرية تقريبية للتواصل التوضيحي وليست نتيجة طبية مضمونة.'
                  : 'Patient Consent Verified: Patient understands generated previews are illustrative simulations, not guaranteed clinical outcomes.'}
              </span>
            </label>
          </div>

          {/* Primary Action Button */}
          <button
            type="button"
            disabled={generating || !selectedOriginalPhoto || !canWriteEmr}
            onClick={() => void handleGenerateSmileVariations()}
            className="w-full h-11 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
          >
            <Sparkles className="w-4 h-4 text-[#4DB7BD]" />
            <span>
              {generating
                ? isAr
                  ? 'جاري إنشاء 3 بدائل لتصميم الابتسامة...'
                  : 'Generating 3 Smile Variations...'
                : isAr
                ? 'إنشاء محاكاة بصرية (3 تصميمات بديلة مع العلامة المائية)'
                : 'Generate 3 Watermarked Smile Design Variations'}
            </span>
          </button>
        </section>

        {/* Right Column (7 cols): Before & After Interactive Comparison, 3 Variations, Save & Print */}
        <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? '02. معاينة ومقارنة قبل وبعد (Before & After Comparison)'
                  : '02. Interactive Before & After Smile Comparison'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {selectedOriginalPhoto
                  ? `${selectedOriginalPhoto.patientName} · ${selectedOriginalPhoto.patientMrn}`
                  : isAr
                  ? 'اختر صورة أسنان أصلية للبدء'
                  : 'Select an original dental photo'}
              </p>
            </div>

            {activeVariation && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCompareMode('SLIDER')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                    compareMode === 'SLIDER'
                      ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-[#4DB7BD] shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{isAr ? 'مقارنة السحب' : 'Split Slider'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompareMode('SIDE_BY_SIDE')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                    compareMode === 'SIDE_BY_SIDE'
                      ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-[#4DB7BD] shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span>{isAr ? 'جنباً إلى جنب' : 'Side by Side'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Visual Viewport */}
          {!selectedOriginalPhoto ? (
            <div className="h-80 rounded-xl bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'لا توجد صورة أسنان محددة للمعاينة حالياً. ارفع صورة ابتسامة للمريض أو اختر صورة مسجلة.'
                : 'No dental photo selected. Upload or choose an original smile photo.'}
            </div>
          ) : !activeVariation ? (
            /* Pre-Processing Original Photo Preview */
            <div className="space-y-3">
              <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 aspect-[4/3] max-h-[430px] mx-auto flex items-center justify-center">
                <img
                  src={selectedOriginalPhoto.imageUrl}
                  alt={selectedOriginalPhoto.studyTitle}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
                <div className="absolute top-3 start-3 px-2.5 py-1 rounded bg-slate-950/75 text-white text-xs font-medium">
                  {isAr ? 'معاينة الصورة الأصلية قبل المعالجة (Before)' : 'Original Pre-Processing Photo (Before)'}
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                {isAr
                  ? 'اضغط على "إنشاء محاكاة بصرية (3 تصميمات بديلة)" على اليمين لتوليد البدائل ومقارنتها مع الصورة الأصلية.'
                  : 'Click "Generate 3 Watermarked Smile Design Variations" to simulate and compare Before & After.'}
              </p>
            </div>
          ) : compareMode === 'SLIDER' ? (
            /* Interactive Split Before / After Comparison Slider */
            <div className="space-y-3">
              <div
                className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 aspect-[4/3] max-h-[440px] w-full select-none"
                dir="ltr"
              >
                {/* Base Layer: Simulated Watermarked After Image */}
                <img
                  src={activeVariation.dataUrl}
                  alt={`${activeVariation.labelEn} — ${MANDATORY_WATERMARK_TEXT}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />

                {/* Clipped Overlay Layer: Original Protected Before Image */}
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - sliderPosition}% 0 0)` }}
                >
                  <img
                    src={selectedOriginalPhoto.imageUrl}
                    alt="Original Clinical Before Photo"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>

                {/* Vertical Split Handle Line */}
                <div
                  className="absolute inset-y-0 w-0.5 bg-[#4DB7BD] pointer-events-none"
                  style={{ left: `${sliderPosition}%` }}
                />

                <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-slate-950/80 text-white text-[11px] font-semibold">
                  BEFORE ({isAr ? 'الأصلية' : 'Original'})
                </div>
                <div className="absolute top-3 right-3 px-2.5 py-1 rounded bg-[#173D5A]/90 text-white text-[11px] font-semibold">
                  AFTER ({activeVariation.targetShade} · AI Simulation)
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {isAr ? 'مؤشر المقارنة (قبل / بعد):' : 'Before / After Split:'}
                </span>
                <input
                  type="range"
                  aria-label={isAr ? 'شريط مقارنة الابتسامة قبل وبعد' : 'Before and After comparison slider'}
                  min={5}
                  max={95}
                  value={sliderPosition}
                  onChange={(e) => setSliderPosition(Number(e.target.value))}
                  className="flex-1 accent-[#173D5A] dark:accent-[#4DB7BD]"
                />
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 w-10 text-end">
                  {sliderPosition}%
                </span>
              </div>
            </div>
          ) : (
            /* Side-by-Side Before & After View */
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isAr ? 'قبل — الصورة السريرية الأصلية' : 'Before — Original Clinical Photo'}
                </div>
                <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 aspect-[4/3]">
                  <img
                    src={selectedOriginalPhoto.imageUrl}
                    alt="Before Smile"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                  {isAr
                    ? `بعد — محاكاة (${activeVariation.targetShade})`
                    : `After — Simulation (${activeVariation.targetShade})`}
                </div>
                <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 aspect-[4/3]">
                  <img
                    src={activeVariation.dataUrl}
                    alt={`After Smile — ${MANDATORY_WATERMARK_TEXT}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 3 Alternative Design Variations Selector */}
          {variations.length > 0 && activeVariation && selectedOriginalPhoto && (
            <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
                  {isAr ? 'التصميمات البديلة المولدة (اختر للمقارنة أو الحفظ):' : 'Alternative Smile Design Variations:'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {variations.map((v, idx) => {
                    const active = idx === activeVariationIdx;
                    return (
                      <button
                        key={v.variationKey}
                        type="button"
                        onClick={() => setActiveVariationIdx(idx)}
                        className={`p-2.5 rounded-lg border text-start transition-colors space-y-1 ${
                          active
                            ? 'border-[#173D5A] dark:border-[#4DB7BD] bg-slate-50 dark:bg-slate-800/70'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="text-xs font-bold text-[#173D5A] dark:text-white">
                          {isAr ? v.labelAr : v.labelEn}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          Shade {v.targetShade} · {Math.round(v.whiteningIntensity * 100)}%
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {planningSummary && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                  <div className="font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                    {isAr ? 'ملخص التخطيط التجميلي الاسترشادي:' : 'Assistive Aesthetic Planning Summary:'}
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{planningSummary}</p>
                  {planningConsiderations.length > 0 && (
                    <ul className="list-disc ps-4 text-slate-600 dark:text-slate-400 space-y-0.5">
                      {planningConsiderations.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  )}
                  {planningLimitations && (
                    <div className="text-[11px] text-amber-800 dark:text-amber-300 pt-1">
                      {planningLimitations}
                    </div>
                  )}
                </div>
              )}

              {/* Doctor Notes, Save to Patient File & Print Report */}
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="smile-doctor-notes"
                    className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
                  >
                    {isAr
                      ? 'ملاحظات وتعديلات طبيب الأسنان المعالج قبل الحفظ أو الطباعة'
                      : 'Dentist Clinical Notes & Concept Annotations'}
                  </label>
                  <textarea
                    id="smile-doctor-notes"
                    rows={2}
                    value={doctorNotes}
                    onChange={(e) => setDoctorNotes(e.target.value)}
                    placeholder={
                      isAr
                        ? 'أضف ملاحظاتك حول التحضير المحافظ، Mock-up المخبري، أو تفضيل المريض...'
                        : 'Add dentist notes on conservative prep, diagnostic wax-up, or shade selection...'
                    }
                    className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      handlePrintSmileReport({
                        patientName: selectedOriginalPhoto.patientName,
                        patientMrn: selectedOriginalPhoto.patientMrn,
                        procedureCode: procedure,
                        teeth: targetTeeth,
                        shade: activeVariation.targetShade,
                        modelInfo: 'HAKEEM_SMILE_VISUAL_SIMULATOR v2.0.0-assistive-preview',
                        notes: doctorNotes.trim() || activeVariation.clinicalNoteAr,
                        beforeUrl: selectedOriginalPhoto.imageUrl,
                        afterUrl: activeVariation.dataUrl,
                      })
                    }
                    className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{isAr ? 'طباعة تقرير (الصورة الأصلية + المحاكاة)' : 'Print Before & After Report'}</span>
                  </button>

                  {canWriteEmr && (
                    <button
                      type="button"
                      disabled={savingVariation}
                      onClick={() => void handleSaveActiveVariation()}
                      className="h-10 px-4 rounded-lg bg-[#22A06B] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Save className="w-4 h-4" />
                      <span>
                        {savingVariation
                          ? isAr
                            ? 'جاري الحفظ...'
                            : 'Saving...'
                          : isAr
                          ? 'حفظ التصميم في ملف المريض'
                          : 'Save Design to Patient File'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Saved Patient Smile Design Archive (Separate Storage with Model Provenance & Doctor Sign-Off) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? 'سجل تصميمات الابتسامة المحفوظة بملف المريض (مفصولة عن الصور الأصلية)'
                : 'Saved Patient Smile Design Archive (Isolated from Original Clinical Images)'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'يحتفظ كل سجل بالنموذج المستخدم وإصداره والأسنان المستهدفة وتاريخ الإنشاء وحالة اعتماد الطبيب'
                : 'Full provenance ledger recording model version, parameters, mandatory watermark, and dentist approval'}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {patientSavedSimulations.length} {isAr ? 'تصميم محفوظ' : 'saved'}
          </span>
        </div>

        {patientSavedSimulations.length === 0 ? (
          <div className="p-6 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            {isAr
              ? 'لا توجد تصميمات ابتسامة محفوظة لهذا المريض حتى الآن. أنشئ محاكاة أعلاه ثم اضغط "حفظ التصميم في ملف المريض".'
              : 'No saved Smile Design simulations yet. Generate a preview above and click Save Design to Patient File.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {patientSavedSimulations.map((sim) => {
              const isApproved = sim.approvalStatus === 'DOCTOR_APPROVED_PREVIEW';
              const shade = String(sim.parametersJson?.targetShade ?? 'BL2');
              return (
                <div
                  key={sim.id}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    {sim.generatedDataUrl && (
                      <img
                        src={sim.generatedDataUrl}
                        alt={sim.watermarkText}
                        referrerPolicy="no-referrer"
                        className="w-28 h-20 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-950"
                      />
                    )}
                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {sim.patientName} · {sim.simulationType} · Shade {shade}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <span>Teeth: {(sim.targetTeethJson ?? []).join(', ')}</span>
                        <span className="mx-1.5">·</span>
                        <span>
                          {sim.modelUsed} ({sim.modelVersion})
                        </span>
                        <span className="mx-1.5">·</span>
                        <span>{new Date(sim.createdAt).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">
                        {sim.doctorNotes || MANDATORY_WATERMARK_TEXT}
                      </div>
                      <div className="text-[11px] font-semibold">
                        {isApproved ? (
                          <span className="text-[#22A06B] inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {isAr
                                ? `معتمد كتصور مبدئي للمريض ${sim.approvedDoctorName ? `(${sim.approvedDoctorName})` : ''}`
                                : 'Doctor-Approved Preliminary Preview'}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[#E6A23C]">
                            {isAr ? 'مسودة محاكاة بانتظار اعتماد الطبيب' : 'Draft Simulation Pending Doctor Approval'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
                    {sim.sourceImageUrl && sim.generatedDataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          handlePrintSmileReport({
                            patientName: sim.patientName,
                            patientMrn: sim.patientMrn,
                            procedureCode: sim.simulationType,
                            teeth: sim.targetTeethJson ?? [],
                            shade,
                            modelInfo: `${sim.modelUsed} (${sim.modelVersion})`,
                            notes: sim.doctorNotes ?? '',
                            beforeUrl: sim.sourceImageUrl!,
                            afterUrl: sim.generatedDataUrl!,
                          })
                        }
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{isAr ? 'طباعة التقرير' : 'Print Report'}</span>
                      </button>
                    )}

                    {!isApproved && canWriteEmr && (
                      <button
                        type="button"
                        disabled={approvingSimId === sim.id}
                        onClick={() => void handleApproveSavedSimulation(sim)}
                        className="px-3 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                      >
                        <FileCheck2 className="w-3.5 h-3.5 text-[#4DB7BD]" />
                        <span>
                          {approvingSimId === sim.id
                            ? isAr
                              ? 'جاري الاعتماد...'
                              : 'Approving...'
                            : isAr
                            ? 'اعتماد كتصور مبدئي'
                            : 'Approve Preview'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
