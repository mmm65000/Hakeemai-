/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FlaskConical,
  Globe,
  Layers,
  LogOut,
  Menu,
  Moon,
  Pill,
  Printer,
  Settings,
  ShieldCheck,
  Stethoscope,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {
  apiFetch,
  auth,
  setMemorySessionToken,
  setSuperAdminInspectedTenant,
  signOutAll,
} from './lib/firebase';
import type {
  AppLanguage,
  AuthUserSummary,
  MedicalSpecialtyCode,
  PermissionCode,
  TenantSummary,
} from './types/hakeem';
import { hasPermission, ROLE_LABELS } from './utils/clinicalLogic';
import { getWorkspaceSpecialtyNavLabel } from './utils/specialtyIsolationLogic';
import { AuthPortal } from './components/AuthPortal';
import { DashboardView } from './components/DashboardView';
import { PatientsView } from './components/PatientsView';
import { AppointmentsView } from './components/AppointmentsView';
import { DoctorsAndStaffView } from './components/DoctorsAndStaffView';
import { PharmacyAndLabsView } from './components/PharmacyAndLabsView';
import { FinanceAndReportsView } from './components/FinanceAndReportsView';
import {
  AiMedicalCenterView,
  type AiMedicalCenterTab,
} from './components/AiMedicalCenterView';
import type {
  DentalSubMode,
  PrintableImageBlock,
} from './components/DentalSmileStudio';
import type { SpecialtyStudioSubMode } from './utils/specialtyAiClinicalSuiteLogic';
import { SuperAdminAndSettingsView } from './components/SuperAdminAndSettingsView';
import { MultiSpecialtyWorkspaceView } from './components/MultiSpecialtyWorkspaceView';
import { PublicBookingPortal } from './components/PublicBookingPortal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

type NavSection =
  | 'dashboard'
  | 'specialties'
  | 'patients'
  | 'appointments'
  | 'doctors'
  | 'pharmacy'
  | 'labs'
  | 'finance'
  | 'reports'
  | 'ai'
  | 'settings'
  | 'super_admin';

interface NotificationRow {
  id: number;
  title: string;
  body: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

export default function App() {
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [tenant, setTenant] = useState<TenantSummary | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);

  const [language, setLanguage] = useState<AppLanguage>(() => {
    if (typeof window !== 'undefined') {
      const urlLang = new URLSearchParams(window.location.search).get('lang');
      if (urlLang === 'en') return 'en';
    }
    return 'ar';
  });
  const [darkMode, setDarkMode] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Public Patient Online Booking & Smart Queue Portal (?book=<slug>&track=<code>)
  const [publicBookingView, setPublicBookingView] = useState<{
    slug?: string;
    track?: string;
  } | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const bookSlug = params.get('book');
      const trackCode = params.get('track');
      if (bookSlug || trackCode) {
        return {
          slug: bookSlug || undefined,
          track: trackCode || undefined,
        };
      }
    }
    return null;
  });

  // Notifications & Toasts
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  // Super Admin Inspected Clinic Scope
  const [inspectedTenantId, setInspectedTenantId] = useState<number | null>(null);
  const [inspectedTenantName, setInspectedTenantName] = useState<string | null>(null);

  // Iframe-safe Printable Document State (supports clinical Before & After images)
  const [printDoc, setPrintDoc] = useState<{
    title: string;
    lines: string[];
    images?: PrintableImageBlock[];
  } | null>(null);

  // Deep-link target when launching AI Medical Center from a Specialty Workspace or Patient Chart
  const [aiLaunchConfig, setAiLaunchConfig] = useState<{
    tab: AiMedicalCenterTab;
    specialtyCode?: MedicalSpecialtyCode;
    patientId?: number;
    dentalSubMode?: DentalSubMode;
    specialtyStudioMode?: SpecialtyStudioSubMode;
  } | null>(null);

  // Sync HTML dir/lang and Dark Mode class
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  };

  const handleRequestPrint = (
    title: string,
    lines: string[],
    images?: PrintableImageBlock[],
  ) => {
    setPrintDoc({ title, lines, images });
  };

  // Initial Auth Check + ?autostart=1 support
  useEffect(() => {
    let cancelled = false;
    const initAuth = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          const demoRes = await apiFetch<{
            sessionToken: string;
            user: AuthUserSummary;
            tenant: TenantSummary | null;
          }>('/api/auth/demo-login', {
            method: 'POST',
            body: JSON.stringify({
              role: 'CLINIC_OWNER',
              clinicSlug: 'hakeem-demo-center',
            }),
          });
          if (!cancelled) {
            setMemorySessionToken(demoRes.sessionToken);
            setUser(demoRes.user);
            setTenant(demoRes.tenant);
          }
          return;
        }

        await auth.authStateReady();
        if (auth.currentUser) {
          const synced = await apiFetch<{ user: AuthUserSummary; tenant: TenantSummary | null }>(
            '/api/auth/firebase-sync',
            {
              method: 'POST',
              body: JSON.stringify({}),
            },
          );
          if (!cancelled) {
            setUser(synced.user);
            setTenant(synced.tenant);
          }
        }
      } catch {
        // User is unauthenticated; show AuthPortal
      } finally {
        if (!cancelled) {
          setBootstrapping(false);
        }
      }
    };

    void initAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load tenant notifications when authenticated into a tenant context
  const hasTenantScope = Boolean(user?.tenantId || inspectedTenantId);
  const loadNotifications = async () => {
    if (!user || !hasTenantScope) return;
    try {
      const res = await apiFetch<{ notifications: NotificationRow[] }>('/api/notifications');
      setNotifications(res.notifications ?? []);
    } catch {
      // Ignore silent background notification refresh failure
    }
  };

  useEffect(() => {
    if (user && hasTenantScope) {
      void loadNotifications();
    } else {
      setNotifications([]);
    }
  }, [user?.id, user?.tenantId, inspectedTenantId]);

  const markAllNotificationsRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث الإشعارات.', 'error');
    }
  };

  const can = (perm: PermissionCode): boolean => {
    if (!user) return false;
    return hasPermission(user.primaryRole, perm, user.permissions);
  };

  const navItems = useMemo(() => {
    const isAr = language === 'ar';
    const all: Array<{
      id: NavSection;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      visible: boolean;
    }> = [
      {
        id: 'dashboard',
        label: isAr ? 'لوحة المؤشرات' : 'Dashboard',
        icon: Activity,
        visible: hasTenantScope && can('dashboard:read'),
      },
      {
        id: 'specialties',
        label: inspectedTenantId
          ? isAr
            ? 'التخصصات الطبية'
            : 'Medical Specialties'
          : getWorkspaceSpecialtyNavLabel(tenant?.enabledSpecialtyCodes, language),
        icon: Layers,
        visible:
          hasTenantScope && (can('dashboard:read') || can('emr:read') || can('settings:read')),
      },
      {
        id: 'patients',
        label: isAr ? 'المرضى والسجل الطبي' : 'Patients & EMR',
        icon: Users,
        visible: hasTenantScope && can('patients:read'),
      },
      {
        id: 'appointments',
        label: isAr ? 'المواعيد والتقويم' : 'Appointments',
        icon: Calendar,
        visible: hasTenantScope && can('appointments:read'),
      },
      {
        id: 'doctors',
        label: isAr ? 'الأطباء والموظفون' : 'Doctors & Staff',
        icon: Stethoscope,
        visible: hasTenantScope && (can('staff:read') || can('appointments:read')),
      },
      {
        id: 'pharmacy',
        label: isAr ? 'الصيدلية والمخزون' : 'Pharmacy',
        icon: Pill,
        visible: hasTenantScope && can('pharmacy:read'),
      },
      {
        id: 'labs',
        label: isAr ? 'المختبر والأشعة' : 'Labs & Radiology',
        icon: FlaskConical,
        visible: hasTenantScope && can('labs:read'),
      },
      {
        id: 'finance',
        label: isAr ? 'المحاسبة والفواتير' : 'Accounting',
        icon: CreditCard,
        visible: hasTenantScope && can('finance:read'),
      },
      {
        id: 'reports',
        label: isAr ? 'التقارير التحليلية' : 'Reports',
        icon: BarChart3,
        visible: hasTenantScope && can('reports:read'),
      },
      {
        id: 'ai',
        label: isAr ? 'مركز الذكاء الطبي AI' : 'AI Medical Center',
        icon: Bot,
        visible: hasTenantScope && (can('ai:use') || can('emr:read') || can('settings:read')),
      },
      {
        id: 'settings',
        label: isAr ? 'إعدادات العيادة' : 'Clinic Settings',
        icon: Settings,
        visible: hasTenantScope && can('settings:read'),
      },
      {
        id: 'super_admin',
        label: isAr ? 'إدارة المنصة SaaS' : 'Super Admin',
        icon: ShieldCheck,
        visible: Boolean(user?.isSuperAdmin),
      },
    ];
    return all.filter((item) => item.visible);
  }, [user, language, hasTenantScope, inspectedTenantId, tenant?.enabledSpecialtyCodes]);

  // Ensure activeSection stays valid when switching roles
  useEffect(() => {
    if (!user) return;
    if (navItems.length > 0 && !navItems.some((i) => i.id === activeSection)) {
      setActiveSection(navItems[0].id);
    }
  }, [user, navItems, activeSection]);

  const handleAuthenticated = (
    nextUser: AuthUserSummary,
    nextTenant: TenantSummary | null,
    launchDestination?: {
      section?: 'dashboard' | 'specialties' | 'ai';
      specialtyCode?: MedicalSpecialtyCode;
      dentalSubMode?: DentalSubMode;
    },
  ) => {
    setInspectedTenantId(null);
    setInspectedTenantName(null);
    setSuperAdminInspectedTenant(null);
    setUser(nextUser);
    setTenant(nextTenant);
    if (nextUser.isSuperAdmin && !nextUser.tenantId) {
      setActiveSection('super_admin');
    } else if (launchDestination?.section === 'ai') {
      setAiLaunchConfig({
        tab: launchDestination.dentalSubMode ? 'dental_smile' : 'specialty_studio',
        specialtyCode: launchDestination.specialtyCode,
        dentalSubMode: launchDestination.dentalSubMode,
      });
      setActiveSection('ai');
    } else if (launchDestination?.section === 'specialties') {
      setActiveSection('specialties');
    } else {
      setActiveSection('dashboard');
    }
  };

  const handleLogout = async () => {
    await signOutAll();
    setSuperAdminInspectedTenant(null);
    setInspectedTenantId(null);
    setInspectedTenantName(null);
    setUser(null);
    setTenant(null);
    setNotifOpen(false);
  };

  const openPublicBookingPortal = (slug?: string, track?: string) => {
    const targetSlug = slug || 'hakeem-demo-center';
    setPublicBookingView({ slug: targetSlug, track });
    const nextParams = new URLSearchParams();
    nextParams.set('book', targetSlug);
    if (track) nextParams.set('track', track);
    if (language === 'en') nextParams.set('lang', 'en');
    window.history.replaceState({}, '', `/?${nextParams.toString()}`);
  };

  const closePublicBookingPortal = () => {
    setPublicBookingView(null);
    const nextParams = new URLSearchParams(window.location.search);
    nextParams.delete('book');
    nextParams.delete('track');
    const qs = nextParams.toString();
    window.history.replaceState({}, '', qs ? `/?${qs}` : '/');
  };

  if (publicBookingView) {
    return (
      <>
        <PublicBookingPortal
          initialClinicSlug={publicBookingView.slug}
          initialTrackingCode={publicBookingView.track}
          language={language}
          onBackToPortal={closePublicBookingPortal}
        />
        <OfflineIndicator language={language} />
      </>
    );
  }

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <img
            src="/logo.png"
            alt="شعار HAKEEM AI"
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl object-contain mx-auto shadow-sm"
          />
          <div className="text-xl font-bold text-[#173D5A] dark:text-slate-100">HAKEEM AI · حكيم</div>
          <div className="text-sm text-slate-500 dark:text-slate-400">
            جاري تهيئة بيئة العمل الطبية الآمنة...
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthPortal
          onAuthenticated={handleAuthenticated}
          onOpenPublicBooking={(slug) => openPublicBookingPortal(slug)}
          language={language}
          onToggleLanguage={() => setLanguage((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        />
        <OfflineIndicator language={language} />
      </>
    );
  }

  const currency = tenant?.currency ?? 'EGP';
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeNavLabel = navItems.find((n) => n.id === activeSection)?.label ?? 'HAKEEM AI';
  const isAr = language === 'ar';
  const clinicDisplayName =
    inspectedTenantName || (isAr ? tenant?.nameAr : tenant?.nameEn) || 'منصة حكيم المركزية';

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F4F7FA] dark:bg-slate-950 text-[#253746] dark:text-slate-100 flex flex-col">
      {/* Main App Chrome (hidden when printing) */}
      <div className="no-print flex flex-1 min-h-screen w-full min-w-0">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:flex flex-col bg-[#173D5A] text-white border-e border-slate-800/40 shrink-0 transition-opacity ${
            sidebarCollapsed ? 'w-20' : 'w-64'
          }`}
        >
          <div className="h-16 px-3.5 flex items-center justify-between gap-2 border-b border-white/10">
            {!sidebarCollapsed ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/logo.png"
                  alt="شعار HAKEEM AI"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-lg object-contain shrink-0"
                />
                <div className="text-base font-bold tracking-tight text-white truncate">
                  HAKEEM AI · حكيم
                </div>
              </div>
            ) : (
              <img
                src="/logo.png"
                alt="شعار HAKEEM AI"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-contain shrink-0 mx-auto"
              />
            )}
            <button
              type="button"
              aria-label={sidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            >
              {isAr ? (
                sidebarCollapsed ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />
              ) : sidebarCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Clinic Context Summary */}
          {!sidebarCollapsed && (
            <div className="px-4 py-3.5 border-b border-white/10 text-xs space-y-1">
              <div className="font-semibold text-white truncate">{clinicDisplayName}</div>
              <div className="text-slate-300 truncate">
                {ROLE_LABELS[user.primaryRole]?.[language] ?? user.primaryRole}
                {(tenant?.isDemo || user.isDemo) && ' · وضع تجريبي [DEMO]'}
              </div>
            </div>
          )}

          {/* Navigation Items */}
          <nav aria-label="القائمة الرئيسية" className="flex-1 py-3 px-2.5 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(item.id);
                    setNotifOpen(false);
                  }}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#4DB7BD] text-[#0F293D] font-semibold'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  } ${sidebarCollapsed ? 'justify-center' : ''}`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {/* Logout Footer */}
          <div className="p-3 border-t border-white/10">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap ${
                sidebarCollapsed ? 'justify-center' : ''
              }`}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>}
            </button>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/60"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 w-72 max-w-[85vw] bg-[#173D5A] text-white flex flex-col h-full">
              <div className="h-14 px-4 flex items-center justify-between gap-2 border-b border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src="/logo.png"
                    alt="شعار HAKEEM AI"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-lg object-contain shrink-0"
                  />
                  <span className="text-base font-bold truncate">HAKEEM AI · حكيم</span>
                </div>
                <button
                  type="button"
                  aria-label="إغلاق القائمة"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-white/80 hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="px-4 py-3 border-b border-white/10 text-xs">
                <div className="font-semibold text-white truncate">{clinicDisplayName}</div>
                <div className="text-slate-300 mt-0.5">
                  {ROLE_LABELS[user.primaryRole]?.[language] ?? user.primaryRole}
                </div>
              </div>
              <nav aria-label="قائمة الهاتف" className="flex-1 py-3 px-2.5 space-y-1 overflow-y-auto">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(item.id);
                        setMobileMenuOpen(false);
                        setNotifOpen(false);
                      }}
                      className={`w-full min-h-11 flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                        active
                          ? 'bg-[#4DB7BD] text-[#0F293D] font-semibold'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-3 border-t border-white/10 space-y-2">
                <PWAInstallButton language={language} showFallbackGuide />
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-slate-200 hover:bg-white/10"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Right / Main Workspace Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Workspace Bar (56px on mobile + 56px bottom dock = 112px <= 15% of 844px) */}
          <header className="h-14 lg:h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-4 lg:px-8 flex items-center justify-between gap-3 sticky top-0 z-30">
            {/* Zone 1: Mobile Menu Trigger + Contextual Breadcrumb */}
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                aria-label={isAr ? 'فتح القائمة الجانبية' : 'Open navigation menu'}
                onClick={() => {
                  setNotifOpen(false);
                  setMobileMenuOpen(true);
                }}
                className="lg:hidden min-w-10 min-h-10 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate max-w-[200px]">
                  {clinicDisplayName}
                </span>
                <span className="text-slate-400 hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <h1 className="font-bold text-[#173D5A] dark:text-slate-100 truncate whitespace-nowrap">
                  {activeNavLabel}
                </h1>
              </div>
            </div>

            {/* Zone 2: Utility Controls & Account Profile */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <div className="hidden sm:block">
                <PWAInstallButton language={language} compact showFallbackGuide />
              </div>

              <button
                type="button"
                aria-label={isAr ? 'التبديل إلى الإنجليزية' : 'Switch to Arabic'}
                onClick={() => setLanguage((l) => (l === 'ar' ? 'en' : 'ar'))}
                className="min-h-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className="w-3.5 h-3.5 text-[#4DB7BD]" />
                <span>{isAr ? 'EN' : 'عربي'}</span>
              </button>

              <button
                type="button"
                aria-label={darkMode ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'}
                onClick={() => setDarkMode((d) => !d)}
                className="min-w-10 min-h-10 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center justify-center"
              >
                {darkMode ? <Sun className="w-4 h-4 text-[#E6A23C]" /> : <Moon className="w-4 h-4" />}
              </button>

              {/* Notifications Dropdown Trigger */}
              {hasTenantScope && (
                <div className="relative">
                  <button
                    type="button"
                    aria-label="الإشعارات والتنبيهات"
                    aria-expanded={notifOpen}
                    onClick={() => {
                      setNotifOpen((o) => !o);
                      if (!notifOpen) void loadNotifications();
                    }}
                    className="relative min-w-10 min-h-10 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center justify-center"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC5252] text-white text-[10px] font-mono tabular-nums flex items-center justify-center">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setNotifOpen(false)}
                        aria-hidden="true"
                      />
                      <div className="absolute end-0 mt-2 w-[min(22rem,calc(100vw-1.5rem))] sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg z-40 overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            مركز الإشعارات ({unreadCount} غير مقروء)
                          </span>
                          <div className="flex items-center gap-2">
                            {unreadCount > 0 && (
                              <button
                                type="button"
                                onClick={() => void markAllNotificationsRead()}
                                className="text-xs font-medium text-[#173D5A] dark:text-[#4DB7BD] hover:underline"
                              >
                                تحديد الكل كمقروء
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="إغلاق الإشعارات"
                              onClick={() => setNotifOpen(false)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                          {notifications.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                              لا توجد تنبيهات جديدة حالياً.
                            </div>
                          ) : (
                            notifications.map((n) => (
                              <div
                                key={n.id}
                                className={`px-4 py-3 text-xs space-y-1 ${
                                  !n.isRead ? 'bg-slate-50/80 dark:bg-slate-800/40' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {n.title}
                                  </span>
                                  <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                                    {new Date(n.createdAt).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}
                                  </span>
                                </div>
                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{n.body}</p>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* User Summary */}
              <div className="hidden md:flex flex-col items-start text-xs ps-2.5 border-s border-slate-200 dark:border-slate-800">
                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[160px]">
                  {user.fullName}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {ROLE_LABELS[user.primaryRole]?.[language] ?? user.primaryRole}
                </span>
              </div>
            </div>
          </header>

          {/* Super Admin Inspection Notice Banner */}
          {inspectedTenantId && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-4 lg:px-8 py-2 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
              <span>
                أنت تعاين حالياً بيانات عيادة: <strong>{inspectedTenantName}</strong> بصلاحية مدير المنصة.
              </span>
              <button
                type="button"
                onClick={() => {
                  setSuperAdminInspectedTenant(null);
                  setInspectedTenantId(null);
                  setInspectedTenantName(null);
                  setActiveSection('super_admin');
                }}
                className="font-semibold underline whitespace-nowrap"
              >
                العودة لإدارة المنصة
              </button>
            </div>
          )}

          {/* Toast Feedback Banner */}
          {toast && (
            <div className="px-4 lg:px-8 pt-4">
              <div
                role="status"
                className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                  toast.type === 'error'
                    ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                <span>{toast.msg}</span>
                <button
                  type="button"
                  aria-label="إغلاق التنبيه"
                  onClick={() => setToast(null)}
                  className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Main Active Module Viewport */}
          <main className="flex-1 min-w-0 overflow-x-hidden p-4 pb-20 lg:p-8 lg:pb-8 max-w-[1440px] w-full mx-auto">
            {activeSection === 'dashboard' && hasTenantScope && (
              <DashboardView
                currency={currency}
                onNavigate={(sec) => setActiveSection(sec as NavSection)}
              />
            )}

            {activeSection === 'specialties' && hasTenantScope && (
              <MultiSpecialtyWorkspaceView
                currency={currency}
                language={language}
                canReadEmr={can('emr:read')}
                canWriteEmr={can('emr:write')}
                canWriteSettings={can('settings:write')}
                enabledSpecialtyCodes={
                  inspectedTenantId ? undefined : tenant?.enabledSpecialtyCodes
                }
                onSpecialtiesUpdated={(codes) => {
                  if (!inspectedTenantId) {
                    setTenant((prev) =>
                      prev
                        ? {
                            ...prev,
                            enabledSpecialtyCodes: codes,
                            primarySpecialtyCode: codes[0] ?? null,
                            isSingleSpecialty: codes.length === 1,
                          }
                        : prev,
                    );
                  }
                }}
                onOpenAiCenter={(tab, specialtyCode, dentalSubMode, specialtyStudioMode) => {
                  setAiLaunchConfig({ tab, specialtyCode, dentalSubMode, specialtyStudioMode });
                  setActiveSection('ai');
                }}
                onNavigateSection={(sec) => setActiveSection(sec)}
                onRequestPrint={handleRequestPrint}
                onNotify={showToast}
              />
            )}

            {activeSection === 'patients' && hasTenantScope && (
              <PatientsView
                currency={currency}
                clinicName={clinicDisplayName}
                canWritePatients={can('patients:write')}
                canWriteEmr={can('emr:write')}
                enabledSpecialtyCodes={
                  inspectedTenantId ? undefined : tenant?.enabledSpecialtyCodes
                }
                onOpenAiForPatient={
                  can('emr:read')
                    ? (tab, patientId, dentalSubMode) => {
                        setAiLaunchConfig({ tab, patientId, dentalSubMode });
                        setActiveSection('ai');
                      }
                    : undefined
                }
                onRequestPrint={handleRequestPrint}
                onNotify={showToast}
              />
            )}

            {activeSection === 'appointments' && hasTenantScope && (
              <AppointmentsView
                currency={currency}
                canWrite={can('appointments:write')}
                clinicSlug={tenant?.slug}
                clinicName={clinicDisplayName}
                onOpenPublicPortal={(slug) => openPublicBookingPortal(slug)}
                onNotify={showToast}
              />
            )}

            {activeSection === 'doctors' && hasTenantScope && (
              <DoctorsAndStaffView
                currency={currency}
                canWriteStaff={can('staff:write')}
                canWriteSettings={can('settings:write')}
                onNotify={showToast}
              />
            )}

            {(activeSection === 'pharmacy' || activeSection === 'labs') && hasTenantScope && (
              <PharmacyAndLabsView
                initialSection={activeSection === 'labs' ? 'labs' : 'pharmacy'}
                currency={currency}
                canWritePharmacy={can('pharmacy:write')}
                canWriteLabs={can('labs:write')}
                canUseAi={can('ai:use')}
                onOpenSpecialtyImagingAi={
                  can('emr:read') && can('ai:use')
                    ? (patientId) => {
                        setAiLaunchConfig({
                          tab: 'specialty_studio',
                          patientId,
                          specialtyStudioMode: 'IMAGING_READER',
                        });
                        setActiveSection('ai');
                      }
                    : undefined
                }
                onNotify={showToast}
              />
            )}

            {(activeSection === 'finance' || activeSection === 'reports') && hasTenantScope && (
              <FinanceAndReportsView
                initialSection={activeSection === 'reports' ? 'reports' : 'finance'}
                currency={currency}
                canWriteFinance={can('finance:write')}
                onRequestPrint={handleRequestPrint}
                onNotify={showToast}
              />
            )}

            {activeSection === 'ai' && hasTenantScope && (
              <AiMedicalCenterView
                canReadEmr={can('emr:read')}
                canWriteEmr={can('emr:write')}
                canUseAi={can('ai:use')}
                enabledSpecialtyCodes={
                  inspectedTenantId ? undefined : tenant?.enabledSpecialtyCodes
                }
                initialTab={aiLaunchConfig?.tab}
                initialSpecialtyCode={aiLaunchConfig?.specialtyCode}
                initialPatientId={aiLaunchConfig?.patientId}
                initialDentalSubMode={aiLaunchConfig?.dentalSubMode}
                initialSpecialtyStudioMode={aiLaunchConfig?.specialtyStudioMode}
                language={language}
                onRequestPrint={handleRequestPrint}
                onNotify={showToast}
              />
            )}

            {activeSection === 'settings' && hasTenantScope && (
              <SuperAdminAndSettingsView
                mode="settings"
                canWriteSettings={can('settings:write')}
                inspectedTenantId={inspectedTenantId}
                onSelectInspectedTenant={(id, name) => {
                  setInspectedTenantId(id);
                  setInspectedTenantName(name ?? null);
                }}
                onTenantUpdated={(updated) => setTenant(updated)}
                onNotify={showToast}
              />
            )}

            {activeSection === 'super_admin' && user.isSuperAdmin && (
              <SuperAdminAndSettingsView
                mode="super_admin"
                canWriteSettings={can('settings:write')}
                inspectedTenantId={inspectedTenantId}
                onSelectInspectedTenant={(id, name) => {
                  setInspectedTenantId(id);
                  setInspectedTenantName(name ?? null);
                  if (id) {
                    setActiveSection('dashboard');
                  }
                }}
                onTenantUpdated={(updated) => setTenant(updated)}
                onNotify={showToast}
              />
            )}
          </main>

          {/* Mobile Bottom Quick-Navigation Bar (56px height; total sticky with 56px header = 112px <= 15% of 844px) */}
          {navItems.length > 1 && (
            <nav
              aria-label={isAr ? 'التنقل السريع للهاتف' : 'Mobile quick navigation'}
              className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center px-1"
            >
              {navItems.slice(0, 4).map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                const shortLabel =
                  item.id === 'dashboard'
                    ? isAr
                      ? 'الرئيسية'
                      : 'Home'
                    : item.id === 'specialties'
                    ? !inspectedTenantId && tenant?.enabledSpecialtyCodes?.length === 1
                      ? isAr
                        ? 'العيادة'
                        : 'Specialty'
                      : isAr
                      ? 'التخصصات'
                      : 'Specialties'
                    : item.id === 'patients'
                    ? isAr
                      ? 'المرضى'
                      : 'Patients'
                    : item.id === 'appointments'
                    ? isAr
                      ? 'المواعيد'
                      : 'Schedule'
                    : item.id === 'doctors'
                    ? isAr
                      ? 'الطاقم'
                      : 'Staff'
                    : item.id === 'pharmacy'
                    ? isAr
                      ? 'الصيدلية'
                      : 'Pharmacy'
                    : item.id === 'labs'
                    ? isAr
                      ? 'المختبر'
                      : 'Labs'
                    : item.id === 'finance'
                    ? isAr
                      ? 'المحاسبة'
                      : 'Finance'
                    : item.label;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setNotifOpen(false);
                    }}
                    className={`h-12 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'text-[#173D5A] dark:text-[#4DB7BD]'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate max-w-[68px]">{shortLabel}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  setMobileMenuOpen(true);
                }}
                className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
              >
                <Menu className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'المزيد' : 'More'}</span>
              </button>
            </nav>
          )}
        </div>
      </div>

      {/* Iframe-Safe Print Preview Modal & Print Container */}
      {printDoc && (
        <>
          <div className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={printDoc.title}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{clinicDisplayName}</div>
                  <h3 className="text-base font-bold text-[#173D5A] dark:text-slate-100">{printDoc.title}</h3>
                </div>
                <button
                  type="button"
                  aria-label="إغلاق نافذة الطباعة"
                  onClick={() => setPrintDoc(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-sm text-slate-800 dark:text-slate-200 max-h-[65vh] overflow-y-auto">
                {tenant?.prescriptionHeader && (
                  <div className="text-xs text-slate-500 pb-2 border-b border-slate-200 dark:border-slate-800">
                    {tenant.prescriptionHeader}
                  </div>
                )}

                {printDoc.images && printDoc.images.length > 0 && (
                  <div
                    className={`grid gap-3 pb-3 border-b border-slate-200 dark:border-slate-800 ${
                      printDoc.images.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {printDoc.images.map((img, i) => (
                      <div key={i} className="space-y-1">
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {img.caption}
                        </div>
                        <img
                          src={img.url}
                          alt={img.caption}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-56 object-contain rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {printDoc.lines.map((line, idx) => (
                  <div key={idx} className="py-0.5 font-mono text-xs sm:text-sm">
                    {line}
                  </div>
                ))}
                {tenant?.reportFooter && (
                  <div className="text-xs text-slate-500 pt-2 border-t border-slate-200 dark:border-slate-800">
                    {tenant.reportFooter}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPrintDoc(null)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة / حفظ PDF</span>
                </button>
              </div>
            </div>
          </div>

          {/* Dedicated @media print container */}
          <div className="hidden print:block print-container p-8 text-black bg-white">
            <div className="border-b-2 border-slate-800 pb-4 mb-6 flex items-start justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold">{clinicDisplayName}</h1>
                {tenant?.prescriptionHeader && <p className="text-xs mt-1">{tenant.prescriptionHeader}</p>}
                <h2 className="text-lg font-semibold mt-3">{printDoc.title}</h2>
              </div>
              <img
                src="/logo.png"
                alt="HAKEEM AI"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-lg object-contain shrink-0"
              />
            </div>

            {printDoc.images && printDoc.images.length > 0 && (
              <div className="grid grid-cols-2 gap-4 mb-6">
                {printDoc.images.map((img, i) => (
                  <div key={i} className="space-y-1">
                    <div className="text-xs font-bold">{img.caption}</div>
                    <img
                      src={img.url}
                      alt={img.caption}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-64 object-contain border border-slate-300 rounded"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 text-sm">
              {printDoc.lines.map((line, idx) => (
                <div key={idx}>{line}</div>
              ))}
            </div>
            {tenant?.reportFooter && (
              <div className="border-t border-slate-300 mt-8 pt-4 text-xs">{tenant.reportFooter}</div>
            )}
          </div>
        </>
      )}

      <OfflineIndicator language={language} />
    </div>
  );
}
