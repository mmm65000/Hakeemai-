import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../utils/usePWAInstall';

interface PWAInstallButtonProps {
  language?: 'ar' | 'en';
  compact?: boolean;
  showFallbackGuide?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language = 'ar',
  compact = false,
  showFallbackGuide = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const isAr = language === 'ar';

  // Hide completely when already running inside standalone installed PWA window
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop native beforeinstallprompt trigger
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label={isAr ? 'تثبيت تطبيق حكيم على الجهاز' : 'Install HAKEEM AI App'}
        className={`min-h-10 inline-flex items-center gap-1.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm'
        }`}
      >
        <Download className="w-3.5 h-3.5 text-[#8CE6EC] shrink-0" />
        <span>{isAr ? 'تثبيت التطبيق' : 'Install App'}</span>
      </button>
    );
  }

  // iOS Safari or explicit fallback installation guide trigger
  if (isIOS || showFallbackGuide) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          aria-label={isAr ? 'إرشادات تثبيت تطبيق حكيم على الهاتف أو الحاسوب' : 'How to install HAKEEM AI App'}
          className={`min-h-10 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 text-[#4DB7BD] shrink-0" />
          <span>{isAr ? 'تثبيت التطبيق PWA' : 'Install PWA'}</span>
        </button>

        {showGuideModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isAr ? 'تثبيت تطبيق HAKEEM AI' : 'Install HAKEEM AI'}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          >
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl text-xs space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#173D5A] text-[#8CE6EC] flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-[#173D5A] dark:text-white">
                      {isAr ? 'تثبيت تطبيق HAKEEM AI على جهازك' : 'Install HAKEEM AI on Your Device'}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isAr
                        ? 'تشغيل سريع بملء الشاشة على الهاتف والتابلت وسطح المكتب'
                        : 'Full-screen native clinic workspace on phone, tablet, or desktop'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={isAr ? 'إغلاق' : 'Close'}
                  onClick={() => setShowGuideModal(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isIOS ? (
                <div className="space-y-2.5 text-slate-700 dark:text-slate-200 leading-relaxed">
                  <p className="font-semibold text-[#173D5A] dark:text-[#8CE6EC]">
                    {isAr ? 'خطوات التثبيت على iPhone و iPad (متصفح Safari):' : 'Install on iPhone / iPad (Safari):'}
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5">
                    <li>
                      {isAr ? (
                        <>
                          اضغط على زر <strong>المشاركة (Share)</strong> في شريط متصفح Safari.
                        </>
                      ) : (
                        <>
                          Tap the <strong>Share</strong> icon in the Safari toolbar.
                        </>
                      )}
                    </li>
                    <li>
                      {isAr ? (
                        <>
                          مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                        </>
                      ) : (
                        <>
                          Scroll down and tap <strong>Add to Home Screen</strong>.
                        </>
                      )}
                    </li>
                    <li>
                      {isAr ? (
                        <>
                          اضغط <strong>إضافة (Add)</strong> ليظهر تطبيق <strong>HAKEEM AI</strong> مباشرة على شاشتك.
                        </>
                      ) : (
                        <>
                          Tap <strong>Add</strong> to launch <strong>HAKEEM AI</strong> from your home screen.
                        </>
                      )}
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-2.5 text-slate-700 dark:text-slate-200 leading-relaxed">
                  <p className="font-semibold text-[#173D5A] dark:text-[#8CE6EC]">
                    {isAr
                      ? 'تثبيت التطبيق على أندرويد أو الحاسوب (Chrome / Edge):'
                      : 'Install on Android or Desktop (Chrome / Edge):'}
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5">
                    <li>
                      {isAr ? (
                        <>
                          على الحاسوب: اضغط على أيقونة <strong>التثبيت</strong> في شريط العنوان أعلى المتصفح.
                        </>
                      ) : (
                        <>
                          On desktop: click the <strong>Install</strong> icon in your browser address bar.
                        </>
                      )}
                    </li>
                    <li>
                      {isAr ? (
                        <>
                          على الهاتف أو التابلت: افتح قائمة المتصفح واختر{' '}
                          <strong>تثبيت التطبيق (Install App / Add to Home screen)</strong>.
                        </>
                      ) : (
                        <>
                          On mobile/tablet: open the browser menu and select <strong>Install App</strong>.
                        </>
                      )}
                    </li>
                  </ol>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full min-h-10 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold py-2 transition-colors"
              >
                {isAr ? 'حسناً، فهمت' : 'Got it'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ language?: 'ar' | 'en' }> = ({ language = 'ar' }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  const isAr = language === 'ar';
  return (
    <div
      role="status"
      className="no-print fixed bottom-16 lg:bottom-4 start-4 z-50 flex items-center gap-2 rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {isAr
          ? 'وضع عدم الاتصال — يتم عرض الواجهة المخزنة محلياً حتى عودة الشبكة.'
          : 'Offline Mode — Using locally cached workspace until connection restores.'}
      </span>
    </div>
  );
};
