import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Subscription Plans (Platform SaaS level)
export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // FREE_TRIAL, BASIC, PROFESSIONAL, ENTERPRISE
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  priceMonthly: numeric('price_monthly', { precision: 12, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('EGP'),
  maxUsers: integer('max_users').notNull().default(5),
  maxBranches: integer('max_branches').notNull().default(1),
  maxPatients: integer('max_patients').notNull().default(500),
  aiMonthlyQuota: integer('ai_monthly_quota').notNull().default(100),
  featuresJson: jsonb('features_json').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// 2. Tenants (Clinics / Medical Centers)
export const tenants = pgTable(
  'tenants',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    logoUrl: text('logo_url'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    currency: text('currency').notNull().default('EGP'),
    language: text('language').notNull().default('ar'),
    timezone: text('timezone').notNull().default('Africa/Cairo'),
    taxRatePercent: numeric('tax_rate_percent', { precision: 5, scale: 2 }).notNull().default('0'),
    workingHoursJson: jsonb('working_hours_json')
      .$type<{ start: string; end: string; holidays: string[] }>()
      .notNull()
      .default({ start: '09:00', end: '22:00', holidays: ['Friday'] }),
    prescriptionHeader: text('prescription_header'),
    reportFooter: text('report_footer'),
    aiEnabled: boolean('ai_enabled').notNull().default(true),
    notificationSettingsJson: jsonb('notification_settings_json')
      .$type<{ whatsappReady: boolean; smsReady: boolean; emailReady: boolean }>()
      .notNull()
      .default({ whatsappReady: false, smsReady: false, emailReady: false }),
    isActive: boolean('is_active').notNull().default(true),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('idx_tenants_is_demo').on(t.isDemo)],
);

// 3. Subscriptions (Tenant <-> Plan)
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: integer('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE, TRIAL, EXPIRED, SUSPENDED
    startDate: timestamp('start_date').notNull().defaultNow(),
    endDate: timestamp('end_date').notNull(),
    amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull().default('0'),
    autoRenew: boolean('auto_renew').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('idx_subscriptions_tenant').on(t.tenantId)],
);

// 4. Branches
export const branches = pgTable(
  'branches',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    phone: text('phone'),
    address: text('address'),
    managerName: text('manager_name'),
    isMain: boolean('is_main').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('idx_branches_tenant').on(t.tenantId)],
);

// 5. Roles
export const roles = pgTable(
  'roles',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }), // null = system-wide default role
    code: text('code').notNull(), // SUPER_ADMIN, CLINIC_OWNER, CLINIC_MANAGER, DOCTOR, RECEPTIONIST, ACCOUNTANT, PHARMACIST, NURSE, LAB_TECH
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    isSystem: boolean('is_system').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_roles_code').on(t.code)],
);

// 6. Permissions
export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // e.g. patients:read, patients:write, emr:read, emr:write, finance:read...
  module: text('module').notNull(),
  descriptionAr: text('description_ar').notNull(),
  descriptionEn: text('description_en').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 7. Users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    uid: text('uid').notNull().unique(), // Firebase UID or hkm_local_<uuid>
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'), // scrypt hash for direct staff credentials
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    primaryRole: text('primary_role').notNull().default('CLINIC_OWNER'),
    customPermissionsJson: jsonb('custom_permissions_json').$type<string[]>(),
    isActive: boolean('is_active').notNull().default(true),
    isDemo: boolean('is_demo').notNull().default(false),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [
    index('idx_users_tenant').on(t.tenantId),
    index('idx_users_tenant_branch').on(t.tenantId, t.branchId),
    index('idx_users_email').on(t.email),
  ],
);

// 8. User Roles (Many-to-Many)
export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uniq_user_role').on(t.userId, t.roleId)],
);

// Server-side Auth Sessions (for staff email/password & demo sessions)
export const authSessions = pgTable(
  'auth_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_auth_sessions_token').on(t.tokenHash),
    index('idx_auth_sessions_user').on(t.userId),
  ],
);

// 9. Specialties
export const specialties = pgTable(
  'specialties',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    defaultDurationMin: integer('default_duration_min').notNull().default(20),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_specialties_tenant').on(t.tenantId)],
);

// 10. Doctors
export const doctors = pgTable(
  'doctors',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    specialtyId: integer('specialty_id').references(() => specialties.id, { onDelete: 'set null' }),
    fullName: text('full_name').notNull(),
    qualification: text('qualification').notNull(),
    experienceYears: integer('experience_years').notNull().default(5),
    phone: text('phone').notNull(),
    email: text('email'),
    avatarUrl: text('avatar_url'),
    consultationFee: numeric('consultation_fee', { precision: 10, scale: 2 }).notNull().default('400'),
    revenueSharePercent: numeric('revenue_share_percent', { precision: 5, scale: 2 }).notNull().default('40'),
    isActive: boolean('is_active').notNull().default(true),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [
    index('idx_doctors_tenant').on(t.tenantId),
    index('idx_doctors_specialty').on(t.specialtyId),
    index('idx_doctors_tenant_branch').on(t.tenantId, t.branchId),
  ],
);

// 11. Doctor Schedules
export const doctorSchedules = pgTable(
  'doctor_schedules',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    dayOfWeek: integer('day_of_week').notNull(), // 0=Sun ... 6=Sat
    startTime: text('start_time').notNull().default('09:00'),
    endTime: text('end_time').notNull().default('17:00'),
    slotDurationMin: integer('slot_duration_min').notNull().default(20),
    isLeaveDay: boolean('is_leave_day').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_doc_schedules_doctor').on(t.tenantId, t.doctorId)],
);

// 12. Patients
export const patients = pgTable(
  'patients',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    mrn: text('mrn').notNull(), // Unique per tenant
    fullName: text('full_name').notNull(),
    avatarUrl: text('avatar_url'),
    gender: text('gender').notNull(), // male, female
    dateOfBirth: text('date_of_birth').notNull(), // YYYY-MM-DD
    phone: text('phone').notNull(),
    email: text('email'),
    address: text('address'),
    nationalId: text('national_id'),
    bloodType: text('blood_type'), // A+, A-, B+, B-, AB+, AB-, O+, O-
    chronicDiseases: text('chronic_diseases'),
    currentMedications: text('current_medications'),
    notes: text('notes'),
    isArchived: boolean('is_archived').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [
    uniqueIndex('uniq_patients_tenant_mrn').on(t.tenantId, t.mrn),
    index('idx_patients_tenant_phone').on(t.tenantId, t.phone),
    index('idx_patients_tenant_name').on(t.tenantId, t.fullName),
  ],
);

// 13. Patient Emergency Contacts
export const patientContacts = pgTable(
  'patient_contacts',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    contactName: text('contact_name').notNull(),
    relationship: text('relationship').notNull(),
    phone: text('phone').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_patient_contacts_patient').on(t.tenantId, t.patientId)],
);

// 14. Patient Allergies
export const patientAllergies = pgTable(
  'patient_allergies',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    allergen: text('allergen').notNull(),
    severity: text('severity').notNull().default('MODERATE'), // MILD, MODERATE, SEVERE
    reaction: text('reaction'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_patient_allergies_patient').on(t.tenantId, t.patientId)],
);

// 15. Appointments
export const appointments = pgTable(
  'appointments',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    specialtyId: integer('specialty_id').references(() => specialties.id, { onDelete: 'set null' }),
    serviceName: text('service_name').notNull().default('كشف طبي'),
    servicePrice: numeric('service_price', { precision: 10, scale: 2 }).notNull().default('400'),
    appointmentDate: text('appointment_date').notNull(), // YYYY-MM-DD
    startTime: text('start_time').notNull(), // HH:mm
    durationMin: integer('duration_min').notNull().default(20),
    status: text('status').notNull().default('CONFIRMED'), // PENDING, CONFIRMED, CHECKED_IN, IN_PROGRESS, COMPLETED, CANCELLED, NO_SHOW, WAITLIST
    reason: text('reason'),
    isWaitlist: boolean('is_waitlist').notNull().default(false),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByUserId: integer('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_appointments_tenant_date').on(t.tenantId, t.appointmentDate),
    index('idx_appointments_doctor_date').on(t.tenantId, t.doctorId, t.appointmentDate),
    index('idx_appointments_patient').on(t.tenantId, t.patientId),
    index('idx_appointments_tenant_branch').on(t.tenantId, t.branchId),
  ],
);

// 16. Appointment Services Catalog & Line Links
export const appointmentServices = pgTable(
  'appointment_services',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    appointmentId: integer('appointment_id').references(() => appointments.id, { onDelete: 'cascade' }),
    specialtyId: integer('specialty_id').references(() => specialties.id, { onDelete: 'set null' }),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    price: numeric('price', { precision: 10, scale: 2 }).notNull().default('400'),
    durationMin: integer('duration_min').notNull().default(20),
    isCatalogItem: boolean('is_catalog_item').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_appt_services_tenant').on(t.tenantId)],
);

// 17. Medical Visits (Encounters)
export const medicalVisits = pgTable(
  'medical_visits',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    appointmentId: integer('appointment_id').references(() => appointments.id, { onDelete: 'set null' }),
    visitDate: timestamp('visit_date').notNull().defaultNow(),
    chiefComplaint: text('chief_complaint').notNull(),
    status: text('status').notNull().default('COMPLETED'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('idx_medical_visits_patient').on(t.tenantId, t.patientId)],
);

// 18. Medical Records (EMR Clinical Notes)
export const medicalRecords = pgTable(
  'medical_records',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id')
      .notNull()
      .references(() => medicalVisits.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    medicalHistory: text('medical_history'),
    chiefComplaint: text('chief_complaint').notNull(),
    presentIllness: text('present_illness'),
    clinicalExamination: text('clinical_examination'),
    treatmentPlan: text('treatment_plan'),
    medicalNotes: text('medical_notes'),
    followUpNotes: text('follow_up_notes'),
    changeHistoryJson: jsonb('change_history_json')
      .$type<Array<{ editedBy: string; editedAt: string; summary: string }>>()
      .notNull()
      .default([]),
    lastEditedByUserId: integer('last_edited_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('idx_medical_records_patient').on(t.tenantId, t.patientId)],
);

// 19. Vital Signs
export const vitalSigns = pgTable(
  'vital_signs',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id')
      .notNull()
      .references(() => medicalVisits.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    bloodPressure: text('blood_pressure'), // e.g. 120/80
    heartRate: integer('heart_rate'),
    temperature: numeric('temperature', { precision: 4, scale: 1 }),
    respiratoryRate: integer('respiratory_rate'),
    oxygenSaturation: integer('oxygen_saturation'),
    weightKg: numeric('weight_kg', { precision: 5, scale: 2 }),
    heightCm: numeric('height_cm', { precision: 5, scale: 2 }),
    bmi: numeric('bmi', { precision: 4, scale: 1 }),
    recordedAt: timestamp('recorded_at').notNull().defaultNow(),
  },
  (t) => [index('idx_vital_signs_patient').on(t.tenantId, t.patientId)],
);

// 20. Diagnoses
export const diagnoses = pgTable(
  'diagnoses',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id')
      .notNull()
      .references(() => medicalVisits.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    icdCode: text('icd_code'),
    diagnosisText: text('diagnosis_text').notNull(),
    diagnosisType: text('diagnosis_type').notNull().default('PRIMARY'), // PRIMARY, SECONDARY
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_diagnoses_patient').on(t.tenantId, t.patientId)],
);

// 21. Suppliers
export const suppliers = pgTable(
  'suppliers',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    contactPerson: text('contact_person'),
    phone: text('phone').notNull(),
    email: text('email'),
    balanceDue: numeric('balance_due', { precision: 12, scale: 2 }).notNull().default('0'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_suppliers_tenant').on(t.tenantId)],
);

// 22. Medications Catalog
export const medications = pgTable(
  'medications',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    activeIngredient: text('active_ingredient').notNull(),
    concentration: text('concentration'),
    category: text('category').notNull(),
    manufacturer: text('manufacturer'),
    purchasePrice: numeric('purchase_price', { precision: 10, scale: 2 }).notNull().default('0'),
    sellingPrice: numeric('selling_price', { precision: 10, scale: 2 }).notNull().default('0'),
    reorderLevel: integer('reorder_level').notNull().default(15),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_medications_tenant').on(t.tenantId),
    index('idx_medications_tenant_supplier').on(t.tenantId, t.supplierId),
  ],
);

// 23. Inventory (Stock Batches)
export const inventory = pgTable(
  'inventory',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    medicationId: integer('medication_id')
      .notNull()
      .references(() => medications.id, { onDelete: 'cascade' }),
    batchNumber: text('batch_number').notNull(),
    quantityAvailable: integer('quantity_available').notNull().default(0),
    expiryDate: text('expiry_date').notNull(), // YYYY-MM-DD
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('idx_inventory_tenant_med').on(t.tenantId, t.medicationId)],
);

// 24. Inventory Movements
export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    medicationId: integer('medication_id')
      .notNull()
      .references(() => medications.id, { onDelete: 'cascade' }),
    movementType: text('movement_type').notNull(), // IN, OUT, DISPENSE, ADJUST
    quantity: integer('quantity').notNull(),
    reason: text('reason'),
    performedByUserId: integer('performed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_inv_movements_tenant').on(t.tenantId)],
);

// 25. Prescriptions
export const prescriptions = pgTable(
  'prescriptions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id').references(() => medicalVisits.id, { onDelete: 'set null' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('ISSUED'), // ISSUED, DISPENSED
    generalInstructions: text('general_instructions'),
    dispensedAt: timestamp('dispensed_at'),
    dispensedByUserId: integer('dispensed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_prescriptions_patient').on(t.tenantId, t.patientId)],
);

// 26. Prescription Items
export const prescriptionItems = pgTable(
  'prescription_items',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    prescriptionId: integer('prescription_id')
      .notNull()
      .references(() => prescriptions.id, { onDelete: 'cascade' }),
    medicationId: integer('medication_id').references(() => medications.id, { onDelete: 'set null' }),
    medicationName: text('medication_name').notNull(),
    activeIngredient: text('active_ingredient'),
    concentration: text('concentration'),
    dosage: text('dosage').notNull(),
    frequency: text('frequency').notNull(),
    duration: text('duration').notNull(),
    route: text('route').notNull().default('عن طريق الفم'),
    instructions: text('instructions'),
    quantityToDispense: integer('quantity_to_dispense').notNull().default(1),
  },
  (t) => [index('idx_prescription_items_rx').on(t.prescriptionId)],
);

// 27. Laboratory Orders
export const laboratoryOrders = pgTable(
  'laboratory_orders',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id').references(() => medicalVisits.id, { onDelete: 'set null' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    testName: text('test_name').notNull(),
    category: text('category').notNull().default('تحاليل الدم'),
    priority: text('priority').notNull().default('NORMAL'), // NORMAL, URGENT
    status: text('status').notNull().default('REQUESTED'), // REQUESTED, IN_PROGRESS, COMPLETED, REVIEWED
    clinicalNotes: text('clinical_notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('idx_lab_orders_tenant_patient').on(t.tenantId, t.patientId)],
);

// 28. Laboratory Results
export const laboratoryResults = pgTable(
  'laboratory_results',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    labOrderId: integer('lab_order_id')
      .notNull()
      .references(() => laboratoryOrders.id, { onDelete: 'cascade' }),
    resultSummary: text('result_summary').notNull(),
    referenceRange: text('reference_range'),
    isAbnormal: boolean('is_abnormal').notNull().default(false),
    attachmentName: text('attachment_name'),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_lab_results_order').on(t.labOrderId)],
);

// 29. Radiology Orders
export const radiologyOrders = pgTable(
  'radiology_orders',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id').references(() => medicalVisits.id, { onDelete: 'set null' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    modality: text('modality').notNull(), // X-Ray, Ultrasound, CT, MRI
    bodyRegion: text('body_region').notNull(),
    status: text('status').notNull().default('REQUESTED'), // REQUESTED, IN_PROGRESS, COMPLETED, REVIEWED
    reportText: text('report_text'),
    attachmentName: text('attachment_name'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('idx_rad_orders_tenant_patient').on(t.tenantId, t.patientId)],
);

// 30. Invoices
export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    invoiceNumber: text('invoice_number').notNull(),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id').references(() => doctors.id, { onDelete: 'set null' }),
    appointmentId: integer('appointment_id').references(() => appointments.id, { onDelete: 'set null' }),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    remainingAmount: numeric('remaining_amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('EGP'),
    status: text('status').notNull().default('UNPAID'), // PAID, PARTIAL, UNPAID, CANCELLED
    issuedAt: timestamp('issued_at').notNull().defaultNow(),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uniq_invoice_tenant_number').on(t.tenantId, t.invoiceNumber),
    index('idx_invoices_tenant_status').on(t.tenantId, t.status),
    index('idx_invoices_patient').on(t.tenantId, t.patientId),
    index('idx_invoices_tenant_doctor').on(t.tenantId, t.doctorId),
  ],
);

// 31. Invoice Items
export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    quantity: integer('quantity').notNull().default(1),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('idx_invoice_items_invoice').on(t.invoiceId)],
);

// 32. Payments
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    paymentMethod: text('payment_method').notNull().default('CASH'), // CASH, CARD, BANK_TRANSFER, INSTAPAY, WALLET
    idempotencyKey: text('idempotency_key').notNull(),
    referenceNumber: text('reference_number'),
    receivedByUserId: integer('received_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    paidAt: timestamp('paid_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uniq_payments_idempotency').on(t.tenantId, t.idempotencyKey),
    index('idx_payments_invoice').on(t.invoiceId),
  ],
);

// 33. Expenses (including Salaries & Operational Costs)
export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    category: text('category').notNull(), // SALARIES, SUPPLIES, RENT, UTILITIES, EQUIPMENT
    title: text('title').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    expenseDate: text('expense_date').notNull(), // YYYY-MM-DD
    paymentMethod: text('payment_method').notNull().default('CASH'),
    notes: text('notes'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_expenses_tenant_date').on(t.tenantId, t.expenseDate)],
);

// 34. Doctor Commissions
export const doctorCommissions = pgTable(
  'doctor_commissions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    commissionAmount: numeric('commission_amount', { precision: 12, scale: 2 }).notNull(),
    status: text('status').notNull().default('ACCRUED'), // ACCRUED, SETTLED
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_doc_commissions_doctor').on(t.tenantId, t.doctorId)],
);

// 35. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // APPOINTMENT, STOCK_ALERT, INVOICE_DUE, SYSTEM, LAB_READY
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_notifications_tenant').on(t.tenantId, t.isRead),
    index('idx_notifications_tenant_user').on(t.tenantId, t.userId),
  ],
);

// 36. Audit Logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email'),
    action: text('action').notNull(), // LOGIN, PATIENT_VIEW, EMR_UPDATE, INVOICE_CREATE, PAYMENT_RECORD...
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_audit_logs_tenant').on(t.tenantId, t.createdAt)],
);

// 37. AI Interactions (AI Activity Log)
export const aiInteractions = pgTable(
  'ai_interactions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    contextType: text('context_type').notNull(), // ADMIN_ANALYTICS, CLINICAL_SUMMARY, OPERATIONAL
    promptSummary: text('prompt_summary').notNull(),
    responseDraft: text('response_draft').notNull(),
    modelUsed: text('model_used').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_ai_interactions_tenant').on(t.tenantId, t.createdAt)],
);

// 38. Attachments (Medical Documents & Lab Files Metadata)
export const attachments = pgTable(
  'attachments',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id').references(() => medicalVisits.id, { onDelete: 'set null' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    category: text('category').notNull().default('MEDICAL_REPORT'),
    contentDataUrl: text('content_data_url'),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_attachments_patient').on(t.tenantId, t.patientId)],
);

// ============================================================================
// HAKEEM AI 2.0 — MULTI-SPECIALTY, MEDICAL IMAGING & AI GOVERNANCE SCHEMA
// (Additive expansion: 19 tables preserving all 39 existing tables & data)
// ============================================================================

// 39 (40). Medical Specialties Platform Catalog (12 Standardized Medical Specialties + Modular Extensibility)
export const medicalSpecialties = pgTable(
  'medical_specialties',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(), // DENTISTRY, INTERNAL_MEDICINE, DERMATOLOGY, CARDIOLOGY, OPHTHALMOLOGY, ORTHOPEDICS, PEDIATRICS, OBGYN, RADIOLOGY, ENT, PHYSIOTHERAPY, COSMETIC_MEDICINE
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    category: text('category').notNull().default('CLINICAL'),
    iconKey: text('icon_key').notNull().default('Stethoscope'),
    descriptionAr: text('description_ar').notNull(),
    descriptionEn: text('description_en').notNull(),
    defaultDurationMin: integer('default_duration_min').notNull().default(25),
    defaultFee: numeric('default_fee', { precision: 10, scale: 2 }).notNull().default('500'),
    supportsImaging: boolean('supports_imaging').notNull().default(true),
    supportsVisualSimulation: boolean('supports_visual_simulation').notNull().default(false),
    formSchemaJson: jsonb('form_schema_json').$type<Record<string, unknown>[]>().notNull().default([]),
    aiCapabilitiesJson: jsonb('ai_capabilities_json').$type<string[]>().notNull().default([]),
    sortOrder: integer('sort_order').notNull().default(1),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('idx_med_specialties_sort').on(t.sortOrder)],
);

// 41. Clinic Specialties (Multi-Tenant Specialty Activation & Configuration)
export const clinicSpecialties = pgTable(
  'clinic_specialties',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    medicalSpecialtyId: integer('medical_specialty_id')
      .notNull()
      .references(() => medicalSpecialties.id, { onDelete: 'cascade' }),
    legacySpecialtyId: integer('legacy_specialty_id').references(() => specialties.id, { onDelete: 'set null' }),
    isEnabled: boolean('is_enabled').notNull().default(true),
    defaultConsultationFee: numeric('default_consultation_fee', { precision: 10, scale: 2 })
      .notNull()
      .default('500'),
    defaultDurationMin: integer('default_duration_min').notNull().default(25),
    customConfigJson: jsonb('custom_config_json').$type<Record<string, unknown>>().notNull().default({}),
    activatedByUserId: integer('activated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uniq_clinic_med_specialty').on(t.tenantId, t.medicalSpecialtyId),
    index('idx_clinic_specialties_tenant').on(t.tenantId, t.isEnabled),
  ],
);

// 42. Specialty Modules (Modular Feature Units per Medical Specialty across Phases 1–7)
export const specialtyModules = pgTable(
  'specialty_modules',
  {
    id: serial('id').primaryKey(),
    medicalSpecialtyId: integer('medical_specialty_id')
      .notNull()
      .references(() => medicalSpecialties.id, { onDelete: 'cascade' }),
    code: text('code').notNull().unique(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    moduleType: text('module_type').notNull(), // DASHBOARD, CLINICAL_FORM, EXAMINATION_TEMPLATES, IMAGING, AI_COPILOT, VISUAL_SIMULATION, REPORT
    phaseNumber: integer('phase_number').notNull().default(1),
    requiresValidatedModel: boolean('requires_validated_model').notNull().default(false),
    clinicalReadinessStatus: text('clinical_readiness_status').notNull().default('ACTIVE_PHASE_1'), // ACTIVE_PHASE_1, ASSISTIVE_COPILOT_READY, PENDING_SPECIALIST_MODEL_VALIDATION
    isActive: boolean('is_active').notNull().default(true),
    configJson: jsonb('config_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_specialty_modules_spec').on(t.medicalSpecialtyId)],
);

// 43. Specialty Examination Templates (System Defaults + Tenant Custom Templates)
export const specialtyTemplates = pgTable(
  'specialty_templates',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }), // null = platform-wide default template
    medicalSpecialtyId: integer('medical_specialty_id')
      .notNull()
      .references(() => medicalSpecialties.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    titleAr: text('title_ar').notNull(),
    titleEn: text('title_en').notNull(),
    category: text('category').notNull().default('STANDARD_EXAM'),
    chiefComplaintTemplate: text('chief_complaint_template').notNull(),
    examinationTemplate: text('examination_template').notNull(),
    assessmentTemplate: text('assessment_template').notNull(),
    planTemplate: text('plan_template').notNull(),
    structuredDefaultsJson: jsonb('structured_defaults_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    isSystemDefault: boolean('is_system_default').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_specialty_templates_spec').on(t.medicalSpecialtyId, t.isActive),
    index('idx_specialty_templates_tenant').on(t.tenantId, t.medicalSpecialtyId),
  ],
);

// 44. Specialty Examinations (Structured Specialty-Specific Patient Clinical Records)
export const specialtyExaminations = pgTable(
  'specialty_examinations',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    medicalSpecialtyId: integer('medical_specialty_id')
      .notNull()
      .references(() => medicalSpecialties.id, { onDelete: 'restrict' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    visitId: integer('visit_id').references(() => medicalVisits.id, { onDelete: 'set null' }),
    templateId: integer('template_id').references(() => specialtyTemplates.id, { onDelete: 'set null' }),
    encounterStatus: text('encounter_status').notNull().default('DRAFT'), // DRAFT, DOCTOR_APPROVED, AMENDED
    chiefComplaint: text('chief_complaint').notNull(),
    clinicalExamination: text('clinical_examination').notNull(),
    clinicalAssessment: text('clinical_assessment'),
    diagnosisCode: text('diagnosis_code'),
    diagnosisText: text('diagnosis_text').notNull(),
    treatmentPlan: text('treatment_plan').notNull(),
    clinicalNotes: text('clinical_notes'),
    structuredDataJson: jsonb('structured_data_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    measurementsJson: jsonb('measurements_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    reportSummaryAr: text('report_summary_ar'),
    reportSummaryEn: text('report_summary_en'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByDoctorId: integer('approved_by_doctor_id').references(() => doctors.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_spec_exams_tenant_spec').on(t.tenantId, t.medicalSpecialtyId, t.createdAt),
    index('idx_spec_exams_tenant_patient').on(t.tenantId, t.patientId),
    index('idx_spec_exams_tenant_doctor').on(t.tenantId, t.doctorId),
  ],
);

// 45. Imaging Studies (Medical Imaging Center Foundation)
export const imagingStudies = pgTable(
  'imaging_studies',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id').references(() => doctors.id, { onDelete: 'set null' }),
    medicalSpecialtyId: integer('medical_specialty_id').references(() => medicalSpecialties.id, {
      onDelete: 'set null',
    }),
    examinationId: integer('examination_id').references(() => specialtyExaminations.id, { onDelete: 'set null' }),
    studyUid: text('study_uid').notNull(),
    modality: text('modality').notNull(), // PANORAMIC_XRAY, PERIAPICAL_XRAY, BITEWING_XRAY, CBCT, DICOM, DENTAL_PHOTO, DERMOSCOPY, ECG, FUNDUS, XRAY, CT, MRI, ULTRASOUND
    bodyRegion: text('body_region').notNull(),
    studyTitle: text('study_title').notNull(),
    clinicalIndication: text('clinical_indication'),
    status: text('status').notNull().default('UPLOADED'), // UPLOADED, UNDER_REVIEW, REVIEWED
    qualityStatus: text('quality_status').notNull().default('UNCHECKED'), // PASSED, LOW_QUALITY_WARNING, REJECTED, UNCHECKED
    studyDate: timestamp('study_date').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_imaging_studies_tenant_patient').on(t.tenantId, t.patientId),
    index('idx_imaging_studies_tenant_spec').on(t.tenantId, t.medicalSpecialtyId),
  ],
);

// 46. Medical Images (Original Protected Clinical Images — Never Overwritten)
export const medicalImages = pgTable(
  'medical_images',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    studyId: integer('imaging_study_id')
      .notNull()
      .references(() => imagingStudies.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    medicalSpecialtyId: integer('medical_specialty_id').references(() => medicalSpecialties.id, {
      onDelete: 'set null',
    }),
    imageCategory: text('image_category').notNull().default('ORIGINAL_CLINICAL'), // ORIGINAL_CLINICAL, SMILE_PHOTO, INTRAORAL_PHOTO, RADIOGRAPH, DICOM_FRAME
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    widthPx: integer('width_px'),
    heightPx: integer('height_px'),
    storageKey: text('storage_key'),
    contentDataUrl: text('content_data_url'),
    sha256Checksum: text('sha256_checksum'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    qualityScore: numeric('quality_score', { precision: 5, scale: 2 }),
    qualityPassed: boolean('quality_passed').notNull().default(true),
    isOriginal: boolean('is_original').notNull().default(true),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_medical_images_study').on(t.tenantId, t.studyId),
    index('idx_medical_images_patient').on(t.tenantId, t.patientId),
  ],
);

// 47. Imaging Annotations (Doctor & Preliminary AI Regions of Interest & Measurements)
export const imagingAnnotations = pgTable(
  'imaging_annotations',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    imageId: integer('medical_image_id')
      .notNull()
      .references(() => medicalImages.id, { onDelete: 'cascade' }),
    authorType: text('author_type').notNull().default('DOCTOR'), // DOCTOR, AI_PRELIMINARY
    label: text('label').notNull(),
    annotationType: text('annotation_type').notNull().default('ROI_BOX'), // ROI_BOX, POLYGON, MEASUREMENT, TOOTH_MARKER, POINT
    coordinatesJson: jsonb('coordinates_json').$type<Record<string, unknown>>().notNull().default({}),
    measurementValue: numeric('measurement_value', { precision: 10, scale: 2 }),
    measurementUnit: text('measurement_unit'),
    notes: text('notes'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_imaging_annotations_img').on(t.tenantId, t.imageId)],
);

// 48. AI Models Registry (Provider Abstraction & Clinical Governance Catalog)
export const aiModels = pgTable('ai_models', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  provider: text('provider').notNull(), // GOOGLE_GEMINI, MEDICAL_SPECIALIST, IMAGING_ANALYZER, VISUAL_SIMULATION
  specialtyCode: text('specialty_code'), // null = multi-specialty general clinical copilot
  capabilityType: text('capability_type').notNull(), // CLINICAL_COPILOT, IMAGE_ANALYSIS, VISUAL_SIMULATION, REPORT_DRAFTING
  intendedUseAr: text('intended_use_ar').notNull(),
  intendedUseEn: text('intended_use_en').notNull(),
  supportedImageTypesJson: jsonb('supported_image_types_json').$type<string[]>().notNull().default([]),
  knownLimitationsAr: text('known_limitations_ar').notNull(),
  knownLimitationsEn: text('known_limitations_en').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 49. AI Model Versions
export const aiModelVersions = pgTable(
  'ai_model_versions',
  {
    id: serial('id').primaryKey(),
    modelId: integer('model_id')
      .notNull()
      .references(() => aiModels.id, { onDelete: 'cascade' }),
    versionTag: text('version_tag').notNull(),
    providerModelId: text('provider_model_id').notNull(),
    validationStatus: text('validation_status').notNull().default('ASSISTIVE_ONLY'), // VALIDATED, ASSISTIVE_ONLY, UNVALIDATED_BLOCKED
    confidenceThreshold: numeric('confidence_threshold', { precision: 4, scale: 2 }).notNull().default('0.75'),
    isProductionEnabled: boolean('is_production_enabled').notNull().default(false),
    releaseNotes: text('release_notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_ai_model_versions_model').on(t.modelId)],
);

// 50. AI Model Validations (Clinical Safety & Calibration Records)
export const aiModelValidations = pgTable(
  'ai_model_validations',
  {
    id: serial('id').primaryKey(),
    modelVersionId: integer('model_version_id')
      .notNull()
      .references(() => aiModelVersions.id, { onDelete: 'cascade' }),
    validationScope: text('validation_scope').notNull(),
    clinicalStatus: text('clinical_status').notNull(), // APPROVED_ASSISTIVE, PENDING_CLINICAL_TRIAL, BLOCKED_FOR_DIAGNOSIS
    datasetReference: text('dataset_reference'),
    calibrationMetricsJson: jsonb('calibration_metrics_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    validatedBy: text('validated_by'),
    validatedAt: timestamp('validated_at').notNull().defaultNow(),
    expiresAt: timestamp('expires_at'),
    notes: text('notes'),
  },
  (t) => [index('idx_ai_model_validations_ver').on(t.modelVersionId)],
);

// 51. AI Requests (HAKEEM AI Engine Gateway Request Ledger)
export const aiRequests = pgTable(
  'ai_requests',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    patientId: integer('patient_id').references(() => patients.id, { onDelete: 'set null' }),
    medicalSpecialtyId: integer('medical_specialty_id').references(() => medicalSpecialties.id, {
      onDelete: 'set null',
    }),
    examinationId: integer('examination_id').references(() => specialtyExaminations.id, { onDelete: 'set null' }),
    studyId: integer('imaging_study_id').references(() => imagingStudies.id, { onDelete: 'set null' }),
    modelVersionId: integer('model_version_id').references(() => aiModelVersions.id, { onDelete: 'set null' }),
    workflowType: text('workflow_type').notNull(), // CLINICAL_COPILOT, SMILE_SIMULATION, IMAGING_PRELIMINARY, REPORT_SUMMARY
    inputSummaryJson: jsonb('input_summary_json').$type<Record<string, unknown>>().notNull().default({}),
    inputQualityPassed: boolean('input_quality_passed').notNull().default(true),
    consentVerified: boolean('consent_verified').notNull().default(false),
    status: text('status').notNull().default('COMPLETED'), // PENDING, COMPLETED, BLOCKED_UNVALIDATED, FAILED
    latencyMs: integer('latency_ms'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_ai_requests_tenant').on(t.tenantId, t.createdAt),
    index('idx_ai_requests_patient').on(t.tenantId, t.patientId),
  ],
);

// 52. AI Results (Structured AI Suggestions — Strictly Separate from Doctor-Approved Final Reports)
export const aiResults = pgTable(
  'ai_results',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    aiRequestId: integer('ai_request_id')
      .notNull()
      .references(() => aiRequests.id, { onDelete: 'cascade' }),
    resultType: text('result_type').notNull(),
    structuredOutputJson: jsonb('structured_output_json').$type<Record<string, unknown>>().notNull().default({}),
    summaryText: text('summary_text').notNull(),
    basisOfRecommendation: text('basis_of_recommendation'),
    missingInformationJson: jsonb('missing_information_json').$type<string[]>().notNull().default([]),
    uncertaintyNotes: text('uncertainty_notes'),
    confidenceScore: numeric('confidence_score', { precision: 4, scale: 2 }),
    reviewStatus: text('review_status').notNull().default('AI_SUGGESTION_PENDING'), // AI_SUGGESTION_PENDING, DOCTOR_EDITED, DOCTOR_APPROVED, DOCTOR_REJECTED
    isPreliminary: boolean('is_preliminary').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_ai_results_req').on(t.tenantId, t.aiRequestId)],
);

// 53. AI Generated Images (AI Smile Design & Visual Simulations — Stored Separately with Mandatory Watermark)
export const aiGeneratedImages = pgTable(
  'ai_generated_images',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    aiRequestId: integer('ai_request_id').references(() => aiRequests.id, { onDelete: 'set null' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    sourceImageId: integer('source_image_id')
      .notNull()
      .references(() => medicalImages.id, { onDelete: 'cascade' }),
    simulationType: text('simulation_type').notNull(), // TEETH_WHITENING, VENEERS, SMILE_MAKEOVER, TOOTH_SHAPE, GUM_AESTHETIC, ORTHODONTIC_SIMULATION
    targetTeethJson: jsonb('target_teeth_json').$type<string[]>().notNull().default([]),
    parametersJson: jsonb('parameters_json').$type<Record<string, unknown>>().notNull().default({}),
    modelUsed: text('model_used').notNull(),
    modelVersion: text('model_version').notNull(),
    watermarkText: text('watermark_text')
      .notNull()
      .default('AI GENERATED SIMULATION — NOT A CLINICAL RESULT'),
    generatedDataUrl: text('generated_data_url'),
    doctorNotes: text('doctor_notes'),
    approvalStatus: text('approval_status').notNull().default('DRAFT_SIMULATION'), // DRAFT_SIMULATION, DOCTOR_APPROVED_PREVIEW, ARCHIVED
    approvedByDoctorId: integer('approved_by_doctor_id').references(() => doctors.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_ai_gen_images_patient').on(t.tenantId, t.patientId)],
);

// 54. AI Reviews (Human-in-the-Loop Physician Review Ledger)
export const aiReviews = pgTable(
  'ai_reviews',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    aiResultId: integer('ai_result_id')
      .notNull()
      .references(() => aiResults.id, { onDelete: 'cascade' }),
    reviewerUserId: integer('reviewer_user_id').references(() => users.id, { onDelete: 'set null' }),
    reviewerDoctorId: integer('reviewer_doctor_id').references(() => doctors.id, { onDelete: 'set null' }),
    decision: text('decision').notNull(), // APPROVED, EDITED_AND_APPROVED, REJECTED
    originalSnapshotJson: jsonb('original_snapshot_json').$type<Record<string, unknown>>().notNull().default({}),
    editedOutputJson: jsonb('edited_output_json').$type<Record<string, unknown>>(),
    reviewNotes: text('review_notes'),
    reviewedAt: timestamp('reviewed_at').notNull().defaultNow(),
  },
  (t) => [index('idx_ai_reviews_result').on(t.tenantId, t.aiResultId)],
);

// 55. Clinical Recommendations (Explainable AI & Clinical Copilot Suggestions)
export const clinicalRecommendations = pgTable(
  'clinical_recommendations',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    medicalSpecialtyId: integer('medical_specialty_id').references(() => medicalSpecialties.id, {
      onDelete: 'set null',
    }),
    examinationId: integer('examination_id').references(() => specialtyExaminations.id, { onDelete: 'set null' }),
    aiResultId: integer('ai_result_id').references(() => aiResults.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    recommendationText: text('recommendation_text').notNull(),
    basisOfRecommendation: text('basis_of_recommendation').notNull(),
    uncertaintyLevel: text('uncertainty_level').notNull().default('MODERATE'),
    missingInfoText: text('missing_info_text'),
    reviewStatus: text('review_status').notNull().default('AI_SUGGESTION'), // AI_SUGGESTION, DOCTOR_APPROVED, DOCTOR_REJECTED
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_clinical_recs_patient').on(t.tenantId, t.patientId)],
);

// 56. Clinical Evidence (Supporting Data Sources Linked to Recommendations)
export const clinicalEvidence = pgTable(
  'clinical_evidence',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    recommendationId: integer('recommendation_id')
      .notNull()
      .references(() => clinicalRecommendations.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(), // PATIENT_HISTORY, VITAL_SIGNS, LAB_RESULT, IMAGING_FINDING, CLINICAL_GUIDELINE
    sourceReference: text('source_reference').notNull(),
    evidenceExcerpt: text('evidence_excerpt').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_clinical_evidence_rec').on(t.tenantId, t.recommendationId)],
);

// 57. Doctor Approvals (Mandatory Physician Sign-Off Before Finalizing Reports in EMR)
export const doctorApprovals = pgTable(
  'doctor_approvals',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'restrict' }),
    entityType: text('entity_type').notNull(), // SPECIALTY_EXAMINATION, AI_RESULT, SMILE_SIMULATION, IMAGING_REPORT
    entityId: integer('entity_id').notNull(),
    approvalStatus: text('approval_status').notNull().default('APPROVED'), // APPROVED, REJECTED, AMENDED
    clinicalAttestation: text('clinical_attestation').notNull(),
    finalEmrRecordId: integer('final_emr_record_id').references(() => medicalRecords.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_doctor_approvals_entity').on(t.tenantId, t.entityType, t.entityId),
    index('idx_doctor_approvals_patient').on(t.tenantId, t.patientId),
  ],
);

// 58. AI Audit Logs (Dedicated Immutable Medical AI Compliance Audit Trail)
export const aiAuditLogs = pgTable(
  'ai_audit_logs',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    patientId: integer('patient_id').references(() => patients.id, { onDelete: 'set null' }),
    aiRequestId: integer('ai_request_id').references(() => aiRequests.id, { onDelete: 'set null' }),
    specialtyCode: text('specialty_code'),
    action: text('action').notNull(),
    modelProvider: text('model_provider'),
    modelVersion: text('model_version'),
    safetyCheckStatus: text('safety_check_status').notNull().default('PASSED'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('idx_ai_audit_logs_tenant').on(t.tenantId, t.createdAt)],
);

// 59. Patient Consents (Documented Clinical, Imaging & Non-Clinical AI Simulation Informed Consents)
export const patientConsents = pgTable(
  'patient_consents',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    consentType: text('consent_type').notNull(), // AI_SMILE_SIMULATION, DENTAL_TREATMENT_PLAN, MEDICAL_IMAGING_AI, CLINICAL_PROCEDURE
    consentTitle: text('consent_title').notNull(),
    consentStatement: text('consent_statement').notNull(),
    grantedByName: text('granted_by_name').notNull(),
    isGranted: boolean('is_granted').notNull().default(true),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    grantedAt: timestamp('granted_at').notNull().defaultNow(),
    revokedAt: timestamp('revoked_at'),
  },
  (t) => [
    index('idx_patient_consents_patient').on(t.tenantId, t.patientId, t.consentType),
  ],
);

// 60. Dental Tooth Conditions (Interactive 32-Tooth FDI Odontogram Per-Tooth Clinical Status)
export const dentalToothConditions = pgTable(
  'dental_tooth_conditions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    toothNumber: text('tooth_number').notNull(), // FDI Permanent '11'..'18', '21'..'28', '31'..'38', '41'..'48'
    conditionCode: text('condition_code').notNull().default('SOUND'), // SOUND, CARIES, FILLED, CROWN_VENEER, ENDODONTIC_RCT, IMPLANT, MISSING, EXTRACTION_PLANNED, ORTHODONTIC_TARGET
    surfacesJson: jsonb('surfaces_json').$type<string[]>().notNull().default([]), // ['M','O','D','B','L']
    periodontalPocketMm: numeric('periodontal_pocket_mm', { precision: 4, scale: 1 }),
    mobilityGrade: integer('mobility_grade').notNull().default(0), // 0..3
    shadeCode: text('shade_code'),
    clinicalNotes: text('clinical_notes'),
    updatedByDoctorId: integer('updated_by_doctor_id').references(() => doctors.id, { onDelete: 'set null' }),
    updatedByUserId: integer('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uniq_dental_tooth_patient').on(t.tenantId, t.patientId, t.toothNumber),
    index('idx_dental_teeth_patient').on(t.tenantId, t.patientId),
  ],
);

export interface DentalPlanPhaseItem {
  phaseOrder: number;
  phaseTitle: string;
  toothNumber: string;
  procedureCode: string;
  procedureName: string;
  estimatedFee: number;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
  notes?: string;
}

export interface OrthodonticStagePreviewItem {
  stageNumber: number;
  stageTitleAr: string;
  stageTitleEn: string;
  durationWeeks: number;
  targetTeeth: string[];
  expectedVisualMilestoneAr: string;
  expectedVisualMilestoneEn: string;
}

// 61. Dental Treatment Plans (Phased Restorative, Cosmetic & Illustrative Orthodontic Roadmap)
export const dentalTreatmentPlans = pgTable(
  'dental_treatment_plans',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'restrict' }),
    consentId: integer('consent_id').references(() => patientConsents.id, { onDelete: 'set null' }),
    planTitle: text('plan_title').notNull(),
    clinicalDiagnosis: text('clinical_diagnosis').notNull(),
    phasesJson: jsonb('phases_json').$type<DentalPlanPhaseItem[]>().notNull().default([]),
    orthodonticStagesJson: jsonb('orthodontic_stages_json')
      .$type<OrthodonticStagePreviewItem[]>()
      .notNull()
      .default([]),
    totalEstimatedCost: numeric('total_estimated_cost', { precision: 12, scale: 2 })
      .notNull()
      .default('0'),
    currency: text('currency').notNull().default('EGP'),
    status: text('status').notNull().default('DRAFT'), // DRAFT, DOCTOR_APPROVED, IN_PROGRESS, COMPLETED
    clinicalDisclaimer: text('clinical_disclaimer')
      .notNull()
      .default(
        'خطة علاجية مبدئية قابلة للتعديل وفق الاستجابة البيولوجية والفحوصات الإشعاعية؛ مراحل الاصطفاف التقويمي المعروضة توضيحية وليست محاكاة ميكانيكية حيوية مضمونة.',
      ),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_dental_plans_patient').on(t.tenantId, t.patientId),
    index('idx_dental_plans_status').on(t.tenantId, t.status),
  ],
);

export interface VoiceStructuredSoapDraft {
  chiefComplaint: string;
  presentIllness: string;
  clinicalExamination: string;
  preliminaryAssessment: string;
  diagnosisSuggestion: string;
  treatmentPlanDraft: string;
  followUpInstructions: string;
  missingClinicalDetails: string[];
}

// 62. Voice Clinical Dictations (HAKEEM Voice Clinical Scribe — Draft SOAP Requiring Physician Sign-Off)
export const voiceClinicalDictations = pgTable(
  'voice_clinical_dictations',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    doctorId: integer('doctor_id').references(() => doctors.id, { onDelete: 'set null' }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    specialtyCode: text('specialty_code').notNull().default('INTERNAL_MEDICINE'),
    inputMode: text('input_mode').notNull().default('TEXT_DICTATION'), // AUDIO_RECORDING, TEXT_DICTATION, MULTIMODAL_AUDIO_TEXT
    rawTranscriptText: text('raw_transcript_text').notNull(),
    structuredSoapJson: jsonb('structured_soap_json')
      .$type<VoiceStructuredSoapDraft>()
      .notNull(),
    confidenceScore: numeric('confidence_score', { precision: 4, scale: 2 }).notNull().default('0.82'),
    modelUsed: text('model_used').notNull().default('gemini-helium'),
    reviewStatus: text('review_status').notNull().default('DRAFT_AI_SCRIBE'), // DRAFT_AI_SCRIBE, APPROVED_TO_EMR, REJECTED
    approvedExaminationId: integer('approved_examination_id').references(
      () => specialtyExaminations.id,
      { onDelete: 'set null' },
    ),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_voice_dictations_tenant').on(t.tenantId, t.createdAt),
    index('idx_voice_dictations_patient').on(t.tenantId, t.patientId),
  ],
);

// 63. Online Booking Requests & Smart Daily Queue Tickets (Public Patient Booking -> Reception Confirmation)
export const onlineBookingRequests = pgTable(
  'online_booking_requests',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    specialtyId: integer('specialty_id').references(() => specialties.id, { onDelete: 'set null' }),
    patientId: integer('patient_id').references(() => patients.id, { onDelete: 'set null' }),
    appointmentId: integer('appointment_id').references(() => appointments.id, { onDelete: 'set null' }),
    trackingCode: text('tracking_code').notNull().unique(), // e.g. HKM-2612-8F3A
    queueNumber: integer('queue_number').notNull(), // 1..N per tenant+doctor+date
    queueCode: text('queue_code').notNull(), // e.g. Q-001
    patientFullName: text('patient_full_name').notNull(),
    patientPhone: text('patient_phone').notNull(),
    patientPhoneDigits: text('patient_phone_digits').notNull(),
    patientGender: text('patient_gender').notNull().default('male'),
    patientDateOfBirth: text('patient_date_of_birth').notNull().default('1990-01-01'),
    serviceName: text('service_name').notNull().default('كشف طبي استشاري'),
    estimatedFee: numeric('estimated_fee', { precision: 10, scale: 2 }).notNull().default('500'),
    appointmentDate: text('appointment_date').notNull(), // YYYY-MM-DD
    startTime: text('start_time').notNull(), // HH:mm
    durationMin: integer('duration_min').notNull().default(20),
    reason: text('reason'),
    status: text('status').notNull().default('PENDING_RECEPTION'), // PENDING_RECEPTION, CONFIRMED, REJECTED, CANCELLED
    receptionNotes: text('reception_notes'),
    confirmedByUserId: integer('confirmed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    confirmedAt: timestamp('confirmed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_online_bookings_tenant_status').on(t.tenantId, t.status, t.appointmentDate),
    index('idx_online_bookings_doctor_date').on(t.tenantId, t.doctorId, t.appointmentDate),
    index('idx_online_bookings_tracking').on(t.trackingCode),
  ],
);

// 64. Invoice Installment Payment Schedules (Treatment & Dental Phased Payment Plans)
export const invoiceInstallments = pgTable(
  'invoice_installments',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    installmentNumber: integer('installment_number').notNull(), // 1..N
    title: text('title').notNull(),
    dueDate: text('due_date').notNull(), // YYYY-MM-DD
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    status: text('status').notNull().default('UPCOMING'), // UPCOMING, PAID, PARTIAL, OVERDUE
    paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    notes: text('notes'),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('idx_invoice_installments_tenant_due').on(t.tenantId, t.dueDate, t.status),
    index('idx_invoice_installments_invoice').on(t.tenantId, t.invoiceId),
    index('idx_invoice_installments_patient').on(t.tenantId, t.patientId),
  ],
);



