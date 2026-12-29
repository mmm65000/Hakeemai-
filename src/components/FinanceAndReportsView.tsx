import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CreditCard,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  formatCommissionStatusAr,
  formatExpenseCategoryAr,
  formatInvoiceStatusAr,
} from '../utils/clinicalLogic';
import { exportToCsv, exportToExcelXml, formatMoney } from '../utils/exportHelpers';
import {
  buildInvoiceWhatsAppMessage,
  generateInstallmentSchedule,
} from '../utils/bookingAndInstallmentsLogic';
import { WhatsAppShareModal, type WhatsAppSharePayload } from './WhatsAppShareModal';

interface FinanceAndReportsViewProps {
  initialSection: 'finance' | 'reports';
  currency: string;
  canWriteFinance: boolean;
  onRequestPrint: (title: string, lines: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const INSTALLMENT_STATUS_AR: Record<string, string> = {
  PAID: 'مسدد بالكامل',
  UPCOMING: 'مستحق قادم',
  OVERDUE: 'متأخر السداد',
  PARTIAL: 'مسدد جزئياً',
};

export function FinanceAndReportsView({
  initialSection,
  currency,
  canWriteFinance,
  onRequestPrint,
  onNotify,
}: FinanceAndReportsViewProps) {
  const [tab, setTab] = useState<'invoices' | 'installments' | 'expenses' | 'reports'>(
    initialSection === 'reports' ? 'reports' : 'invoices',
  );

  useEffect(() => {
    setTab(initialSection === 'reports' ? 'reports' : 'invoices');
  }, [initialSection]);

  const [finance, setFinance] = useState<any>(null);
  const [installmentsData, setInstallmentsData] = useState<{
    summary: any;
    installments: any[];
  }>({ summary: null, installments: [] });
  const [reportData, setReportData] = useState<any>(null);
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Report filters
  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2027-12-31');
  const [reportDoctorId, setReportDoctorId] = useState('');

  // Create Invoice Modal
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [invForm, setInvForm] = useState({
    patientId: 0,
    doctorId: 0,
    description: 'كشف استشاري وفحص سريري',
    unitPrice: 600,
    discountAmount: 0,
    initialPaidAmount: 600,
    paymentMethod: 'CASH',
  });

  // Record Payment Modal (with idempotency key generated per open)
  const [paymentTarget, setPaymentTarget] = useState<any | null>(null);
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [idempotencyKey, setIdempotencyKey] = useState('');

  // Schedule Installments Modal
  const [installmentTargetInvoice, setInstallmentTargetInvoice] = useState<any | null>(null);
  const [instCount, setInstCount] = useState(3);
  const [instIntervalDays, setInstIntervalDays] = useState(30);
  const [instFirstDueDate, setInstFirstDueDate] = useState(() =>
    new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  );
  const [instTitlePrefix, setInstTitlePrefix] = useState('خطة سداد علاجية');
  const [collectingInstId, setCollectingInstId] = useState<number | null>(null);

  // WhatsApp Share Modal
  const [waPayload, setWaPayload] = useState<WhatsAppSharePayload | null>(null);

  // Expense form
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('SUPPLIES');
  const [expAmount, setExpAmount] = useState(0);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [fin, instRes, rep, pats, dir] = await Promise.all([
        apiFetch<any>('/api/finance/overview').catch(() => null),
        apiFetch<{ summary: any; installments: any[] }>('/api/finance/installments').catch(
          () => ({ summary: null, installments: [] }),
        ),
        apiFetch<any>(
          `/api/reports/summary?from=${fromDate}&to=${toDate}${
            reportDoctorId ? `&doctorId=${reportDoctorId}` : ''
          }`,
        ).catch(() => null),
        apiFetch<{ patients: any[] }>('/api/patients?pageSize=50').catch(() => ({
          patients: [],
        })),
        apiFetch<{ doctors: any[]; branches: any[] }>('/api/directory').catch(() => ({
          doctors: [],
          branches: [],
        })),
      ]);
      setFinance(fin);
      setInstallmentsData(instRes);
      setReportData(rep);
      setPatients(pats.patients);
      setDoctors(dir.doctors);
      setBranches(dir.branches);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [fromDate, toDate, reportDoctorId]);

  const activeCurrency = finance?.currency ?? currency;
  const clinicNameAr = finance?.clinicNameAr ?? 'مركز حكيم الطبي';

  const previewInstallments = useMemo(() => {
    if (!installmentTargetInvoice) return [];
    try {
      return generateInstallmentSchedule({
        remainingAmount: Number(installmentTargetInvoice.remainingAmount),
        count: instCount,
        firstDueDate: instFirstDueDate,
        intervalDays: instIntervalDays,
        titlePrefix: instTitlePrefix || `تقسيط ${installmentTargetInvoice.invoiceNumber}`,
      });
    } catch {
      return [];
    }
  }, [
    installmentTargetInvoice,
    instCount,
    instFirstDueDate,
    instIntervalDays,
    instTitlePrefix,
  ]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/finance/invoices', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(invForm.patientId || patients[0]?.id),
          doctorId: invForm.doctorId ? Number(invForm.doctorId) : doctors[0]?.id ?? null,
          discountAmount: Number(invForm.discountAmount),
          initialPaidAmount: Number(invForm.initialPaidAmount),
          paymentMethod: invForm.paymentMethod,
          items: [
            {
              description: invForm.description,
              quantity: 1,
              unitPrice: Number(invForm.unitPrice),
            },
          ],
        }),
      });
      onNotify('تم إصدار الفاتورة وتسجيل المعاملة المالية بنجاح.');
      setShowInvoiceModal(false);
      void loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إصدار الفاتورة.', 'error');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    try {
      await apiFetch('/api/finance/payments', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: paymentTarget.id,
          amount: Number(paymentAmount),
          paymentMethod,
          idempotencyKey,
        }),
      });
      onNotify('تم تسجيل الدفعة المالية وتحديث رصيد الفاتورة ذرياً.');
      setPaymentTarget(null);
      void loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تسجيل الدفعة.', 'error');
    }
  };

  const handleSaveInstallmentPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!installmentTargetInvoice) return;
    try {
      await apiFetch(`/api/finance/invoices/${installmentTargetInvoice.id}/installments`, {
        method: 'POST',
        body: JSON.stringify({
          count: Number(instCount),
          firstDueDate: instFirstDueDate,
          intervalDays: Number(instIntervalDays),
          titlePrefix: instTitlePrefix,
        }),
      });
      onNotify(
        `تم إنشاء جدول الأقساط (${instCount} دفعات) للفاتورة ${installmentTargetInvoice.invoiceNumber}.`,
      );
      setInstallmentTargetInvoice(null);
      setTab('installments');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ خطة التقسيط.', 'error');
    }
  };

  const handleCollectInstallment = async (instRow: any) => {
    setCollectingInstId(instRow.id);
    try {
      await apiFetch(`/api/finance/installments/${instRow.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: 'CASH',
          idempotencyKey: `inst-ui-${instRow.id}-${Date.now()}`,
        }),
      });
      onNotify(
        `تم تحصيل ${instRow.title} وتحديث رصيد الفاتورة ${instRow.invoiceNumber} بنجاح.`,
      );
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحصيل القسط.', 'error');
    } finally {
      setCollectingInstId(null);
    }
  };

  const openInvoiceWhatsApp = (inv: any) => {
    const linkedUpcoming = (installmentsData.installments ?? [])
      .filter((i: any) => i.invoiceId === inv.id && i.displayStatus !== 'PAID')
      .map((i: any) => ({
        title: i.title,
        dueDate: i.dueDate,
        amountFormatted: formatMoney(i.amount, activeCurrency),
      }));

    const message = buildInvoiceWhatsAppMessage({
      clinicName: clinicNameAr,
      patientName: inv.patientName,
      invoiceNumber: inv.invoiceNumber,
      totalAmountFormatted: formatMoney(inv.totalAmount, activeCurrency),
      paidAmountFormatted: formatMoney(inv.paidAmount, activeCurrency),
      remainingAmountFormatted: formatMoney(inv.remainingAmount, activeCurrency),
      statusLabelAr: formatInvoiceStatusAr(inv.status),
      upcomingInstallments: linkedUpcoming,
    });

    setWaPayload({
      title: `إرسال ملخص الفاتورة ${inv.invoiceNumber} عبر واتساب`,
      recipientName: inv.patientName,
      phone: inv.patientPhone || '',
      message,
      currency: activeCurrency,
    });
  };

  const openInstallmentReminderWhatsApp = (instRow: any) => {
    const message = [
      `مرحباً أ/ ${instRow.patientName}،`,
      `تذكير ودي بموعد استحقاق دفعة خطتكم العلاجية في *${clinicNameAr}*:`,
      `• الفاتورة: ${instRow.invoiceNumber}`,
      `• الدفعة: ${instRow.title}`,
      `• المبلغ المستحق: ${formatMoney(instRow.amount, activeCurrency)}`,
      `• تاريخ الاستحقاق: ${instRow.dueDate}`,
      '',
      'نسعد بخدمتكم ونتمنى لكم دوام الصحة والعافية.',
    ].join('\n');

    setWaPayload({
      title: `تذكير بقسط علاجي — ${instRow.invoiceNumber}`,
      recipientName: instRow.patientName,
      phone: instRow.patientPhone || '',
      message,
      currency: activeCurrency,
    });
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/finance/expenses', {
        method: 'POST',
        body: JSON.stringify({
          title: expTitle,
          category: expCategory,
          amount: Number(expAmount),
        }),
      });
      setExpTitle('');
      setExpAmount(0);
      onNotify('تم تسجيل المصروف في دفتر الأستاذ.');
      void loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تسجيل المصروف.', 'error');
    }
  };

  const exportInvoicesCsv = () => {
    if (!finance?.invoices) return;
    exportToCsv(
      `Hakeem_Invoices_${new Date().toISOString().slice(0, 10)}`,
      ['رقم الفاتورة', 'المريض', 'الطبيب', 'الإجمالي', 'المدفوع', 'المتبقي', 'الحالة'],
      finance.invoices.map((i: any) => [
        i.invoiceNumber,
        i.patientName,
        i.doctorName,
        Number(i.totalAmount),
        Number(i.paidAmount),
        Number(i.remainingAmount),
        i.status,
      ]),
    );
  };

  const exportInvoicesExcel = () => {
    if (!finance?.invoices) return;
    exportToExcelXml(
      `Hakeem_Financial_Ledger_${new Date().toISOString().slice(0, 10)}`,
      'الفواتير المالية',
      ['رقم الفاتورة', 'المريض', 'الطبيب', 'الإجمالي', 'المدفوع', 'المتبقي', 'الحالة'],
      finance.invoices.map((i: any) => [
        i.invoiceNumber,
        i.patientName,
        i.doctorName,
        Number(i.totalAmount),
        Number(i.paidAmount),
        Number(i.remainingAmount),
        i.status,
      ]),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">
            المحاسبة والفواتير وتقسيط الخطط العلاجية
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            معاملات مالية ذرية، جدولة أقساط علاجية وأسنان بتواريخ استحقاق، وإرسال ملخص الفواتير عبر واتساب
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportInvoicesCsv}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير CSV</span>
          </button>
          <button
            type="button"
            onClick={exportInvoicesExcel}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#22A06B]" />
            <span>تصدير Excel</span>
          </button>
          {canWriteFinance && (
            <button
              type="button"
              onClick={() => {
                setInvForm({
                  patientId: patients[0]?.id ?? 0,
                  doctorId: doctors[0]?.id ?? 0,
                  description: 'خطة علاجية / تقويم وزراعة الأسنان',
                  unitPrice: Number(doctors[0]?.consultationFee ?? 600),
                  discountAmount: 0,
                  initialPaidAmount: 0,
                  paymentMethod: 'CASH',
                });
                setShowInvoiceModal(true);
              }}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>إصدار فاتورة جديدة</span>
            </button>
          )}
        </div>
      </div>

      {/* Financial Summary Strip */}
      {finance?.summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي الفواتير الصادرة</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
              <span className="bidi-ltr">
                {formatMoney(finance.summary.totalBilled, activeCurrency)}
              </span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">الإيرادات المحصلة</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#22A06B]">
              <span className="bidi-ltr">
                {formatMoney(finance.summary.totalCollected, activeCurrency)}
              </span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">ذمم المرضى المتبقية</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#E6A23C]">
              <span className="bidi-ltr">
                {formatMoney(finance.summary.totalReceivables, activeCurrency)}
              </span>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              المصروفات ومستحقات الأطباء
            </div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#DC5252]">
              <span className="bidi-ltr">
                {formatMoney(
                  finance.summary.totalExpenses + finance.summary.totalCommissions,
                  activeCurrency,
                )}
              </span>
            </div>
          </div>
          <div className="col-span-2 lg:col-span-1 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              صافي الربح بعد المستحقات
            </div>
            <div
              className={`mt-1 text-lg font-bold font-mono tabular-nums ${
                Number(finance.summary.netProfit) >= 0
                  ? 'text-[#173D5A] dark:text-[#4DB7BD]'
                  : 'text-[#DC5252]'
              }`}
            >
              <span className="bidi-ltr">
                {formatMoney(finance.summary.netProfit, activeCurrency)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl max-w-full overflow-x-auto no-scrollbar w-fit text-xs">
        {[
          { id: 'invoices', label: 'الفواتير والمدفوعات' },
          {
            id: 'installments',
            label: `خطط التقسيط والاستحقاقات (${installmentsData.installments.length})`,
          },
          { id: 'expenses', label: 'المصروفات ومستحقات الأطباء' },
          { id: 'reports', label: 'مركز التقارير الشامل' },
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
        <div className="p-8 text-center text-xs text-slate-500">جاري تحميل السجلات المالية...</div>
      ) : (
        <>
          {tab === 'invoices' && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
              {(finance?.invoices ?? []).length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    لا توجد فواتير مالية مسجلة في دفتر العيادة حتى الآن.
                  </p>
                  {canWriteFinance && (
                    <button
                      type="button"
                      onClick={() => setShowInvoiceModal(true)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                    >
                      إصدار أول فاتورة
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile Invoice Cards (< 768px) */}
                  <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {(finance?.invoices ?? []).map((inv: any) => (
                      <div key={inv.id} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm text-slate-900 dark:text-white">
                              {inv.patientName}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                              <span className="bidi-ltr font-mono font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                                {inv.invoiceNumber}
                              </span>{' '}
                              · {inv.doctorName}
                            </div>
                          </div>
                          <span
                            className={`font-semibold shrink-0 ${
                              inv.status === 'PAID'
                                ? 'text-[#22A06B]'
                                : inv.status === 'PARTIAL'
                                ? 'text-[#E6A23C]'
                                : 'text-[#DC5252]'
                            }`}
                          >
                            {formatInvoiceStatusAr(inv.status)}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 font-mono tabular-nums">
                          <div>
                            <div className="text-[11px] font-sans text-slate-500">الإجمالي</div>
                            <div className="bidi-ltr font-semibold">
                              {formatMoney(inv.totalAmount, activeCurrency)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] font-sans text-slate-500">المدفوع</div>
                            <div className="bidi-ltr font-semibold text-[#22A06B]">
                              {formatMoney(inv.paidAmount, activeCurrency)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] font-sans text-slate-500">المتبقي</div>
                            <div className="bidi-ltr font-semibold text-[#DC5252]">
                              {formatMoney(inv.remainingAmount, activeCurrency)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {canWriteFinance && Number(inv.remainingAmount) > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentTarget(inv);
                                  setPaymentAmount(Number(inv.remainingAmount));
                                  setIdempotencyKey(`pay-${inv.id}-${Date.now()}`);
                                }}
                                className="flex-1 min-h-10 px-3 py-2 rounded-lg bg-[#22A06B] text-white font-semibold inline-flex items-center justify-center gap-1.5"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                <span>تحصيل</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setInstallmentTargetInvoice(inv);
                                  setInstTitlePrefix(`خطة سداد ${inv.invoiceNumber}`);
                                }}
                                className="min-h-10 px-3 py-2 rounded-lg border border-[#173D5A] dark:border-[#4DB7BD] text-[#173D5A] dark:text-[#8CE6EC] font-semibold inline-flex items-center justify-center gap-1"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                                <span>جدولة أقساط</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => openInvoiceWhatsApp(inv)}
                            className="min-h-10 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[#22A06B] font-semibold inline-flex items-center justify-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>واتساب</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`طباعة فاتورة ${inv.invoiceNumber}`}
                            onClick={() =>
                              onRequestPrint(`فاتورة ضريبية / طبية — ${inv.invoiceNumber}`, [
                                `رقم الفاتورة: ${inv.invoiceNumber}`,
                                `المريض: ${inv.patientName} (${inv.patientMrn})`,
                                `الطبيب: ${inv.doctorName}`,
                                `الإجمالي قبل الخصم: ${formatMoney(inv.subtotal, activeCurrency)}`,
                                `الخصم: ${formatMoney(inv.discountAmount, activeCurrency)}`,
                                `الإجمالي النهائي: ${formatMoney(inv.totalAmount, activeCurrency)}`,
                                `المدفوع: ${formatMoney(inv.paidAmount, activeCurrency)} | المتبقي: ${formatMoney(
                                  inv.remainingAmount,
                                  activeCurrency,
                                )}`,
                              ])
                            }
                            className="min-h-10 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center gap-1.5"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Invoices Table (>= 768px) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs text-start">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500">
                          <th className="py-3 px-4 text-start">رقم الفاتورة</th>
                          <th className="py-3 px-4 text-start">المريض</th>
                          <th className="py-3 px-4 text-start">الطبيب</th>
                          <th className="py-3 px-4 text-start">الإجمالي</th>
                          <th className="py-3 px-4 text-start">المدفوع</th>
                          <th className="py-3 px-4 text-start">المتبقي</th>
                          <th className="py-3 px-4 text-start">الحالة</th>
                          <th className="py-3 px-4 text-end">إجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(finance?.invoices ?? []).map((inv: any) => (
                          <tr key={inv.id}>
                            <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                              <span className="bidi-ltr">{inv.invoiceNumber}</span>
                            </td>
                            <td className="py-3 px-4 font-semibold">{inv.patientName}</td>
                            <td className="py-3 px-4 text-slate-500">{inv.doctorName}</td>
                            <td className="py-3 px-4 font-mono tabular-nums">
                              <span className="bidi-ltr">
                                {formatMoney(inv.totalAmount, activeCurrency)}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#22A06B]">
                              <span className="bidi-ltr">
                                {formatMoney(inv.paidAmount, activeCurrency)}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#DC5252]">
                              <span className="bidi-ltr">
                                {formatMoney(inv.remainingAmount, activeCurrency)}
                              </span>
                            </td>
                            <td
                              className={`py-3 px-4 font-semibold ${
                                inv.status === 'PAID'
                                  ? 'text-[#22A06B]'
                                  : inv.status === 'PARTIAL'
                                  ? 'text-[#E6A23C]'
                                  : 'text-[#DC5252]'
                              }`}
                            >
                              {formatInvoiceStatusAr(inv.status)}
                            </td>
                            <td className="py-3 px-4 text-end">
                              <div className="inline-flex items-center gap-1.5">
                                {canWriteFinance && Number(inv.remainingAmount) > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPaymentTarget(inv);
                                        setPaymentAmount(Number(inv.remainingAmount));
                                        setIdempotencyKey(`pay-${inv.id}-${Date.now()}`);
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-[#22A06B] text-white font-semibold inline-flex items-center gap-1"
                                    >
                                      <CreditCard className="w-3 h-3" />
                                      <span>تحصيل</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInstallmentTargetInvoice(inv);
                                        setInstTitlePrefix(`خطة سداد ${inv.invoiceNumber}`);
                                      }}
                                      className="px-2.5 py-1 rounded-lg border border-[#173D5A] dark:border-[#4DB7BD] text-[#173D5A] dark:text-[#8CE6EC] font-semibold inline-flex items-center gap-1"
                                    >
                                      <CalendarClock className="w-3 h-3" />
                                      <span>جدولة أقساط</span>
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  aria-label={`إرسال ملخص فاتورة ${inv.invoiceNumber} عبر واتساب`}
                                  onClick={() => openInvoiceWhatsApp(inv)}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[#22A06B] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-semibold inline-flex items-center gap-1"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>واتساب</span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`طباعة فاتورة ${inv.invoiceNumber}`}
                                  onClick={() =>
                                    onRequestPrint(
                                      `فاتورة ضريبية / طبية — ${inv.invoiceNumber}`,
                                      [
                                        `رقم الفاتورة: ${inv.invoiceNumber}`,
                                        `المريض: ${inv.patientName} (${inv.patientMrn})`,
                                        `الطبيب: ${inv.doctorName}`,
                                        `الإجمالي قبل الخصم: ${formatMoney(
                                          inv.subtotal,
                                          activeCurrency,
                                        )}`,
                                        `الخصم: ${formatMoney(inv.discountAmount, activeCurrency)}`,
                                        `الإجمالي النهائي: ${formatMoney(
                                          inv.totalAmount,
                                          activeCurrency,
                                        )}`,
                                        `المدفوع: ${formatMoney(
                                          inv.paidAmount,
                                          activeCurrency,
                                        )} | المتبقي: ${formatMoney(
                                          inv.remainingAmount,
                                          activeCurrency,
                                        )}`,
                                      ],
                                    )
                                  }
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'installments' && (
            <div className="space-y-4">
              {installmentsData.summary && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 dark:text-slate-400">
                      إجمالي الأقساط المجدولة
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
                      {formatMoney(installmentsData.summary.totalScheduled, activeCurrency)}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 dark:text-slate-400">المحصل من الأقساط</div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#22A06B]">
                      {formatMoney(
                        installmentsData.summary.totalPaidViaInstallments,
                        activeCurrency,
                      )}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 dark:text-slate-400">أقساط مستحقة قادمة</div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#E6A23C]">
                      {formatMoney(installmentsData.summary.totalUpcoming, activeCurrency)}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 dark:text-slate-400">
                      أقساط متأخرة ({installmentsData.summary.overdueCount})
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#DC5252]">
                      {formatMoney(installmentsData.summary.totalOverdue, activeCurrency)}
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                {installmentsData.installments.length === 0 ? (
                  <div className="p-10 text-center space-y-3 text-xs">
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      لا توجد خطط تقسيط مجدولة حالياً. يمكنك النقر على «جدولة أقساط» أمام أي فاتورة غير مسددة بالكامل.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('invoices')}
                      className="px-4 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                    >
                      عرض الفواتير القابلة للتقسيط
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-start">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500">
                          <th className="py-3 px-4 text-start">تاريخ الاستحقاق</th>
                          <th className="py-3 px-4 text-start">المريض والفاتورة</th>
                          <th className="py-3 px-4 text-start">بيان القسط</th>
                          <th className="py-3 px-4 text-start">قيمة القسط</th>
                          <th className="py-3 px-4 text-start">حالة السداد</th>
                          <th className="py-3 px-4 text-end">إجراءات التحصيل والتذكير</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {installmentsData.installments.map((inst: any) => (
                          <tr key={inst.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="py-3 px-4 font-mono tabular-nums font-semibold">
                              <span className="bidi-ltr">{inst.dueDate}</span>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {inst.patientName}
                              </div>
                              <div className="font-mono text-slate-500">
                                <span className="bidi-ltr">{inst.invoiceNumber}</span> ·{' '}
                                <span className="bidi-ltr">{inst.patientPhone}</span>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-medium text-slate-700 dark:text-slate-200">
                              {inst.title}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums font-bold text-[#173D5A] dark:text-[#8CE6EC]">
                              <span className="bidi-ltr">
                                {formatMoney(inst.amount, activeCurrency)}
                              </span>
                            </td>
                            <td
                              className={`py-3 px-4 font-semibold ${
                                inst.displayStatus === 'PAID'
                                  ? 'text-[#22A06B]'
                                  : inst.displayStatus === 'OVERDUE'
                                  ? 'text-[#DC5252]'
                                  : 'text-[#E6A23C]'
                              }`}
                            >
                              {INSTALLMENT_STATUS_AR[inst.displayStatus] ?? inst.displayStatus}
                            </td>
                            <td className="py-3 px-4 text-end">
                              <div className="inline-flex items-center gap-1.5">
                                {canWriteFinance && inst.displayStatus !== 'PAID' && (
                                  <button
                                    type="button"
                                    disabled={collectingInstId === inst.id}
                                    onClick={() => void handleCollectInstallment(inst)}
                                    className="px-3 py-1.5 rounded-lg bg-[#22A06B] hover:bg-[#1B8457] text-white font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    <span>تحصيل القسط</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openInstallmentReminderWhatsApp(inst)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[#22A06B] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-semibold inline-flex items-center gap-1"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>تذكير واتساب</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'expenses' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#E6A23C]" />
                  <span>سجل المصروفات والرواتب</span>
                </h2>
                {(finance?.expenses ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    لا توجد مصروفات مسجلة حالياً.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {(finance?.expenses ?? []).map((e: any) => (
                      <div key={e.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {e.title}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {formatExpenseCategoryAr(e.category)} ·{' '}
                            <span className="bidi-ltr font-mono">{e.expenseDate}</span>
                          </div>
                        </div>
                        <span className="bidi-ltr font-mono tabular-nums font-bold text-[#DC5252] shrink-0">
                          {formatMoney(e.amount, activeCurrency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {canWriteFinance && (
                  <form
                    onSubmit={handleCreateExpense}
                    className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
                  >
                    <input
                      type="text"
                      required
                      aria-label="بيان المصروف"
                      value={expTitle}
                      onChange={(e) => setExpTitle(e.target.value)}
                      placeholder="بيان المصروف / الراتب..."
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                    <select
                      aria-label="تصنيف المصروف"
                      value={expCategory}
                      onChange={(e) => setExpCategory(e.target.value)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    >
                      <option value="SALARIES">رواتب الموظفين</option>
                      <option value="SUPPLIES">مستلزمات طبية</option>
                      <option value="RENT">إيجار ومرافق</option>
                      <option value="UTILITIES">تشغيل وصيانة</option>
                    </select>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        required
                        min={1}
                        aria-label="قيمة المصروف"
                        value={expAmount || ''}
                        onChange={(e) => setExpAmount(Number(e.target.value))}
                        placeholder="المبلغ"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                      />
                      <button
                        type="submit"
                        className="px-3.5 py-2 rounded-lg bg-[#173D5A] text-white font-semibold shrink-0"
                      >
                        حفظ
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
                  مستحقات وعمولات الأطباء
                </h2>
                {(finance?.commissions ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    لا توجد عمولات أطباء مستحقة حتى الآن.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {(finance?.commissions ?? []).map((c: any) => (
                      <div key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {c.doctorName}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            فاتورة <span className="bidi-ltr font-mono">#{c.invoiceId}</span> ·{' '}
                            {formatCommissionStatusAr(c.status)}
                          </div>
                        </div>
                        <span className="bidi-ltr font-mono tabular-nums font-bold text-[#173D5A] dark:text-[#4DB7BD] shrink-0">
                          {formatMoney(c.commissionAmount, activeCurrency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'reports' &&
            (!reportData ? (
              <div className="p-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  التقارير التحليلية غير متاحة حالياً
                </p>
                <p>
                  تأكد من امتلاك صلاحية استعراض التقارير (reports:read) أو أعد تحديث الصفحة.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label htmlFor="rep-from" className="me-1.5 text-slate-500">
                        من تاريخ:
                      </label>
                      <input
                        id="rep-from"
                        type="date"
                        value={fromDate}
                        onChange={(e) => setFromDate(e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="rep-to" className="me-1.5 text-slate-500">
                        إلى تاريخ:
                      </label>
                      <input
                        id="rep-to"
                        type="date"
                        value={toDate}
                        onChange={(e) => setToDate(e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <select
                      aria-label="تصفية التقرير حسب الطبيب"
                      value={reportDoctorId}
                      onChange={(e) => setReportDoctorId(e.target.value)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                    >
                      <option value="">جميع الأطباء ({branches.length} فروع)</option>
                      {doctors.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onRequestPrint(
                        `التقرير الطبي والمالي والتشغيلي الشامل (${fromDate} إلى ${toDate})`,
                        [
                          `إجمالي المواعيد في الفترة: ${reportData.medical.totalAppointments} | الزيارات المكتملة: ${reportData.medical.totalVisits}`,
                          `نسبة حضور المواعيد: ${reportData.operational.attendanceRatePercent}%`,
                          `طلبات التحاليل: ${reportData.medical.totalLabOrders} | طلبات الأشعة: ${reportData.medical.totalRadiologyOrders}`,
                          `إجمالي الإيرادات المحصلة: ${formatMoney(
                            reportData.financial.totalRevenue,
                            activeCurrency,
                          )}`,
                          `إجمالي المصروفات: ${formatMoney(
                            reportData.financial.totalExpenses,
                            activeCurrency,
                          )}`,
                          `المديونيات المستحقة: ${formatMoney(
                            reportData.financial.outstandingDebt,
                            activeCurrency,
                          )}`,
                        ],
                      )
                    }
                    className="px-4 py-2 rounded-lg bg-[#173D5A] text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة التقرير PDF</span>
                  </button>
                </div>

                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <h2 className="text-base font-bold text-[#173D5A] dark:text-white mb-3">
                    تحليل أداء الأطباء والإيرادات ونسب الحضور (
                    {reportData.operational.attendanceRatePercent}% حضور عام)
                  </h2>
                  {(reportData.operational.byDoctor ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      لا توجد بيانات أداء مسجلة للأطباء ضمن الفترة المحددة.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <th className="py-2.5 text-start">الطبيب</th>
                            <th className="py-2.5 text-start">التخصص</th>
                            <th className="py-2.5 text-start">المواعيد</th>
                            <th className="py-2.5 text-start">الزيارات المكتملة</th>
                            <th className="py-2.5 text-start">إجمالي الفوترة</th>
                            <th className="py-2.5 text-start">المحصل الفعلي</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                          {(reportData.operational.byDoctor ?? []).map((row: any) => (
                            <tr key={row.doctorId}>
                              <td className="py-2.5 font-sans font-semibold text-slate-900 dark:text-white">
                                {row.doctorName}
                              </td>
                              <td className="py-2.5 font-sans text-slate-500">{row.specialty}</td>
                              <td className="py-2.5">{row.appointments}</td>
                              <td className="py-2.5">{row.completed}</td>
                              <td className="py-2.5">
                                <span className="bidi-ltr">
                                  {formatMoney(row.billed, activeCurrency)}
                                </span>
                              </td>
                              <td className="py-2.5 text-[#22A06B] font-semibold">
                                <span className="bidi-ltr">
                                  {formatMoney(row.collected, activeCurrency)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ))}
        </>
      )}

      {/* Modal: Create Invoice */}
      {showInvoiceModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="إصدار فاتورة جديدة"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
                إصدار فاتورة طبية جديدة
              </h2>
              <button
                type="button"
                aria-label="إغلاق نافذة الفاتورة"
                onClick={() => setShowInvoiceModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateInvoice} className="space-y-3">
              <div>
                <label htmlFor="inv-pat" className="block font-semibold mb-1">
                  المريض *
                </label>
                <select
                  id="inv-pat"
                  value={invForm.patientId}
                  onChange={(e) => setInvForm({ ...invForm, patientId: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-doc" className="block font-semibold mb-1">
                  الطبيب المعالج
                </label>
                <select
                  id="inv-doc"
                  value={invForm.doctorId}
                  onChange={(e) => setInvForm({ ...invForm, doctorId: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-desc" className="block font-semibold mb-1">
                  بيان الخدمة الطبية *
                </label>
                <input
                  id="inv-desc"
                  type="text"
                  required
                  value={invForm.description}
                  onChange={(e) => setInvForm({ ...invForm, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor="inv-price" className="block font-semibold mb-1">
                    القيمة
                  </label>
                  <input
                    id="inv-price"
                    type="number"
                    value={invForm.unitPrice}
                    onChange={(e) => setInvForm({ ...invForm, unitPrice: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="inv-disc" className="block font-semibold mb-1">
                    الخصم
                  </label>
                  <input
                    id="inv-disc"
                    type="number"
                    value={invForm.discountAmount}
                    onChange={(e) =>
                      setInvForm({ ...invForm, discountAmount: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="inv-paid" className="block font-semibold mb-1">
                    المدفوع الآن
                  </label>
                  <input
                    id="inv-paid"
                    type="number"
                    value={invForm.initialPaidAmount}
                    onChange={(e) =>
                      setInvForm({ ...invForm, initialPaidAmount: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="inv-method" className="block font-semibold mb-1">
                  طريقة الدفع
                </label>
                <select
                  id="inv-method"
                  value={invForm.paymentMethod}
                  onChange={(e) => setInvForm({ ...invForm, paymentMethod: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="CASH">نقدي (Cash)</option>
                  <option value="CARD">بطاقة بنكية (POS Card)</option>
                  <option value="INSTAPAY">إنستاباي (InstaPay)</option>
                  <option value="WALLET">محفظة إلكترونية</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowInvoiceModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                >
                  إصدار الفاتورة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record Atomic Payment */}
      {paymentTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تسجيل دفعة مالية"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-sm w-full p-6 space-y-4 text-xs">
            <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
              تحصيل دفعة — {paymentTarget.invoiceNumber}
            </h2>
            <p className="text-slate-500">
              المتبقي المستحق:{' '}
              <span className="font-mono font-bold text-[#DC5252]">
                {formatMoney(paymentTarget.remainingAmount, activeCurrency)}
              </span>
            </p>
            <form onSubmit={handleRecordPayment} className="space-y-3">
              <div>
                <label htmlFor="pay-amt" className="block font-semibold mb-1">
                  قيمة الدفعة *
                </label>
                <input
                  id="pay-amt"
                  type="number"
                  required
                  step="0.01"
                  max={Number(paymentTarget.remainingAmount)}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor="pay-mth" className="block font-semibold mb-1">
                  وسيلة السداد
                </label>
                <select
                  id="pay-mth"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="CASH">نقدي (Cash)</option>
                  <option value="CARD">بطاقة بنكية</option>
                  <option value="INSTAPAY">InstaPay</option>
                  <option value="BANK_TRANSFER">تحويل بنكي</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPaymentTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#22A06B] text-white font-semibold"
                >
                  تأكيد السداد
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Schedule Treatment & Dental Installments */}
      {installmentTargetInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="جدولة أقساط الفاتورة"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#173D5A] dark:text-white">
                  جدولة تقسيط الرصيد المتبقي — {installmentTargetInvoice.invoiceNumber}
                </h2>
                <p className="text-slate-500 mt-0.5">
                  المريض: {installmentTargetInvoice.patientName} · المتبقي للتقسيط:{' '}
                  <strong className="font-mono tabular-nums text-[#DC5252]">
                    {formatMoney(installmentTargetInvoice.remainingAmount, activeCurrency)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق نافذة التقسيط"
                onClick={() => setInstallmentTargetInvoice(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveInstallmentPlan} className="space-y-3.5">
              <div>
                <label htmlFor="inst-title" className="block font-semibold mb-1">
                  عنوان الخطة العلاجية (يظهر في إيصال المريض وواتساب)
                </label>
                <input
                  id="inst-title"
                  type="text"
                  required
                  value={instTitlePrefix}
                  onChange={(e) => setInstTitlePrefix(e.target.value)}
                  placeholder="مثال: تقويم الأسنان / جلسات العلاج الطبيعي"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="inst-count" className="block font-semibold mb-1">
                    عدد الأقساط (2 – 24)
                  </label>
                  <input
                    id="inst-count"
                    type="number"
                    min={2}
                    max={24}
                    required
                    value={instCount}
                    onChange={(e) => setInstCount(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="inst-interval" className="block font-semibold mb-1">
                    دورية الاستحقاق
                  </label>
                  <select
                    id="inst-interval"
                    value={instIntervalDays}
                    onChange={(e) => setInstIntervalDays(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value={30}>شهري (كل 30 يوماً)</option>
                    <option value={15}>نصف شهري (كل 15 يوماً)</option>
                    <option value={7}>أسبوعي (كل 7 أيام)</option>
                    <option value={60}>كل شهرين (60 يوماً)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="inst-first-date" className="block font-semibold mb-1">
                    تاريخ أول قسط *
                  </label>
                  <input
                    id="inst-first-date"
                    type="date"
                    required
                    value={instFirstDueDate}
                    onChange={(e) => setInstFirstDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono tabular-nums"
                  />
                </div>
              </div>

              {previewInstallments.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-700 dark:text-slate-200">
                    معاينة جدول الاستحقاقات قبل الاعتماد
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {previewInstallments.map((pRow) => (
                      <div
                        key={pRow.installmentNumber}
                        className="px-3.5 py-2 flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{pRow.title}</span>
                        <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                          <span className="text-slate-500">{pRow.dueDate}</span>
                          <span className="font-bold text-[#173D5A] dark:text-[#8CE6EC]">
                            {formatMoney(pRow.amount, activeCurrency)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setInstallmentTargetInvoice(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold"
                >
                  اعتماد جدول الأقساط
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WhatsApp Summary & Reminder Modal */}
      <WhatsAppShareModal payload={waPayload} onClose={() => setWaPayload(null)} />
    </div>
  );
}
