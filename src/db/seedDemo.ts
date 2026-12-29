import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  appointmentServices,
  appointments,
  branches,
  diagnoses,
  doctorCommissions,
  doctorSchedules,
  doctors,
  expenses,
  inventory,
  inventoryMovements,
  invoiceInstallments,
  invoiceItems,
  invoices,
  laboratoryOrders,
  laboratoryResults,
  medicalRecords,
  medicalVisits,
  medications,
  notifications,
  onlineBookingRequests,
  patientAllergies,
  patientContacts,
  patients,
  payments,
  permissions,
  prescriptionItems,
  prescriptions,
  radiologyOrders,
  roles,
  specialties,
  subscriptionPlans,
  subscriptions,
  suppliers,
  tenants,
  users,
  vitalSigns,
} from './schema.ts';
import { hashPassword } from '../lib/cryptoAuth.ts';
import { ensureMultiSpecialtyCatalogSeed } from './seedSpecialties.ts';

let seedPromise: Promise<void> | null = null;

export async function ensurePlatformAndDemoSeed(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // 1. Ensure SaaS Subscription Plans
  const existingPlans = await db.select().from(subscriptionPlans);
  let proPlanId = existingPlans.find((p) => p.code === 'PROFESSIONAL')?.id;
  let basicPlanId = existingPlans.find((p) => p.code === 'BASIC')?.id;

  if (existingPlans.length === 0) {
    const insertedPlans = await db
      .insert(subscriptionPlans)
      .values([
        {
          code: 'FREE_TRIAL',
          nameAr: 'التجربة المجانية (14 يوماً)',
          nameEn: 'Free Trial',
          priceMonthly: '0',
          currency: 'EGP',
          maxUsers: 3,
          maxBranches: 1,
          maxPatients: 150,
          aiMonthlyQuota: 50,
          featuresJson: ['إدارة المرضى والمواعيد', 'السجل الطبي الإلكتروني الأساسي', '50 استشارة مساعد ذكي شهرياً'],
        },
        {
          code: 'BASIC',
          nameAr: 'الباقة الأساسية للعيادات الفردية',
          nameEn: 'Basic Clinic',
          priceMonthly: '1200',
          currency: 'EGP',
          maxUsers: 6,
          maxBranches: 1,
          maxPatients: 1500,
          aiMonthlyQuota: 250,
          featuresJson: ['فرع واحد و6 مستخدمين', 'الفواتير والمحاسبة المتكاملة', 'الوصفات الطبية والمختبر'],
        },
        {
          code: 'PROFESSIONAL',
          nameAr: 'الباقة الاحترافية للمراكز الطبية',
          nameEn: 'Professional Center',
          priceMonthly: '2800',
          currency: 'EGP',
          maxUsers: 25,
          maxBranches: 4,
          maxPatients: 10000,
          aiMonthlyQuota: 1200,
          featuresJson: ['حتى 4 فروع و25 مستخدماً', 'وحدة الصيدلية والمخزون الكاملة', 'مساعد حكيم الذكي والتقارير المتقدمة'],
        },
        {
          code: 'ENTERPRISE',
          nameAr: 'باقة المؤسسات والمستشفيات التخصصية',
          nameEn: 'Enterprise Medical Group',
          priceMonthly: '6500',
          currency: 'EGP',
          maxUsers: 150,
          maxBranches: 20,
          maxPatients: 100000,
          aiMonthlyQuota: 10000,
          featuresJson: ['فروع ومستخدمون موسعون', 'سجل تدقيق أمني كامل وصلاحيات مخصصة', 'دعم فني مخصص وتكامل API'],
        },
      ])
      .returning();

    proPlanId = insertedPlans.find((p) => p.code === 'PROFESSIONAL')?.id ?? insertedPlans[0].id;
    basicPlanId = insertedPlans.find((p) => p.code === 'BASIC')?.id ?? insertedPlans[0].id;
  }

  // 2. Ensure System Roles & Permissions
  const existingRoles = await db.select().from(roles);
  if (existingRoles.length === 0) {
    await db.insert(roles).values([
      { code: 'SUPER_ADMIN', nameAr: 'مدير المنصة العام', nameEn: 'Super Admin', isSystem: true },
      { code: 'CLINIC_OWNER', nameAr: 'مالك العيادة', nameEn: 'Clinic Owner', isSystem: true },
      { code: 'CLINIC_MANAGER', nameAr: 'مدير العيادة', nameEn: 'Clinic Manager', isSystem: true },
      { code: 'DOCTOR', nameAr: 'طبيب', nameEn: 'Doctor', isSystem: true },
      { code: 'RECEPTIONIST', nameAr: 'موظف استقبال', nameEn: 'Receptionist', isSystem: true },
      { code: 'ACCOUNTANT', nameAr: 'محاسب', nameEn: 'Accountant', isSystem: true },
      { code: 'PHARMACIST', nameAr: 'صيدلي', nameEn: 'Pharmacist', isSystem: true },
      { code: 'NURSE', nameAr: 'ممرض', nameEn: 'Nurse', isSystem: true },
      { code: 'LAB_TECH', nameAr: 'فني مختبر وأشعة', nameEn: 'Laboratory Technician', isSystem: true },
    ]);

    await db.insert(permissions).values([
      { code: 'dashboard:read', module: 'Dashboard', descriptionAr: 'عرض لوحة المؤشرات', descriptionEn: 'View dashboard' },
      { code: 'patients:read', module: 'Patients', descriptionAr: 'عرض ملفات المرضى', descriptionEn: 'View patients' },
      { code: 'patients:write', module: 'Patients', descriptionAr: 'إضافة وتعديل المرضى', descriptionEn: 'Manage patients' },
      { code: 'appointments:read', module: 'Appointments', descriptionAr: 'عرض جدول المواعيد', descriptionEn: 'View appointments' },
      { code: 'appointments:write', module: 'Appointments', descriptionAr: 'حجز وتعديل المواعيد', descriptionEn: 'Manage appointments' },
      { code: 'emr:read', module: 'EMR', descriptionAr: 'الاطلاع على السجل الطبي السري', descriptionEn: 'Read clinical EMR' },
      { code: 'emr:write', module: 'EMR', descriptionAr: 'تحرير الزيارات والسجل الطبي', descriptionEn: 'Write clinical EMR' },
      { code: 'prescriptions:read', module: 'Prescriptions', descriptionAr: 'عرض الوصفات الطبية', descriptionEn: 'Read prescriptions' },
      { code: 'prescriptions:write', module: 'Prescriptions', descriptionAr: 'إصدار الوصفات الطبية', descriptionEn: 'Issue prescriptions' },
      { code: 'pharmacy:read', module: 'Pharmacy', descriptionAr: 'عرض الصيدلية والمخزون', descriptionEn: 'View pharmacy stock' },
      { code: 'pharmacy:write', module: 'Pharmacy', descriptionAr: 'إدارة وصرف الأدوية والمخزون', descriptionEn: 'Manage pharmacy stock' },
      { code: 'labs:read', module: 'Laboratory', descriptionAr: 'عرض التحاليل والأشعة', descriptionEn: 'View lab & radiology' },
      { code: 'labs:write', module: 'Laboratory', descriptionAr: 'طلب ورفع نتائج الفحوصات', descriptionEn: 'Manage lab & radiology' },
      { code: 'finance:read', module: 'Finance', descriptionAr: 'عرض الفواتير والتقارير المالية', descriptionEn: 'View financial data' },
      { code: 'finance:write', module: 'Finance', descriptionAr: 'إصدار الفواتير وتسجيل المدفوعات', descriptionEn: 'Manage billing & payments' },
      { code: 'staff:read', module: 'Staff', descriptionAr: 'عرض الأطباء والموظفين', descriptionEn: 'View staff' },
      { code: 'staff:write', module: 'Staff', descriptionAr: 'إدارة المستخدمين والصلاحيات', descriptionEn: 'Manage staff & RBAC' },
      { code: 'reports:read', module: 'Reports', descriptionAr: 'تصدير وعرض التقارير الشاملة', descriptionEn: 'View analytics reports' },
      { code: 'settings:read', module: 'Settings', descriptionAr: 'عرض إعدادات العيادة', descriptionEn: 'View clinic settings' },
      { code: 'settings:write', module: 'Settings', descriptionAr: 'تعديل إعدادات العيادة والفروع', descriptionEn: 'Edit clinic settings' },
      { code: 'ai:use', module: 'AI', descriptionAr: 'استخدام مساعد حكيم الذكي', descriptionEn: 'Use Hakeem AI Assistant' },
      { code: 'super_admin:manage', module: 'SaaS', descriptionAr: 'إدارة منصة العيادات والاشتراكات', descriptionEn: 'Manage SaaS platform' },
    ]);
  }

  // 3. Check if DEMO Tenant exists
  const existingDemo = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, 'hakeem-demo-center'))
    .limit(1);

  if (existingDemo.length > 0) {
    await ensureMultiSpecialtyCatalogSeed();
    await ensureDemoBookingAndInstallmentsSeed(existingDemo[0].id);
    return;
  }

  // Create Primary DEMO Clinic + Secondary Isolated DEMO Clinic (to verify strict Multi-Tenant isolation)
  const [demoTenant, secondTenant] = await db
    .insert(tenants)
    .values([
      {
        slug: 'hakeem-demo-center',
        nameAr: 'مركز حكيم التخصصي الذكي [DEMO]',
        nameEn: 'Hakeem Smart Medical Center [DEMO]',
        phone: '+20 2 2415 8900',
        email: 'demo-clinic@hakeem-ai.example',
        address: '42 شارع الطيران، مدينة نصر، القاهرة [بيانات تجريبية DEMO]',
        currency: 'EGP',
        language: 'ar',
        timezone: 'Africa/Cairo',
        taxRatePercent: '0',
        prescriptionHeader: 'مركز حكيم التخصصي الذكي — سجل تجريبي معتمد للعرض (DEMO)',
        reportFooter: 'تقرير صادر آلياً من نظام HAKEEM AI — نسخة العرض التجريبية (DEMO)',
        aiEnabled: true,
        isDemo: true,
        isActive: true,
      },
      {
        slug: 'nile-cardio-demo',
        nameAr: 'عيادة النيل للقلب والباطنة [DEMO-2]',
        nameEn: 'Nile Cardiology Clinic [DEMO-2]',
        phone: '+20 2 3304 1120',
        email: 'nile-demo@hakeem-ai.example',
        address: '18 شارع جامعة الدول العربية، المهندسين، الجيزة [DEMO]',
        currency: 'EGP',
        language: 'ar',
        timezone: 'Africa/Cairo',
        taxRatePercent: '14',
        isDemo: true,
        isActive: true,
      },
    ])
    .returning();

  const nextYear = new Date();
  nextYear.setFullYear(nextYear.getFullYear() + 1);

  await db.insert(subscriptions).values([
    {
      tenantId: demoTenant.id,
      planId: proPlanId ?? 3,
      status: 'ACTIVE',
      endDate: nextYear,
      amountPaid: '2800',
    },
    {
      tenantId: secondTenant.id,
      planId: basicPlanId ?? 2,
      status: 'ACTIVE',
      endDate: nextYear,
      amountPaid: '1200',
    },
  ]);

  // Branches for Demo Tenant
  const [mainBranch, secondBranch] = await db
    .insert(branches)
    .values([
      {
        tenantId: demoTenant.id,
        nameAr: 'الفرع الرئيسي — مدينة نصر [DEMO]',
        nameEn: 'Main Branch - Nasr City [DEMO]',
        phone: '+20 2 2415 8900',
        address: '42 شارع الطيران، مدينة نصر، القاهرة',
        managerName: 'د. طارق المنصوري',
        isMain: true,
      },
      {
        tenantId: demoTenant.id,
        nameAr: 'فرع التجمع الخامس [DEMO]',
        nameEn: 'New Cairo Branch [DEMO]',
        phone: '+20 2 2618 4410',
        address: 'شارع التسعين الشمالي، التجمع الخامس',
        managerName: 'د. ليلى الفايد',
        isMain: false,
      },
    ])
    .returning();

  // Demo Users across roles (all clearly marked isDemo: true)
  const demoPasswordHash = hashPassword('Demo@Hakeem2026');
  const insertedUsers = await db
    .insert(users)
    .values([
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        uid: 'hkm_demo_owner',
        email: 'owner.demo@hakeem.local',
        passwordHash: demoPasswordHash,
        fullName: 'د. طارق المنصوري [DEMO - مالك العيادة]',
        phone: '01000001001',
        avatarUrl: '/src/assets/images/doctor_avatar_male_1798295928434.jpg',
        primaryRole: 'CLINIC_OWNER',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        uid: 'hkm_demo_doctor',
        email: 'doctor.demo@hakeem.local',
        passwordHash: demoPasswordHash,
        fullName: 'د. ليلى الفايد [DEMO - طبيبة استشارية]',
        phone: '01000001002',
        avatarUrl: '/src/assets/images/doctor_avatar_female_1798295928015.jpg',
        primaryRole: 'DOCTOR',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        uid: 'hkm_demo_reception',
        email: 'reception.demo@hakeem.local',
        passwordHash: demoPasswordHash,
        fullName: 'سارة عبد الرحمن [DEMO - الاستقبال]',
        phone: '01000001003',
        primaryRole: 'RECEPTIONIST',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        uid: 'hkm_demo_accountant',
        email: 'finance.demo@hakeem.local',
        passwordHash: demoPasswordHash,
        fullName: 'أحمد الشافعي [DEMO - المحاسبة]',
        phone: '01000001004',
        primaryRole: 'ACCOUNTANT',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        uid: 'hkm_demo_pharmacist',
        email: 'pharmacy.demo@hakeem.local',
        passwordHash: demoPasswordHash,
        fullName: 'د. مريم حسن [DEMO - الصيدلية]',
        phone: '01000001005',
        primaryRole: 'PHARMACIST',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        uid: 'hkm_demo_superadmin',
        email: 'superadmin.demo@hakeem.local',
        passwordHash: demoPasswordHash,
        fullName: 'إدارة منصة حكيم [DEMO - Super Admin]',
        phone: '01000001000',
        primaryRole: 'SUPER_ADMIN',
        isDemo: true,
      },
      {
        tenantId: secondTenant.id,
        uid: 'hkm_demo_tenant2_owner',
        email: 'nile.demo@hakeem.local',
        passwordHash: demoPasswordHash,
        fullName: 'د. حسام زكي [DEMO-2]',
        phone: '01000002001',
        primaryRole: 'CLINIC_OWNER',
        isDemo: true,
      },
    ])
    .returning();

  const ownerUser = insertedUsers[0];
  const doctorUser = insertedUsers[1];

  // Specialties
  const [specInternal, specCardio, specPeds, specOrtho] = await db
    .insert(specialties)
    .values([
      { tenantId: demoTenant.id, nameAr: 'الباطنة العامة والغدد', nameEn: 'Internal Medicine', defaultDurationMin: 20 },
      { tenantId: demoTenant.id, nameAr: 'القلب والأوعية الدموية', nameEn: 'Cardiology', defaultDurationMin: 30 },
      { tenantId: demoTenant.id, nameAr: 'طب الأطفال وحديثي الولادة', nameEn: 'Pediatrics', defaultDurationMin: 20 },
      { tenantId: demoTenant.id, nameAr: 'العظام والمفاصل', nameEn: 'Orthopedics', defaultDurationMin: 25 },
    ])
    .returning();

  // Services Catalog
  await db.insert(appointmentServices).values([
    { tenantId: demoTenant.id, specialtyId: specCardio.id, nameAr: 'كشف استشاري قلب + رسم قلب ECG', nameEn: 'Cardiology Consult + ECG', price: '750', durationMin: 30 },
    { tenantId: demoTenant.id, specialtyId: specInternal.id, nameAr: 'كشف باطنة وغدد صماء', nameEn: 'Internal Medicine Consult', price: '500', durationMin: 20 },
    { tenantId: demoTenant.id, specialtyId: specPeds.id, nameAr: 'كشف أطفال ومتابعة نمو', nameEn: 'Pediatrics Visit', price: '450', durationMin: 20 },
    { tenantId: demoTenant.id, specialtyId: specOrtho.id, nameAr: 'كشف عظام ومفاصل', nameEn: 'Orthopedics Consult', price: '600', durationMin: 25 },
    { tenantId: demoTenant.id, specialtyId: specCardio.id, nameAr: 'موجات صوتية على القلب Echo', nameEn: 'Echocardiography', price: '1100', durationMin: 30 },
  ]);

  // Doctors
  const [doc1, doc2, doc3] = await db
    .insert(doctors)
    .values([
      {
        tenantId: demoTenant.id,
        userId: ownerUser.id,
        branchId: mainBranch.id,
        specialtyId: specCardio.id,
        fullName: 'د. طارق المنصوري [DEMO]',
        qualification: 'دكتوراه أمراض القلب والأوعية الدموية - جامعة القاهرة',
        experienceYears: 16,
        phone: '01000001001',
        email: 'owner.demo@hakeem.local',
        avatarUrl: '/src/assets/images/doctor_avatar_male_1798295928434.jpg',
        consultationFee: '750',
        revenueSharePercent: '45',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        userId: doctorUser.id,
        branchId: mainBranch.id,
        specialtyId: specInternal.id,
        fullName: 'د. ليلى الفايد [DEMO]',
        qualification: 'استشاري الباطنة والغدد الصماء والسكر',
        experienceYears: 12,
        phone: '01000001002',
        email: 'doctor.demo@hakeem.local',
        avatarUrl: '/src/assets/images/doctor_avatar_female_1798295928015.jpg',
        consultationFee: '500',
        revenueSharePercent: '40',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        branchId: secondBranch.id,
        specialtyId: specPeds.id,
        fullName: 'د. كريم عبد العزيز [DEMO]',
        qualification: 'ماجستير طب الأطفال وحديثي الولادة',
        experienceYears: 9,
        phone: '01000001009',
        email: 'peds.demo@hakeem.local',
        avatarUrl: '/src/assets/images/doctor_avatar_male_1798295928434.jpg',
        consultationFee: '450',
        revenueSharePercent: '40',
        isDemo: true,
      },
    ])
    .returning();

  // Schedules for doctors (Days 0-6, Friday=5 leave)
  const scheduleRows = [];
  for (const doc of [doc1, doc2, doc3]) {
    for (let day = 0; day <= 6; day++) {
      scheduleRows.push({
        tenantId: demoTenant.id,
        doctorId: doc.id,
        branchId: doc.branchId,
        dayOfWeek: day,
        startTime: '09:00',
        endTime: '21:00',
        slotDurationMin: 20,
        isLeaveDay: day === 5, // Friday leave
      });
    }
  }
  await db.insert(doctorSchedules).values(scheduleRows);

  // Demo Patients (strictly synthetic DEMO records, zero real PHI)
  const [pat1, pat2, pat3, pat4] = await db
    .insert(patients)
    .values([
      {
        tenantId: demoTenant.id,
        mrn: 'MRN-DEMO-1001',
        fullName: 'محمود سامي الكيلاني [DEMO]',
        gender: 'male',
        dateOfBirth: '1978-04-12',
        phone: '01090001101',
        email: 'patient1.demo@example.com',
        address: 'مدينة نصر، القاهرة (بيانات تجريبية)',
        bloodType: 'A+',
        chronicDiseases: 'ارتفاع ضغط الدم، السكري من النوع الثاني',
        currentMedications: 'Concor 5mg, Metformin 1000mg',
        notes: 'ملف مريض تجريبي لأغراض المعاينة فقط [DEMO]',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        mrn: 'MRN-DEMO-1002',
        fullName: 'هدى إبراهيم النجار [DEMO]',
        gender: 'female',
        dateOfBirth: '1991-09-23',
        phone: '01090001102',
        email: 'patient2.demo@example.com',
        address: 'مصر الجديدة، القاهرة (بيانات تجريبية)',
        bloodType: 'O+',
        chronicDiseases: 'قصور الغدة الدرقية',
        currentMedications: 'Euthyrox 50mcg',
        notes: 'ملف تجريبي [DEMO]',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        mrn: 'MRN-DEMO-1003',
        fullName: 'يوسف وائل الشرقاوي [DEMO]',
        gender: 'male',
        dateOfBirth: '2019-02-14',
        phone: '01090001103',
        address: 'التجمع الخامس، القاهرة الجديدة (بيانات تجريبية)',
        bloodType: 'B+',
        chronicDiseases: 'حساسية صدر موسمية',
        currentMedications: 'بخاخ موسع شعب عند اللزوم',
        isDemo: true,
      },
      {
        tenantId: demoTenant.id,
        mrn: 'MRN-DEMO-1004',
        fullName: 'فاطمة حسن المنياوي [DEMO]',
        gender: 'female',
        dateOfBirth: '1967-11-05',
        phone: '01090001104',
        address: 'المعادي، القاهرة (بيانات تجريبية)',
        bloodType: 'AB+',
        chronicDiseases: 'خشونة مفصل الركبة وارتفاع الكوليسترول',
        currentMedications: 'Atorvastatin 20mg',
        isDemo: true,
      },
    ])
    .returning();

  // Also insert 1 isolated patient in Tenant 2 to prove multi-tenant isolation
  await db.insert(patients).values({
    tenantId: secondTenant.id,
    mrn: 'MRN-NILE-2001',
    fullName: 'خالد فؤاد سليم [DEMO-2 عيادة النيل]',
    gender: 'male',
    dateOfBirth: '1982-06-18',
    phone: '01120002201',
    bloodType: 'O-',
    isDemo: true,
  });

  await db.insert(patientContacts).values([
    { tenantId: demoTenant.id, patientId: pat1.id, contactName: 'منى الكيلاني [DEMO]', relationship: 'الزوجة', phone: '01090009901' },
    { tenantId: demoTenant.id, patientId: pat2.id, contactName: 'إبراهيم النجار [DEMO]', relationship: 'الأب', phone: '01090009902' },
  ]);

  await db.insert(patientAllergies).values([
    { tenantId: demoTenant.id, patientId: pat1.id, allergen: 'البنسلين (Penicillin)', severity: 'SEVERE', reaction: 'طفح جلدي وضيق تنفس' },
    { tenantId: demoTenant.id, patientId: pat3.id, allergen: 'حبوب اللقاح والغبار', severity: 'MODERATE', reaction: 'سعال تحسسي' },
  ]);

  // Appointments for Today & Upcoming
  const today = new Date().toISOString().slice(0, 10);
  const tomorrowDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const [appt1, appt2] = await db
    .insert(appointments)
    .values([
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        patientId: pat1.id,
        doctorId: doc1.id,
        specialtyId: specCardio.id,
        serviceName: 'كشف استشاري قلب + رسم قلب ECG',
        servicePrice: '750',
        appointmentDate: today,
        startTime: '10:00',
        durationMin: 30,
        status: 'COMPLETED',
        reason: 'متابعة ضغط الدم وآلام بسيطة بالصدر',
        createdByUserId: ownerUser.id,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        patientId: pat2.id,
        doctorId: doc2.id,
        specialtyId: specInternal.id,
        serviceName: 'كشف باطنة وغدد صماء',
        servicePrice: '500',
        appointmentDate: today,
        startTime: '11:30',
        durationMin: 20,
        status: 'CHECKED_IN',
        reason: 'مراجعة تحاليل الغدة الدرقية TSH',
        createdByUserId: ownerUser.id,
      },
      {
        tenantId: demoTenant.id,
        branchId: secondBranch.id,
        patientId: pat3.id,
        doctorId: doc3.id,
        specialtyId: specPeds.id,
        serviceName: 'كشف أطفال ومتابعة نمو',
        servicePrice: '450',
        appointmentDate: today,
        startTime: '13:00',
        durationMin: 20,
        status: 'CONFIRMED',
        reason: 'كحة موسمية ومتابعة الوزن',
        createdByUserId: ownerUser.id,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        patientId: pat4.id,
        doctorId: doc1.id,
        specialtyId: specCardio.id,
        serviceName: 'موجات صوتية على القلب Echo',
        servicePrice: '1100',
        appointmentDate: tomorrowDate,
        startTime: '12:00',
        durationMin: 30,
        status: 'CONFIRMED',
        reason: 'فحص دوري لكفاءة عضلة القلب',
        createdByUserId: ownerUser.id,
      },
    ])
    .returning();

  // EMR Visit, Record, Vital Signs, Diagnosis for Patient 1
  const [visit1] = await db
    .insert(medicalVisits)
    .values({
      tenantId: demoTenant.id,
      patientId: pat1.id,
      doctorId: doc1.id,
      appointmentId: appt1.id,
      chiefComplaint: 'صداع صباحي متكرر مع قراءات ضغط مرتفعة (150/95)',
      status: 'COMPLETED',
      createdByUserId: ownerUser.id,
    })
    .returning();

  await db.insert(medicalRecords).values({
    tenantId: demoTenant.id,
    visitId: visit1.id,
    patientId: pat1.id,
    doctorId: doc1.id,
    medicalHistory: 'تاريخ مرضي لارتفاع ضغط الدم منذ 6 سنوات والسكري من النوع الثاني منذ 3 سنوات.',
    chiefComplaint: 'صداع صباحي متكرر مع قراءات ضغط مرتفعة',
    presentIllness: 'بدأ الصداع منذ أسبوع مع إجهاد في العمل ونسيان جرعة الدواء المسائية مرتين.',
    clinicalExamination: 'نبض منتظم، أصوات القلب طبيعية S1+S2 بدون لغط، الرئتان صافيتان، لا يوجد تورم بالقدمين.',
    treatmentPlan: 'تعديل جرعة منظم الضغط مع تقليل الصوديوم في الطعام ومتابعة يومية للضغط لمدة أسبوع.',
    medicalNotes: 'رسم القلب الكهربائي ECG يظهر نظماً جيبياً طبيعياً بدون تغيرات إقفارية حادة.',
    followUpNotes: 'إعادة التقييم بعد 14 يوماً مع نتائج تحليل HbA1c ودهون الدم.',
    changeHistoryJson: [
      {
        editedBy: ownerUser.fullName,
        editedAt: new Date().toISOString(),
        summary: 'إنشاء السجل السريري الأولي للزيارة [DEMO]',
      },
    ],
    lastEditedByUserId: ownerUser.id,
  });

  await db.insert(vitalSigns).values({
    tenantId: demoTenant.id,
    visitId: visit1.id,
    patientId: pat1.id,
    bloodPressure: '148/92',
    heartRate: 82,
    temperature: '36.8',
    respiratoryRate: 16,
    oxygenSaturation: 98,
    weightKg: '86',
    heightCm: '176',
    bmi: '27.8',
  });

  await db.insert(diagnoses).values({
    tenantId: demoTenant.id,
    visitId: visit1.id,
    patientId: pat1.id,
    icdCode: 'I10',
    diagnosisText: 'ارتفاع ضغط الدم الأساسي غير المنضبط جزئياً (Essential Hypertension)',
    diagnosisType: 'PRIMARY',
  });

  // Pharmacy Suppliers, Medications & Inventory
  const [sup1] = await db
    .insert(suppliers)
    .values({
      tenantId: demoTenant.id,
      name: 'الشركة المتحدة لتوزيع الأدوية [DEMO]',
      contactPerson: 'م. هاني عبد السلام',
      phone: '0225109900',
      email: 'supply.demo@example.com',
      balanceDue: '4500',
    })
    .returning();

  const [med1, med2, med3, med4] = await db
    .insert(medications)
    .values([
      {
        tenantId: demoTenant.id,
        supplierId: sup1.id,
        name: 'Concor 5mg Tablets',
        activeIngredient: 'Bisoprolol Fumarate',
        concentration: '5 mg',
        category: 'أدوية القلب والضغط',
        manufacturer: 'Merck',
        purchasePrice: '68',
        sellingPrice: '95',
        reorderLevel: 20,
      },
      {
        tenantId: demoTenant.id,
        supplierId: sup1.id,
        name: 'Glucophage XR 1000mg',
        activeIngredient: 'Metformin HCl',
        concentration: '1000 mg',
        category: 'أدوية السكري والغدد',
        manufacturer: 'Merck Serono',
        purchasePrice: '85',
        sellingPrice: '120',
        reorderLevel: 25,
      },
      {
        tenantId: demoTenant.id,
        supplierId: sup1.id,
        name: 'Lipitor 20mg Tablets',
        activeIngredient: 'Atorvastatin',
        concentration: '20 mg',
        category: 'أدوية الكوليسترول',
        manufacturer: 'Pfizer',
        purchasePrice: '130',
        sellingPrice: '175',
        reorderLevel: 15,
      },
      {
        tenantId: demoTenant.id,
        supplierId: sup1.id,
        name: 'Euthyrox 50mcg Tablets',
        activeIngredient: 'Levothyroxine Sodium',
        concentration: '50 mcg',
        category: 'هرمونات الغدة الدرقية',
        manufacturer: 'Merck',
        purchasePrice: '55',
        sellingPrice: '80',
        reorderLevel: 20,
      },
    ])
    .returning();

  await db.insert(inventory).values([
    { tenantId: demoTenant.id, branchId: mainBranch.id, medicationId: med1.id, batchNumber: 'B-2026-881', quantityAvailable: 48, expiryDate: '2028-05-30' },
    { tenantId: demoTenant.id, branchId: mainBranch.id, medicationId: med2.id, batchNumber: 'B-2026-904', quantityAvailable: 60, expiryDate: '2028-03-15' },
    { tenantId: demoTenant.id, branchId: mainBranch.id, medicationId: med3.id, batchNumber: 'B-2026-312', quantityAvailable: 8, expiryDate: '2027-02-10' }, // Low stock alert (< 15)
    { tenantId: demoTenant.id, branchId: mainBranch.id, medicationId: med4.id, batchNumber: 'B-2026-119', quantityAvailable: 11, expiryDate: '2027-01-20' }, // Low stock alert (< 20)
  ]);

  await db.insert(inventoryMovements).values([
    { tenantId: demoTenant.id, medicationId: med1.id, movementType: 'IN', quantity: 50, reason: 'رصيد افتتاحي تجريبي [DEMO]', performedByUserId: ownerUser.id },
    { tenantId: demoTenant.id, medicationId: med1.id, movementType: 'DISPENSE', quantity: 2, reason: 'صرف وصفة طبية MRN-DEMO-1001', performedByUserId: ownerUser.id },
  ]);

  // Prescription for Visit 1
  const [rx1] = await db
    .insert(prescriptions)
    .values({
      tenantId: demoTenant.id,
      visitId: visit1.id,
      patientId: pat1.id,
      doctorId: doc1.id,
      status: 'DISPENSED',
      generalInstructions: 'قياس ضغط الدم صباحاً ومساءً وتجنب الموالح والمنبهات الزائدة.',
      dispensedAt: new Date(),
      dispensedByUserId: ownerUser.id,
    })
    .returning();

  await db.insert(prescriptionItems).values([
    {
      tenantId: demoTenant.id,
      prescriptionId: rx1.id,
      medicationId: med1.id,
      medicationName: 'Concor 5mg Tablets',
      activeIngredient: 'Bisoprolol Fumarate',
      concentration: '5 mg',
      dosage: 'قرص واحد',
      frequency: 'مرة واحدة يومياً صباحاً',
      duration: '30 يوماً',
      route: 'عن طريق الفم',
      instructions: 'قبل الإفطار بنصف ساعة',
      quantityToDispense: 1,
    },
    {
      tenantId: demoTenant.id,
      prescriptionId: rx1.id,
      medicationId: med3.id,
      medicationName: 'Lipitor 20mg Tablets',
      activeIngredient: 'Atorvastatin',
      concentration: '20 mg',
      dosage: 'قرص واحد',
      frequency: 'مرة واحدة مساءً',
      duration: '30 يوماً',
      route: 'عن طريق الفم',
      instructions: 'بعد وجبة العشاء',
      quantityToDispense: 1,
    },
  ]);

  // Lab & Radiology Orders
  const [lab1] = await db
    .insert(laboratoryOrders)
    .values([
      {
        tenantId: demoTenant.id,
        visitId: visit1.id,
        patientId: pat1.id,
        doctorId: doc1.id,
        testName: 'السكر التراكمي HbA1c + ملف الدهون الكامل Lipid Profile',
        category: 'كيمياء الدم',
        priority: 'NORMAL',
        status: 'COMPLETED',
        clinicalNotes: 'صيام 12 ساعة قبل سحب العينة',
      },
      {
        tenantId: demoTenant.id,
        patientId: pat2.id,
        doctorId: doc2.id,
        testName: 'هرمونات الغدة الدرقية TSH & Free T4',
        category: 'الهرمونات والغدد',
        priority: 'URGENT',
        status: 'IN_PROGRESS',
        clinicalNotes: 'متابعة جرعة الثيروكسين',
      },
    ])
    .returning();

  await db.insert(laboratoryResults).values({
    tenantId: demoTenant.id,
    labOrderId: lab1.id,
    resultSummary: 'HbA1c: 6.9% | LDL Cholesterol: 138 mg/dL | Triglycerides: 162 mg/dL',
    referenceRange: 'HbA1c < 6.5% | LDL < 100 mg/dL',
    isAbnormal: true,
    attachmentName: 'Lab_Report_MRN_DEMO_1001.pdf',
    uploadedByUserId: ownerUser.id,
  });

  await db.insert(radiologyOrders).values({
    tenantId: demoTenant.id,
    visitId: visit1.id,
    patientId: pat1.id,
    doctorId: doc1.id,
    modality: 'Echocardiogram (موجات صوتية)',
    bodyRegion: 'القلب والصمامات',
    status: 'REVIEWED',
    reportText: 'كفاءة البطين الأيسر LVEF 62%، تضخم بسيط بجدار البطين الأيسر متوافق مع ضغط الدم المزمن.',
  });

  // Financial Invoices, Payments, Commissions & Expenses
  const [inv1, inv2] = await db
    .insert(invoices)
    .values([
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        invoiceNumber: 'INV-2026-0001',
        patientId: pat1.id,
        doctorId: doc1.id,
        appointmentId: appt1.id,
        subtotal: '950',
        discountAmount: '50',
        taxAmount: '0',
        totalAmount: '900',
        paidAmount: '900',
        remainingAmount: '0',
        currency: 'EGP',
        status: 'PAID',
        createdByUserId: ownerUser.id,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        invoiceNumber: 'INV-2026-0002',
        patientId: pat2.id,
        doctorId: doc2.id,
        appointmentId: appt2.id,
        subtotal: '850',
        discountAmount: '0',
        taxAmount: '0',
        totalAmount: '850',
        paidAmount: '350',
        remainingAmount: '500',
        currency: 'EGP',
        status: 'PARTIAL',
        createdByUserId: ownerUser.id,
      },
      {
        tenantId: demoTenant.id,
        branchId: mainBranch.id,
        invoiceNumber: 'INV-2026-0003',
        patientId: pat4.id,
        doctorId: doc1.id,
        subtotal: '1100',
        discountAmount: '0',
        taxAmount: '0',
        totalAmount: '1100',
        paidAmount: '0',
        remainingAmount: '1100',
        currency: 'EGP',
        status: 'UNPAID',
        createdByUserId: ownerUser.id,
      },
    ])
    .returning();

  await db.insert(invoiceItems).values([
    { tenantId: demoTenant.id, invoiceId: inv1.id, description: 'كشف استشاري قلب + رسم قلب ECG', quantity: 1, unitPrice: '750', lineTotal: '750' },
    { tenantId: demoTenant.id, invoiceId: inv1.id, description: 'تحليل دهون وسكر تراكمي', quantity: 1, unitPrice: '200', lineTotal: '200' },
    { tenantId: demoTenant.id, invoiceId: inv2.id, description: 'كشف باطنة وغدد صماء', quantity: 1, unitPrice: '500', lineTotal: '500' },
    { tenantId: demoTenant.id, invoiceId: inv2.id, description: 'تحليل هرمونات الغدة الدرقية TSH/FT4', quantity: 1, unitPrice: '350', lineTotal: '350' },
  ]);

  await db.insert(payments).values([
    {
      tenantId: demoTenant.id,
      invoiceId: inv1.id,
      amount: '900',
      paymentMethod: 'CARD',
      idempotencyKey: 'seed-pay-inv1',
      referenceNumber: 'POS-88210',
      receivedByUserId: ownerUser.id,
    },
    {
      tenantId: demoTenant.id,
      invoiceId: inv2.id,
      amount: '350',
      paymentMethod: 'INSTAPAY',
      idempotencyKey: 'seed-pay-inv2',
      referenceNumber: 'IPN-55102',
      receivedByUserId: ownerUser.id,
    },
  ]);

  await db.insert(doctorCommissions).values([
    { tenantId: demoTenant.id, doctorId: doc1.id, invoiceId: inv1.id, commissionAmount: '405', status: 'ACCRUED' },
    { tenantId: demoTenant.id, doctorId: doc2.id, invoiceId: inv2.id, commissionAmount: '340', status: 'ACCRUED' },
  ]);

  await db.insert(expenses).values([
    {
      tenantId: demoTenant.id,
      branchId: mainBranch.id,
      category: 'SUPPLIES',
      title: 'مستلزمات طبية وأوراق رسم قلب ومحاليل تعقيم',
      amount: '1850',
      expenseDate: today,
      paymentMethod: 'CASH',
      createdByUserId: ownerUser.id,
    },
    {
      tenantId: demoTenant.id,
      branchId: mainBranch.id,
      category: 'UTILITIES',
      title: 'خدمات الإنترنت السحابي والكهرباء الطبية',
      amount: '950',
      expenseDate: today,
      paymentMethod: 'BANK_TRANSFER',
      createdByUserId: ownerUser.id,
    },
  ]);

  // Notifications
  await db.insert(notifications).values([
    {
      tenantId: demoTenant.id,
      type: 'STOCK_ALERT',
      title: 'تنبيه انخفاض مخزون دوائي',
      message: 'صنف Lipitor 20mg وصنف Euthyrox 50mcg وصلا دون حد إعادة الطلب في صيدلية الفرع الرئيسي.',
    },
    {
      tenantId: demoTenant.id,
      type: 'INVOICE_DUE',
      title: 'فواتير مستحقة التحصيل',
      message: 'توجد فاتورتان برصيد متبقٍ إجمالي 1,600 ج.م بانتظار السداد.',
    },
    {
      tenantId: demoTenant.id,
      type: 'APPOINTMENT',
      title: 'تسجيل وصول مريض بالاستقبال',
      message: 'وصلت المريضة هدى إبراهيم النجار [DEMO] لعيادة الباطنة والغدد.',
    },
  ]);

  await ensureMultiSpecialtyCatalogSeed();
  await ensureDemoBookingAndInstallmentsSeed(demoTenant.id);
}

async function ensureDemoBookingAndInstallmentsSeed(demoTenantId: number): Promise<void> {
  const existingRequests = await db
    .select({ id: onlineBookingRequests.id })
    .from(onlineBookingRequests)
    .where(eq(onlineBookingRequests.tenantId, demoTenantId))
    .limit(1);

  if (existingRequests.length === 0) {
    const demoDoctors = await db
      .select()
      .from(doctors)
      .where(eq(doctors.tenantId, demoTenantId))
      .limit(2);
    const demoBranches = await db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, demoTenantId))
      .limit(1);

    if (demoDoctors.length > 0) {
      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      await db.insert(onlineBookingRequests).values([
        {
          tenantId: demoTenantId,
          branchId: demoBranches[0]?.id ?? null,
          doctorId: demoDoctors[0].id,
          specialtyId: demoDoctors[0].specialtyId,
          trackingCode: 'HKM-DEMO-Q001',
          queueNumber: 1,
          queueCode: 'Q-001',
          patientFullName: 'عمر عبد العزيز الجمل [DEMO - حجز أونلاين]',
          patientPhone: '01095550101',
          patientPhoneDigits: '01095550101',
          patientGender: 'male',
          patientDateOfBirth: '1988-07-15',
          serviceName: 'كشف استشاري قلب + رسم قلب ECG',
          estimatedFee: demoDoctors[0].consultationFee,
          appointmentDate: tomorrow,
          startTime: '10:30',
          durationMin: 30,
          reason: 'حجز إلكتروني عبر رابط العيادة العام — متابعة خفقان القلب',
          status: 'PENDING_RECEPTION',
        },
        {
          tenantId: demoTenantId,
          branchId: demoBranches[0]?.id ?? null,
          doctorId: (demoDoctors[1] ?? demoDoctors[0]).id,
          specialtyId: (demoDoctors[1] ?? demoDoctors[0]).specialtyId,
          trackingCode: 'HKM-DEMO-Q002',
          queueNumber: 2,
          queueCode: 'Q-002',
          patientFullName: 'نورهان شريف القاضي [DEMO - حجز أونلاين]',
          patientPhone: '01095550202',
          patientPhoneDigits: '01095550202',
          patientGender: 'female',
          patientDateOfBirth: '1995-03-22',
          serviceName: 'كشف باطنة وغدد صماء',
          estimatedFee: (demoDoctors[1] ?? demoDoctors[0]).consultationFee,
          appointmentDate: tomorrow,
          startTime: '11:00',
          durationMin: 20,
          reason: 'استشارة أولى عبر بوابة الحجز الذكي',
          status: 'PENDING_RECEPTION',
        },
      ]);
    }
  }

  const existingInstallments = await db
    .select({ id: invoiceInstallments.id })
    .from(invoiceInstallments)
    .where(eq(invoiceInstallments.tenantId, demoTenantId))
    .limit(1);

  if (existingInstallments.length === 0) {
    const demoInvoices = await db
      .select()
      .from(invoices)
      .where(eq(invoices.tenantId, demoTenantId));
    const partialInvoice = demoInvoices.find(
      (inv) => Number(inv.remainingAmount) > 0 && inv.status !== 'CANCELLED',
    );
    if (partialInvoice) {
      const rem = Number(partialInvoice.remainingAmount);
      const firstHalf = Number((Math.floor((rem * 100) / 2) / 100).toFixed(2));
      const secondHalf = Number((rem - firstHalf).toFixed(2));
      const due1 = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      const due2 = new Date(Date.now() + 44 * 86400000).toISOString().slice(0, 10);
      await db.insert(invoiceInstallments).values([
        {
          tenantId: demoTenantId,
          invoiceId: partialInvoice.id,
          patientId: partialInvoice.patientId,
          installmentNumber: 1,
          title: 'خطة سداد علاجية — القسط 1 من 2',
          dueDate: due1,
          amount: String(firstHalf),
          paidAmount: '0',
          status: 'UPCOMING',
        },
        {
          tenantId: demoTenantId,
          invoiceId: partialInvoice.id,
          patientId: partialInvoice.patientId,
          installmentNumber: 2,
          title: 'خطة سداد علاجية — القسط 2 من 2',
          dueDate: due2,
          amount: String(secondHalf),
          paidAmount: '0',
          status: 'UPCOMING',
        },
      ]);
    }
  }
}

