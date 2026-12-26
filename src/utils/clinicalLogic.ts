import type { PermissionCode, RoleCode } from '../types/hakeem';

export const ROLE_LABELS: Record<RoleCode, { ar: string; en: string }> = {
  SUPER_ADMIN: { ar: 'مدير المنصة العام (Super Admin)', en: 'Platform Super Admin' },
  CLINIC_OWNER: { ar: 'مالك العيادة', en: 'Clinic Owner' },
  CLINIC_MANAGER: { ar: 'مدير العيادة', en: 'Clinic Manager' },
  DOCTOR: { ar: 'طبيب معالج', en: 'Doctor' },
  RECEPTIONIST: { ar: 'موظف استقبال', en: 'Receptionist' },
  ACCOUNTANT: { ar: 'محاسب مالي', en: 'Accountant' },
  PHARMACIST: { ar: 'صيدلي', en: 'Pharmacist' },
  NURSE: { ar: 'تمريض', en: 'Nurse' },
  LAB_TECH: { ar: 'أخصائي مختبر وأشعة', en: 'Lab & Radiology Tech' },
};

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  PAID: 'مسددة بالكامل',
  PARTIAL: 'مسددة جزئياً',
  UNPAID: 'غير مسددة',
  VOID: 'ملغاة',
};

export const LAB_STATUS_LABELS: Record<string, string> = {
  REQUESTED: 'قيد الطلب',
  SAMPLE_COLLECTED: 'تم سحب العينة',
  IN_PROGRESS: 'قيد الفحص',
  COMPLETED: 'مكتمل',
  REVIEWED: 'تمت مراجعة الطبيب',
  CANCELLED: 'ملغى',
};

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  SALARIES: 'رواتب وأجور',
  SUPPLIES: 'مستلزمات طبية',
  RENT: 'إيجار ومرافق',
  UTILITIES: 'تشغيل وصيانة',
  MARKETING: 'تسويق وإعلان',
  OTHER: 'مصروفات أخرى',
};

export const COMMISSION_STATUS_LABELS: Record<string, string> = {
  ACCRUED: 'مستحقة للصرف',
  PAID: 'تمت التسوية',
  PENDING: 'قيد المراجعة',
};

export const ALLERGY_SEVERITY_LABELS: Record<string, string> = {
  HIGH: 'عالية الخطورة',
  SEVERE: 'شديدة الخطورة',
  MODERATE: 'متوسطة',
  MEDIUM: 'متوسطة',
  LOW: 'خفيفة',
  MILD: 'خفيفة',
};

export function formatInvoiceStatusAr(status?: string | null): string {
  if (!status) return 'غير محدد';
  return INVOICE_STATUS_LABELS[status] ?? status;
}

export function formatLabStatusAr(status?: string | null): string {
  if (!status) return 'قيد الطلب';
  return LAB_STATUS_LABELS[status] ?? status;
}

export function formatExpenseCategoryAr(category?: string | null): string {
  if (!category) return 'تشغيل';
  return EXPENSE_CATEGORY_LABELS[category] ?? category;
}

export function formatCommissionStatusAr(status?: string | null): string {
  if (!status) return 'مستحقة';
  return COMMISSION_STATUS_LABELS[status] ?? status;
}

export function formatAllergySeverityAr(severity?: string | null): string {
  if (!severity) return 'متوسطة';
  return ALLERGY_SEVERITY_LABELS[severity] ?? severity;
}

export const ROLE_DEFAULT_PERMISSIONS: Record<RoleCode, PermissionCode[]> = {
  SUPER_ADMIN: [
    'dashboard:read',
    'patients:read',
    'patients:write',
    'appointments:read',
    'appointments:write',
    'emr:read',
    'emr:write',
    'prescriptions:read',
    'prescriptions:write',
    'pharmacy:read',
    'pharmacy:write',
    'labs:read',
    'labs:write',
    'finance:read',
    'finance:write',
    'staff:read',
    'staff:write',
    'reports:read',
    'settings:read',
    'settings:write',
    'ai:use',
    'super_admin:manage',
  ],
  CLINIC_OWNER: [
    'dashboard:read',
    'patients:read',
    'patients:write',
    'appointments:read',
    'appointments:write',
    'emr:read',
    'emr:write',
    'prescriptions:read',
    'prescriptions:write',
    'pharmacy:read',
    'pharmacy:write',
    'labs:read',
    'labs:write',
    'finance:read',
    'finance:write',
    'staff:read',
    'staff:write',
    'reports:read',
    'settings:read',
    'settings:write',
    'ai:use',
  ],
  CLINIC_MANAGER: [
    'dashboard:read',
    'patients:read',
    'patients:write',
    'appointments:read',
    'appointments:write',
    'pharmacy:read',
    'pharmacy:write',
    'labs:read',
    'finance:read',
    'finance:write',
    'staff:read',
    'staff:write',
    'reports:read',
    'settings:read',
    'settings:write',
    'ai:use',
  ],
  DOCTOR: [
    'dashboard:read',
    'patients:read',
    'patients:write',
    'appointments:read',
    'appointments:write',
    'emr:read',
    'emr:write',
    'prescriptions:read',
    'prescriptions:write',
    'pharmacy:read',
    'labs:read',
    'labs:write',
    'reports:read',
    'ai:use',
  ],
  RECEPTIONIST: [
    'dashboard:read',
    'patients:read',
    'patients:write',
    'appointments:read',
    'appointments:write',
    'finance:read',
    'finance:write',
  ],
  ACCOUNTANT: [
    'dashboard:read',
    'patients:read', // Basic billing identity only; never private EMR notes ('emr:read' excluded)
    'finance:read',
    'finance:write',
    'reports:read',
    'ai:use',
  ],
  PHARMACIST: [
    'dashboard:read',
    'patients:read',
    'prescriptions:read',
    'pharmacy:read',
    'pharmacy:write',
  ],
  NURSE: [
    'dashboard:read',
    'patients:read',
    'appointments:read',
    'emr:read',
    'emr:write',
    'labs:read',
  ],
  LAB_TECH: [
    'dashboard:read',
    'patients:read',
    'labs:read',
    'labs:write',
  ],
};

export const TENANT_ASSIGNABLE_PERMISSIONS: PermissionCode[] = [
  'dashboard:read',
  'patients:read',
  'patients:write',
  'appointments:read',
  'appointments:write',
  'emr:read',
  'emr:write',
  'prescriptions:read',
  'prescriptions:write',
  'pharmacy:read',
  'pharmacy:write',
  'labs:read',
  'labs:write',
  'finance:read',
  'finance:write',
  'staff:read',
  'staff:write',
  'reports:read',
  'settings:read',
  'settings:write',
  'ai:use',
];

const TENANT_ASSIGNABLE_SET = new Set<string>(TENANT_ASSIGNABLE_PERMISSIONS);

export function resolveUserPermissions(
  role: RoleCode,
  customPermissions?: string[] | null,
): PermissionCode[] {
  const base = ROLE_DEFAULT_PERMISSIONS[role] ?? [];
  if (!customPermissions || customPermissions.length === 0) {
    return base;
  }
  const merged = new Set<PermissionCode>(base);
  for (const perm of customPermissions) {
    // Non-Super-Admin roles can never acquire super_admin:manage or unknown permission tokens
    if (role === 'SUPER_ADMIN' || TENANT_ASSIGNABLE_SET.has(perm)) {
      merged.add(perm as PermissionCode);
    }
  }
  return Array.from(merged);
}

export function hasPermission(
  role: RoleCode,
  requiredPermission: PermissionCode,
  customPermissions?: string[] | null,
): boolean {
  if (role === 'SUPER_ADMIN') return true;
  if (requiredPermission === 'super_admin:manage') return false;
  const perms = resolveUserPermissions(role, customPermissions);
  return perms.includes(requiredPermission);
}

export function validateAssignableCustomPermissions(
  actorRole: RoleCode,
  actorCustomPermissions: string[] | null | undefined,
  requestedPermissions?: string[] | null,
): { valid: boolean; reasonAr?: string; sanitized: PermissionCode[] } {
  if (!requestedPermissions || requestedPermissions.length === 0) {
    return { valid: true, sanitized: [] };
  }
  const sanitized: PermissionCode[] = [];
  for (const raw of requestedPermissions) {
    const perm = String(raw).trim();
    if (perm === 'super_admin:manage' || !TENANT_ASSIGNABLE_SET.has(perm)) {
      return {
        valid: false,
        reasonAr: `لا يمكن منح صلاحية غير مصرح بها على مستوى العيادة (${perm}).`,
        sanitized: [],
      };
    }
    if (!hasPermission(actorRole, perm as PermissionCode, actorCustomPermissions)) {
      return {
        valid: false,
        reasonAr: `لا يمكنك منح صلاحية (${perm}) تتجاوز صلاحيات حسابك الحالي.`,
        sanitized: [],
      };
    }
    if (!sanitized.includes(perm as PermissionCode)) {
      sanitized.push(perm as PermissionCode);
    }
  }
  return { valid: true, sanitized };
}

export function calculateAge(dateOfBirth: string, referenceDate: Date = new Date()): number {
  const parts = dateOfBirth.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return 0;
  }
  const [year, month, day] = parts;
  let age = referenceDate.getFullYear() - year;
  const monthDiff = referenceDate.getMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && referenceDate.getDate() < day)) {
    age -= 1;
  }
  return Math.max(0, age);
}

export function calculateBmi(
  weightKg?: number | string | null,
  heightCm?: number | string | null,
): number | null {
  const w = typeof weightKg === 'string' ? parseFloat(weightKg) : weightKg;
  const h = typeof heightCm === 'string' ? parseFloat(heightCm) : heightCm;
  if (!w || !h || w <= 0 || h <= 0) return null;
  const heightM = h / 100;
  const bmi = w / (heightM * heightM);
  return Math.round(bmi * 10) / 10;
}

export function classifyBmi(bmi: number | null): {
  code: 'NORMAL' | 'UNDERWEIGHT' | 'OVERWEIGHT' | 'OBESE' | 'UNKNOWN';
  labelAr: string;
  labelEn: string;
} {
  if (bmi === null || bmi <= 0) {
    return { code: 'UNKNOWN', labelAr: 'غير محدد', labelEn: 'Not recorded' };
  }
  if (bmi < 18.5) return { code: 'UNDERWEIGHT', labelAr: 'نقص وزن', labelEn: 'Underweight' };
  if (bmi < 25) return { code: 'NORMAL', labelAr: 'وزن طبيعي', labelEn: 'Normal' };
  if (bmi < 30) return { code: 'OVERWEIGHT', labelAr: 'زيادة وزن', labelEn: 'Overweight' };
  return { code: 'OBESE', labelAr: 'سمنة', labelEn: 'Obese' };
}

export function parseTimeToMinutes(timeStr: string): number {
  const [hh, mm] = timeStr.split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return -1;
  return hh * 60 + mm;
}

export interface AppointmentSlot {
  id?: number;
  startTime: string; // HH:mm
  durationMin: number;
  status: string;
  isWaitlist?: boolean;
}

export function hasAppointmentOverlap(
  existingSlots: AppointmentSlot[],
  candidateStartTime: string,
  candidateDurationMin: number,
  excludeAppointmentId?: number,
): boolean {
  const candStart = parseTimeToMinutes(candidateStartTime);
  if (candStart < 0 || candidateDurationMin <= 0) return true;
  const candEnd = candStart + candidateDurationMin;

  for (const slot of existingSlots) {
    if (excludeAppointmentId !== undefined && slot.id === excludeAppointmentId) continue;
    if (slot.isWaitlist) continue;
    if (slot.status === 'CANCELLED' || slot.status === 'NO_SHOW') continue;
    const slotStart = parseTimeToMinutes(slot.startTime);
    if (slotStart < 0) continue;
    const slotEnd = slotStart + (slot.durationMin || 20);
    if (candStart < slotEnd && candEnd > slotStart) {
      return true;
    }
  }
  return false;
}

export interface DoctorDaySchedule {
  startTime: string;
  endTime: string;
  isLeaveDay: boolean;
}

export function validateDoctorScheduleWindow(
  schedule: DoctorDaySchedule | null | undefined,
  startTime: string,
  durationMin: number,
): { allowed: boolean; reasonAr?: string } {
  if (!schedule) {
    return { allowed: true };
  }
  if (schedule.isLeaveDay) {
    return { allowed: false, reasonAr: 'الطبيب في إجازة في هذا اليوم؛ يمكنك إضافة المريض لقائمة الانتظار.' };
  }
  const reqStart = parseTimeToMinutes(startTime);
  const reqEnd = reqStart + durationMin;
  const workStart = parseTimeToMinutes(schedule.startTime);
  const workEnd = parseTimeToMinutes(schedule.endTime);

  if (reqStart < workStart || reqEnd > workEnd) {
    return {
      allowed: false,
      reasonAr: `الموعد خارج ساعات عمل الطبيب (${schedule.startTime} - ${schedule.endTime}).`,
    };
  }
  return { allowed: true };
}

export function computeInvoiceTotals(
  items: Array<{ quantity: number; unitPrice: number }>,
  discountAmount: number = 0,
  taxRatePercent: number = 0,
): {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
} {
  const rawSubtotal = items.reduce((acc, item) => acc + item.quantity * item.unitPrice, 0);
  const subtotal = Math.round(rawSubtotal * 100) / 100;
  const clampedDiscount = Math.min(Math.max(0, discountAmount), subtotal);
  const taxableBase = Math.max(0, subtotal - clampedDiscount);
  const taxAmount = Math.round(taxableBase * (Math.max(0, taxRatePercent) / 100) * 100) / 100;
  const totalAmount = Math.round((taxableBase + taxAmount) * 100) / 100;

  return {
    subtotal,
    discountAmount: Math.round(clampedDiscount * 100) / 100,
    taxAmount,
    totalAmount,
  };
}

export function assertTenantOwnership(recordTenantId: number | null | undefined, sessionTenantId: number): boolean {
  return typeof recordTenantId === 'number' && recordTenantId === sessionTenantId;
}

export function sanitizePatientContextForAi(input: {
  mrn: string;
  gender: string;
  age: number;
  bloodType?: string | null;
  chronicDiseases?: string | null;
  currentMedications?: string | null;
  allergies: string[];
  recentVisits: Array<{
    date: string;
    chiefComplaint: string;
    diagnosis?: string;
    treatmentPlan?: string | null;
    vitals?: string;
  }>;
  recentLabs: Array<{ testName: string; status: string; resultSummary?: string }>;
}): string {
  // Deliberately omits full name, national ID, phone number, email, and home address (PII minimization)
  return JSON.stringify(
    {
      patientReference: input.mrn,
      demographics: {
        ageYears: input.age,
        gender: input.gender,
        bloodType: input.bloodType ?? 'Unknown',
      },
      allergies: input.allergies,
      chronicConditions: input.chronicDiseases ?? 'None reported',
      activeMedications: input.currentMedications ?? 'None reported',
      clinicalEncounters: input.recentVisits,
      laboratoryFindings: input.recentLabs,
    },
    null,
    2,
  );
}
