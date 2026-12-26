import React, { useState } from 'react';
import { Building2, Lock, Mail, PlayCircle, ShieldCheck, Stethoscope, UserCheck } from 'lucide-react';
import { apiFetch, setMemorySessionToken, signInWithGoogle } from '../lib/firebase';
import type { AuthUserSummary, TenantSummary } from '../types/hakeem';

interface AuthPortalProps {
  onAuthenticated: (user: AuthUserSummary, tenant: TenantSummary | null) => void;
  language: 'ar' | 'en';
  onToggleLanguage: () => void;
}

export function AuthPortal({ onAuthenticated, language, onToggleLanguage }: AuthPortalProps) {
  const [tab, setTab] = useState<'login' | 'register' | 'demo'>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // New Clinic SaaS registration state
  const [clinicNameAr, setClinicNameAr] = useState('');
  const [clinicNameEn, setClinicNameEn] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [currency, setCurrency] = useState('EGP');

  const isAr = language === 'ar';

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      const synced = await apiFetch<{ user: AuthUserSummary; tenant: TenantSummary | null }>(
        '/api/auth/firebase-sync',
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
      );
      onAuthenticated(synced.user, synced.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        sessionToken: string;
        user: AuthUserSummary;
        tenant: TenantSummary | null;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user, res.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        sessionToken: string;
        user: AuthUserSummary;
        tenant: TenantSummary | null;
      }>('/api/auth/register-clinic', {
        method: 'POST',
        body: JSON.stringify({
          clinicNameAr,
          clinicNameEn: clinicNameEn || clinicNameAr,
          ownerName,
          phone: regPhone,
          email: regEmail,
          password: regPassword,
          currency,
        }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user, res.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل العيادة الجديدة.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLaunch = async (
    role: 'CLINIC_OWNER' | 'DOCTOR' | 'RECEPTIONIST' | 'ACCOUNTANT' | 'PHARMACIST' | 'SUPER_ADMIN',
    clinicSlug: 'hakeem-demo-center' | 'nile-cardio-demo' = 'hakeem-demo-center',
  ) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        sessionToken: string;
        user: AuthUserSummary;
        tenant: TenantSummary | null;
      }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ role, clinicSlug }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user, res.tenant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تشغيل البيئة التجريبية.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#0B1520] flex flex-col">
      {/* Top 3-Zone Header adhering to Top Bar Contract */}
      <header className="flex items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <a
          href="#top"
          className="text-lg sm:text-xl font-bold tracking-tight text-[#173D5A] dark:text-white whitespace-nowrap shrink-0"
        >
          {isAr ? 'HAKEEM AI · حكيم' : 'HAKEEM AI'}
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => setTab('login')}
            className="hover:text-[#173D5A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {isAr ? 'بوابة الأطباء' : 'Staff Portal'}
          </button>
          <button
            type="button"
            onClick={() => setTab('register')}
            className="hover:text-[#173D5A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {isAr ? 'تسجيل عيادة' : 'Register Clinic'}
          </button>
          <button
            type="button"
            onClick={() => setTab('demo')}
            className="hover:text-[#173D5A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {isAr ? 'البيئة التجريبية' : 'Live Demo'}
          </button>
          <button
            type="button"
            onClick={onToggleLanguage}
            className="hover:text-[#173D5A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {isAr ? 'English (LTR)' : 'العربية (RTL)'}
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label={isAr ? 'Switch to English' : 'التبديل إلى العربية'}
            className="md:hidden min-h-10 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            {isAr ? 'EN' : 'عربي'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => handleDemoLaunch('CLINIC_OWNER')}
            className="min-h-10 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white bg-[#173D5A] hover:bg-[#102B40] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isAr ? 'معاينة فورية [DEMO]' : 'Instant Demo [DEMO]'}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left / Primary Editorial Column */}
        <section className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#173D5A] flex flex-col justify-between min-h-[420px]">
          {!heroImgFailed ? (
            <img
              src="/src/assets/images/clinic_hero_showcase_1798295928364.jpg"
              alt="مركز حكيم الطبي التخصصي الذكي"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#173D5A] via-[#1C4B6E] to-[#102B40]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-[#0D2436]/85 via-[#173D5A]/70 to-[#0D2436]/95" />

          <div className="relative z-10 p-8 text-white">
            <p className="text-xs font-semibold text-[#8CE6EC] mb-2">
              {isAr
                ? 'منصة سحابية طبية متكاملة متعددة العيادات والفروع'
                : 'Enterprise Multi-Tenant Healthcare & Clinic Cloud'}
            </p>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold leading-tight max-w-xl">
              {isAr
                ? 'نظام حكيم الذكي لإدارة العيادات والمراكز الطبية'
                : 'HAKEEM AI Smart Clinic & Medical Center Operating System'}
            </h1>
          </div>

          <div className="relative z-10 p-8 pt-0 text-slate-100 space-y-4">
            <p className="text-sm leading-relaxed text-slate-200 max-w-lg">
              {isAr
                ? 'إدارة متكاملة للملفات الطبية الإلكترونية EMR، وجدولة المواعيد بمنع التعارض، والفواتير والمحاسبة، ومخزون الصيدلية، والتحاليل، مع مساعد ذكي يحترم سرية بيانات المرضى وعزل العيادات.'
                : 'Unified EMR, conflict-free appointment scheduling, transactional billing, pharmacy stock, lab orders, and privacy-first clinical AI.'}
            </p>
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/15 text-xs">
              <div>
                <div className="font-mono tabular-nums text-lg font-bold text-white">Multi-Tenant</div>
                <div className="text-slate-300">{isAr ? 'عزل بيانات كل عيادة' : 'Strict clinic isolation'}</div>
              </div>
              <div>
                <div className="font-mono tabular-nums text-lg font-bold text-[#8CE6EC]">9 Roles</div>
                <div className="text-slate-300">{isAr ? 'صلاحيات طبية وإدارية' : 'Granular RBAC'}</div>
              </div>
              <div>
                <div className="font-mono tabular-nums text-lg font-bold text-white">12 Modules</div>
                <div className="text-slate-300">{isAr ? 'تشغيل طبي ومالي متكامل' : 'Clinical & Finance Suite'}</div>
              </div>
            </div>
          </div>
        </section>

        {/* Right / Auth & Onboarding Card */}
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between">
          <div>
            {/* Segmented Mode Selector */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError(null);
                }}
                className={`min-h-10 py-2 px-2 sm:px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                  tab === 'login'
                    ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? 'تسجيل الدخول' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError(null);
                }}
                className={`min-h-10 py-2 px-2 sm:px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                  tab === 'register'
                    ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? 'إنشاء عيادة جديدة' : 'Create Clinic'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('demo');
                  setError(null);
                }}
                className={`min-h-10 py-2 px-2 sm:px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                  tab === 'demo'
                    ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? 'حسابات العرض [DEMO]' : 'Demo Roles'}
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-[#DC5252] dark:text-red-300 font-medium"
              >
                {error}
              </div>
            )}

            {tab === 'login' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-xl font-bold text-[#173D5A] dark:text-white">
                    {isAr ? 'الدخول إلى مساحة عمل العيادة' : 'Sign in to Clinic Workspace'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isAr
                      ? 'استخدم حساب Google المعتمد أو بيانات موظفي العيادة للوصول الآمن.'
                      : 'Sign in with Google or your clinic staff credentials.'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleLogin}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-white flex items-center justify-center gap-2.5 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4 text-[#4DB7BD]" />
                  <span>{isAr ? 'الدخول السريع بحساب Google (Firebase Auth)' : 'Continue with Google'}</span>
                </button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="mx-3 text-xs text-slate-400">
                    {isAr ? 'أو بالبريد الإلكتروني وكلمة المرور' : 'or staff email'}
                  </span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>

                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {isAr ? 'البريد الإلكتروني الوظيفي' : 'Staff Email'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute top-3.5 end-3 pointer-events-none" />
                      <input
                        id="login-email"
                        type="email"
                        dir="ltr"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="doctor@clinic.com"
                        className="w-full min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ps-3.5 pe-10 py-2.5 text-sm text-start text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4DB7BD]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {isAr ? 'كلمة المرور' : 'Password'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 end-3 pointer-events-none" />
                      <input
                        id="login-password"
                        type="password"
                        dir="ltr"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ps-3.5 pe-10 py-2.5 text-sm text-start text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4DB7BD]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-11 py-2.5 px-4 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {loading
                      ? isAr
                        ? 'جاري التحقق...'
                        : 'Signing in...'
                      : isAr
                      ? 'تسجيل الدخول للعيادة'
                      : 'Sign In'}
                  </button>
                </form>
              </div>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegisterClinic} className="space-y-3.5">
                <div>
                  <h2 className="text-xl font-bold text-[#173D5A] dark:text-white">
                    {isAr ? 'تأسيس عيادة أو مركز طبي مستقل' : 'Launch Your Clinic Workspace'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isAr
                      ? 'يتم إنشاء مساحة بيانات معزولة تماماً (tenant_id مستقل) مع باقة تجريبية مجانية لمدة 14 يوماً.'
                      : 'Creates an isolated PostgreSQL tenant workspace with a 14-day Free Trial.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-clinic-ar" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'اسم العيادة (عربي)' : 'Clinic Name (Arabic)'}
                    </label>
                    <input
                      id="reg-clinic-ar"
                      type="text"
                      required
                      value={clinicNameAr}
                      onChange={(e) => setClinicNameAr(e.target.value)}
                      placeholder="عيادة الشفاء التخصصية"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-clinic-en" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'الاسم الإنجليزي' : 'Clinic Name (English)'}
                    </label>
                    <input
                      id="reg-clinic-en"
                      type="text"
                      value={clinicNameEn}
                      onChange={(e) => setClinicNameEn(e.target.value)}
                      placeholder="Al-Shifa Medical Clinic"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-owner" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'اسم مالك / مدير العيادة' : 'Owner Full Name'}
                    </label>
                    <input
                      id="reg-owner"
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="د. محمد عبد الله"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'رقم الهاتف' : 'Phone Number'}
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="01012345678"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'البريد الإلكتروني الرسمي' : 'Email'}
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="owner@clinic.com"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-currency" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'العملة الافتراضية' : 'Currency'}
                    </label>
                    <select
                      id="reg-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    >
                      <option value="EGP">EGP (ج.م)</option>
                      <option value="SAR">SAR (ر.س)</option>
                      <option value="AED">AED (د.إ)</option>
                      <option value="USD">USD ($)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? 'كلمة المرور (8 أحرف على الأقل)' : 'Password (min 8 chars)'}
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white text-sm font-semibold transition-colors"
                >
                  {loading
                    ? isAr
                      ? 'جاري إنشاء العيادة...'
                      : 'Provisioning Clinic...'
                    : isAr
                    ? 'إنشاء العيادة والبدء فوراً'
                    : 'Create Clinic Workspace'}
                </button>
              </form>
            )}

            {tab === 'demo' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-bold text-[#173D5A] dark:text-white">
                    {isAr ? 'معاينة الصلاحيات وعزل العيادات [DEMO]' : 'Explore Live RBAC & Tenant Isolation [DEMO]'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isAr
                      ? 'جميع الحسابات أدناه معزولة ومميزة بعلامة DEMO على قاعدة بيانات PostgreSQL دون أي بيانات مرضى حقيقية.'
                      : 'All demo accounts run against isolated PostgreSQL DEMO tenants with synthetic records.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLaunch('CLINIC_OWNER', 'hakeem-demo-center')}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                      <Building2 className="w-4 h-4 text-[#4DB7BD] shrink-0" />
                      <span>مالك العيادة [DEMO]</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      مركز حكيم التخصصي · صلاحيات شاملة للعيادة
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLaunch('DOCTOR', 'hakeem-demo-center')}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                      <Stethoscope className="w-4 h-4 text-[#4DB7BD] shrink-0" />
                      <span>طبيبة استشارية [DEMO]</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      السجل الطبي EMR · الوصفات · المساعد السريري
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLaunch('ACCOUNTANT', 'hakeem-demo-center')}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                      <UserCheck className="w-4 h-4 text-[#22A06B] shrink-0" />
                      <span>محاسب مالي [DEMO]</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      الفواتير والمدفوعات فقط (ممنوع من السجل الطبي السري)
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLaunch('SUPER_ADMIN', 'hakeem-demo-center')}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                      <ShieldCheck className="w-4 h-4 text-[#E6A23C] shrink-0" />
                      <span>مدير المنصة Super Admin [DEMO]</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      إدارة جميع العيادات والباقات والاشتراكات
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLaunch('CLINIC_OWNER', 'nile-cardio-demo')}
                    className="sm:col-span-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-start transition-colors bg-slate-50/70 dark:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm text-[#173D5A] dark:text-white">
                      <PlayCircle className="w-4 h-4 text-[#4DB7BD] shrink-0" />
                      <span>عيادة النيل للقلب [DEMO-2 — اختبار عزل العيادات Multi-Tenant]</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      عيادة ثانية مستقلة تماماً للتحقق من عدم ظهور مرضى أو فواتير العيادة الأولى
                    </p>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{isAr ? 'حماية البيانات الطبية وتدقيق الصلاحيات مفعلان' : 'Server-side RBAC & Audit Logging active'}</span>
            <span>{isAr ? 'اتصال مشفر HTTPS' : 'Encrypted HTTPS'}</span>
          </div>
        </section>
      </main>
    </div>
  );
}
