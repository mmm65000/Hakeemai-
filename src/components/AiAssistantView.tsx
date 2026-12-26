import React, { useEffect, useState } from 'react';
import { Bot, Clock, RefreshCw, Send, ShieldAlert, UserCheck } from 'lucide-react';
import { apiFetch } from '../lib/firebase';

interface AiLogRow {
  id: number;
  contextType: string;
  promptSummary: string;
  responseDraft: string;
  modelUsed: string;
  createdAt: string;
}

interface PatientSummaryOption {
  id: number;
  mrn: string;
  fullName: string;
  age?: number;
}

interface AiAssistantViewProps {
  canReadEmr: boolean;
  language: 'ar' | 'en';
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const QUICK_PROMPTS: Record<'ADMIN_ANALYTICS' | 'CLINICAL_SUMMARY' | 'OPERATIONAL', string[]> = {
  ADMIN_ANALYTICS: [
    'ما إجمالي الإيرادات المحصلة والمصروفات وصافي الدخل التشغيلي للعيادة؟',
    'من أكثر الأطباء تحقيقاً للإيرادات وكم عدد الفواتير غير المسددة حالياً؟',
    'حلل توزيع المواعيد حسب التخصصات الطبية واقترح توصيات لتحسين الإشغال.',
  ],
  CLINICAL_SUMMARY: [
    'لخص التاريخ الطبي للمريض المحدد والأمراض المزمنة والحساسية المسجلة.',
    'راجع آخر الزيارات والعلامات الحيوية ونتائج التحاليل للمريض واقترح مسودة نقاط متابعة للطبيب.',
    'صغ مسودة تعليمات تثقيفية مبسطة للمريض بناءً على حالته المسجلة لمراجعتها من الطبيب.',
  ],
  OPERATIONAL: [
    'ما الأدوية والأصناف الطبية التي وصلت إلى حد إعادة الطلب أو اقتربت من النفاد؟',
    'اعرض ملخص حالة المواعيد الأخيرة ونسب الإلغاء أو عدم الحضور مع مقترحات تقليلها.',
    'اقترح خطة تشغيلية يومية لموازنة ضغط العيادات والمخزون الطبي.',
  ],
};

const CONTEXT_LABELS: Record<'ADMIN_ANALYTICS' | 'CLINICAL_SUMMARY' | 'OPERATIONAL', string> = {
  ADMIN_ANALYTICS: 'المساعدة الإدارية والمالية',
  CLINICAL_SUMMARY: 'المساعدة السريرية وتلخيص ملف المريض',
  OPERATIONAL: 'المساعدة التشغيلية والمخزون',
};

export function AiAssistantView({ canReadEmr, language, onNotify }: AiAssistantViewProps) {
  const [contextType, setContextType] = useState<'ADMIN_ANALYTICS' | 'CLINICAL_SUMMARY' | 'OPERATIONAL'>(
    'ADMIN_ANALYTICS',
  );
  const [patientId, setPatientId] = useState<number>(0);
  const [patients, setPatients] = useState<PatientSummaryOption[]>([]);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [latestReply, setLatestReply] = useState<{
    prompt: string;
    reply: string;
    modelUsed: string;
    contextType: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<AiLogRow[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  const loadContextAndLogs = async () => {
    setLoadingLogs(true);
    try {
      const requests: Promise<any>[] = [apiFetch<{ logs: AiLogRow[] }>('/api/ai/logs')];
      if (canReadEmr) {
        requests.push(apiFetch<{ patients: PatientSummaryOption[] }>('/api/patients?pageSize=50'));
      }
      const [logsRes, patRes] = await Promise.all(requests);
      setLogs(logsRes.logs ?? []);
      if (patRes?.patients) {
        setPatients(patRes.patients);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل سجل المساعد الذكي.', 'error');
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    void loadContextAndLogs();
  }, [canReadEmr]);

  const submitPrompt = async (customPrompt?: string) => {
    const finalPrompt = (customPrompt ?? prompt).trim();
    if (!finalPrompt) return;

    if (contextType === 'CLINICAL_SUMMARY' && canReadEmr && patientId === 0) {
      setError('يرجى اختيار ملف المريض أولاً لتلخيص سجله السريري بأمان.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      const res = await apiFetch<{ reply: string; modelUsed: string; interactionLogId: number }>(
        '/api/ai/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: finalPrompt,
            contextType,
            patientId: contextType === 'CLINICAL_SUMMARY' && patientId > 0 ? patientId : null,
            language,
          }),
        },
      );

      setLatestReply({
        prompt: finalPrompt,
        reply: res.reply,
        modelUsed: res.modelUsed,
        contextType,
      });
      if (!customPrompt) {
        setPrompt('');
      }
      await loadContextAndLogs();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر الاتصال بمساعد حكيم الذكي.';
      setError(message);
      onNotify(message, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitPrompt();
  };

  return (
    <div className="space-y-6">
      {/* Header & Medical Governance Notice */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#173D5A] dark:text-slate-100">
              مساعد حكيم الذكي (HAKEEM AI Assistant)
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              تحليل تشغيلي ومالي فوري وتلخيص سريري خالٍ من بيانات الهوية المباشرة وفق صلاحيات دورك الوظيفي وعزل العيادة.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadContextAndLogs()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث السجل</span>
          </button>
        </div>

        <div className="mt-4 p-3.5 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
            <strong className="font-semibold">تنبيه حوكمة طبية إلزامي:</strong> جميع مخرجات المساعد الذكي هي{' '}
            <span className="underline">مسودات مساعدة قابلة للمراجعة والاعتماد البشري</span> ولا تُعد تشخيصاً طبياً نهائياً أو وصفة دوائية ملزمة. يتم تجريد بيانات الاتصال والهوية المباشرة للمريض على الخادم قبل التحليل.
          </div>
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left / Primary Prompting Studio */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          {/* Segmented Context Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              نطاق التحليل الذكي
            </label>
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['ADMIN_ANALYTICS', 'CLINICAL_SUMMARY', 'OPERATIONAL'] as const).map((mode) => {
                const disabled = mode === 'CLINICAL_SUMMARY' && !canReadEmr;
                const active = contextType === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setContextType(mode);
                      setError(null);
                    }}
                    className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#173D5A] text-white shadow-xs'
                        : disabled
                          ? 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
                          : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    {CONTEXT_LABELS[mode]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Patient Selector in Clinical Mode */}
          {contextType === 'CLINICAL_SUMMARY' && canReadEmr && (
            <div>
              <label
                htmlFor="ai-patient-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                ملف المريض المراد تلخيص سجله الطبي (يُجرد تلقائياً من الاسم والهاتف والرقم القومي)
              </label>
              <select
                id="ai-patient-select"
                value={patientId}
                onChange={(e) => setPatientId(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value={0}>— اختر المريض من سجلات العيادة —</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} · {p.mrn}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Quick Suggested Prompts */}
          <div>
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
              استفسارات سريعة مقترحة
            </div>
            <div className="space-y-2">
              {QUICK_PROMPTS[contextType].map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setPrompt(q);
                    void submitPrompt(q);
                  }}
                  className="w-full text-start px-3.5 py-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-700 dark:text-slate-200 hover:border-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Prompt Form */}
          <form onSubmit={handleFormSubmit} className="space-y-3">
            <div>
              <label
                htmlFor="hakeem-ai-prompt"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                اكتب سؤالك أو طلب التحليل
              </label>
              <textarea
                id="hakeem-ai-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="مثال: حلل الأداء المالي للعيادة هذا الشهر واذكر التخصصات الأعلى طلباً..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#4DB7BD]"
              />
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-4 pt-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                يتم التنفيذ حصرياً عبر الخادم مع حفظ سجل التدقيق
              </span>
              <button
                type="submit"
                disabled={sending || !prompt.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#173D5A] hover:bg-[#123047] text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>{sending ? 'جاري التحليل عبر حكيم...' : 'إرسال للمساعد الذكي'}</span>
              </button>
            </div>
          </form>

          {/* Active Draft Output */}
          {latestReply && (
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-[#173D5A] dark:text-[#4DB7BD] inline-flex items-center gap-1.5">
                  <Bot className="w-4 h-4" />
                  <span>مسودة رد المساعد الذكي</span>
                </span>
                <span className="font-mono tabular-nums">
                  {CONTEXT_LABELS[latestReply.contextType as keyof typeof CONTEXT_LABELS] ?? latestReply.contextType} ·{' '}
                  {latestReply.modelUsed}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                {latestReply.reply}
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <UserCheck className="w-3.5 h-3.5 text-[#22A06B]" />
                <span>يرجى مراجعة المسودة أعلاه واعتمادها من المختص قبل اتخاذ أي إجراء سريري أو إداري.</span>
              </div>
            </div>
          )}
        </div>

        {/* Right / AI Audit & Activity Log */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                سجل نشاط الذكاء الاصطناعي
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                توثيق كامل للاستفسارات والمسودات داخل هذه العيادة
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {logs.length} سجل
            </span>
          </div>

          {loadingLogs ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              جاري تحميل سجل العمليات الذكية...
            </div>
          ) : logs.length === 0 ? (
            <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <Clock className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                لا توجد استفسارات مسجلة بعد
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اختر أحد الأسئلة السريعة أو اكتب استفسارك لعرض التحليل وحفظه في سجل الحوكمة.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
              {logs.map((item) => (
                <div key={item.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {CONTEXT_LABELS[item.contextType as keyof typeof CONTEXT_LABELS] ?? item.contextType}
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(item.createdAt).toLocaleString('ar-EG', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.promptSummary}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 whitespace-pre-line">
                    {item.responseDraft}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setLatestReply({
                        prompt: item.promptSummary,
                        reply: item.responseDraft,
                        modelUsed: item.modelUsed,
                        contextType: item.contextType,
                      })
                    }
                    className="text-xs font-medium text-[#173D5A] dark:text-[#4DB7BD] hover:underline"
                  >
                    عرض المسودة كاملة
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
