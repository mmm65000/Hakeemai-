export type RoleCode =
  | 'SUPER_ADMIN'
  | 'CLINIC_OWNER'
  | 'CLINIC_MANAGER'
  | 'DOCTOR'
  | 'RECEPTIONIST'
  | 'ACCOUNTANT'
  | 'PHARMACIST'
  | 'NURSE'
  | 'LAB_TECH';

export type PermissionCode =
  | 'dashboard:read'
  | 'patients:read'
  | 'patients:write'
  | 'appointments:read'
  | 'appointments:write'
  | 'emr:read'
  | 'emr:write'
  | 'prescriptions:read'
  | 'prescriptions:write'
  | 'pharmacy:read'
  | 'pharmacy:write'
  | 'labs:read'
  | 'labs:write'
  | 'finance:read'
  | 'finance:write'
  | 'staff:read'
  | 'staff:write'
  | 'reports:read'
  | 'settings:read'
  | 'settings:write'
  | 'ai:use'
  | 'super_admin:manage';

export type AppLanguage = 'ar' | 'en';

export interface AuthUserSummary {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  primaryRole: RoleCode;
  permissions: PermissionCode[];
  tenantId: number | null;
  branchId?: number | null;
  isDemo: boolean;
  isSuperAdmin: boolean;
}

export interface TenantSummary {
  id: number;
  slug: string;
  nameAr: string;
  nameEn: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  currency: string;
  language: string;
  timezone: string;
  taxRatePercent: string;
  workingHoursJson: { start: string; end: string; holidays: string[] };
  prescriptionHeader?: string | null;
  reportFooter?: string | null;
  aiEnabled: boolean;
  notificationSettingsJson: { whatsappReady: boolean; smsReady: boolean; emailReady: boolean };
  isDemo: boolean;
  isActive: boolean;
  planNameAr?: string;
  planCode?: string;
  primarySpecialtyCode?: MedicalSpecialtyCode | null;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  isSingleSpecialty?: boolean;
}

export interface DashboardMetrics {
  kpis: {
    totalPatients: number;
    newPatientsToday: number;
    totalDoctors: number;
    appointmentsToday: number;
    upcomingAppointments: number;
    cancelledAppointments: number;
    dailyRevenue: number;
    monthlyRevenue: number;
    monthlyExpenses: number;
    netProfit: number;
    unpaidInvoicesCount: number;
    unpaidInvoicesAmount: number;
    occupancyRatePercent: number;
    lowStockCount: number;
  };
  topDoctors: Array<{ id: number; fullName: string; specialty: string; visitsCount: number; revenue: number }>;
  topServices: Array<{ serviceName: string; count: number; revenue: number }>;
  charts: {
    revenue12Months: Array<{ month: string; revenue: number; expenses: number }>;
    newPatientsTrend: Array<{ month: string; count: number }>;
    specialtyDistribution: Array<{ specialty: string; count: number }>;
    doctorPerformance: Array<{ doctor: string; completed: number; revenue: number }>;
  };
}

export type MedicalSpecialtyCode =
  | 'DENTISTRY'
  | 'INTERNAL_MEDICINE'
  | 'DERMATOLOGY'
  | 'CARDIOLOGY'
  | 'OPHTHALMOLOGY'
  | 'ORTHOPEDICS'
  | 'PEDIATRICS'
  | 'OBGYN'
  | 'RADIOLOGY'
  | 'ENT'
  | 'PHYSIOTHERAPY'
  | 'COSMETIC_MEDICINE';

export type SpecialtyFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'boolean'
  | 'tooth_selector'
  | 'pain_scale';

export interface SpecialtyFormFieldSchema {
  key: string;
  labelAr: string;
  labelEn: string;
  type: SpecialtyFieldType;
  unit?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  placeholderAr?: string;
  placeholderEn?: string;
  options?: Array<{ value: string; labelAr: string; labelEn: string }>;
}

export interface SpecialtyCatalogItem {
  id: number;
  code: MedicalSpecialtyCode;
  nameAr: string;
  nameEn: string;
  category: string;
  iconKey: string;
  descriptionAr: string;
  descriptionEn: string;
  defaultDurationMin: number;
  defaultFee: string;
  supportsImaging: boolean;
  supportsVisualSimulation: boolean;
  formSchema: SpecialtyFormFieldSchema[];
  aiCapabilities: string[];
  sortOrder: number;
  clinicActivation: {
    isEnabled: boolean;
    defaultConsultationFee: string;
    defaultDurationMin: number;
    legacySpecialtyId: number | null;
  };
  modules: Array<{
    id: number;
    code: string;
    nameAr: string;
    nameEn: string;
    moduleType: string;
    phaseNumber: number;
    requiresValidatedModel: boolean;
    clinicalReadinessStatus: string;
    isActive: boolean;
  }>;
}

