import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  PackagePlus,
  Pill,
  Plus,
  ScanLine,
  ShieldAlert,
  Stethoscope,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { formatLabStatusAr } from '../utils/clinicalLogic';
import { formatMoney } from '../utils/exportHelpers';

interface PharmacyAndLabsViewProps {
  initialSection: 'pharmacy' | 'labs';
  currency: string;
  canWritePharmacy: boolean;
  canWriteLabs: boolean;
  canUseAi?: boolean;
  onOpenSpecialtyImagingAi?: (patientId: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface PharmacistAiCheckResponse {
  prescriptionId: number;
  dispenseClearance:
    | 'CLEARED_TO_DISPENSE'
    | 'CAUTION_COUNSELING_REQUIRED'
    | 'HOLD_CONTACT_PRESCRIBER';
  hasCriticalContraindication: boolean;
  pharmacistAiReview: {
    overallSummary: string;
    interactionWarnings: string[];
    patientCounselingTips: string[];
  };
}

interface LabOrRadAiInterpretationResponse {
  orderType: 'LAB' | 'RADIOLOGY';
  orderId: number | null;
  patientId: number | null;
  title: string;
  interpretation: {
    clinicalSummary: string;
    isCriticalOrAbnormal: boolean;
    keyFindings: Array<{
      parameter: string;
      status: 'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL';
      clinicalMeaning: string;
    }>;
    suggestedFollowUpDiagnosis: {
      diagnosisText: string;
      icd10Code: string;
    };
    medicationAdjustmentAlerts: string[];
    recommendedNextActions: string[];
    uncertaintyDisclaimer: string;
  };
}

export function PharmacyAndLabsView({
  initialSection,
  currency,
  canWritePharmacy,
  canWriteLabs,
  canUseAi = true,
  onOpenSpecialtyImagingAi,
  onNotify,
}: PharmacyAndLabsViewProps) {
  const [tab, setTab] = useState<'pharmacy' | 'prescriptions' | 'labs'>(
    initialSection === 'labs' ? 'labs' : 'pharmacy',
  );

  useEffect(() => {
    setTab(initialSection === 'labs' ? 'labs' : 'pharmacy');
  }, [initialSection]);

  const [medications, setMedications] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [labOrders, setLabOrders] = useState<any[]>([]);
  const [radOrders, setRadOrders] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [showMedModal, setShowMedModal] = useState(false);
  const [medForm, setMedForm] = useState({
    name: '',
    activeIngredient: '',
    concentration: '500 mg',
    category: 'مضادات حيوية',
    manufacturer: '',
    purchasePrice: 60,
    sellingPrice: 90,
    reorderLevel: 15,
    initialQuantity: 40,
    expiryDate: '2028-06-30',
  });

  const [showOrderModal, setShowOrderModal] = useState(false);
  const [orderForm, setOrderForm] = useState({
    orderType: 'LAB',
    patientId: 0,
    doctorId: 0,
    testName: '',
    category: 'تحاليل الدم',
    priority: 'NORMAL',
    modality: 'X-Ray (أشعة عادية)',
    bodyRegion: 'الصدر',
  });

  const [resultModalOrder, setResultModalOrder] = useState<{
    id: number;
    type: 'LAB' | 'RADIOLOGY';
    title: string;
    patientId?: number;
  } | null>(null);
  const [resultText, setResultText] = useState('');
  const [resultStatus, setResultStatus] = useState('COMPLETED');
  const [isAbnormal, setIsAbnormal] = useState(false);

  // Pharmacist AI Safety Check & Lab/Radiology AI Interpretation States
  const [checkingRxId, setCheckingRxId] = useState<number | null>(null);
  const [rxSafetyChecks, setRxSafetyChecks] = useState<Record<number, PharmacistAiCheckResponse>>(
    {},
  );
  const [interpretingKey, setInterpretingKey] = useState<string | null>(null);
  const [orderInterpretations, setOrderInterpretations] = useState<
    Record<string, LabOrRadAiInterpretationResponse>
  >({});
  const [modalInterpretation, setModalInterpretation] =
    useState<LabOrRadAiInterpretationResponse | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [pharm, labs, pats, dir] = await Promise.all([
        apiFetch<any>('/api/pharmacy/overview').catch(() => ({
          medications: [],
          prescriptions: [],
          movements: [],
        })),
        apiFetch<any>('/api/labs').catch(() => ({ labOrders: [], radiologyOrders: [] })),
        apiFetch<{ patients: any[] }>('/api/patients?pageSize=50').catch(() => ({ patients: [] })),
        apiFetch<{ doctors: any[] }>('/api/directory').catch(() => ({ doctors: [] })),
      ]);

      setMedications(pharm.medications ?? []);
      setPrescriptions(pharm.prescriptions ?? []);
      setMovements(pharm.movements ?? []);
      setLabOrders(labs.labOrders ?? []);
      setRadOrders(labs.radiologyOrders ?? []);
      setPatients(pats.patients ?? []);
      setDoctors(dir.doctors ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleAddMedication = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/pharmacy/medications', {
        method: 'POST',
        body: JSON.stringify(medForm),
      });
      onNotify('تم إضافة الصنف الدوائي وتحديث رصيد الصيدلية.');
      setShowMedModal(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إضافة الدواء.', 'error');
    }
  };

  const handleQuickStockAdjust = async (medicationId: number, movementType: 'IN' | 'OUT') => {
    try {
      await apiFetch('/api/pharmacy/stock-adjust', {
        method: 'POST',
        body: JSON.stringify({
          medicationId,
          movementType,
          quantity: 10,
          reason: movementType === 'IN' ? 'توريد دفعة للصيدلية (+10)' : 'صرف تشغيلي (-10)',
        }),
      });
      onNotify('تم تحديث رصيد المخزون وتسجيل الحركة بنجاح.');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحديث المخزون.', 'error');
    }
  };

  const handleDispenseRx = async (rxId: number) => {
    try {
      await apiFetch(`/api/pharmacy/prescriptions/${rxId}/dispense`, {
        method: 'POST',
      });
      onNotify('تم صرف الوصفة الطبية وخصم الكميات المتاحة من المخزون.');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر صرف الوصفة.', 'error');
    }
  };

  const handleCreateLabOrRadOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/labs/orders', {
        method: 'POST',
        body: JSON.stringify({
          ...orderForm,
          patientId: Number(orderForm.patientId || patients[0]?.id),
          doctorId: Number(orderForm.doctorId || doctors[0]?.id),
        }),
      });
      onNotify('تم إرسال طلب الفحص الطبي بنجاح.');
      setShowOrderModal(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إنشاء الطلب.', 'error');
    }
  };

  const handleSaveResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resultModalOrder) return;
    try {
      await apiFetch(`/api/labs/orders/${resultModalOrder.id}/result`, {
        method: 'PATCH',
        body: JSON.stringify({
          orderType: resultModalOrder.type,
          status: resultStatus,
          resultText,
          isAbnormal,
        }),
      });
      onNotify('تم حفظ نتيجة الفحص وربطها بملف المريض.');
      setResultModalOrder(null);
      setResultText('');
      setModalInterpretation(null);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ النتيجة.', 'error');
    }
  };

  const handleRunPharmacistRxCheck = async (rxId: number) => {
    setCheckingRxId(rxId);
    try {
      const res = await apiFetch<PharmacistAiCheckResponse>(
        '/api/ai-engine/specialty-suite/pharmacist-rx-check',
        {
          method: 'POST',
          body: JSON.stringify({ prescriptionId: rxId, language: 'ar' }),
        },
      );
      setRxSafetyChecks((prev) => ({ ...prev, [rxId]: res }));
      onNotify('اكتمل فحص سلامة وتداخلات الوصفة بالذكاء الاصطناعي.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر فحص الوصفة بالذكاء الاصطناعي.',
        'error',
      );
    } finally {
      setCheckingRxId(null);
    }
  };

  const handleInterpretLabOrRad = async (params: {
    key: string;
    orderType: 'LAB' | 'RADIOLOGY';
    orderId: number;
    patientId?: number;
    title: string;
    rawText?: string;
    inModal?: boolean;
  }) => {
    setInterpretingKey(params.key);
    try {
      const res = await apiFetch<LabOrRadAiInterpretationResponse>(
        '/api/ai-engine/specialty-suite/interpret-lab-or-rad',
        {
          method: 'POST',
          body: JSON.stringify({
            orderType: params.orderType,
            orderId: params.orderId,
            patientId: params.patientId ?? null,
            testOrStudyTitle: params.title,
            rawResultOrReportText: params.rawText,
            language: 'ar',
          }),
        },
      );
      if (params.inModal) {
        setModalInterpretation(res);
        if (res.interpretation.isCriticalOrAbnormal) {
          setIsAbnormal(true);
        }
      } else {
        setOrderInterpretations((prev) => ({ ...prev, [params.key]: res }));
      }
      onNotify('تم توليد التفسير السريري واقتراح المتابعة بالذكاء الاصطناعي.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تفسير نتيجة الفحص بالذكاء الاصطناعي.',
        'error',
      );
    } finally {
      setInterpretingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">
            الصيدلية والوصفات والمختبر والأشعة
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            مراقبة مخزون الأدوية وصرف الوصفات وتتبع نتائج التحاليل والأشعة التشخيصية
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canWritePharmacy && tab === 'pharmacy' && (
            <button
              type="button"
              onClick={() => setShowMedModal(true)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white inline-flex items-center gap-1.5"
            >
              <PackagePlus className="w-4 h-4" />
              <span>إضافة دواء للمخزون</span>
            </button>
          )}
          {canWriteLabs && tab === 'labs' && (
            <button
              type="button"
              onClick={() => {
                setOrderForm((prev) => ({
                  ...prev,
                  patientId: patients[0]?.id ?? 0,
                  doctorId: doctors[0]?.id ?? 0,
                }));
                setShowOrderModal(true);
              }}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>طلب تحليل أو أشعة</span>
            </button>
          )}
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl max-w-full overflow-x-auto no-scrollbar w-fit text-xs">
        {[
          { id: 'pharmacy', label: `مخزون الصيدلية (${medications.length})` },
          { id: 'prescriptions', label: `صرف الوصفات (${prescriptions.length})` },
          { id: 'labs', label: `التحاليل والأشعة (${labOrders.length + radOrders.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`min-h-10 px-4 py-2 rounded-lg font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">جاري تحميل البيانات...</div>
      ) : (
        <>
          {tab === 'pharmacy' && (
            <div className="space-y-5">
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                {medications.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      لا توجد أصناف دوائية مسجلة في مخزون الصيدلية بعد.
                    </p>
                    {canWritePharmacy && (
                      <button
                        type="button"
                        onClick={() => setShowMedModal(true)}
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                      >
                        إضافة أول صنف دوائي
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Mobile Medication Cards (< 768px) */}
                    <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                      {medications.map((m) => (
                        <div key={m.id} className="p-4 space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-sm text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                <Pill className="w-3.5 h-3.5 text-[#4DB7BD] shrink-0" />
                                <span>{m.name}</span>
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                {m.activeIngredient} {m.concentration ? `· ${m.concentration}` : ''} · {m.category}
                              </div>
                            </div>
                            <span className="bidi-ltr font-mono tabular-nums font-semibold text-[#173D5A] dark:text-white shrink-0">
                              {formatMoney(m.sellingPrice, currency)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-xs">
                            <span
                              className={`font-mono tabular-nums font-bold ${
                                m.isLowStock ? 'text-[#DC5252]' : 'text-[#22A06B]'
                              }`}
                            >
                              الرصيد: {m.quantityAvailable} علبة {m.isLowStock ? '(نقص مخزون)' : ''}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              صلاحية: <span className="bidi-ltr font-mono">{m.earliestExpiry || '-'}</span>
                            </span>
                          </div>

                          {canWritePharmacy && (
                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleQuickStockAdjust(m.id, 'IN')}
                                className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold"
                              >
                                <span className="bidi-ltr font-mono">+10</span> توريد
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickStockAdjust(m.id, 'OUT')}
                                className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold"
                              >
                                <span className="bidi-ltr font-mono">-10</span> صرف
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Desktop Inventory Table (>= 768px) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500">
                            <th className="py-3 px-4 text-start">الدواء والمادة الفعالة</th>
                            <th className="py-3 px-4 text-start">التصنيف</th>
                            <th className="py-3 px-4 text-start">سعر البيع</th>
                            <th className="py-3 px-4 text-start">الكمية المتاحة</th>
                            <th className="py-3 px-4 text-start">أقرب صلاحية</th>
                            {canWritePharmacy && <th className="py-3 px-4 text-end">حركة مخزون سريعة</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {medications.map((m) => (
                            <tr key={m.id}>
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                  <Pill className="w-3.5 h-3.5 text-[#4DB7BD]" />
                                  {m.name}
                                </div>
                                <div className="text-slate-500">
                                  {m.activeIngredient} {m.concentration ? `· ${m.concentration}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{m.category}</td>
                              <td className="py-3 px-4 font-mono tabular-nums">
                                <span className="bidi-ltr">{formatMoney(m.sellingPrice, currency)}</span>
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums font-bold">
                                <span className={m.isLowStock ? 'text-[#DC5252]' : 'text-[#22A06B]'}>
                                  {m.quantityAvailable} علبة {m.isLowStock ? '(نقص مخزون)' : ''}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                                <span className="bidi-ltr">{m.earliestExpiry || '-'}</span>
                              </td>
                              {canWritePharmacy && (
                                <td className="py-3 px-4 text-end">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleQuickStockAdjust(m.id, 'IN')}
                                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                                    >
                                      <span className="bidi-ltr font-mono">+10</span> توريد
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleQuickStockAdjust(m.id, 'OUT')}
                                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                                    >
                                      <span className="bidi-ltr font-mono">-10</span> صرف
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              {/* Recent Stock Movements */}
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-bold text-[#173D5A] dark:text-white mb-3">سجل حركات المخزون الأخيرة</h2>
                {movements.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 text-center">لا توجد حركات مخزنية مسجلة بعد.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {movements.slice(0, 6).map((mv) => (
                      <div key={mv.id} className="py-2 flex items-center justify-between gap-2">
                        <span>
                          <span className="font-semibold">{mv.medicationName}</span> — {mv.reason}
                        </span>
                        <span
                          className={`bidi-ltr font-mono tabular-nums font-bold shrink-0 ${
                            mv.movementType === 'IN' ? 'text-[#22A06B]' : 'text-[#E6A23C]'
                          }`}
                        >
                          {mv.movementType === 'IN' ? `+${mv.quantity}` : `-${mv.quantity}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'prescriptions' && (
            <div className="space-y-4">
              {prescriptions.length === 0 ? (
                <div className="p-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد وصفات طبية صادرة بانتظار الصرف حالياً.
                </div>
              ) : (
                prescriptions.map((rx) => {
                  const safetyCheck = rxSafetyChecks[rx.id];
                  const isCheckingThis = checkingRxId === rx.id;
                  return (
                    <div
                      key={rx.id}
                      className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                            وصفة <span className="bidi-ltr font-mono">#{rx.id}</span> — {rx.patientName} (
                            <span className="bidi-ltr font-mono">{rx.patientMrn}</span>)
                          </h3>
                          <p className="text-xs text-slate-500">الطبيب: {rx.doctorName}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {canUseAi && (
                            <button
                              type="button"
                              disabled={isCheckingThis}
                              onClick={() => void handleRunPharmacistRxCheck(rx.id)}
                              className="min-h-10 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-55 whitespace-nowrap"
                            >
                              <Stethoscope className="w-3.5 h-3.5 text-[#4DB7BD]" />
                              <span>
                                {isCheckingThis
                                  ? 'جاري فحص التداخلات AI...'
                                  : 'فحص سلامة وتداخلات الوصفة AI'}
                              </span>
                            </button>
                          )}

                          {rx.status === 'DISPENSED' ? (
                            <span className="text-xs font-semibold text-[#22A06B] inline-flex items-center gap-1">
                              <CheckCircle2 className="w-4 h-4" />
                              تم الصرف من الصيدلية
                            </span>
                          ) : (
                            canWritePharmacy && (
                              <button
                                type="button"
                                onClick={() => handleDispenseRx(rx.id)}
                                className="min-h-10 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#22A06B] text-white whitespace-nowrap"
                              >
                                صرف الوصفة وخصم المخزون
                              </button>
                            )
                          )}
                        </div>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {rx.items.map((it: any) => (
                          <div key={it.id} className="py-1.5 flex flex-wrap justify-between gap-2">
                            <span className="font-medium">{it.medicationName}</span>
                            <span className="text-slate-500">
                              {it.dosage} · {it.frequency} · {it.duration}
                            </span>
                          </div>
                        ))}
                      </div>

                      {safetyCheck && (
                        <div
                          className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                            safetyCheck.dispenseClearance === 'HOLD_CONTACT_PRESCRIBER'
                              ? 'border-red-300 dark:border-red-900 bg-red-50/50 dark:bg-red-950/30'
                              : safetyCheck.dispenseClearance === 'CAUTION_COUNSELING_REQUIRED'
                              ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/25'
                              : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/25'
                          }`}
                        >
                          <div className="font-bold flex items-center gap-1.5">
                            {safetyCheck.dispenseClearance === 'HOLD_CONTACT_PRESCRIBER' ? (
                              <>
                                <ShieldAlert className="w-4 h-4 text-[#DC2626] shrink-0" />
                                <span className="text-[#DC2626]">
                                  تنبيه صيدلاني حرج — يوصى بمراجعة الطبيب الواصف قبل الصرف
                                </span>
                              </>
                            ) : safetyCheck.dispenseClearance === 'CAUTION_COUNSELING_REQUIRED' ? (
                              <>
                                <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
                                <span className="text-[#D97706]">
                                  مسموح بالصرف مع تنبيه وإرشاد صيدلاني للمريض
                                </span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                                <span className="text-[#16A34A]">
                                  آمنة للصرف — لا توجد تعارضات دوائية أو حساسية مسجلة
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-slate-800 dark:text-slate-200">
                            {safetyCheck.pharmacistAiReview.overallSummary}
                          </p>
                          {safetyCheck.pharmacistAiReview.interactionWarnings.length > 0 && (
                            <ul className="space-y-0.5 text-red-800 dark:text-red-300 font-medium">
                              {safetyCheck.pharmacistAiReview.interactionWarnings.map((w, idx) => (
                                <li key={idx}>• {w}</li>
                              ))}
                            </ul>
                          )}
                          {safetyCheck.pharmacistAiReview.patientCounselingTips.length > 0 && (
                            <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 text-slate-700 dark:text-slate-300 space-y-0.5">
                              <div className="font-semibold">إرشادات الاستخدام للمريض:</div>
                              {safetyCheck.pharmacistAiReview.patientCounselingTips.map((tip, idx) => (
                                <div key={idx}>• {tip}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'labs' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#4DB7BD]" />
                  <span>طلبات التحاليل الطبية</span>
                </h2>
                {labOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">لا توجد طلبات تحاليل مسجلة حالياً.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {labOrders.map((l) => {
                      const interpKey = `LAB-${l.id}`;
                      const interp = orderInterpretations[interpKey];
                      const hasRecordedResults = Array.isArray(l.results) && l.results.length > 0;
                      return (
                        <div key={l.id} className="py-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">{l.testName}</span>
                            <span
                              className={`font-semibold shrink-0 ${
                                l.status === 'COMPLETED' || l.status === 'REVIEWED'
                                  ? 'text-[#22A06B]'
                                  : 'text-[#4DB7BD]'
                              }`}
                            >
                              {formatLabStatusAr(l.status)}
                            </span>
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            المريض: {l.patientName} · الطبيب: {l.doctorName}
                          </div>
                          {l.results?.map((r: any) => (
                            <div key={r.id} className="p-2 rounded bg-slate-50 dark:bg-slate-800 font-mono">
                              النتيجة: {r.resultSummary}
                            </div>
                          ))}

                          <div className="flex flex-wrap items-center gap-3 pt-0.5">
                            {canWriteLabs && (
                              <button
                                type="button"
                                onClick={() => {
                                  setModalInterpretation(null);
                                  setResultText(l.results?.[0]?.resultSummary ?? '');
                                  setResultModalOrder({
                                    id: l.id,
                                    type: 'LAB',
                                    title: l.testName,
                                    patientId: l.patientId,
                                  });
                                  setResultStatus('COMPLETED');
                                }}
                                className="text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:underline"
                              >
                                رفع / تحديث النتيجة والحالة
                              </button>
                            )}

                            {canUseAi && hasRecordedResults && (
                              <button
                                type="button"
                                disabled={interpretingKey === interpKey}
                                onClick={() =>
                                  void handleInterpretLabOrRad({
                                    key: interpKey,
                                    orderType: 'LAB',
                                    orderId: l.id,
                                    patientId: l.patientId,
                                    title: l.testName,
                                  })
                                }
                                className="text-xs font-semibold text-[#16A34A] dark:text-emerald-400 hover:underline disabled:opacity-55"
                              >
                                {interpretingKey === interpKey
                                  ? 'جاري تفسير النتيجة AI...'
                                  : 'تفسير النتيجة بالذكاء الاصطناعي'}
                              </button>
                            )}
                          </div>

                          {interp && (
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                              <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                                التفسير السريري للنتيجة AI:{' '}
                                {interp.interpretation.isCriticalOrAbnormal ? (
                                  <span className="text-[#DC2626]">(قيم غير طبيعية تحتاج متابعة)</span>
                                ) : (
                                  <span className="text-[#16A34A]">(ضمن الحدود المتوقعة)</span>
                                )}
                              </div>
                              <p className="text-slate-800 dark:text-slate-200">
                                {interp.interpretation.clinicalSummary}
                              </p>
                              {interp.interpretation.suggestedFollowUpDiagnosis.diagnosisText && (
                                <div className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                                  الارتباط التشخيصي:{' '}
                                  {interp.interpretation.suggestedFollowUpDiagnosis.diagnosisText} (
                                  {interp.interpretation.suggestedFollowUpDiagnosis.icd10Code})
                                </div>
                              )}
                              {interp.interpretation.recommendedNextActions.map((act, idx) => (
                                <div key={idx} className="text-slate-700 dark:text-slate-300">
                                  • {act}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white">طلبات الأشعة التشخيصية</h2>
                {radOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">لا توجد طلبات أشعة تشخيصية حالياً.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {radOrders.map((r) => {
                      const interpKey = `RAD-${r.id}`;
                      const interp = orderInterpretations[interpKey];
                      return (
                        <div key={r.id} className="py-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {r.modality} — {r.bodyRegion}
                            </span>
                            <span
                              className={`font-semibold shrink-0 ${
                                r.status === 'COMPLETED' || r.status === 'REVIEWED'
                                  ? 'text-[#22A06B]'
                                  : 'text-[#4DB7BD]'
                              }`}
                            >
                              {formatLabStatusAr(r.status)}
                            </span>
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            المريض: {r.patientName} · الطبيب: {r.doctorName}
                          </div>
                          {r.reportText && (
                            <div className="p-2 rounded bg-slate-50 dark:bg-slate-800">{r.reportText}</div>
                          )}

                          <div className="flex flex-wrap items-center gap-3 pt-0.5">
                            {canWriteLabs && (
                              <button
                                type="button"
                                onClick={() => {
                                  setModalInterpretation(null);
                                  setResultText(r.reportText ?? '');
                                  setResultModalOrder({
                                    id: r.id,
                                    type: 'RADIOLOGY',
                                    title: `${r.modality} - ${r.bodyRegion}`,
                                    patientId: r.patientId,
                                  });
                                  setResultStatus('REVIEWED');
                                }}
                                className="text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:underline"
                              >
                                كتابة التقرير وتحديث الحالة
                              </button>
                            )}

                            {canUseAi && r.reportText && (
                              <button
                                type="button"
                                disabled={interpretingKey === interpKey}
                                onClick={() =>
                                  void handleInterpretLabOrRad({
                                    key: interpKey,
                                    orderType: 'RADIOLOGY',
                                    orderId: r.id,
                                    patientId: r.patientId,
                                    title: `${r.modality} - ${r.bodyRegion}`,
                                  })
                                }
                                className="text-xs font-semibold text-[#16A34A] dark:text-emerald-400 hover:underline disabled:opacity-55"
                              >
                                {interpretingKey === interpKey
                                  ? 'جاري تحليل التقرير AI...'
                                  : 'تفسير التقرير بالذكاء الاصطناعي'}
                              </button>
                            )}

                            {canUseAi && onOpenSpecialtyImagingAi && r.patientId && (
                              <button
                                type="button"
                                onClick={() => onOpenSpecialtyImagingAi(r.patientId)}
                                className="text-xs font-semibold text-[#173D5A] dark:text-white inline-flex items-center gap-1 hover:underline"
                              >
                                <ScanLine className="w-3.5 h-3.5 text-[#4DB7BD]" />
                                <span>قراءة وفحص الأشعة AI</span>
                              </button>
                            )}
                          </div>

                          {interp && (
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                              <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                                خلاصة التقرير الإشعاعي AI:
                              </div>
                              <p className="text-slate-800 dark:text-slate-200">
                                {interp.interpretation.clinicalSummary}
                              </p>
                              {interp.interpretation.recommendedNextActions.map((act, idx) => (
                                <div key={idx} className="text-slate-700 dark:text-slate-300">
                                  • {act}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal: Add Medication */}
      {showMedModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="إضافة صنف دوائي"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">إضافة دواء جديد للصيدلية</h2>
              <button
                type="button"
                aria-label="إغلاق نافذة الدواء"
                onClick={() => setShowMedModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddMedication} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="med-name" className="block font-semibold mb-1">اسم الدواء التجاري *</label>
                  <input
                    id="med-name"
                    type="text"
                    required
                    value={medForm.name}
                    onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="med-ing" className="block font-semibold mb-1">المادة الفعالة *</label>
                  <input
                    id="med-ing"
                    type="text"
                    required
                    value={medForm.activeIngredient}
                    onChange={(e) => setMedForm({ ...medForm, activeIngredient: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="med-buy" className="block font-semibold mb-1">سعر الشراء</label>
                  <input
                    id="med-buy"
                    type="number"
                    value={medForm.purchasePrice}
                    onChange={(e) => setMedForm({ ...medForm, purchasePrice: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="med-sell" className="block font-semibold mb-1">سعر البيع</label>
                  <input
                    id="med-sell"
                    type="number"
                    value={medForm.sellingPrice}
                    onChange={(e) => setMedForm({ ...medForm, sellingPrice: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="med-qty" className="block font-semibold mb-1">الكمية الافتتاحية</label>
                  <input
                    id="med-qty"
                    type="number"
                    value={medForm.initialQuantity}
                    onChange={(e) => setMedForm({ ...medForm, initialQuantity: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="med-cat" className="block font-semibold mb-1">التصنيف</label>
                  <input
                    id="med-cat"
                    type="text"
                    value={medForm.category}
                    onChange={(e) => setMedForm({ ...medForm, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="med-exp" className="block font-semibold mb-1">تاريخ انتهاء الصلاحية</label>
                  <input
                    id="med-exp"
                    type="date"
                    value={medForm.expiryDate}
                    onChange={(e) => setMedForm({ ...medForm, expiryDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowMedModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                >
                  حفظ الصنف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Order Lab or Radiology */}
      {showOrderModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="طلب فحص مخبري أو أشعة"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 text-xs">
            <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">طلب تحليل أو أشعة جديدة</h2>
            <form onSubmit={handleCreateLabOrRadOrder} className="space-y-3">
              <div>
                <label htmlFor="ord-type" className="block font-semibold mb-1">نوع الطلب</label>
                <select
                  id="ord-type"
                  value={orderForm.orderType}
                  onChange={(e) => setOrderForm({ ...orderForm, orderType: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="LAB">تحليل مخبري (Laboratory)</option>
                  <option value="RADIOLOGY">أشعة تشخيصية (Radiology)</option>
                </select>
              </div>
              <div>
                <label htmlFor="ord-pat" className="block font-semibold mb-1">المريض</label>
                <select
                  id="ord-pat"
                  value={orderForm.patientId}
                  onChange={(e) => setOrderForm({ ...orderForm, patientId: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </div>
              {orderForm.orderType === 'LAB' ? (
                <div>
                  <label htmlFor="ord-test" className="block font-semibold mb-1">اسم التحليل المطلوب *</label>
                  <input
                    id="ord-test"
                    type="text"
                    required
                    value={orderForm.testName}
                    onChange={(e) => setOrderForm({ ...orderForm, testName: e.target.value })}
                    placeholder="مثال: وظائف كبد وكلى كاملة"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="ord-mod" className="block font-semibold mb-1">نوع الأشعة *</label>
                    <input
                      id="ord-mod"
                      type="text"
                      required
                      value={orderForm.modality}
                      onChange={(e) => setOrderForm({ ...orderForm, modality: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="ord-reg" className="block font-semibold mb-1">المنطقة *</label>
                    <input
                      id="ord-reg"
                      type="text"
                      required
                      value={orderForm.bodyRegion}
                      onChange={(e) => setOrderForm({ ...orderForm, bodyRegion: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowOrderModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                >
                  إرسال الطلب
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record Lab / Radiology Result */}
      {resultModalOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تسجيل نتيجة الفحص"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 text-xs">
            <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
              تسجيل نتيجة: {resultModalOrder.title}
            </h2>
            <form onSubmit={handleSaveResult} className="space-y-3">
              <div>
                <label htmlFor="res-status" className="block font-semibold mb-1">حالة الطلب</label>
                <select
                  id="res-status"
                  value={resultStatus}
                  onChange={(e) => setResultStatus(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="IN_PROGRESS">قيد التنفيذ (In Progress)</option>
                  <option value="COMPLETED">مكتمل (Completed)</option>
                  <option value="REVIEWED">تمت مراجعة الطبيب (Reviewed)</option>
                </select>
              </div>
              <div>
                <label htmlFor="res-text" className="block font-semibold mb-1">ملخص النتيجة / التقرير الطبي *</label>
                <textarea
                  id="res-text"
                  rows={3}
                  required
                  value={resultText}
                  onChange={(e) => setResultText(e.target.value)}
                  placeholder="أدخل القيم المخبرية أو تقرير الأشعة..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              {resultModalOrder.type === 'LAB' && (
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isAbnormal}
                    onChange={(e) => setIsAbnormal(e.target.checked)}
                  />
                  <span>تحتوي على قراءة خارج النطاق الطبيعي (تتطلب انتباه الطبيب)</span>
                </label>
              )}

              {canUseAi && (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={
                      interpretingKey === 'MODAL' || resultText.trim().length < 3
                    }
                    onClick={() =>
                      void handleInterpretLabOrRad({
                        key: 'MODAL',
                        orderType: resultModalOrder.type,
                        orderId: resultModalOrder.id,
                        patientId: resultModalOrder.patientId,
                        title: resultModalOrder.title,
                        rawText: resultText.trim(),
                        inModal: true,
                      })
                    }
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-[#173D5A] dark:text-[#4DB7BD] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Stethoscope className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>
                      {interpretingKey === 'MODAL'
                        ? 'جاري التحليل بالذكاء الاصطناعي...'
                        : 'تفسير فوري للنتيجة بالذكاء الاصطناعي'}
                    </span>
                  </button>

                  {modalInterpretation && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                      <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                        خلاصة التفسير السريري AI:
                      </div>
                      <p className="text-slate-800 dark:text-slate-200">
                        {modalInterpretation.interpretation.clinicalSummary}
                      </p>
                      {modalInterpretation.interpretation.recommendedNextActions.map(
                        (act, idx) => (
                          <div key={idx} className="text-slate-600 dark:text-slate-300">
                            • {act}
                          </div>
                        ),
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setResultModalOrder(null);
                    setModalInterpretation(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                >
                  حفظ النتيجة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
