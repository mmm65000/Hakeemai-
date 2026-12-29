/**
 * Pure business logic for:
 * 1. Public Online Patient Booking slot computation & Smart Daily Queue estimation
 * 2. Treatment & Dental Installment Schedule generation (cent-exact financial math)
 * 3. Phone normalization & WhatsApp structured Arabic/English medical message builders
 */

export interface InstallmentPlanInput {
  remainingAmount: number;
  count: number;
  firstDueDate: string; // YYYY-MM-DD
  intervalDays: number; // e.g. 30 (monthly), 15 (bi-weekly), 7 (weekly)
  titlePrefix?: string;
}

export interface GeneratedInstallmentRow {
  installmentNumber: number;
  title: string;
  dueDate: string; // YYYY-MM-DD
  amount: number; // exact 2-decimal number whose sum === remainingAmount
}

export interface DoctorScheduleSlotWindow {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  slotDurationMin: number;
  isLeaveDay: boolean;
}

export interface OccupiedSlotWindow {
  startTime: string; // HH:mm
  durationMin: number;
}

export interface SmartQueueEstimate {
  queueNumber: number;
  queueCode: string;
  patientsAhead: number;
  estimatedWaitMinutes: number;
}

/**
 * Formats an integer queue number as Q-001, Q-014, Q-120.
 */
export function formatQueueTicketCode(queueNumber: number): string {
  const safeNum = Math.max(1, Math.floor(queueNumber));
  return `Q-${String(safeNum).padStart(3, '0')}`;
}

/**
 * Computes patients ahead and estimated waiting minutes for a Smart Queue Ticket.
 */
export function computeSmartQueueEstimate(params: {
  queueNumber: number;
  completedOrCancelledBeforeCount: number;
  avgSlotDurationMin?: number;
}): SmartQueueEstimate {
  const queueNumber = Math.max(1, Math.floor(params.queueNumber));
  const servedBefore = Math.max(0, Math.floor(params.completedOrCancelledBeforeCount));
  const slotMin = Math.max(5, Math.min(120, Math.floor(params.avgSlotDurationMin || 20)));
  const patientsAhead = Math.max(0, queueNumber - 1 - servedBefore);
  return {
    queueNumber,
    queueCode: formatQueueTicketCode(queueNumber),
    patientsAhead,
    estimatedWaitMinutes: patientsAhead * slotMin,
  };
}

function parseTimeToMinutes(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatMinutesToTime(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Computes available public booking slots for a doctor on a date without exposing any patient data.
 */
export function computeAvailablePublicSlots(params: {
  schedule: DoctorScheduleSlotWindow | null;
  occupied: OccupiedSlotWindow[];
  requestedDurationMin?: number;
}): string[] {
  const { schedule, occupied } = params;
  if (!schedule || schedule.isLeaveDay) return [];

  const startMin = parseTimeToMinutes(schedule.startTime);
  const endMin = parseTimeToMinutes(schedule.endTime);
  if (startMin === null || endMin === null || endMin <= startMin) return [];

  const stepMin = Math.max(10, Math.min(120, Math.floor(schedule.slotDurationMin || 20)));
  const durationMin = Math.max(10, Math.min(180, Math.floor(params.requestedDurationMin || stepMin)));

  const occupiedRanges = occupied
    .map((o) => {
      const s = parseTimeToMinutes(o.startTime);
      if (s === null) return null;
      const d = Math.max(5, Math.floor(o.durationMin || stepMin));
      return { start: s, end: s + d };
    })
    .filter((r): r is { start: number; end: number } => r !== null);

  const slots: string[] = [];
  for (let cursor = startMin; cursor + durationMin <= endMin; cursor += stepMin) {
    const candidateEnd = cursor + durationMin;
    const hasConflict = occupiedRanges.some(
      (occ) => cursor < occ.end && candidateEnd > occ.start,
    );
    if (!hasConflict) {
      slots.push(formatMinutesToTime(cursor));
    }
  }
  return slots;
}

function addDaysIso(isoDate: string, daysToAdd: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) {
    throw new Error('تاريخ الاستحقاق الأول غير صالح (يجب أن يكون بصيغة YYYY-MM-DD).');
  }
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + daysToAdd);
  return new Date(utc).toISOString().slice(0, 10);
}

/**
 * Generates a cent-accurate installment schedule where the sum of all installments
 * equals `remainingAmount` to the exact piaster/cent (0.01).
 */
export function generateInstallmentSchedule(
  input: InstallmentPlanInput,
): GeneratedInstallmentRow[] {
  const totalCents = Math.round(Number(input.remainingAmount) * 100);
  if (!Number.isFinite(totalCents) || totalCents <= 0) {
    throw new Error('المبلغ المتبقي للتقسيط يجب أن يكون أكبر من صفر.');
  }

  const count = Math.floor(Number(input.count));
  if (!Number.isFinite(count) || count < 2 || count > 24) {
    throw new Error('عدد الأقساط يجب أن يتراوح بين قسطين و24 قسطاً.');
  }

  if (totalCents < count) {
    throw new Error('المبلغ المتبقي صغير جداً لتقسيمه على هذا العدد من الأقساط.');
  }

  const intervalDays = Math.floor(Number(input.intervalDays));
  if (!Number.isFinite(intervalDays) || intervalDays < 1 || intervalDays > 365) {
    throw new Error('الفاصل الزمني بين الأقساط يجب أن يكون بين يوم واحد و365 يوماً.');
  }

  const baseInstallmentCents = Math.floor(totalCents / count);
  const remainderCents = totalCents - baseInstallmentCents * count;
  const prefix = (input.titlePrefix || 'دفعة خطة علاجية').trim();

  const rows: GeneratedInstallmentRow[] = [];
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const installmentCents = isLast
      ? baseInstallmentCents + remainderCents
      : baseInstallmentCents;
    rows.push({
      installmentNumber: i + 1,
      title: `${prefix} — القسط ${i + 1} من ${count}`,
      dueDate: addDaysIso(input.firstDueDate, i * intervalDays),
      amount: Number((installmentCents / 100).toFixed(2)),
    });
  }

  return rows;
}

/**
 * Resolves effective installment status dynamically against today's date (`YYYY-MM-DD`).
 */
export function resolveInstallmentDisplayStatus(
  storedStatus: string,
  dueDate: string,
  todayIso: string,
): 'PAID' | 'OVERDUE' | 'PARTIAL' | 'UPCOMING' {
  if (storedStatus === 'PAID') return 'PAID';
  if (dueDate < todayIso) return 'OVERDUE';
  if (storedStatus === 'PARTIAL') return 'PARTIAL';
  return 'UPCOMING';
}

/**
 * Extracts raw digits from a phone string for safe suffix matching.
 */
export function extractPhoneDigits(rawPhone: string): string {
  return rawPhone.replace(/\D+/g, '');
}

/**
 * Verifies a public tracking lookup phone against stored phone digits (matches full digits or last >= 4 digits).
 */
export function matchesTrackingPhone(storedPhone: string, queryPhone: string): boolean {
  const storedDigits = extractPhoneDigits(storedPhone);
  const queryDigits = extractPhoneDigits(queryPhone);
  if (storedDigits.length < 4 || queryDigits.length < 4) return false;
  return storedDigits.endsWith(queryDigits) || queryDigits.endsWith(storedDigits);
}

/**
 * Normalizes a local clinic patient phone into international E.164 digits (without '+') for `https://wa.me/<digits>`.
 */
export function normalizeWhatsAppPhone(rawPhone: string, currency = 'EGP'): string {
  const trimmed = rawPhone.trim();
  let digits = trimmed.replace(/\D+/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Egyptian local mobile: 010..., 011..., 012..., 015... (11 digits starting with 01)
  if (digits.length === 11 && digits.startsWith('01')) {
    return `2${digits}`; // e.g. 01090001101 -> 201090001101
  }

  // Saudi / UAE local mobile: 05xxxxxxxx (10 digits starting with 05)
  if (digits.length === 10 && digits.startsWith('05')) {
    if (currency === 'AED') return `971${digits.slice(1)}`;
    return `966${digits.slice(1)}`;
  }

  // Generic leading 0 fallback based on clinic currency
  if (digits.startsWith('0') && digits.length >= 9) {
    const countryPrefix =
      currency === 'SAR'
        ? '966'
        : currency === 'AED'
        ? '971'
        : currency === 'KWD'
        ? '965'
        : currency === 'QAR'
        ? '974'
        : '20';
    return `${countryPrefix}${digits.slice(1)}`;
  }

  return digits;
}

/**
 * Builds a safe `https://wa.me/` link without any dangerous URL schemes.
 */
export function buildWhatsAppUrl(rawPhone: string, messageText: string, currency = 'EGP'): string {
  const intlDigits = normalizeWhatsAppPhone(rawPhone, currency);
  const encodedText = encodeURIComponent(messageText.trim());
  if (!intlDigits || intlDigits.length < 8) {
    return `https://wa.me/?text=${encodedText}`;
  }
  return `https://wa.me/${intlDigits}?text=${encodedText}`;
}

export function buildInvoiceWhatsAppMessage(params: {
  clinicName: string;
  patientName: string;
  invoiceNumber: string;
  totalAmountFormatted: string;
  paidAmountFormatted: string;
  remainingAmountFormatted: string;
  statusLabelAr: string;
  upcomingInstallments?: Array<{ title: string; dueDate: string; amountFormatted: string }>;
}): string {
  const lines: string[] = [
    `مرحباً أ/ ${params.patientName}،`,
    `ملخص فاتورتكم الطبية من *${params.clinicName}*:`,
    `• رقم الفاتورة: ${params.invoiceNumber}`,
    `• الإجمالي: ${params.totalAmountFormatted}`,
    `• المدفوع: ${params.paidAmountFormatted}`,
    `• المتبقي: ${params.remainingAmountFormatted} (${params.statusLabelAr})`,
  ];

  if (params.upcomingInstallments && params.upcomingInstallments.length > 0) {
    lines.push('', 'جدول الأقساط المتبقية:');
    for (const inst of params.upcomingInstallments.slice(0, 6)) {
      lines.push(`- ${inst.title}: ${inst.amountFormatted} (تاريخ الاستحقاق: ${inst.dueDate})`);
    }
  }

  lines.push('', 'نتمنى لكم دوام الصحة والعافية.');
  return lines.join('\n');
}

export function buildPrescriptionWhatsAppMessage(params: {
  clinicName: string;
  patientName: string;
  doctorName: string;
  prescriptionId: number | string;
  items: Array<{
    medicationName: string;
    concentration?: string | null;
    dosage: string;
    frequency: string;
    duration: string;
    instructions?: string | null;
  }>;
  generalInstructions?: string | null;
}): string {
  const lines: string[] = [
    `مرحباً أ/ ${params.patientName}،`,
    `الوصفة الطبية الصادرة من *${params.clinicName}*`,
    `الطبيب المعالج: ${params.doctorName} (وصفة #${params.prescriptionId})`,
    '',
    'الأدوية والجرعات:',
  ];

  params.items.forEach((it, idx) => {
    const conc = it.concentration ? ` (${it.concentration})` : '';
    const extra = it.instructions ? ` — ${it.instructions}` : '';
    lines.push(
      `${idx + 1}. *${it.medicationName}${conc}*: ${it.dosage} · ${it.frequency} · لمدة ${it.duration}${extra}`,
    );
  });

  if (params.generalInstructions) {
    lines.push('', `تعليمات الطبيب: ${params.generalInstructions}`);
  }
  lines.push('', 'مع خالص تمنياتنا بالشفاء العاجل.');
  return lines.join('\n');
}

export function buildQueueConfirmationWhatsAppMessage(params: {
  clinicName: string;
  patientName: string;
  doctorName: string;
  appointmentDate: string;
  startTime: string;
  queueCode?: string | null;
  trackingCode?: string | null;
  trackingUrl?: string | null;
}): string {
  const lines: string[] = [
    `مرحباً أ/ ${params.patientName}،`,
    `تم تأكيد موعدكم في *${params.clinicName}*:`,
    `• الطبيب: ${params.doctorName}`,
    `• التاريخ والوقت: ${params.appointmentDate} الساعة ${params.startTime}`,
  ];
  if (params.queueCode) {
    lines.push(`• رقم الدور الذكي: *${params.queueCode}*`);
  }
  if (params.trackingCode) {
    lines.push(`• كود متابعة الحجز: ${params.trackingCode}`);
  }
  if (params.trackingUrl) {
    lines.push(`• رابط متابعة الدور: ${params.trackingUrl}`);
  }
  lines.push('', 'يرجى الحضور قبل الموعد بـ 10 دقائق. أهلاً بكم.');
  return lines.join('\n');
}
