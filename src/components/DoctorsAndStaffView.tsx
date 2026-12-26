import React, { useEffect, useState } from 'react';
import { Building2, Plus, Shield, Stethoscope, UserCog, X } from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { ROLE_LABELS } from '../utils/clinicalLogic';
import { formatMoney } from '../utils/exportHelpers';
import type { RoleCode } from '../types/hakeem';

interface DoctorsAndStaffViewProps {
  currency: string;
  canWriteStaff: boolean;
  canWriteSettings: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function DoctorsAndStaffView({
  currency,
  canWriteStaff,
  canWriteSettings,
  onNotify,
}: DoctorsAndStaffViewProps) {
  const [subTab, setSubTab] = useState<'doctors' | 'staff' | 'branches'>('doctors');
  const [doctors, setDoctors] = useState<any[]>([]);
  const [specialties, setSpecialties] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [brokenAvatars, setBrokenAvatars] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);

  const [showDocModal, setShowDocModal] = useState(false);
  const [docForm, setDocForm] = useState({
    fullName: '',
    qualification: '',
    specialtyId: 0,
    branchId: 0,
    experienceYears: 8,
    phone: '',
    email: '',
    consultationFee: 600,
    revenueSharePercent: 40,
    workStartTime: '09:00',
    workEndTime: '21:00',
  });

  const [showStaffModal, setShowStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    primaryRole: 'RECEPTIONIST',
    branchId: 0,
  });

  const [branchNameAr, setBranchNameAr] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [serviceNameAr, setServiceNameAr] = useState('');
  const [servicePrice, setServicePrice] = useState(500);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [dir, stf] = await Promise.all([
        apiFetch<{ doctors: any[]; specialties: any[]; services: any[]; branches: any[] }>('/api/directory'),
        apiFetch<{ staff: any[] }>('/api/staff').catch(() => ({ staff: [] })),
      ]);
      setDoctors(dir.doctors);
      setSpecialties(dir.specialties);
      setServices(dir.services);
      setBranches(dir.branches);
      setStaff(stf.staff);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل بيانات الطاقم الطبي.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/doctors', {
        method: 'POST',
        body: JSON.stringify({
          ...docForm,
          specialtyId: docForm.specialtyId || specialties[0]?.id || null,
          branchId: docForm.branchId || branches[0]?.id || null,
        }),
      });
      onNotify('تم إضافة الطبيب وجدول مواعيده بنجاح.');
      setShowDocModal(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إضافة الطبيب.', 'error');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify({
          ...staffForm,
          branchId: staffForm.branchId || branches[0]?.id || null,
        }),
      });
      onNotify('تم إنشاء حساب الموظف وتعيين صلاحيات RBAC بنجاح.');
      setShowStaffModal(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إنشاء حساب الموظف.', 'error');
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/branches', {
        method: 'POST',
        body: JSON.stringify({ nameAr: branchNameAr, address: branchAddress }),
      });
      setBranchNameAr('');
      setBranchAddress('');
      onNotify('تم إضافة الفرع الجديد.');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إضافة الفرع.', 'error');
    }
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/services', {
        method: 'POST',
        body: JSON.stringify({ nameAr: serviceNameAr, price: servicePrice, durationMin: 20 }),
      });
      setServiceNameAr('');
      onNotify('تم إضافة الخدمة الطبية وتحديد تسعيرها.');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إضافة الخدمة.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">
            الأطباء والموظفون والفروع (RBAC)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            إدارة الأطباء والتخصصات ونسب الإيرادات وصلاحيات الطاقم الإداري والطبي
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canWriteStaff && subTab === 'doctors' && (
            <button
              type="button"
              onClick={() => {
                setDocForm({
                  fullName: '',
                  qualification: '',
                  specialtyId: specialties[0]?.id ?? 0,
                  branchId: branches[0]?.id ?? 0,
                  experienceYears: 8,
                  phone: '',
                  email: '',
                  consultationFee: 600,
                  revenueSharePercent: 40,
                  workStartTime: '09:00',
                  workEndTime: '21:00',
                });
                setShowDocModal(true);
              }}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة طبيب جديد</span>
            </button>
          )}
          {canWriteStaff && subTab === 'staff' && (
            <button
              type="button"
              onClick={() => setShowStaffModal(true)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة موظف بصلاحيات</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl max-w-full overflow-x-auto no-scrollbar w-fit text-xs">
        {[
          { id: 'doctors', label: `الأطباء (${doctors.length})` },
          { id: 'staff', label: `المستخدمون والصلاحيات (${staff.length})` },
          { id: 'branches', label: `الفروع والخدمات (${branches.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`min-h-10 px-4 py-2 rounded-lg font-semibold transition-colors whitespace-nowrap shrink-0 ${
              subTab === t.id
                ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">جاري التحميل...</div>
      ) : (
        <>
          {subTab === 'doctors' &&
            (doctors.length === 0 ? (
              <div className="p-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  لم يتم تسجيل أطباء في هذه العيادة بعد.
                </p>
                {canWriteStaff && (
                  <button
                    type="button"
                    onClick={() => setShowDocModal(true)}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                  >
                    إضافة أول طبيب للعيادة
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {doctors.map((doc) => {
                  const spec = specialties.find((s) => s.id === doc.specialtyId);
                  const br = branches.find((b) => b.id === doc.branchId);
                  return (
                    <div
                      key={doc.id}
                      className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <div className="flex items-center gap-3.5">
                        {doc.avatarUrl && !brokenAvatars[doc.id] ? (
                          <img
                            src={doc.avatarUrl}
                            alt={doc.fullName}
                            referrerPolicy="no-referrer"
                            onError={() => setBrokenAvatars((prev) => ({ ...prev, [doc.id]: true }))}
                            className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-xl bg-[#173D5A]/10 dark:bg-[#4DB7BD]/15 flex items-center justify-center shrink-0">
                            <Stethoscope className="w-6 h-6 text-[#173D5A] dark:text-[#4DB7BD]" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-[#173D5A] dark:text-white truncate">
                            {doc.fullName}
                          </h3>
                          <p className="text-xs text-[#4DB7BD] font-semibold">
                            {spec?.nameAr || 'طب عام'} · خبرة {doc.experienceYears} سنة
                          </p>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {doc.qualification}
                      </p>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          {br?.nameAr || 'الفرع الرئيسي'}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-[#173D5A] dark:text-white shrink-0">
                          الكشف: <span className="bidi-ltr">{formatMoney(doc.consultationFee, currency)}</span> · نسبة{' '}
                          <span className="bidi-ltr">{doc.revenueSharePercent}%</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}

          {subTab === 'staff' && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
              {staff.length === 0 ? (
                <div className="p-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    لا توجد حسابات موظفين متاحة للعرض حالياً
                  </p>
                  <p>
                    يتطلب استعراض قائمة المستخدمين وصلاحياتهم صلاحية إدارة الطاقم (مدير أو مالك العيادة).
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile Staff Cards (< 768px) */}
                  <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {staff.map((u) => (
                      <div key={u.id} className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                            <UserCog className="w-4 h-4 text-[#4DB7BD] shrink-0" />
                            <span>{u.fullName}</span>
                          </span>
                          <span
                            className={`font-semibold ${
                              u.isActive ? 'text-[#22A06B]' : 'text-[#DC5252]'
                            }`}
                          >
                            {u.isActive ? 'نشط' : 'معطل'}
                          </span>
                        </div>
                        <div className="bidi-ltr font-mono text-slate-500 dark:text-slate-400">
                          {u.email}
                        </div>
                        <div className="font-semibold text-[#173D5A] dark:text-[#4DB7BD] inline-flex items-center gap-1">
                          <Shield className="w-3.5 h-3.5" />
                          <span>{ROLE_LABELS[u.primaryRole as RoleCode]?.ar ?? u.primaryRole}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Staff Table (>= 768px) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs text-start">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500">
                          <th className="py-3 px-4 text-start">الاسم الكامل</th>
                          <th className="py-3 px-4 text-start">البريد الإلكتروني</th>
                          <th className="py-3 px-4 text-start">الدور الوظيفي (RBAC)</th>
                          <th className="py-3 px-4 text-start">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {staff.map((u) => (
                          <tr key={u.id}>
                            <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                              <span className="inline-flex items-center gap-2">
                                <UserCog className="w-4 h-4 text-[#4DB7BD]" />
                                {u.fullName}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                              <span className="bidi-ltr">{u.email}</span>
                            </td>
                            <td className="py-3 px-4 font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                              <span className="inline-flex items-center gap-1">
                                <Shield className="w-3.5 h-3.5" />
                                {ROLE_LABELS[u.primaryRole as RoleCode]?.ar ?? u.primaryRole}
                              </span>
                            </td>
                            <td
                              className={`py-3 px-4 font-semibold ${
                                u.isActive ? 'text-[#22A06B]' : 'text-[#DC5252]'
                              }`}
                            >
                              {u.isActive ? 'نشط' : 'معطل'}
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

          {subTab === 'branches' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#4DB7BD]" />
                  <span>فروع العيادة</span>
                </h2>
                {branches.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">لم يتم إضافة فروع بعد.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {branches.map((b) => (
                      <div key={b.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{b.nameAr}</div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {b.address || 'لم يحدد عنوان'}
                          </div>
                        </div>
                        <span className="text-slate-500 dark:text-slate-400 shrink-0">
                          {b.isMain ? 'فرع رئيسي' : 'فرع'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {canWriteSettings && (
                  <form onSubmit={handleAddBranch} className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2 text-xs">
                    <input
                      type="text"
                      required
                      aria-label="اسم الفرع الجديد"
                      value={branchNameAr}
                      onChange={(e) => setBranchNameAr(e.target.value)}
                      placeholder="اسم الفرع الجديد..."
                      className="flex-1 min-w-[140px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                    <input
                      type="text"
                      aria-label="عنوان الفرع"
                      value={branchAddress}
                      onChange={(e) => setBranchAddress(e.target.value)}
                      placeholder="العنوان..."
                      className="flex-1 min-w-[140px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                    >
                      إضافة فرع
                    </button>
                  </form>
                )}
              </div>

              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white">قائمة الخدمات الطبية والتسعير</h2>
                {services.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">لم يتم إضافة خدمات طبية مسعرة بعد.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {services.map((s) => (
                      <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{s.nameAr}</span>
                        <span className="font-mono tabular-nums font-semibold shrink-0">
                          <span className="bidi-ltr">{formatMoney(s.price, currency)}</span> · {s.durationMin} د
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {canWriteSettings && (
                  <form onSubmit={handleAddService} className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2 text-xs">
                    <input
                      type="text"
                      required
                      aria-label="اسم الخدمة الطبية"
                      value={serviceNameAr}
                      onChange={(e) => setServiceNameAr(e.target.value)}
                      placeholder="اسم الخدمة الجديدة..."
                      className="flex-1 min-w-[150px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                    <input
                      type="number"
                      required
                      aria-label="سعر الخدمة"
                      value={servicePrice}
                      onChange={(e) => setServicePrice(Number(e.target.value))}
                      className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                    >
                      إضافة خدمة
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal: Add Doctor */}
      {showDocModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="إضافة طبيب جديد"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">إضافة طبيب جديد للعيادة</h2>
              <button
                type="button"
                aria-label="إغلاق نافذة إضافة الطبيب"
                onClick={() => setShowDocModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddDoctor} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="doc-name" className="block font-semibold mb-1">اسم الطبيب *</label>
                  <input
                    id="doc-name"
                    type="text"
                    required
                    value={docForm.fullName}
                    onChange={(e) => setDocForm({ ...docForm, fullName: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="doc-phone" className="block font-semibold mb-1">الهاتف *</label>
                  <input
                    id="doc-phone"
                    type="tel"
                    required
                    value={docForm.phone}
                    onChange={(e) => setDocForm({ ...docForm, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="doc-qual" className="block font-semibold mb-1">المؤهل العلمي والدرجة *</label>
                <input
                  id="doc-qual"
                  type="text"
                  required
                  value={docForm.qualification}
                  onChange={(e) => setDocForm({ ...docForm, qualification: e.target.value })}
                  placeholder="استشاري / دكتوراه..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="doc-fee" className="block font-semibold mb-1">قيمة الكشف</label>
                  <input
                    id="doc-fee"
                    type="number"
                    value={docForm.consultationFee}
                    onChange={(e) => setDocForm({ ...docForm, consultationFee: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="doc-share" className="block font-semibold mb-1">نسبة الطبيب %</label>
                  <input
                    id="doc-share"
                    type="number"
                    value={docForm.revenueSharePercent}
                    onChange={(e) => setDocForm({ ...docForm, revenueSharePercent: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="doc-exp" className="block font-semibold mb-1">سنوات الخبرة</label>
                  <input
                    id="doc-exp"
                    type="number"
                    value={docForm.experienceYears}
                    onChange={(e) => setDocForm({ ...docForm, experienceYears: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowDocModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                >
                  حفظ الطبيب
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Staff RBAC User */}
      {showStaffModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="إضافة موظف جديد"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">إنشاء مستخدم وتحديد الصلاحيات</h2>
              <button
                type="button"
                aria-label="إغلاق نافذة المستخدم"
                onClick={() => setShowStaffModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddStaff} className="space-y-3">
              <div>
                <label htmlFor="st-name" className="block font-semibold mb-1">الاسم الكامل *</label>
                <input
                  id="st-name"
                  type="text"
                  required
                  value={staffForm.fullName}
                  onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="st-email" className="block font-semibold mb-1">البريد الإلكتروني *</label>
                <input
                  id="st-email"
                  type="email"
                  required
                  value={staffForm.email}
                  onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="st-pass" className="block font-semibold mb-1">كلمة المرور (8 أحرف على الأقل) *</label>
                <input
                  id="st-pass"
                  type="password"
                  required
                  minLength={8}
                  value={staffForm.password}
                  onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="st-role" className="block font-semibold mb-1">الدور الوظيفي (RBAC)</label>
                <select
                  id="st-role"
                  value={staffForm.primaryRole}
                  onChange={(e) => setStaffForm({ ...staffForm, primaryRole: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="CLINIC_MANAGER">مدير العيادة</option>
                  <option value="DOCTOR">طبيب معالج</option>
                  <option value="RECEPTIONIST">موظف استقبال</option>
                  <option value="ACCOUNTANT">محاسب مالي</option>
                  <option value="PHARMACIST">صيدلي</option>
                  <option value="NURSE">تمريض</option>
                  <option value="LAB_TECH">أخصائي مختبر وأشعة</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowStaffModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] text-white font-semibold"
                >
                  حفظ المستخدم
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
