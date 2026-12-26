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
