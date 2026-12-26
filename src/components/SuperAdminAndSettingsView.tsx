import React, { useEffect, useState } from 'react';
import { Building2, Check, Eye, RefreshCw, Save, Settings, ShieldCheck } from 'lucide-react';
import { apiFetch, setSuperAdminInspectedTenant } from '../lib/firebase';
import type { TenantSummary } from '../types/hakeem';
import { formatMoney } from '../utils/exportHelpers';

interface SuperAdminAndSettingsViewProps {
  mode: 'settings' | 'super_admin';
  canWriteSettings: boolean;
  inspectedTenantId: number | null;
  onSelectInspectedTenant: (tenantId: number | null, clinicName?: string) => void;
  onTenantUpdated: (tenant: TenantSummary) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminAndSettingsView({
  mode,
  canWriteSettings,
  inspectedTenantId,
  onSelectInspectedTenant,
  onTenantUpdated,
  onNotify,
}: SuperAdminAndSettingsViewProps) {
  if (mode === 'super_admin') {
    return (
      <SuperAdminConsole
        inspectedTenantId={inspectedTenantId}
        onSelectInspectedTenant={onSelectInspectedTenant}
        onNotify={onNotify}
      />
    );
  }

  return (
    <ClinicSettingsPanel
      canWriteSettings={canWriteSettings}
      onTenantUpdated={onTenantUpdated}
      onNotify={onNotify}
    />
  );
}

function ClinicSettingsPanel({
  canWriteSettings,
  onTenantUpdated,
  onNotify,
}: {
  canWriteSettings: boolean;
  onTenantUpdated: (tenant: TenantSummary) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [branchesCount, setBranchesCount] = useState(0);
  const [notificationChannels, setNotificationChannels] = useState<{
    whatsappReady: boolean;
    smsReady: boolean;
    emailReady: boolean;
  }>({ whatsappReady: false, smsReady: false, emailReady: false });

  const [form, setForm] = useState({
    nameAr: '',
    nameEn: '',
    phone: '',
    email: '',
    address: '',
    currency: 'EGP',
    timezone: 'Africa/Cairo',
    taxRatePercent: '0',
    workStart: '09:00',
    workEnd: '22:00',
    holidaysText: 'Friday',
    prescriptionHeader: '',
    reportFooter: '',
    aiEnabled: true,
  });

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ tenant: TenantSummary; branches: any[] }>('/api/settings');
      if (res.tenant) {
        const t = res.tenant;
        setForm({
          nameAr: t.nameAr ?? '',
          nameEn: t.nameEn ?? '',
          phone: t.phone ?? '',
          email: t.email ?? '',
          address: t.address ?? '',
          currency: t.currency ?? 'EGP',
          timezone: t.timezone ?? 'Africa/Cairo',
          taxRatePercent: String(t.taxRatePercent ?? '0'),
          workStart: t.workingHoursJson?.start ?? '09:00',
          workEnd: t.workingHoursJson?.end ?? '22:00',
          holidaysText: (t.workingHoursJson?.holidays ?? ['Friday']).join(', '),
          prescriptionHeader: t.prescriptionHeader ?? '',
          reportFooter: t.reportFooter ?? '',
          aiEnabled: Boolean(t.aiEnabled),
        });
        if (t.notificationSettingsJson) {
          setNotificationChannels(t.notificationSettingsJson);
        }
      }
      setBranchesCount(res.branches?.length ?? 0);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل إعدادات العيادة.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteSettings) return;
    setSaving(true);
    try {
      const holidays = form.holidaysText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await apiFetch<{ tenant: TenantSummary }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          nameAr: form.nameAr,
          nameEn: form.nameEn,
          phone: form.phone,
          email: form.email,
          address: form.address,
          currency: form.currency,
          timezone: form.timezone,
          taxRatePercent: Number(form.taxRatePercent) || 0,
          prescriptionHeader: form.prescriptionHeader,
          reportFooter: form.reportFooter,
          aiEnabled: form.aiEnabled,
          workingHoursJson: {
            start: form.workStart,
            end: form.workEnd,
            holidays,
          },
        }),
      });

      if (res.tenant) {
        onTenantUpdated(res.tenant);
      }
      onNotify('تم حفظ إعدادات العيادة وتحديث التفضيلات بنجاح.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
        جاري تحميل إعدادات العيادة...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-bold text-[#173D5A] dark:text-slate-100 flex items-center gap-2">
              <Settings className="w-5 h-5 text-[#4DB7BD]" />
              <span>إعدادات العيادة وتخصيص النظام</span>
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              ضبط الهوية المؤسسية، العملة والضرائب، ساعات العمل، قوالب الروشتات، وحالة قنوات الإشعارات ({branchesCount} فروع مسجلة).
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="mt-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-name-ar" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                اسم العيادة / المركز الطبي (بالعربية)
              </label>
              <input
                id="cfg-name-ar"
                type="text"
                required
                disabled={!canWriteSettings}
                value={form.nameAr}
                onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="cfg-name-en" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                الاسم بالإنجليزية (English Clinic Name)
              </label>
              <input
                id="cfg-name-en"
                type="text"
                required
                disabled={!canWriteSettings}
                value={form.nameEn}
                onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="cfg-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                رقم الهاتف الموحد
              </label>
              <input
                id="cfg-phone"
                type="text"
                disabled={!canWriteSettings}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="cfg-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                البريد الإلكتروني الرسمي
              </label>
              <input
                id="cfg-email"
                type="email"
                disabled={!canWriteSettings}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="cfg-address" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                العنوان الرئيسي للعيادة
              </label>
              <input
                id="cfg-address"
                type="text"
                disabled={!canWriteSettings}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="cfg-currency" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                العملة الافتراضية للفواتير والتقارير
              </label>
              <select
                id="cfg-currency"
                disabled={!canWriteSettings}
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="EGP">جنيه مصري (EGP)</option>
                <option value="SAR">ريال سعودي (SAR)</option>
                <option value="AED">درهم إماراتي (AED)</option>
                <option value="KWD">دينار كويتي (KWD)</option>
                <option value="USD">دولار أمريكي (USD)</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-tax" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                نسبة الضريبة الافتراضية (%)
              </label>
              <input
                id="cfg-tax"
                type="number"
                step="0.5"
                min="0"
                max="50"
                disabled={!canWriteSettings}
                value={form.taxRatePercent}
                onChange={(e) => setForm({ ...form, taxRatePercent: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="cfg-start" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                بداية ساعات العمل اليومية
              </label>
              <input
                id="cfg-start"
                type="time"
                disabled={!canWriteSettings}
                value={form.workStart}
                onChange={(e) => setForm({ ...form, workStart: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="cfg-end" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                نهاية ساعات العمل اليومية
              </label>
              <input
                id="cfg-end"
                type="time"
                disabled={!canWriteSettings}
                value={form.workEnd}
                onChange={(e) => setForm({ ...form, workEnd: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="cfg-rx-header" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                ترويسة الوصفات الطبية المطبوعة (Prescription Header)
              </label>
              <input
                id="cfg-rx-header"
                type="text"
                disabled={!canWriteSettings}
                value={form.prescriptionHeader}
                onChange={(e) => setForm({ ...form, prescriptionHeader: e.target.value })}
                placeholder="مثال: مركز حكيم التخصصي — ترخيص وزارة الصحة رقم ..."
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="cfg-footer" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                تذييل التقارير والفواتير المطبوعة (Report Footer)
              </label>
              <input
                id="cfg-footer"
                type="text"
                disabled={!canWriteSettings}
                value={form.reportFooter}
                onChange={(e) => setForm({ ...form, reportFooter: e.target.value })}
                placeholder="مثال: مع تمنياتنا بالشفاء العاجل — للاستفسار والطوارئ ..."
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* AI Toggle */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                تفعيل مساعد حكيم الذكي (HAKEEM AI Assistant)
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                السماح للأدوار المصرح لها بالتحليل الذكي وتلخيص الملفات الطبية عبر الخادم
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canWriteSettings}
                checked={form.aiEnabled}
                onChange={(e) => setForm({ ...form, aiEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#173D5A]"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {form.aiEnabled ? 'مُفعّل' : 'مُعطّل'}
              </span>
            </label>
          </div>

          {canWriteSettings && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#173D5A] hover:bg-[#123047] text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'جاري الحفظ...' : 'حفظ إعدادات العيادة'}</span>
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Honest External Messaging Integration Readiness */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
          جاهزية قنوات الإرسال الخارجية (البريد الإلكتروني · SMS · WhatsApp Business API)
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          يعمل مركز الإشعارات الداخلي في الوقت الفعلي من قاعدة البيانات. يتطلب الإرسال الخارجي الفعلي لرسائل التذكير تزويد مفاتيح مزود الخدمة (SMTP / Twilio / WhatsApp Cloud API) في متغيرات بيئة الخادم عند النشر المستقل، ولا يقوم النظام بمحاكاة إرسال خارجي وهمي.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-xs">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-slate-900 dark:text-slate-100">الإشعارات الداخلية للنظام</div>
            <div className="text-[#22A06B] mt-1 font-medium">مفعلة ومتصلة بقاعدة البيانات</div>
          </div>
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-slate-900 dark:text-slate-100">WhatsApp Business / SMS</div>
            <div className="text-slate-500 dark:text-slate-400 mt-1">
              {notificationChannels.whatsappReady ? 'مُهيأ للإرسال' : 'بانتظار ربط مفاتيح المزود الخارجي'}
            </div>
          </div>
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-slate-900 dark:text-slate-100">البريد الإلكتروني (SMTP)</div>
            <div className="text-slate-500 dark:text-slate-400 mt-1">
              {notificationChannels.emailReady ? 'مُهيأ للإرسال' : 'بانتظار ربط إعدادات SMTP على الخادم'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SuperAdminConsole({
  inspectedTenantId,
  onSelectInspectedTenant,
  onNotify,
}: {
  inspectedTenantId: number | null;
  onSelectInspectedTenant: (tenantId: number | null, clinicName?: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    stats: {
      totalClinics: number;
      activeClinics: number;
      demoClinics: number;
      platformRevenue: number;
    };
    clinics: any[];
    plans: any[];
    auditLogs: any[];
  } | null>(null);

  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planForm, setPlanForm] = useState({
    priceMonthly: 0,
    maxUsers: 10,
    maxBranches: 1,
    maxPatients: 1000,
    aiMonthlyQuota: 200,
  });

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/api/super-admin/overview');
      setData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل لوحة إدارة المنصة SaaS.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const toggleClinicStatus = async (clinicId: number, nextActive: boolean) => {
    try {
      await apiFetch(`/api/super-admin/tenants/${clinicId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      onNotify(nextActive ? 'تم تفعيل حساب العيادة.' : 'تم إيقاف حساب العيادة مؤقتاً.', 'success');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحديث حالة العيادة.', 'error');
    }
  };

  const changeClinicPlan = async (clinicId: number, planId: number) => {
    try {
      await apiFetch(`/api/super-admin/tenants/${clinicId}`, {
        method: 'PATCH',
        body: JSON.stringify({ planId }),
      });
      onNotify('تم تحديث باقة اشتراك العيادة بنجاح.', 'success');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تغيير باقة الاشتراك.', 'error');
    }
  };

  const startEditPlan = (plan: any) => {
    setEditingPlanId(plan.id);
    setPlanForm({
      priceMonthly: Number(plan.priceMonthly ?? 0),
      maxUsers: Number(plan.maxUsers ?? 5),
      maxBranches: Number(plan.maxBranches ?? 1),
      maxPatients: Number(plan.maxPatients ?? 500),
      aiMonthlyQuota: Number(plan.aiMonthlyQuota ?? 100),
    });
  };

  const savePlan = async (planId: number) => {
    try {
      await apiFetch(`/api/super-admin/plans/${planId}`, {
        method: 'PUT',
        body: JSON.stringify(planForm),
      });
      setEditingPlanId(null);
      onNotify('تم تحديث حدود وتسعير الباقة مباشرة دون تعديل الكود.', 'success');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ تعديلات الباقة.', 'error');
    }
  };

  if (loading || !data) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
        جاري تحميل لوحة إدارة المنصة والاشتراكات...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#173D5A] dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#4DB7BD]" />
            <span>لوحة Super Admin لإدارة منصة HAKEEM AI SaaS</span>
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            إدارة العيادات المشتركة، تفعيل وتعليق الحسابات، تخصيص خطط الاشتراك وحدودها، ومراجعة سجل التدقيق الأمني الشامل.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث البيانات</span>
        </button>
      </div>

      {/* Platform KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي العيادات المسجلة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {data.stats.totalClinics}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">العيادات النشطة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#22A06B] mt-1">
            {data.stats.activeClinics}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">بيئات العرض التجريبية المعزولة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {data.stats.demoClinics}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">إيرادات اشتراكات المنصة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD] mt-1">
            <span className="bidi-ltr">{formatMoney(data.stats.platformRevenue, 'EGP')}</span>
          </div>
        </div>
      </div>

      {/* Clinics Tenants Mobile Cards & Desktop Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#4DB7BD]" />
            <span>العيادات والمراكز الطبية المشتركة</span>
          </h3>
          {inspectedTenantId && (
            <button
              type="button"
              onClick={() => {
                setSuperAdminInspectedTenant(null);
                onSelectInspectedTenant(null);
              }}
              className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
            >
              إنهاء وضع معاينة العيادة المحددة
            </button>
          )}
        </div>

        {/* Mobile Clinics Stacked Cards (< 768px) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
          {data.clinics.map((clinic) => (
            <div key={clinic.id} className="p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-slate-100">{clinic.nameAr}</div>
                  <div className="text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    <span className="bidi-ltr">{clinic.slug}</span> · {clinic.currency}
                  </div>
                </div>
                <span className={clinic.isActive ? 'text-[#22A06B] font-semibold' : 'text-[#DC5252] font-semibold'}>
                  {clinic.isActive ? 'نشطة' : 'موقوفة'}
                </span>
              </div>

              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>{clinic.isDemo ? 'بيانات تجريبية [DEMO]' : 'حساب إنتاجي'}</span>
                <span className="font-mono tabular-nums">
                  {clinic.usersCount} مستخدم · {clinic.patientsCount} مريض
                </span>
              </div>

              <select
                aria-label={`باقة اشتراك ${clinic.nameAr}`}
                value={clinic.planId ?? ''}
                onChange={(e) => void changeClinicPlan(clinic.id, Number(e.target.value))}
                className="w-full min-h-10 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {data.plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    الباقة: {p.nameAr}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSuperAdminInspectedTenant(clinic.id);
                    onSelectInspectedTenant(clinic.id, clinic.nameAr);
                    onNotify(`تم تفعيل معاينة عيادة: ${clinic.nameAr}`, 'success');
                  }}
                  className="flex-1 min-h-10 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{inspectedTenantId === clinic.id ? 'قيد المعاينة' : 'معاينة النطاق'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleClinicStatus(clinic.id, !clinic.isActive)}
                  className={`min-h-10 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 ${
                    clinic.isActive ? 'text-[#DC5252]' : 'text-[#22A06B]'
                  }`}
                >
                  {clinic.isActive ? 'إيقاف مؤقت' : 'إعادة تفعيل'}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Clinics Table (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="bg-slate-50 dark:bg-slate-950 text-xs text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">العيادة</th>
                <th className="py-3 px-4 text-start font-semibold">النوع · الحالة</th>
                <th className="py-3 px-4 text-start font-semibold">الباقة الحالية</th>
                <th className="py-3 px-4 text-start font-semibold">المستخدمون · المرضى</th>
                <th className="py-3 px-4 text-start font-semibold">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.clinics.map((clinic) => (
                <tr key={clinic.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{clinic.nameAr}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      <span className="bidi-ltr">{clinic.slug}</span> · {clinic.currency}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <span className={clinic.isActive ? 'text-[#22A06B] font-semibold' : 'text-[#DC5252] font-semibold'}>
                      {clinic.isActive ? 'نشطة' : 'موقوفة'}
                    </span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {clinic.isDemo ? 'بيانات تجريبية [DEMO]' : 'حساب إنتاجي'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      aria-label={`باقة اشتراك ${clinic.nameAr}`}
                      value={clinic.planId ?? ''}
                      onChange={(e) => void changeClinicPlan(clinic.id, Number(e.target.value))}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      {data.plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nameAr}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {clinic.usersCount} مستخدم · {clinic.patientsCount} مريض
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSuperAdminInspectedTenant(clinic.id);
                          onSelectInspectedTenant(clinic.id, clinic.nameAr);
                          onNotify(`تم تفعيل معاينة عيادة: ${clinic.nameAr}`, 'success');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{inspectedTenantId === clinic.id ? 'قيد المعاينة' : 'معاينة النطاق'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleClinicStatus(clinic.id, !clinic.isActive)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                          clinic.isActive
                            ? 'text-[#DC5252] hover:bg-red-50 dark:hover:bg-red-950/30'
                            : 'text-[#22A06B] hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                        }`}
                      >
                        {clinic.isActive ? 'إيقاف مؤقت' : 'إعادة تفعيل'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Subscription Plans Customization */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            إدارة وتخصيص باقات الاشتراك (SaaS Subscription Plans)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            تعديل الأسعار الشهرية وحدود المستخدمين والفروع والمرضى وحصة الذكاء الاصطناعي ديناميكياً
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {data.plans.map((plan) => {
            const isEditing = editingPlanId === plan.id;
            return (
              <div
                key={plan.id}
                className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{plan.code}</div>
                  <div className="text-base font-bold text-[#173D5A] dark:text-slate-100">{plan.nameAr}</div>
                  {!isEditing ? (
                    <>
                      <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatMoney(Number(plan.priceMonthly), 'EGP')}{' '}
                        <span className="text-xs font-normal text-slate-500">/ شهرياً</span>
                      </div>
                      <div className="pt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                        <div>الحد الأقصى للمستخدمين: {plan.maxUsers}</div>
                        <div>الحد الأقصى للفروع: {plan.maxBranches}</div>
                        <div>الحد الأقصى للمرضى: {plan.maxPatients}</div>
                        <div>حصة الذكاء الاصطناعي: {plan.aiMonthlyQuota} طلب/شهر</div>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-2 pt-1 text-xs">
                      <div>
                        <label className="block text-slate-500 mb-0.5">الاشتراك الشهري (EGP)</label>
                        <input
                          type="number"
                          value={planForm.priceMonthly}
                          onChange={(e) => setPlanForm({ ...planForm, priceMonthly: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-0.5">حد المستخدمين</label>
                        <input
                          type="number"
                          value={planForm.maxUsers}
                          onChange={(e) => setPlanForm({ ...planForm, maxUsers: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-0.5">حد الفروع</label>
                        <input
                          type="number"
                          value={planForm.maxBranches}
                          onChange={(e) => setPlanForm({ ...planForm, maxBranches: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-0.5">حد المرضى</label>
                        <input
                          type="number"
                          value={planForm.maxPatients}
                          onChange={(e) => setPlanForm({ ...planForm, maxPatients: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-0.5">حصة الذكاء الاصطناعي</label>
                        <input
                          type="number"
                          value={planForm.aiMonthlyQuota}
                          onChange={(e) => setPlanForm({ ...planForm, aiMonthlyQuota: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {!isEditing ? (
                  <button
                    type="button"
                    onClick={() => startEditPlan(plan)}
                    className="w-full py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    تخصيص حدود الباقة
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void savePlan(plan.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>حفظ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPlanId(null)}
                      className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Platform Audit Logs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            سجل التدقيق الأمني الشامل (Platform Audit Trail)
          </h3>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-4 text-start font-semibold">التوقيت</th>
                <th className="py-2.5 px-4 text-start font-semibold">المستخدم</th>
                <th className="py-2.5 px-4 text-start font-semibold">الإجراء</th>
                <th className="py-2.5 px-4 text-start font-semibold">الكيان</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {new Date(log.createdAt).toLocaleString('ar-EG')}
                  </td>
                  <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200 font-mono">
                    {log.actorEmail ?? 'system'}
                  </td>
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                    {log.action}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400">
                    {log.entityType} #{log.entityId ?? '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
