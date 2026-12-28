import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarCheck2,
  CreditCard,
  Layers,
  RefreshCw,
  Stethoscope,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { DashboardMetrics } from '../types/hakeem';
import { formatMoney } from '../utils/exportHelpers';
import {
  HorizontalDistributionBars,
  PatientsTrendLineChart,
  RevenueVsExpensesChart,
} from './SvgCharts';

interface DashboardViewProps {
  currency: string;
  onNavigate: (section: string) => void;
}

interface ExecutiveBriefingPayload {
  date: string;
  metrics: {
    todayAppointments: number | null;
    unconfirmedBookings: number | null;
    openInvoicesCount: number | null;
    openInvoicesRemainingAmount: number | null;
    lowStockMedicationsCount: number | null;
    pendingPhysicianAiReviews: number | null;
    enabledSpecialtiesCount: number;
  };
}

export function DashboardView({ currency, onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<DashboardMetrics | null>(null);
  const [briefing, setBriefing] = useState<ExecutiveBriefingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, briefSettled] = await Promise.all([
        apiFetch<DashboardMetrics>('/api/dashboard'),
        apiFetch<ExecutiveBriefingPayload>('/api/executive-briefing').catch(() => null),
      ]);
      setData(dashRes);
      setBriefing(briefSettled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل مؤشرات العيادة.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse p-4"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 text-center space-y-3">
        <p className="text-sm text-[#DC5252] font-medium">{error ?? 'تعذر تحميل البيانات.'}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const { kpis } = data;

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">
            لوحة المؤشرات التشغيلية والطبية
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            قراءة حية ومباشرة من قاعدة بيانات العيادة · العملة المعتمدة {currency}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadDashboard}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث المؤشرات</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('specialties')}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#4DB7BD] bg-[#4DB7BD]/10 text-[#173D5A] dark:text-[#4DB7BD] hover:bg-[#4DB7BD]/20 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>التخصصات الطبية (12)</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white whitespace-nowrap"
          >
            حجز موعد جديد
          </button>
        </div>
      </div>

      {/* Executive Morning Clinic Briefing & AI Governance Strip (Zero-pill single-elevation) */}
      {briefing && (
        <section
          aria-label="الموجز التنفيذي الصباحي وحوكمة الذكاء الطبي"
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <div className="text-xs font-bold text-[#173D5A] dark:text-white">
              الموجز التنفيذي اليومي للعيادة وحوكمة الاعتماد الطبي ·{' '}
              <span className="font-mono tabular-nums font-normal text-slate-500 dark:text-slate-400">
                {briefing.date}
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                التخصصات المفعلة:{' '}
                <strong className="font-mono tabular-nums text-[#173D5A] dark:text-white">
                  {briefing.metrics.enabledSpecialtiesCount}
                </strong>
              </span>
              {briefing.metrics.pendingPhysicianAiReviews !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    مقترحات AI بانتظار اعتماد الطبيب:{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        briefing.metrics.pendingPhysicianAiReviews > 0
                          ? 'text-[#E6A23C]'
                          : 'text-[#22A06B]'
                      }`}
                    >
                      {briefing.metrics.pendingPhysicianAiReviews}
                    </strong>
                  </span>
                </>
              )}
              {briefing.metrics.unconfirmedBookings !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    حجوزات بانتظار التأكيد:{' '}
                    <strong className="font-mono tabular-nums">
                      {briefing.metrics.unconfirmedBookings}
                    </strong>
                  </span>
                </>
              )}
              {briefing.metrics.openInvoicesCount !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    فواتير مفتوحة:{' '}
                    <strong className="font-mono tabular-nums">
                      {briefing.metrics.openInvoicesCount}
                    </strong>
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('ai')}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-[#4DB7BD] text-xs font-semibold text-[#173D5A] dark:text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Bot className="w-3.5 h-3.5 text-[#4DB7BD]" />
            <span>
              {briefing.metrics.pendingPhysicianAiReviews &&
              briefing.metrics.pendingPhysicianAiReviews > 0
                ? `مراجعة مقترحات الذكاء الطبي (${briefing.metrics.pendingPhysicianAiReviews})`
                : 'فتح مركز الذكاء الطبي AI'}
            </span>
          </button>
        </section>
      )}

      {/* Primary KPI Grid (14 real database indicators organized cleanly) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>إجمالي المرضى النشطين</span>
            <Users className="w-4 h-4 text-[#4DB7BD]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
            <span className="bidi-ltr">{kpis.totalPatients}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            الجدد اليوم:{' '}
            <span className="bidi-ltr font-mono tabular-nums font-semibold text-[#22A06B]">
              +{kpis.newPatientsToday}
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>مواعيد اليوم والإشغال</span>
            <CalendarCheck2 className="w-4 h-4 text-[#4DB7BD]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
            <span className="bidi-ltr">{kpis.appointmentsToday}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            القادمة <span className="bidi-ltr font-mono">{kpis.upcomingAppointments}</span> · الملغاة{' '}
            <span className="bidi-ltr font-mono">{kpis.cancelledAppointments}</span> · إشغال{' '}
            <span className="bidi-ltr font-mono">{kpis.occupancyRatePercent}%</span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الإيرادات الشهرية المحصلة</span>
            <TrendingUp className="w-4 h-4 text-[#22A06B]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
            <span className="bidi-ltr">{formatMoney(kpis.monthlyRevenue, currency)}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            إيراد اليوم: <span className="bidi-ltr font-mono">{formatMoney(kpis.dailyRevenue, currency)}</span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>صافي الربح التشغيلي (شهري)</span>
            <CreditCard className="w-4 h-4 text-[#4DB7BD]" />
          </div>
          <div
            className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
              kpis.netProfit >= 0 ? 'text-[#22A06B]' : 'text-[#DC5252]'
            }`}
          >
            <span className="bidi-ltr">{formatMoney(kpis.netProfit, currency)}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            المصروفات: <span className="bidi-ltr font-mono">{formatMoney(kpis.monthlyExpenses, currency)}</span>
          </div>
        </div>
      </div>

      {/* Secondary Operational Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('doctors')}
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">الطاقم الطبي النشط</div>
            <div className="text-lg font-bold tabular-nums text-[#173D5A] dark:text-white mt-0.5">
              <span className="font-mono">{kpis.totalDoctors}</span> أطباء
            </div>
          </div>
          <Stethoscope className="w-5 h-5 text-[#4DB7BD] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('finance')}
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#E6A23C] text-start transition-colors flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">الفواتير غير المسددة</div>
            <div className="text-lg font-bold tabular-nums text-[#E6A23C] mt-0.5">
              <span className="font-mono">{kpis.unpaidInvoicesCount}</span> فاتورة ·{' '}
              <span className="bidi-ltr font-mono">{formatMoney(kpis.unpaidInvoicesAmount, currency)}</span>
            </div>
          </div>
          <Activity className="w-5 h-5 text-[#E6A23C] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('pharmacy')}
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#DC5252] text-start transition-colors flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">تنبيهات نقص الأدوية بالصيدلية</div>
            <div
              className={`text-lg font-bold tabular-nums mt-0.5 ${
                kpis.lowStockCount > 0 ? 'text-[#DC5252]' : 'text-[#22A06B]'
              }`}
            >
              {kpis.lowStockCount > 0 ? (
                <>
                  <span className="font-mono">{kpis.lowStockCount}</span> أصناف دون حد الطلب
                </>
              ) : (
                'المخزون آمن'
              )}
            </div>
          </div>
          <AlertTriangle
            className={`w-5 h-5 shrink-0 ${kpis.lowStockCount > 0 ? 'text-[#DC5252]' : 'text-[#22A06B]'}`}
          />
        </button>
      </div>

      {/* Main Analytics Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
              مقارنة الإيرادات والمصروفات خلال آخر 12 شهراً
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              مرر المؤشر فوق أي شهر لمعاينة القيم المالية الدقيقة
            </p>
          </div>
          <RevenueVsExpensesChart data={data.charts.revenue12Months} currency={currency} />
        </section>

        <section className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#173D5A] dark:text-white">نمو المرضى الجدد</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">التسجيلات الشهرية للمرضى</p>
            </div>
            <UserPlus className="w-4 h-4 text-[#4DB7BD]" />
          </div>
          <PatientsTrendLineChart data={data.charts.newPatientsTrend} />
        </section>
      </div>

      {/* Specialty Distribution, Doctor Performance & Top Services */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-bold text-[#173D5A] dark:text-white mb-4">
            توزيع المواعيد حسب التخصص
          </h2>
          <HorizontalDistributionBars
            items={data.charts.specialtyDistribution.map((s) => ({
              label: s.specialty,
              value: s.count,
              subValue: 'موعد',
            }))}
          />
        </section>

        <section className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-bold text-[#173D5A] dark:text-white mb-4">
            أكثر الأطباء نشاطاً وإيراداً
          </h2>
          {data.topDoctors.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد زيارات أطباء مسجلة بعد في هذه العيادة.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.topDoctors.slice(0, 5).map((doc) => (
                <div key={doc.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {doc.fullName}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {doc.specialty} · <span className="font-mono tabular-nums">{doc.visitsCount}</span> زيارة
                    </div>
                  </div>
                  <div className="bidi-ltr font-mono tabular-nums font-semibold text-[#173D5A] dark:text-[#4DB7BD] shrink-0">
                    {formatMoney(doc.revenue, currency)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-bold text-[#173D5A] dark:text-white mb-4">
            أكثر الخدمات الطبية طلباً
          </h2>
          <HorizontalDistributionBars
            items={data.topServices.map((srv) => ({
              label: srv.serviceName,
              value: srv.count,
              subValue: formatMoney(srv.revenue, currency),
            }))}
          />
        </section>
      </div>
    </div>
  );
}
