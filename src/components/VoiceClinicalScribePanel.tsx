import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  Mic,
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage, MedicalSpecialtyCode } from '../types/hakeem';
import { MEDICAL_SPECIALTY_REGISTRY } from '../specialties/registry';

interface PatientOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface DoctorOption {
  id: number;
  fullName: string;
  qualification: string;
}

interface VoiceStructuredSoap {
  chiefComplaint: string;
  presentIllness: string;
  clinicalExamination: string;
  preliminaryAssessment: string;
  diagnosisSuggestion: string;
  treatmentPlanDraft: string;
  followUpInstructions: string;
  missingClinicalDetails: string[];
}

interface VoiceDictationRow {
  id: number;
  patientId: number;
  patientName: string;
  patientMrn: string;
  doctorId: number | null;
  doctorName: string | null;
  specialtyCode: string;
  inputMode: string;
  rawTranscriptText: string;
  structuredSoapJson: VoiceStructuredSoap;
  confidenceScore: string;
  modelUsed: string;
  reviewStatus: string;
  approvedExaminationId: number | null;
  createdAt: string;
}

interface VoiceClinicalScribePanelProps {
  language: AppLanguage;
  canWriteEmr: boolean;
  canUseAi: boolean;
  initialSpecialtyCode?: MedicalSpecialtyCode;
  initialPatientId?: number;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onDataChanged?: () => void;
}

const SAMPLE_CLINICAL_DICTATIONS: Record<string, string> = {
  CARDIOLOGY:
    'المريض يشكو من صداع قفوي خفيف منذ ثلاثة أيام مع إجهاد. عند الفحص ضغط الدم 148 على 92 مم زئبق والنبض منتظم 78 بالدقيقة وأصوات القلب طبيعية بدون لغط ولا توجد وذمة بالأطراف السفلية. التقييم المبدئي ارتفاع ضغط دم أساسي غير مضبوط جزئياً، يُقترح متابعة قياس الضغط المنزلي مرتين يومياً لمدة أسبوع وطلب وظائف كلى وبوتاسيوم قبل تعديل جرعة البيسوبرولول.',
  DENTISTRY:
    'المريضة حضرت ترغب في إغلاق الفراغ الوسطي بين القواطع العلوية وتحسين لون الأسنان. بالفحص داخل الفم اللثة وردية سليمة بدون نزف سبر، يوجد فراغ وسطي 1.2 مم بين السن 11 والسن 21 ودرجة اللون الحالية A3 مع حشوة كومبوزيت مستقرة بالرحى 16 وتسوس إطباقي سطحي بالرحى السفلية 36. الخطة المقترحة ترميم السن 36 أولاً ثم تبييض تمهيدي وقشور خزفية محافظة للقوس الأمامي 13 إلى 23.',
  INTERNAL_MEDICINE:
    'المريض يراجع لمتابعة السكري من النوع الثاني مع شعور بالعطش المتكرر خلال الأسبوعين الماضيين. الفحص السريري مستقر والحرارة طبيعية وفحص القدمين سليم مع نبض طرفي محسوس. يُوصى بطلب تحليل السكر التراكمي HbA1c وتحليل وظائف الكلى ومراجعة الالتزام بجرعة الميتفورمين والنظام الغذائي.',
  OPHTHALMOLOGY:
    'المريض يشكو من تشوش تدريجي في الرؤية القريبة وإجهاد بصري مسائي. بالفحص بالمصباح الشقي القرنية شفافة والحجرة الأمامية منتظمة، حدة الإبصار بعد التصحيح 6/6 بالعينين وضغط العين 17 مم زئبق باليمنى و16 باليسرى وفحص قاع العين يظهر قرصاً بصرياً سليم الحواف. التقييم إجهاد بصري وجفاف دمعي خفيف، يُوصى بقطرات مرطبة خالية من المواد الحافظة ومتابعة دورية بعد 3 أشهر.',
  DERMATOLOGY:
    'المريضة تراجع لظهور آفة صبغية بنية أعلى الكتف الأيسر منذ أربعة أشهر. بالفحص الديرموسكوبي القطر 4.2 مم والحواف منتظمة والتصبغ متجانس بدون تقرح أو نزف. الانطباع السريري وحمة صبغية حميدة، يُوصى بالتوثيق الفوتوغرافي الدوري والوقاية الشمسية SPF 50+ وإعادة الفحص بعد 6 أشهر.',
  PEDIATRICS:
    'الطفل عمره ثلاث سنوات حضر مع والدته لمتابعة النمو وسعال جاف ليلي خفيف منذ يومين بدون حرارة. الوزن 14.5 كجم والطول 96 سم ضمن المنحنى الطبيعي والتطعيمات مكتملة وفحص الصدر والبلعوم سليم مع تهوية رئوية متناظرة. يُوصى بسوائل دافئة وغسول أنفي ملحي ومتابعة عند ظهور حرارة.',
  OBGYN:
    'المريضة في الأسبوع الثامن والعشرين من الحمل حضرت للمتابعة الروتينية وحركة الجنين جيدة. ضغط الدم 116/74 مم زئبق ونبض الجنين منتظم 144 بالدقيقة بدون وذمة أو زلال بالبول. يُوصى باستمرار مكملات الحديد والكالسيوم وإجراء سونار متابعة النمو بعد أربعة أسابيع.',
  ORTHOPEDICS:
    'المريض يشكو من ألم بمفصل الركبة اليمنى عند صعود السلم منذ ثلاثة أسابيع دون إصابة حادة. بالفحص لا يوجد انصباب مفصلي ومدى الثني النشط 115 درجة والأربطة مستقرة. التقييم خشونة مبكرة بمفصل الركبة، يُوصى ببرنامج تقوية العضلة الرباعية ومسكن موضعي وأشعة سينية بوضعية الوقوف.',
  ENT:
    'المريض يشكو من انسداد أنفي متناوب وضعف خفيف بالسمع بالأذن اليمنى منذ أسبوع. بتنظير الأذن غشاء الطبل سليم مع سائل مصلي خلف الطبل واحتقان بالقرينات الأنفية. التقييم التهاب أنف تحسسي مع اعتلال نفير أوستاش، يُوصى ببخاخ أنفي موضعي وغسول ملحي ومتابعة مخطط المعاوقة السمعية.',
  RADIOLOGY:
    'مراجعة أولية لأشعة الصدر الخلفية الأمامية لمريض يعاني من سعال مستمر: الساحتان الرئويتان صافيتان بدون ارتشاحات بؤرية والزاويتان الضلعيتان الحجابيتان حادتان وحجم ظل القلب ضمن الحدود الطبيعية. يوصى بربط النتيجة السريرية وتوقيع أخصائي الأشعة.',
  PHYSIOTHERAPY:
    'جلسة تقييم تأهيلي لآلام أسفل الظهر الميكانيكية: مستوى الألم 5 من 10 مع شد عضلي قطني ومحدودية خفيفة في الانحناء الأمامي وقوة عضلية كاملة بالأطراف السفلية. الخطة 6 جلسات علاج طبيعي تشمل تمارين الإطالة وتقوية الجذع وتصحيح وضعية الجلوس.',
  COSMETIC_MEDICINE:
    'استشارة تجميلية غير جراحية لتحسين خطوط الجبهة التعبيرية ونضارة البشرة من نوع فيتزباتريك الثالث بدون موانع استعمال أو التهاب جلدي نشط. الخطة جلسة حقن بوتوكس بجرعة محافظة مع شرح التعليمات بعد الجلسة والمتابعة بعد أسبوعين.',
};

export function VoiceClinicalScribePanel({
  language,
  canWriteEmr,
  canUseAi,
  initialSpecialtyCode,
  initialPatientId,
  enabledSpecialtyCodes,
  onNotify,
  onDataChanged,
}: VoiceClinicalScribePanelProps) {
  const isAr = language === 'ar';

  const availableSpecialties =
    enabledSpecialtyCodes && enabledSpecialtyCodes.length > 0
      ? MEDICAL_SPECIALTY_REGISTRY.filter((sp) => enabledSpecialtyCodes.includes(sp.code))
      : MEDICAL_SPECIALTY_REGISTRY;

  const resolveValidSpecialty = (preferred?: MedicalSpecialtyCode): MedicalSpecialtyCode => {
    if (preferred && availableSpecialties.some((sp) => sp.code === preferred)) {
      return preferred;
    }
    return availableSpecialties[0]?.code ?? 'INTERNAL_MEDICINE';
  };

  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [dictations, setDictations] = useState<VoiceDictationRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [selectedPatientId, setSelectedPatientId] = useState<number>(initialPatientId ?? 0);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number>(0);
  const [selectedSpecialty, setSelectedSpecialty] = useState<MedicalSpecialtyCode>(() =>
    resolveValidSpecialty(initialSpecialtyCode),
  );
  const [dictationText, setDictationText] = useState<string>('');

  // Browser Microphone Audio Recorder State
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [recordedAudioBase64, setRecordedAudioBase64] = useState<string | null>(null);
  const [recordedAudioMime, setRecordedAudioMime] = useState<string | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Active Draft Review & Sign-Off Editor State
  const [processingScribe, setProcessingScribe] = useState<boolean>(false);
  const [activeDraft, setActiveDraft] = useState<VoiceDictationRow | null>(null);
  const [editChiefComplaint, setEditChiefComplaint] = useState<string>('');
  const [editExam, setEditExam] = useState<string>('');
  const [editAssessment, setEditAssessment] = useState<string>('');
  const [editDiagnosis, setEditDiagnosis] = useState<string>('');
  const [editPlan, setEditPlan] = useState<string>('');
  const [editFollowUp, setEditFollowUp] = useState<string>('');
  const [approvingToEmr, setApprovingToEmr] = useState<boolean>(false);

  const populateEditorFromDraft = (draft: VoiceDictationRow) => {
    setActiveDraft(draft);
    const soap = draft.structuredSoapJson;
    setEditChiefComplaint(soap.chiefComplaint ?? '');
    setEditExam(
      [soap.presentIllness, soap.clinicalExamination].filter(Boolean).join('\n'),
    );
    setEditAssessment(soap.preliminaryAssessment ?? '');
    setEditDiagnosis(soap.diagnosisSuggestion ?? '');
    setEditPlan(soap.treatmentPlanDraft ?? '');
    setEditFollowUp(soap.followUpInstructions ?? '');
  };

  const loadWorkspace = async () => {
    setLoading(true);
    try {
      const [patRes, docRes, dictRes] = await Promise.all([
        apiFetch<{ patients: PatientOption[] }>('/api/patients?pageSize=60'),
        apiFetch<{ doctors: DoctorOption[] }>('/api/doctors'),
        apiFetch<{ dictations: VoiceDictationRow[] }>('/api/ai-engine/voice-scribe'),
      ]);

      const patList = patRes.patients ?? [];
      const docList = docRes.doctors ?? [];
      const dictList = dictRes.dictations ?? [];

      setPatients(patList);
      setDoctors(docList);
      setDictations(dictList);

      if (initialPatientId && patList.some((p) => p.id === initialPatientId)) {
        setSelectedPatientId(initialPatientId);
      } else if (patList[0] && selectedPatientId === 0) {
        setSelectedPatientId(patList[0].id);
      }
      if (docList[0] && selectedDoctorId === 0) {
        setSelectedDoctorId(docList[0].id);
      }
      const latestPending = dictList.find((d) => d.reviewStatus === 'DRAFT_AI_SCRIBE');
      if (latestPending && !activeDraft) {
        populateEditorFromDraft(latestPending);
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تحميل المساعد الصوتي السريري.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialSpecialtyCode && availableSpecialties.some((s) => s.code === initialSpecialtyCode)) {
      setSelectedSpecialty(initialSpecialtyCode);
      return;
    }
    if (!availableSpecialties.some((s) => s.code === selectedSpecialty)) {
      setSelectedSpecialty(availableSpecialties[0]?.code ?? 'INTERNAL_MEDICINE');
    }
  }, [initialSpecialtyCode, enabledSpecialtyCodes]);

  useEffect(() => {
    void loadWorkspace();
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleStartRecording = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onNotify(
        isAr
          ? 'المتصفح الحالي لا يدعم التسجيل الصوتي المباشر؛ يمكنك استخدام الإملاء النصي السريري أدناه.'
          : 'Browser microphone API unavailable; use clinical text dictation below.',
        'error',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : 'audio/ogg';

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: preferredMime });
        const previewUrl = URL.createObjectURL(blob);
        setRecordedPreviewUrl(previewUrl);
        setRecordedAudioMime(preferredMime.split(';')[0]);

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result ?? '');
          const base64Part = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          setRecordedAudioBase64(base64Part);
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onNotify(
        isAr
          ? 'تعذر الوصول للميكروفون (تأكد من منح صلاحية الميكروفون أو استخدم حقل الإملاء النصي المباشر).'
          : 'Microphone permission denied; you can type or paste clinical dictation directly.',
        'error',
      );
    }
  };

  const handleStopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const clearRecordedAudio = () => {
    if (recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
    }
    setRecordedPreviewUrl(null);
    setRecordedAudioBase64(null);
    setRecordedAudioMime(null);
    setRecordingSeconds(0);
  };

  const handleGenerateSoapDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) return;
    if (!recordedAudioBase64 && dictationText.trim().length < 6) {
      onNotify(
        isAr
          ? 'يرجى تسجيل مقطع صوتي أو كتابة ملاحظات الإملاء السريري (6 أحرف على الأقل).'
          : 'Record clinical audio or enter dictation text first.',
        'error',
      );
      return;
    }

    setProcessingScribe(true);
    try {
      const res = await apiFetch<{ dictation: VoiceDictationRow }>(
        '/api/ai-engine/voice-scribe',
        {
          method: 'POST',
          body: JSON.stringify({
            patientId: selectedPatientId,
            doctorId: selectedDoctorId || null,
            specialtyCode: selectedSpecialty,
            dictationText: dictationText.trim() || undefined,
            audioBase64: recordedAudioBase64 ?? undefined,
            audioMimeType: recordedAudioMime ?? undefined,
            language,
          }),
        },
      );

      onNotify(
        isAr
          ? 'تم هيكلة الإملاء السريري إلى مسودة SOAP جاهزة لمراجعة الطبيب واعتمادها.'
          : 'Structured clinical dictation into SOAP draft pending physician sign-off.',
      );
      clearRecordedAudio();
      await loadWorkspace();
      const refreshed = res.dictation;
      const pat = patients.find((p) => p.id === refreshed.patientId);
      const doc = doctors.find((d) => d.id === refreshed.doctorId);
      populateEditorFromDraft({
        ...refreshed,
        patientName: pat?.fullName ?? '',
        patientMrn: pat?.mrn ?? '',
        doctorName: doc?.fullName ?? null,
      });
      onDataChanged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تحويل الإملاء الصوتي عبر محرك Gemini.',
        'error',
      );
    } finally {
      setProcessingScribe(false);
    }
  };

  const handleApproveAndSaveToEmr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDraft || !selectedDoctorId) {
      onNotify(
        isAr ? 'يرجى اختيار الطبيب المعتمد قبل الترحيل للسجل الطبي.' : 'Select approving doctor.',
        'error',
      );
      return;
    }

    setApprovingToEmr(true);
    try {
      await apiFetch(`/api/ai-engine/voice-scribe/${activeDraft.id}/apply-to-exam`, {
        method: 'POST',
        body: JSON.stringify({
          doctorId: selectedDoctorId,
          chiefComplaint: editChiefComplaint.trim(),
          clinicalExamination: editExam.trim(),
          clinicalAssessment: editAssessment.trim() || undefined,
          diagnosisText: editDiagnosis.trim(),
          treatmentPlan: editPlan.trim(),
          clinicalNotes: editFollowUp.trim() || undefined,
        }),
      });

      onNotify(
        isAr
          ? 'تم اعتماد المسودة بتوقيع الطبيب وترحيلها كفحص تخصصي رسمي في ملف المريض (EMR).'
          : 'Approved SOAP draft and saved to patient Specialty EMR.',
      );
      setActiveDraft(null);
      await loadWorkspace();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر اعتماد المسودة في ملف المريض.', 'error');
    } finally {
      setApprovingToEmr(false);
    }
  };

  const formatTimer = (sec: number) => {
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  if (loading) {
    return (
      <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
        {isAr ? 'جاري تهيئة المساعد الصوتي السريري (HAKEEM Voice Scribe)...' : 'Loading HAKEEM Voice Clinical Scribe...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Safety Governance Banner */}
      <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
        <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong>
            {isAr ? 'ضوابط المساعد الصوتي السريري:' : 'Voice Clinical Scribe Safety:'}
          </strong>{' '}
          {isAr
            ? 'يتم تجريد بيانات هوية المريض قبل معالجة الصوت أو النص على الخادم (store: false)، وتُحفظ المخرجات كمسودة أولية (DRAFT_AI_SCRIBE) لا تدخل السجل الطبي الرسمي إلا بعد مراجعة وتعديل واعتماد الطبيب المعالج.'
            : 'Direct patient PII is stripped server-side (store: false). Outputs remain DRAFT_AI_SCRIBE until edited and signed off by the treating physician.'}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Audio Recorder & Clinical Dictation Studio (5 cols) */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? '01. تسجيل أو إملاء الملاحظات السريرية'
                  : '01. Voice & Text Clinical Dictation'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'تحدث بالعربية أو الإنجليزية أو أدخل نص الإملاء السريع لهيكلته تلقائياً إلى حقول SOAP'
                  : 'Record physician audio or dictate clinical findings to structure into SOAP fields'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              aria-label={isAr ? 'تحديث سجل الإملاء' : 'Refresh dictations'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <form onSubmit={handleGenerateSoapDraft} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="scribe-patient-select" className="block font-semibold mb-1">
                  {isAr ? 'ملف المريض' : 'Patient Record'}
                </label>
                <select
                  id="scribe-patient-select"
                  value={selectedPatientId}
                  onChange={(e) => setSelectedPatientId(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} · {p.mrn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="scribe-specialty-select" className="block font-semibold mb-1">
                  {isAr ? 'التخصص الطبي' : 'Medical Specialty'}
                </label>
                <select
                  id="scribe-specialty-select"
                  value={selectedSpecialty}
                  disabled={availableSpecialties.length === 1}
                  onChange={(e) => setSelectedSpecialty(e.target.value as MedicalSpecialtyCode)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-90"
                >
                  {availableSpecialties.map((sp) => (
                    <option key={sp.code} value={sp.code}>
                      {isAr ? sp.nameAr : sp.nameEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="scribe-doctor-select" className="block font-semibold mb-1">
                {isAr ? 'الطبيب المعالج المعتمد' : 'Approving Physician'}
              </label>
              <select
                id="scribe-doctor-select"
                value={selectedDoctorId}
                onChange={(e) => setSelectedDoctorId(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </div>

            {/* Browser Microphone Recorder Box */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isAr ? 'التسجيل الصوتي المباشر (MediaRecorder)' : 'Microphone Voice Capture'}
                </span>
                <span className="font-mono tabular-nums font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                  {formatTimer(recordingSeconds)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isRecording ? (
                  <button
                    type="button"
                    disabled={!canWriteEmr || !canUseAi}
                    onClick={() => void handleStartRecording()}
                    className="h-9 px-3.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>{isAr ? 'بدء التسجيل الصوتي' : 'Start Recording'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopRecording}
                    className="h-9 px-3.5 rounded-lg bg-[#DC5252] hover:bg-red-700 text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إيقاف التسجيل' : 'Stop Recording'}</span>
                  </button>
                )}

                {recordedPreviewUrl && (
                  <button
                    type="button"
                    onClick={clearRecordedAudio}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isAr ? 'مسح التسجيل' : 'Clear Audio'}</span>
                  </button>
                )}
              </div>

              {recordedPreviewUrl && (
                <audio controls src={recordedPreviewUrl} className="w-full h-9 mt-1" />
              )}
            </div>

            {/* Text Dictation Fallback + Quick Sample Loader */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="scribe-dictation-textarea" className="font-semibold">
                  {isAr
                    ? 'نص الإملاء السريري للطبيب (أو ملاحظات مرافقة للتسجيل)'
                    : 'Clinical Dictation Transcript / Notes'}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setDictationText(
                      SAMPLE_CLINICAL_DICTATIONS[selectedSpecialty] ??
                        SAMPLE_CLINICAL_DICTATIONS.INTERNAL_MEDICINE,
                    )
                  }
                  className="text-[11px] font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:underline"
                >
                  {isAr ? 'إدراج نموذج إملاء سريري للتجربة' : 'Insert Sample Dictation'}
                </button>
              </div>
              <textarea
                id="scribe-dictation-textarea"
                rows={5}
                value={dictationText}
                onChange={(e) => setDictationText(e.target.value)}
                placeholder={
                  isAr
                    ? 'أملِ أو اكتب ملاحظات الكشف بحرية: الشكوى، العلامات والفحص السريري، الانطباع التشخيصي، والخطة المقترحة...'
                    : 'Dictate or type clinical encounter findings freely...'
                }
                className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 leading-relaxed"
              />
            </div>

            <button
              type="submit"
              disabled={processingScribe || !canWriteEmr || !canUseAi || !selectedPatientId}
              className="w-full h-10 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5 text-[#4DB7BD]" />
              <span>
                {processingScribe
                  ? isAr
                    ? 'جاري هيكلة الإملاء السريري عبر HAKEEM AI...'
                    : 'Structuring SOAP via HAKEEM AI...'
                  : isAr
                  ? 'تحويل الإملاء إلى مسودة SOAP سريرية مهيكلة'
                  : 'Generate Structured Clinical SOAP Draft'}
              </span>
            </button>
          </form>
        </section>

        {/* Right: Structured SOAP Physician Review Editor & Recent Dictations (7 cols) */}
        <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? '02. مراجعة وتعديل مسودة SOAP واعتمادها في الملف الطبي (EMR)'
                : '02. Physician SOAP Review & 1-Click Specialty EMR Sign-Off'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'راجع الحقول المهيكلة وعدّل أي تفاصيل سريرية قبل اعتمادها كفحص تخصصي موثق'
                : 'Verify and edit structured SOAP fields before committing to Specialty Examinations'}
            </p>
          </div>

          {activeDraft ? (
            <form onSubmit={handleApproveAndSaveToEmr} className="space-y-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {activeDraft.patientName} ({activeDraft.patientMrn})
                  </span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="font-mono">{activeDraft.specialtyCode}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="font-mono tabular-nums">
                    Confidence: {Math.round(Number(activeDraft.confidenceScore || 0.84) * 100)}%
                  </span>
                </div>
                <span className="font-semibold text-[#E6A23C]">
                  {activeDraft.reviewStatus === 'APPROVED_TO_EMR'
                    ? isAr
                      ? 'معتمد ومرحل لـ EMR'
                      : 'Approved to EMR'
                    : isAr
                    ? 'مسودة كاتب صوتي AI — بانتظار توقيع الطبيب'
                    : 'AI Scribe Draft — Pending Doctor Sign-Off'}
                </span>
              </div>

              {activeDraft.structuredSoapJson.missingClinicalDetails?.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70">
                  <strong className="block text-amber-900 dark:text-amber-300 mb-1">
                    {isAr
                      ? 'تفاصيل سريرية لم ترد في الإملاء يُنصح بالتحقق منها:'
                      : 'Unmentioned Clinical Details to Verify:'}
                  </strong>
                  <div className="text-amber-800 dark:text-amber-200 space-y-0.5">
                    {activeDraft.structuredSoapJson.missingClinicalDetails.map((item, i) => (
                      <div key={i}>• {item}</div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    {isAr ? 'الشكوى الرئيسية (Chief Complaint)' : 'Chief Complaint'}
                  </label>
                  <input
                    type="text"
                    required
                    value={editChiefComplaint}
                    onChange={(e) => setEditChiefComplaint(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {isAr ? 'التشخيص السريري المعتمد' : 'Clinical Diagnosis'}
                  </label>
                  <input
                    type="text"
                    required
                    value={editDiagnosis}
                    onChange={(e) => setEditDiagnosis(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {isAr
                    ? 'التاريخ المرضي والفحص السريري (History & Examination)'
                    : 'Present Illness & Clinical Examination'}
                </label>
                <textarea
                  rows={3}
                  required
                  value={editExam}
                  onChange={(e) => setEditExam(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    {isAr ? 'التقييم السريري (Assessment)' : 'Clinical Assessment'}
                  </label>
                  <textarea
                    rows={2}
                    value={editAssessment}
                    onChange={(e) => setEditAssessment(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {isAr ? 'الخطة العلاجية (Treatment Plan)' : 'Treatment Plan'}
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={editPlan}
                    onChange={(e) => setEditPlan(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {isAr ? 'تعليمات المتابعة والملاحظات' : 'Follow-up Instructions'}
                </label>
                <input
                  type="text"
                  value={editFollowUp}
                  onChange={(e) => setEditFollowUp(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {canWriteEmr && activeDraft.reviewStatus !== 'APPROVED_TO_EMR' && (
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={approvingToEmr}
                    className="h-10 px-4 rounded-lg bg-[#22A06B] hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <FileCheck2 className="w-4 h-4" />
                    <span>
                      {approvingToEmr
                        ? isAr
                          ? 'جاري الاعتماد والترحيل...'
                          : 'Approving...'
                        : isAr
                        ? 'اعتماد الطبيب وترحيل للفحص التخصصي (EMR)'
                        : 'Approve & Commit to Specialty EMR'}
                    </span>
                  </button>
                </div>
              )}
            </form>
          ) : (
            <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              {isAr
                ? 'سجّل أو أملِ ملاحظات الكشف في اللوحة المجاورة لتوليد مسودة SOAP مهيكلة للمراجعة والاعتماد.'
                : 'Record or dictate clinical notes on the left to generate a structured SOAP draft.'}
            </div>
          )}

          {/* History of Voice Scribe Dictations */}
          {dictations.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                {isAr ? 'سجل جلسات الإملاء السريري الأخيرة' : 'Recent Voice Scribe Sessions'} (
                <span className="font-mono tabular-nums">{dictations.length}</span>)
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                {dictations.map((d) => {
                  const approved = d.reviewStatus === 'APPROVED_TO_EMR';
                  return (
                    <div
                      key={d.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {d.patientName} · <span className="font-mono">{d.specialtyCode}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-md">
                          {d.structuredSoapJson.chiefComplaint || d.rawTranscriptText}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {approved ? (
                          <span className="text-[#22A06B] font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'مرحل لـ EMR' : 'In EMR'}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => populateEditorFromDraft(d)}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {isAr ? 'مراجعة واعتماد' : 'Review'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
