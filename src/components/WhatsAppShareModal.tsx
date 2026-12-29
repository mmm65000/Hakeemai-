import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, X } from 'lucide-react';
import { buildWhatsAppUrl, normalizeWhatsAppPhone } from '../utils/bookingAndInstallmentsLogic';

export interface WhatsAppSharePayload {
  title: string;
  recipientName: string;
  phone: string;
  message: string;
  currency?: string;
}

interface WhatsAppShareModalProps {
  payload: WhatsAppSharePayload | null;
  onClose: () => void;
}

export function WhatsAppShareModal({ payload, onClose }: WhatsAppShareModalProps) {
  const [phoneInput, setPhoneInput] = useState(payload?.phone ?? '');
  const [messageText, setMessageText] = useState(payload?.message ?? '');
  const [copied, setCopied] = useState(false);

  React.useEffect(() => {
    if (payload) {
      setPhoneInput(payload.phone ?? '');
      setMessageText(payload.message ?? '');
      setCopied(false);
    }
  }, [payload]);

  const normalizedDigits = useMemo(
    () => normalizeWhatsAppPhone(phoneInput, payload?.currency ?? 'EGP'),
    [phoneInput, payload?.currency],
  );

  const waHref = useMemo(
    () => buildWhatsAppUrl(phoneInput, messageText, payload?.currency ?? 'EGP'),
    [phoneInput, messageText, payload?.currency],
  );

  if (!payload) return null;

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={payload.title}
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 space-y-4 text-xs shadow-xl">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#22A06B]/15 text-[#22A06B] flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#173D5A] dark:text-white truncate">
                {payload.title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                المستلم: {payload.recipientName}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="إغلاق نافذة واتساب"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="wa-phone-input" className="block font-semibold mb-1 text-slate-700 dark:text-slate-200">
              رقم هاتف واتساب للمريض
            </label>
            <div dir="ltr" className="flex items-center gap-2">
              <input
                id="wa-phone-input"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="01090001101"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono tabular-nums text-left"
              />
              {normalizedDigits && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  +{normalizedDigits}
                </span>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="wa-msg-textarea" className="block font-semibold mb-1 text-slate-700 dark:text-slate-200">
              معاينة وتعديل نص الرسالة الطبية الجاهزة
            </label>
            <textarea
              id="wa-msg-textarea"
              rows={8}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs leading-relaxed text-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => void handleCopyMessage()}
            className="min-h-10 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#22A06B]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'تم نسخ النص بنجاح' : 'نسخ النص المنسق'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              إغلاق
            </button>
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-10 px-4 py-2 rounded-lg bg-[#22A06B] hover:bg-[#1B8457] text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>فتح في واتساب مباشرة</span>
              <ExternalLink className="w-3 h-3 opacity-80" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
