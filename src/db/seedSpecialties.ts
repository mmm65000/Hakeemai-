import { and, eq, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import {
  aiAuditLogs,
  aiModelValidations,
  aiModelVersions,
  aiModels,
  aiRequests,
  aiResults,
  branches,
  clinicalEvidence,
  clinicalRecommendations,
  clinicSpecialties,
  dentalToothConditions,
  dentalTreatmentPlans,
  doctorApprovals,
  doctors,
  imagingAnnotations,
  imagingStudies,
  medicalImages,
  medicalSpecialties,
  patientConsents,
  patients,
  specialties,
  specialtyExaminations,
  specialtyModules,
  specialtyTemplates,
  tenants,
  users,
} from './schema.ts';
import { buildIllustrativeOrthodonticRoadmap } from '../utils/dentalAndTimelineLogic.ts';
import {
  buildSpecialtyStructuredReportLines,
  MEDICAL_SPECIALTY_REGISTRY,
} from '../specialties/registry.ts';
import { validateMedicalImageUpload } from '../utils/aiGovernanceLogic.ts';

let catalogSeedPromise: Promise<void> | null = null;

export async function ensureMultiSpecialtyCatalogSeed(): Promise<void> {
  if (!catalogSeedPromise) {
    catalogSeedPromise = runCatalogSeed().catch((err) => {
      catalogSeedPromise = null;
      throw err;
    });
  }
  return catalogSeedPromise;
}

async function runCatalogSeed(): Promise<void> {
  const [existingSpecs, existingTemplates] = await Promise.all([
    db.select({ id: medicalSpecialties.id, code: medicalSpecialties.code }).from(medicalSpecialties),
    db
      .select({ code: specialtyTemplates.code })
      .from(specialtyTemplates)
      .where(isNull(specialtyTemplates.tenantId)),
  ]);

  // 1. Always upsert all 12 Medical Specialties so upgraded AI capabilities & imaging support stay in sync
  for (const desc of MEDICAL_SPECIALTY_REGISTRY) {
    await db
      .insert(medicalSpecialties)
      .values({
        code: desc.code,
        nameAr: desc.nameAr,
        nameEn: desc.nameEn,
        category: desc.category,
        iconKey: desc.iconKey,
        descriptionAr: desc.descriptionAr,
        descriptionEn: desc.descriptionEn,
        defaultDurationMin: desc.defaultDurationMin,
        defaultFee: desc.defaultFee,
        supportsImaging: desc.supportsImaging,
        supportsVisualSimulation: desc.supportsVisualSimulation,
        formSchemaJson: desc.formSchema as unknown as Record<string, unknown>[],
        aiCapabilitiesJson: desc.aiCapabilities,
        sortOrder: desc.sortOrder,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: medicalSpecialties.code,
        set: {
          nameAr: desc.nameAr,
          nameEn: desc.nameEn,
          descriptionAr: desc.descriptionAr,
          descriptionEn: desc.descriptionEn,
          formSchemaJson: desc.formSchema as unknown as Record<string, unknown>[],
          aiCapabilitiesJson: desc.aiCapabilities,
          supportsImaging: desc.supportsImaging,
          supportsVisualSimulation: desc.supportsVisualSimulation,
          sortOrder: desc.sortOrder,
          updatedAt: new Date(),
        },
      });
  }

  const allSpecs = await db
    .select({ id: medicalSpecialties.id, code: medicalSpecialties.code })
    .from(medicalSpecialties);
  const specIdByCode = new Map(allSpecs.map((s) => [s.code, s.id]));

  // 2. Seed Specialty Modules & System Default Examination Templates
  const existingModules = await db.select({ code: specialtyModules.code }).from(specialtyModules);
  const existingModuleCodes = new Set(existingModules.map((m) => m.code));
  const existingTemplateCodes = new Set(existingTemplates.map((t) => t.code));

  const missingModules: Array<typeof specialtyModules.$inferInsert> = [];
  const missingTemplates: Array<typeof specialtyTemplates.$inferInsert> = [];

  for (const desc of MEDICAL_SPECIALTY_REGISTRY) {
    const specId = specIdByCode.get(desc.code);
    if (!specId) continue;

    for (const mod of desc.modules) {
      if (!existingModuleCodes.has(mod.code)) {
        missingModules.push({
          medicalSpecialtyId: specId,
          code: mod.code,
          nameAr: mod.nameAr,
          nameEn: mod.nameEn,
          moduleType: mod.moduleType,
          phaseNumber: mod.phaseNumber,
          requiresValidatedModel: mod.requiresValidatedModel,
          clinicalReadinessStatus: mod.clinicalReadinessStatus,
          isActive: true,
        });
      }
    }

    for (const tpl of desc.defaultTemplates) {
      if (!existingTemplateCodes.has(tpl.code)) {
        missingTemplates.push({
          tenantId: null,
          medicalSpecialtyId: specId,
          code: tpl.code,
          titleAr: tpl.titleAr,
          titleEn: tpl.titleEn,
          category: tpl.category,
          chiefComplaintTemplate: tpl.chiefComplaintTemplate,
          examinationTemplate: tpl.examinationTemplate,
          assessmentTemplate: tpl.assessmentTemplate,
          planTemplate: tpl.planTemplate,
          structuredDefaultsJson: tpl.structuredDefaults,
          isSystemDefault: true,
          isActive: true,
        });
      }
    }
  }

  if (missingModules.length > 0) {
    await db.insert(specialtyModules).values(missingModules).onConflictDoNothing();
  }
  if (missingTemplates.length > 0) {
    await db.insert(specialtyTemplates).values(missingTemplates);
  }

  // 3. Seed & Upgrade AI Models Governance Registry (Section 5 & Section 6 Clinical Safety Rules)
  await ensureAiModelsGovernanceSeeded();

  // 4. Initialize Demo Clinics with Rich Multi-Specialty & Medical Imaging Data if present
  const [demoTenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, 'hakeem-demo-center'))
    .limit(1);

  if (demoTenant) {
    await initClinicSpecialtiesCore(
      demoTenant.id,
      [
        'DENTISTRY',
        'INTERNAL_MEDICINE',
        'DERMATOLOGY',
        'CARDIOLOGY',
        'OPHTHALMOLOGY',
        'ORTHOPEDICS',
        'PEDIATRICS',
        'OBGYN',
        'RADIOLOGY',
        'ENT',
        'PHYSIOTHERAPY',
        'COSMETIC_MEDICINE',
      ],
      true,
    );
    await seedDemoSpecialtyExaminations(demoTenant.id);
    await seedDemoImagingAndAiGovernanceData(demoTenant.id);
    await seedDemoDentalChartAndPlanData(demoTenant.id);
  }

  const [secondDemoTenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, 'nile-cardio-demo'))
    .limit(1);

  if (secondDemoTenant) {
    await initClinicSpecialtiesCore(secondDemoTenant.id, [
      'CARDIOLOGY',
      'INTERNAL_MEDICINE',
    ]);
  }
}

/**
 * Ensures a clinic (tenant) has rows in `clinic_specialties` for all 12 platform specialties,
 * auto-linking legacy `specialties` rows and enabling default specialties if first initialized.
 */
export async function ensureClinicSpecialtiesInitialized(
  tenantId: number,
  initialEnabledCodes?: string[],
): Promise<void> {
  await ensureMultiSpecialtyCatalogSeed();
  await initClinicSpecialtiesCore(tenantId, initialEnabledCodes);
}

async function initClinicSpecialtiesCore(
  tenantId: number,
  initialEnabledCodes?: string[],
  forceEnableTargetCodes = false,
): Promise<void> {
  const existingClinicSpecs = await db
    .select()
    .from(clinicSpecialties)
    .where(eq(clinicSpecialties.tenantId, tenantId));

  const allMedSpecs = await db
    .select()
    .from(medicalSpecialties)
    .orderBy(medicalSpecialties.sortOrder);

  if (existingClinicSpecs.length >= allMedSpecs.length) {
    if (
      initialEnabledCodes &&
      initialEnabledCodes.length > 1 &&
      (forceEnableTargetCodes || existingClinicSpecs.filter((c) => c.isEnabled).length <= 1)
    ) {
      const targetCodes = new Set(initialEnabledCodes);
      const legacySpecs = await db
        .select()
        .from(specialties)
        .where(eq(specialties.tenantId, tenantId));
      for (const medSpec of allMedSpecs) {
        if (!targetCodes.has(medSpec.code)) continue;
        const row = existingClinicSpecs.find((c) => c.medicalSpecialtyId === medSpec.id);
        if (row && (!row.isEnabled || !row.legacySpecialtyId)) {
          let matchedLegacyId = row.legacySpecialtyId;
          if (!matchedLegacyId) {
            const existingLegacy = legacySpecs.find(
              (ls) =>
                ls.nameEn.trim().toLowerCase() === medSpec.nameEn.trim().toLowerCase() ||
                ls.nameAr.trim() === medSpec.nameAr.trim(),
            );
            if (existingLegacy) {
              matchedLegacyId = existingLegacy.id;
            } else {
              const [createdLegacy] = await db
                .insert(specialties)
                .values({
                  tenantId,
                  nameAr: medSpec.nameAr,
                  nameEn: medSpec.nameEn,
                  defaultDurationMin: medSpec.defaultDurationMin,
                  isActive: true,
                })
                .returning();
              matchedLegacyId = createdLegacy?.id ?? null;
            }
          }
          await db
            .update(clinicSpecialties)
            .set({
              isEnabled: true,
              legacySpecialtyId: matchedLegacyId,
              updatedAt: new Date(),
            })
            .where(eq(clinicSpecialties.id, row.id));
        }
      }
    }
    return;
  }

  const existingByMedId = new Set(existingClinicSpecs.map((c) => c.medicalSpecialtyId));
  const legacySpecs = await db
    .select()
    .from(specialties)
    .where(eq(specialties.tenantId, tenantId));

  const isFirstInit = existingClinicSpecs.length === 0;
  // Only fall back to a single default specialty when NO initialEnabledCodes AND NO legacy specialties exist
  const hasExplicitCodes = Array.isArray(initialEnabledCodes) && initialEnabledCodes.length > 0;
  const defaultCodes = new Set(
    hasExplicitCodes
      ? initialEnabledCodes
      : legacySpecs.length > 0
      ? []
      : ['INTERNAL_MEDICINE'],
  );

  for (const medSpec of allMedSpecs) {
    if (existingByMedId.has(medSpec.id)) continue;

    // Match legacy specialty by exact English or Arabic specialty name if already present
    let matchedLegacy = legacySpecs.find(
      (ls) =>
        ls.isActive &&
        (ls.nameEn.trim().toLowerCase() === medSpec.nameEn.trim().toLowerCase() ||
          ls.nameAr.trim() === medSpec.nameAr.trim()),
    );

    const shouldEnable =
      Boolean(matchedLegacy) || (isFirstInit && defaultCodes.has(medSpec.code));

    if (shouldEnable && !matchedLegacy) {
      const [createdLegacy] = await db
        .insert(specialties)
        .values({
          tenantId,
          nameAr: medSpec.nameAr,
          nameEn: medSpec.nameEn,
          defaultDurationMin: medSpec.defaultDurationMin,
          isActive: true,
        })
        .returning();
      matchedLegacy = createdLegacy;
    }

    await db
      .insert(clinicSpecialties)
      .values({
        tenantId,
        medicalSpecialtyId: medSpec.id,
        legacySpecialtyId: matchedLegacy?.id ?? null,
        isEnabled: shouldEnable,
        defaultConsultationFee: medSpec.defaultFee,
        defaultDurationMin: medSpec.defaultDurationMin,
      })
      .onConflictDoNothing();
  }
}

/**
 * Strictly provisions all 12 `clinic_specialties` rows for a newly registered tenant,
 * enabling ONLY `selectedCodes` (`isEnabled: true`) and disabling all other specialties (`isEnabled: false`).
 * Also inserts legacy `specialties` rows ONLY for `selectedCodes`.
 */
export async function provisionTenantSelectedSpecialties(
  tx: Pick<typeof db, 'select' | 'insert'>,
  params: {
    tenantId: number;
    selectedCodes: readonly string[];
    activatedByUserId?: number | null;
  },
): Promise<{
  primaryLegacySpecialtyId: number | null;
  primaryMedSpec: typeof medicalSpecialties.$inferSelect | null;
}> {
  const allMedSpecs = await tx
    .select()
    .from(medicalSpecialties)
    .orderBy(medicalSpecialties.sortOrder);

  const medSpecByCode = new Map(allMedSpecs.map((m) => [m.code, m]));
  const orderedSelectedCodes: string[] = [];
  for (const raw of params.selectedCodes) {
    const code = raw.trim().toUpperCase();
    if (medSpecByCode.has(code) && !orderedSelectedCodes.includes(code)) {
      orderedSelectedCodes.push(code);
    }
  }
  if (orderedSelectedCodes.length === 0 && medSpecByCode.has('INTERNAL_MEDICINE')) {
    orderedSelectedCodes.push('INTERNAL_MEDICINE');
  }

  const legacyIdByCode = new Map<string, number>();
  let primaryLegacySpecialtyId: number | null = null;
  let primaryMedSpec: typeof medicalSpecialties.$inferSelect | null = null;

  // Insert legacy specialties in exact user-selected order so selectedCodes[0] (primary) gets the lowest ID
  for (const code of orderedSelectedCodes) {
    const medSpec = medSpecByCode.get(code)!;
    const [insertedLegacy] = await tx
      .insert(specialties)
      .values({
        tenantId: params.tenantId,
        nameAr: medSpec.nameAr,
        nameEn: medSpec.nameEn,
        defaultDurationMin: medSpec.defaultDurationMin,
        isActive: true,
      })
      .returning();

    legacyIdByCode.set(code, insertedLegacy.id);
    if (primaryLegacySpecialtyId === null) {
      primaryLegacySpecialtyId = insertedLegacy.id;
      primaryMedSpec = medSpec;
    }
  }

  for (const medSpec of allMedSpecs) {
    const isEnabled = legacyIdByCode.has(medSpec.code);
    const legacyId = legacyIdByCode.get(medSpec.code) ?? null;

    await tx.insert(clinicSpecialties).values({
      tenantId: params.tenantId,
      medicalSpecialtyId: medSpec.id,
      legacySpecialtyId: legacyId,
      isEnabled,
      defaultConsultationFee: medSpec.defaultFee,
      defaultDurationMin: medSpec.defaultDurationMin,
      activatedByUserId: params.activatedByUserId ?? null,
    });
  }

  return { primaryLegacySpecialtyId, primaryMedSpec };
}

/**
 * Returns the ordered list of enabled `MedicalSpecialtyCode` values for a tenant,
 * preserving the primary registration specialty first.
 */
export async function getTenantEnabledSpecialtyCodes(
  tenantId: number,
): Promise<string[]> {
  await ensureClinicSpecialtiesInitialized(tenantId);
  const rows = await db
    .select({
      code: medicalSpecialties.code,
      legacySpecialtyId: clinicSpecialties.legacySpecialtyId,
      sortOrder: medicalSpecialties.sortOrder,
    })
    .from(clinicSpecialties)
    .innerJoin(medicalSpecialties, eq(clinicSpecialties.medicalSpecialtyId, medicalSpecialties.id))
    .where(
      and(
        eq(clinicSpecialties.tenantId, tenantId),
        eq(clinicSpecialties.isEnabled, true),
      ),
    );

  rows.sort((a, b) => {
    if (a.legacySpecialtyId !== null && b.legacySpecialtyId !== null) {
      return a.legacySpecialtyId - b.legacySpecialtyId;
    }
    if (a.legacySpecialtyId !== null) return -1;
    if (b.legacySpecialtyId !== null) return 1;
    return a.sortOrder - b.sortOrder;
  });

  return rows.map((r) => r.code);
}

/**
 * Server-side guard check verifying whether a specific medical specialty is enabled for a tenant.
 */
export async function isTenantSpecialtyEnabled(
  tenantId: number,
  specialtyCode: string,
): Promise<boolean> {
  const normalized = specialtyCode.trim().toUpperCase();
  if (!normalized) return false;
  await ensureClinicSpecialtiesInitialized(tenantId);

  const rows = await db
    .select({ isEnabled: clinicSpecialties.isEnabled })
    .from(clinicSpecialties)
    .innerJoin(medicalSpecialties, eq(clinicSpecialties.medicalSpecialtyId, medicalSpecialties.id))
    .where(
      and(
        eq(clinicSpecialties.tenantId, tenantId),
        eq(medicalSpecialties.code, normalized),
      ),
    )
    .limit(1);

  return rows[0]?.isEnabled === true;
}

async function seedDemoSpecialtyExaminations(demoTenantId: number): Promise<void> {
  const existingExams = await db
    .select({ id: specialtyExaminations.id })
    .from(specialtyExaminations)
    .where(eq(specialtyExaminations.tenantId, demoTenantId))
    .limit(1);

  if (existingExams.length > 0) return;

  const allMedSpecs = await db.select().from(medicalSpecialties);
  const specMap = new Map(allMedSpecs.map((s) => [s.code, s]));

  const demoPatients = await db
    .select()
    .from(patients)
    .where(eq(patients.tenantId, demoTenantId));
  const demoDoctors = await db
    .select()
    .from(doctors)
    .where(eq(doctors.tenantId, demoTenantId));
  const [mainBranch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.tenantId, demoTenantId), eq(branches.isMain, true)))
    .limit(1);
  const [ownerUser] = await db
    .select()
    .from(users)
    .where(eq(users.tenantId, demoTenantId))
    .limit(1);

  if (demoPatients.length === 0 || demoDoctors.length === 0) return;

  // Ensure a Dentistry consultant doctor exists in Demo Clinic 1
  const dentSpec = specMap.get('DENTISTRY');
  let dentistDoc = demoDoctors.find((d) => d.qualification.includes('أسنان'));
  if (!dentistDoc && dentSpec) {
    const [dentClinicSpec] = await db
      .select()
      .from(clinicSpecialties)
      .where(
        and(
          eq(clinicSpecialties.tenantId, demoTenantId),
          eq(clinicSpecialties.medicalSpecialtyId, dentSpec.id),
        ),
      )
      .limit(1);

    const [insertedDentist] = await db
      .insert(doctors)
      .values({
        tenantId: demoTenantId,
        branchId: mainBranch?.id ?? null,
        specialtyId: dentClinicSpec?.legacySpecialtyId ?? null,
        fullName: 'د. سلمى الشناوي [DEMO]',
        qualification: 'استشاري طب وتجميل الأسنان وتصميم الابتسامة الرقمي',
        experienceYears: 11,
        phone: '01000001012',
        email: 'dental.demo@hakeem.local',
        avatarUrl: '/src/assets/images/doctor_avatar_female_1798295928015.jpg',
        consultationFee: '650',
        revenueSharePercent: '45',
        isDemo: true,
      })
      .returning();
    dentistDoc = insertedDentist;
  }

  const cardioSpec = specMap.get('CARDIOLOGY');
  const dermSpec = specMap.get('DERMATOLOGY');
  const pat1 = demoPatients[0];
  const pat2 = demoPatients[1] ?? demoPatients[0];
  const cardioDoc = demoDoctors[0];
  const internalDoc = demoDoctors[1] ?? demoDoctors[0];

  if (dentSpec && dentistDoc) {
    const dentData = {
      targetTeeth: ['13', '12', '11', '21', '22', '23'],
      procedureCategory: 'SMILE_DESIGN_VENEERS',
      periodontalStatus: 'HEALTHY',
      occlusionClass: 'CLASS_I',
      dmftScore: 2,
      currentShade: 'A3',
      targetShade: 'BL2',
      radiographType: 'PANORAMIC',
    };
    const [dentExam] = await db
      .insert(specialtyExaminations)
      .values({
        tenantId: demoTenantId,
        medicalSpecialtyId: dentSpec.id,
        patientId: pat2.id,
        doctorId: dentistDoc.id,
        encounterStatus: 'DOCTOR_APPROVED',
        chiefComplaint: 'رغبة في تجميل الابتسامة وتصحيح لون وفراغات القواطع العلوية [DEMO]',
        clinicalExamination:
          'اللثة سليمة وردية بدون نزف سبر، فراغ وسطي 1.2 مم بين 11 و 21، درجة اللون الحالية A3، إطباق مستقر Class I.',
        clinicalAssessment: 'حالة مثالية لتصميم ابتسامة محافظ للقوس العلوي الأمامي (13–23).',
        diagnosisCode: 'K07.3',
        diagnosisText: 'فراغات سنية أمامية وتلون مكتسب بالميناء (Anterior Diastema & Discoloration)',
        treatmentPlan:
          'تصوير فوتوغرافي قياسي وبانوراما، جلسة تبييض تمهيدي متبوعة بقشور خزفية محافظة للأسنان 13–23.',
        clinicalNotes: 'تم شرح بدائل العلاج التجميلي والموافقة المبدئية للمريضة [سجل تجريبي DEMO].',
        structuredDataJson: dentData,
        reportSummaryAr: buildSpecialtyStructuredReportLines('DENTISTRY', dentData, 'ar').join(' | '),
        reportSummaryEn: buildSpecialtyStructuredReportLines('DENTISTRY', dentData, 'en').join(' | '),
        createdByUserId: ownerUser?.id ?? null,
        approvedByDoctorId: dentistDoc.id,
        approvedAt: new Date(),
      })
      .returning();

    await db.insert(doctorApprovals).values({
      tenantId: demoTenantId,
      patientId: pat2.id,
      doctorId: dentistDoc.id,
      entityType: 'SPECIALTY_EXAMINATION',
      entityId: dentExam.id,
      approvalStatus: 'APPROVED',
      clinicalAttestation: 'تمت المراجعة والاعتماد السريري لفحص طب الأسنان التخصصي [DEMO].',
    });
  }

  if (cardioSpec && cardioDoc) {
    const cardioData = {
      nyhaClass: 'NYHA_I',
      ecgRhythm: 'NORMAL_SINUS',
      bpReading: '146/90',
      heartRateBpm: 80,
      lvefPercent: 62,
      chestPainPattern: 'NONE',
    };
    const [cardioExam] = await db
      .insert(specialtyExaminations)
      .values({
        tenantId: demoTenantId,
        medicalSpecialtyId: cardioSpec.id,
        patientId: pat1.id,
        doctorId: cardioDoc.id,
        encounterStatus: 'DOCTOR_APPROVED',
        chiefComplaint: 'متابعة ضغط الدم المرتفع وتخطيط القلب الدوري [DEMO]',
        clinicalExamination: 'أصوات القلب S1+S2 طبيعية، لا يوجد لغط أو احتقان رئوي، النبض منتظم 80/دقيقة.',
        clinicalAssessment: 'ارتفاع ضغط دم أساسي مستقر نسبياً مع كفاءة بطين أيسر طبيعية 62%.',
        diagnosisCode: 'I10',
        diagnosisText: 'ارتفاع ضغط الدم الأساسي (Essential Hypertension)',
        treatmentPlan: 'تثبيت Bisoprolol 5mg صباحاً مع تقليل الملح ومتابعة قراءات الضغط المنزلية.',
        clinicalNotes: 'تخطيط القلب 12-Lead ECG أظهر نظماً جيبياً طبيعياً [DEMO].',
        structuredDataJson: cardioData,
        reportSummaryAr: buildSpecialtyStructuredReportLines('CARDIOLOGY', cardioData, 'ar').join(' | '),
        reportSummaryEn: buildSpecialtyStructuredReportLines('CARDIOLOGY', cardioData, 'en').join(' | '),
        createdByUserId: ownerUser?.id ?? null,
        approvedByDoctorId: cardioDoc.id,
        approvedAt: new Date(),
      })
      .returning();

    await db.insert(doctorApprovals).values({
      tenantId: demoTenantId,
      patientId: pat1.id,
      doctorId: cardioDoc.id,
      entityType: 'SPECIALTY_EXAMINATION',
      entityId: cardioExam.id,
      approvalStatus: 'APPROVED',
      clinicalAttestation: 'اعتماد استشاري القلب والأوعية الدموية [DEMO].',
    });
  }

  if (dermSpec && internalDoc) {
    const dermData = {
      fitzpatrickType: 'TYPE_IV',
      anatomicalSite: 'أعلى الكتف الأيسر',
      lesionMorphology: 'PIGMENTED_NEVUS',
      lesionDiameterMm: 4.0,
      abcdeClassification: 'BENIGN_APPEARING',
      pruritusSeverity: 0,
      dermoscopyDone: true,
    };
    await db.insert(specialtyExaminations).values({
      tenantId: demoTenantId,
      medicalSpecialtyId: dermSpec.id,
      patientId: pat2.id,
      doctorId: internalDoc.id,
      encounterStatus: 'DRAFT',
      chiefComplaint: 'فحص شامة جلدية للاطمئنان بالديرموسكوب [DEMO]',
      clinicalExamination: 'وحمة صبغية متناظرة منتظمة الحواف قطر 4 مم بشبكة صبغية منتظمة.',
      clinicalAssessment: 'وحمة ميلانينية حميدة المظهر — لا توجد علامات ABCDE مقلقة.',
      diagnosisCode: 'D22.5',
      diagnosisText: 'وحمة ميلانينية حميدة بالكتف (Benign Melanocytic Nevus)',
      treatmentPlan: 'وقاية شمسية يومية ومتابعة دورية كل 12 شهراً.',
      structuredDataJson: dermData,
      reportSummaryAr: buildSpecialtyStructuredReportLines('DERMATOLOGY', dermData, 'ar').join(' | '),
      reportSummaryEn: buildSpecialtyStructuredReportLines('DERMATOLOGY', dermData, 'en').join(' | '),
      createdByUserId: ownerUser?.id ?? null,
    });
  }
}

interface GovernedModelSeedSpec {
  code: string;
  name: string;
  provider: string;
  specialtyCode: string | null;
  capabilityType: string;
  intendedUseAr: string;
  intendedUseEn: string;
  supportedImageTypesJson: string[];
  knownLimitationsAr: string;
  knownLimitationsEn: string;
  versionTag: string;
  providerModelId: string;
  validationStatus: 'VALIDATED' | 'ASSISTIVE_ONLY' | 'UNVALIDATED_BLOCKED';
  confidenceThreshold: string;
  isProductionEnabled: boolean;
  releaseNotes: string;
  validationScope: string;
  clinicalStatus: string;
  validationNotes: string;
}

const GOVERNED_AI_MODELS_SEED: GovernedModelSeedSpec[] = [
  {
    code: 'HAKEEM_CLINICAL_COPILOT_GEMINI',
    name: 'Hakeem Multi-Specialty Clinical Copilot (Gemini Gateway)',
    provider: 'GOOGLE_GEMINI',
    specialtyCode: null,
    capabilityType: 'CLINICAL_COPILOT',
    intendedUseAr: 'مساعد صياغة وتلخيص سريري استرشادي للأطباء في 12 تخصصاً طبياً (لا يُعد تشخيصاً طبياً نهائياً).',
    intendedUseEn: 'Assistive clinical summarization and documentation copilot across 12 specialties (non-diagnostic).',
    supportedImageTypesJson: [],
    knownLimitationsAr: 'يعتمد على البيانات السريرية المدخلة ويتطلب مراجعة واعتماد الطبيب المعالج دائماً قبل الاعتماد.',
    knownLimitationsEn: 'Relies on structured clinical context; mandatory physician verification required before sign-off.',
    versionTag: '2.0.0-assistive',
    providerModelId: 'gemini-helium',
    validationStatus: 'ASSISTIVE_ONLY',
    confidenceThreshold: '0.75',
    isProductionEnabled: true,
    releaseNotes: 'Active server-side assistive clinical copilot requiring human physician review.',
    validationScope: 'Multi-Specialty Clinical Documentation & Explainable Decision Support',
    clinicalStatus: 'APPROVED_ASSISTIVE',
    validationNotes: 'Outputs tagged AI_SUGGESTION_PENDING until explicit physician review.',
  },
  {
    code: 'HAKEEM_SMILE_VISUAL_SIMULATOR',
    name: 'Hakeem AI Smile Design Visual Simulator',
    provider: 'VISUAL_SIMULATION',
    specialtyCode: 'DENTISTRY',
    capabilityType: 'VISUAL_SIMULATION',
    intendedUseAr: 'محاكاة بصرية توضيحية غير سريرية لنتائج تجميل الابتسامة مع علامة مائية إلزامية وموافقة المريض.',
    intendedUseEn: 'Non-clinical illustrative smile makeover preview with mandatory simulation watermark & patient consent.',
    supportedImageTypesJson: ['SMILE_PHOTO', 'INTRAORAL_PHOTO', 'DENTAL_PHOTO'],
    knownLimitationsAr: 'محاكاة بصرية تقريبية للتواصل التوضيحي مع المريض وليست ضماناً لنتيجة علاجية أو تعويضية.',
    knownLimitationsEn: 'Illustrative visual preview only; never a guaranteed clinical or prosthetic outcome.',
    versionTag: '2.0.0-assistive-preview',
    providerModelId: 'gemini-helium+canvas-compositor-v2',
    validationStatus: 'ASSISTIVE_ONLY',
    confidenceThreshold: '0.78',
    isProductionEnabled: true,
    releaseNotes: 'Active non-clinical aesthetic preview pipeline enforcing AI GENERATED SIMULATION watermark.',
    validationScope: 'Non-Clinical Aesthetic Dental Smile Preview',
    clinicalStatus: 'APPROVED_ASSISTIVE',
    validationNotes: 'Mandatory watermark: AI GENERATED SIMULATION — NOT A CLINICAL RESULT.',
  },
  {
    code: 'HAKEEM_DENTAL_RADIOGRAPH_SPECIALIST',
    name: 'Hakeem Dental Radiograph Specialist Analyzer',
    provider: 'MEDICAL_SPECIALIST',
    specialtyCode: 'DENTISTRY',
    capabilityType: 'IMAGE_ANALYSIS',
    intendedUseAr: 'تحليل استرشادي للأشعة السنية البانورامية والذروية بعد ربط نموذج أشعة سنية متخصص ومتحقق منه سريرياً.',
    intendedUseEn: 'Preliminary assistive dental radiograph pathology review upon validated specialist model connection.',
    supportedImageTypesJson: ['PANORAMIC_XRAY', 'PERIAPICAL_XRAY', 'BITEWING_XRAY', 'CBCT'],
    knownLimitationsAr: 'معطل لإصدار أي تشخيص آلي مستقل حتى استكمال التحقق السريري لمزود الأشعة السنية المتخصص.',
    knownLimitationsEn: 'Blocked from autonomous pathology claims pending calibrated dental radiograph dataset validation.',
    versionTag: '0.9.0-pending-validation',
    providerModelId: 'external-dental-xray-provider',
    validationStatus: 'UNVALIDATED_BLOCKED',
    confidenceThreshold: '0.88',
    isProductionEnabled: false,
    releaseNotes: 'Governed safety block active until external dental pathology model clinical validation completes.',
    validationScope: 'Dental Radiograph Caries & Periapical Pathology Detection',
    clinicalStatus: 'BLOCKED_FOR_DIAGNOSIS',
    validationNotes: 'Awaiting calibrated dental radiograph validation benchmark.',
  },
  {
    code: 'HAKEEM_RADIOLOGY_TRIAGE_SPECIALIST',
    name: 'Hakeem Diagnostic Radiology Triage Specialist',
    provider: 'IMAGING_ANALYZER',
    specialtyCode: 'RADIOLOGY',
    capabilityType: 'IMAGE_ANALYSIS',
    intendedUseAr: 'فرز أولي لصور الأشعة السينية والمقطعية عند ربط مزود أشعة معتمد سريرياً.',
    intendedUseEn: 'Preliminary radiology study triage when connected to a clinically validated PACS AI engine.',
    supportedImageTypesJson: ['XRAY', 'CT', 'MRI', 'ULTRASOUND', 'DICOM'],
    knownLimitationsAr: 'لا يصدر تشخيصات إشعاعية تلقائية؛ متاح حالياً قوائم الفحص المهيكلة بإشراف أخصائي الأشعة فقط.',
    knownLimitationsEn: 'Autonomous radiology pathology diagnosis blocked pending clinical validation.',
    versionTag: '0.9.0-pending-validation',
    providerModelId: 'external-radiology-pacs-ai',
    validationStatus: 'UNVALIDATED_BLOCKED',
    confidenceThreshold: '0.90',
    isProductionEnabled: false,
    releaseNotes: 'Blocked for autonomous pathology detection per Section 5 governance rules.',
    validationScope: 'Chest & Musculoskeletal Radiograph Triage',
    clinicalStatus: 'BLOCKED_FOR_DIAGNOSIS',
    validationNotes: 'Requires institutional clinical dataset calibration before activation.',
  },
  {
    code: 'HAKEEM_DERM_LESION_TRACKER',
    name: 'Hakeem Dermatology ABCDE Documentation Copilot',
    provider: 'GOOGLE_GEMINI',
    specialtyCode: 'DERMATOLOGY',
    capabilityType: 'CLINICAL_COPILOT',
    intendedUseAr: 'مساعد توثيق معايير ABCDE ومتابعة قياسات الآفات الجلدية بإشراف طبيب الجلدية (غير تشخيصي).',
    intendedUseEn: 'Assistive ABCDE lesion documentation and longitudinal size tracking copilot for dermatologists.',
    supportedImageTypesJson: ['DERMOSCOPY'],
    knownLimitationsAr: 'لا يصنف الأورام الجلدية تلقائياً ولا يغني عن الفحص الديرموسكوبي والخزعة النسيجية.',
    knownLimitationsEn: 'Does not classify cutaneous malignancy autonomously; biopsy & dermatologist exam required.',
    versionTag: '2.0.0-assistive',
    providerModelId: 'gemini-helium',
    validationStatus: 'ASSISTIVE_ONLY',
    confidenceThreshold: '0.78',
    isProductionEnabled: true,
    releaseNotes: 'Assistive ABCDE structured documentation copilot.',
    validationScope: 'Dermatology ABCDE Structured Clinical Documentation',
    clinicalStatus: 'APPROVED_ASSISTIVE',
    validationNotes: 'Strictly non-diagnostic documentation assistant.',
  },
  {
    code: 'HAKEEM_CARDIO_ECG_COPILOT',
    name: 'Hakeem Cardiology Risk & Hemodynamic Copilot',
    provider: 'GOOGLE_GEMINI',
    specialtyCode: 'CARDIOLOGY',
    capabilityType: 'CLINICAL_COPILOT',
    intendedUseAr: 'مساعد تلخيص عوامل الخطورة القلبية وقراءات الضغط وNYHA بإشراف طبيب القلب.',
    intendedUseEn: 'Assistive cardiovascular risk factor, blood pressure trend, and NYHA summary copilot.',
    supportedImageTypesJson: ['ECG'],
    knownLimitationsAr: 'مساعد تلخيص سريري فقط ولا يحلل تخطيط القلب الكهربائي تشخيصياً بصورة مستقلة.',
    knownLimitationsEn: 'Structured clinical summary assistant; physician ECG interpretation mandatory.',
    versionTag: '2.0.0-assistive',
    providerModelId: 'gemini-helium',
    validationStatus: 'ASSISTIVE_ONLY',
    confidenceThreshold: '0.76',
    isProductionEnabled: true,
    releaseNotes: 'Assistive cardiology structured risk summarization copilot.',
    validationScope: 'Cardiology Structured Risk & Encounter Summarization',
    clinicalStatus: 'APPROVED_ASSISTIVE',
    validationNotes: 'Outputs require cardiologist sign-off.',
  },
];

async function ensureAiModelsGovernanceSeeded(): Promise<void> {
  const existing = await db.select().from(aiModels);
  const existingByCode = new Map(existing.map((m) => [m.code, m]));

  for (const spec of GOVERNED_AI_MODELS_SEED) {
    let modelRow = existingByCode.get(spec.code);
    if (!modelRow) {
      const [inserted] = await db
        .insert(aiModels)
        .values({
          code: spec.code,
          name: spec.name,
          provider: spec.provider,
          specialtyCode: spec.specialtyCode,
          capabilityType: spec.capabilityType,
          intendedUseAr: spec.intendedUseAr,
          intendedUseEn: spec.intendedUseEn,
          supportedImageTypesJson: spec.supportedImageTypesJson,
          knownLimitationsAr: spec.knownLimitationsAr,
          knownLimitationsEn: spec.knownLimitationsEn,
          isActive: true,
        })
        .returning();
      modelRow = inserted;
    } else {
      await db
        .update(aiModels)
        .set({
          supportedImageTypesJson: spec.supportedImageTypesJson,
          intendedUseAr: spec.intendedUseAr,
          intendedUseEn: spec.intendedUseEn,
          knownLimitationsAr: spec.knownLimitationsAr,
          knownLimitationsEn: spec.knownLimitationsEn,
        })
        .where(eq(aiModels.id, modelRow.id));
    }

    const existingVersions = await db
      .select()
      .from(aiModelVersions)
      .where(eq(aiModelVersions.modelId, modelRow.id));

    if (existingVersions.length === 0) {
      const [ver] = await db
        .insert(aiModelVersions)
        .values({
          modelId: modelRow.id,
          versionTag: spec.versionTag,
          providerModelId: spec.providerModelId,
          validationStatus: spec.validationStatus,
          confidenceThreshold: spec.confidenceThreshold,
          isProductionEnabled: spec.isProductionEnabled,
          releaseNotes: spec.releaseNotes,
        })
        .returning();

      await db.insert(aiModelValidations).values({
        modelVersionId: ver.id,
        validationScope: spec.validationScope,
        clinicalStatus: spec.clinicalStatus,
        validatedBy: 'HAKEEM Clinical Governance Policy v2.0',
        notes: spec.validationNotes,
      });
    } else if (spec.code === 'HAKEEM_SMILE_VISUAL_SIMULATOR') {
      // Ensure Phase 3 Smile Visual Simulator preview version is enabled under ASSISTIVE_ONLY governance
      const primaryVer = existingVersions[0];
      if (!primaryVer.isProductionEnabled) {
        await db
          .update(aiModelVersions)
          .set({
            versionTag: spec.versionTag,
            providerModelId: spec.providerModelId,
            validationStatus: 'ASSISTIVE_ONLY',
            isProductionEnabled: true,
            releaseNotes: spec.releaseNotes,
          })
          .where(eq(aiModelVersions.id, primaryVer.id));
      }
    }
  }
}

async function seedDemoImagingAndAiGovernanceData(demoTenantId: number): Promise<void> {
  const existingStudies = await db
    .select({ id: imagingStudies.id })
    .from(imagingStudies)
    .where(eq(imagingStudies.tenantId, demoTenantId))
    .limit(1);

  if (existingStudies.length > 0) return;

  const allMedSpecs = await db.select().from(medicalSpecialties);
  const dentSpec = allMedSpecs.find((s) => s.code === 'DENTISTRY');
  const cardioSpec = allMedSpecs.find((s) => s.code === 'CARDIOLOGY');

  const demoPatients = await db
    .select()
    .from(patients)
    .where(eq(patients.tenantId, demoTenantId));
  const demoDoctors = await db
    .select()
    .from(doctors)
    .where(eq(doctors.tenantId, demoTenantId));
  const [ownerUser] = await db
    .select()
    .from(users)
    .where(eq(users.tenantId, demoTenantId))
    .limit(1);

  if (demoPatients.length === 0) return;

  const smilePatient =
    demoPatients.find((p) => p.fullName.includes('فاطمة')) ??
    demoPatients[1] ??
    demoPatients[0];
  const dentistDoc =
    demoDoctors.find((d) => d.qualification.includes('أسنان')) ?? demoDoctors[0] ?? null;

  const [dentExam] = dentSpec
    ? await db
        .select()
        .from(specialtyExaminations)
        .where(
          and(
            eq(specialtyExaminations.tenantId, demoTenantId),
            eq(specialtyExaminations.medicalSpecialtyId, dentSpec.id),
          ),
        )
        .limit(1)
    : [undefined];

  // 1. Seed Original Dental Smile Clinical Photo Study
  const smileAssetUrl = '/src/assets/images/dental_smile_before_1798330617775.jpg';
  const smileQuality = validateMedicalImageUpload({
    fileName: 'fatma_anterior_smile_before.jpg',
    mimeType: 'image/jpeg',
    contentDataUrl: smileAssetUrl,
    widthPx: 1200,
    heightPx: 900,
  });

  const [smileStudy] = await db
    .insert(imagingStudies)
    .values({
      tenantId: demoTenantId,
      patientId: smilePatient.id,
      doctorId: dentistDoc?.id ?? null,
      medicalSpecialtyId: dentSpec?.id ?? null,
      examinationId: dentExam?.id ?? null,
      studyUid: `HKM-STD-${demoTenantId}-SMILE-001`,
      modality: 'DENTAL_PHOTO',
      bodyRegion: 'ANTERIOR_MAXILLARY_SMILE_ZONE_13_23',
      studyTitle: 'صورة الابتسامة الأمامية قبل التجميل (A3 · فراغ وسطي 11–21) [DEMO]',
      clinicalIndication: 'توثيق فوتوغرافي قياسي قبل محاكاة الفينير وتبييض القوس العلوي الأمامي 13–23.',
      status: 'REVIEWED',
      qualityStatus: smileQuality.qualityStatus,
    })
    .returning();

  const [smileImage] = await db
    .insert(medicalImages)
    .values({
      tenantId: demoTenantId,
      studyId: smileStudy.id,
      patientId: smilePatient.id,
      medicalSpecialtyId: dentSpec?.id ?? null,
      imageCategory: 'SMILE_PHOTO',
      fileName: 'fatma_anterior_smile_before.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 284000,
      widthPx: 1200,
      heightPx: 900,
      storageKey: smileAssetUrl,
      contentDataUrl: smileAssetUrl,
      sha256Checksum: smileQuality.sha256Checksum,
      metadataJson: {
        cameraProtocol: 'Standard Anterior Smile Macro',
        initialShade: 'A3',
        targetArch: '13-23',
        isDemo: true,
      },
      qualityScore: String(smileQuality.qualityScore),
      qualityPassed: true,
      isOriginal: true,
      uploadedByUserId: ownerUser?.id ?? null,
    })
    .returning();

  await db.insert(imagingAnnotations).values({
    tenantId: demoTenantId,
    imageId: smileImage.id,
    authorType: 'DOCTOR',
    label: 'فراغ وسطي 1.2 مم (11–21)',
    annotationType: 'MEASUREMENT',
    coordinatesJson: { xPercent: 50, yPercent: 52, widthPercent: 8, heightPercent: 14 },
    measurementValue: '1.20',
    measurementUnit: 'mm',
    notes: 'قياس الفراغ الوسطي بين القواطع المركزية العلوية قبل تصميم الابتسامة.',
    createdByUserId: ownerUser?.id ?? null,
  });

  // 2. Seed Dental Panoramic OPG Radiograph Study
  const opgAssetUrl = '/src/assets/images/dental_panoramic_opg_1798330617453.jpg';
  const opgQuality = validateMedicalImageUpload({
    fileName: 'fatma_panoramic_opg_2026.jpg',
    mimeType: 'image/jpeg',
    contentDataUrl: opgAssetUrl,
    widthPx: 1600,
    heightPx: 900,
  });

  const [opgStudy] = await db
    .insert(imagingStudies)
    .values({
      tenantId: demoTenantId,
      patientId: smilePatient.id,
      doctorId: dentistDoc?.id ?? null,
      medicalSpecialtyId: dentSpec?.id ?? null,
      examinationId: dentExam?.id ?? null,
      studyUid: `HKM-STD-${demoTenantId}-OPG-002`,
      modality: 'PANORAMIC_XRAY',
      bodyRegion: 'FULL_DENTAL_ARCHES_MAXILLA_MANDIBLE',
      studyTitle: 'أشعة بانوراما الأسنان الرقمية OPG الشاملة [DEMO]',
      clinicalIndication: 'تقييم مستوى العظم السنخي والجذور قبل التجميل التعويضي للقوس العلوي.',
      status: 'UNDER_REVIEW',
      qualityStatus: opgQuality.qualityStatus,
    })
    .returning();

  const [opgImage] = await db
    .insert(medicalImages)
    .values({
      tenantId: demoTenantId,
      studyId: opgStudy.id,
      patientId: smilePatient.id,
      medicalSpecialtyId: dentSpec?.id ?? null,
      imageCategory: 'RADIOGRAPH',
      fileName: 'fatma_panoramic_opg_2026.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 342000,
      widthPx: 1600,
      heightPx: 900,
      storageKey: opgAssetUrl,
      contentDataUrl: opgAssetUrl,
      sha256Checksum: opgQuality.sha256Checksum,
      metadataJson: {
        exposureKv: 73,
        exposureMa: 10,
        modalityStandard: 'Digital OPG Panoramic',
        isDemo: true,
      },
      qualityScore: String(opgQuality.qualityScore),
      qualityPassed: true,
      isOriginal: true,
      uploadedByUserId: ownerUser?.id ?? null,
    })
    .returning();

  await db.insert(imagingAnnotations).values([
    {
      tenantId: demoTenantId,
      imageId: opgImage.id,
      authorType: 'DOCTOR',
      label: 'مستوى عظم سنخي سليم (13–23)',
      annotationType: 'ROI_BOX',
      coordinatesJson: { xPercent: 38, yPercent: 30, widthPercent: 24, heightPercent: 22 },
      notes: 'دعم عظمي جيد بدون آفات ذروية حول الأسنان الأمامية المستهدفة للتجميل.',
      createdByUserId: ownerUser?.id ?? null,
    },
    {
      tenantId: demoTenantId,
      imageId: opgImage.id,
      authorType: 'DOCTOR',
      label: 'رحى علوية أولى (16) — متابعة حشوة قديمة',
      annotationType: 'TOOTH_MARKER',
      coordinatesJson: { xPercent: 28, yPercent: 38 },
      measurementValue: '3.40',
      measurementUnit: 'mm',
      notes: 'ترميم تاجي سابق مستقر؛ يُوصى بفحص سريري روتيني قبل البدء.',
      createdByUserId: ownerUser?.id ?? null,
    },
  ]);

  // 3. Seed Sample Explainable Clinical Recommendation Pending Physician Review
  const [copilotModel] = await db
    .select()
    .from(aiModels)
    .where(eq(aiModels.code, 'HAKEEM_CLINICAL_COPILOT_GEMINI'))
    .limit(1);
  const [copilotVersion] = copilotModel
    ? await db
        .select()
        .from(aiModelVersions)
        .where(eq(aiModelVersions.modelId, copilotModel.id))
        .limit(1)
    : [undefined];

  const cardioPatient = demoPatients[0];
  if (copilotVersion && cardioSpec && cardioPatient) {
    const [demoReq] = await db
      .insert(aiRequests)
      .values({
        tenantId: demoTenantId,
        userId: ownerUser?.id ?? null,
        patientId: cardioPatient.id,
        medicalSpecialtyId: cardioSpec.id,
        modelVersionId: copilotVersion.id,
        workflowType: 'CLINICAL_COPILOT',
        inputSummaryJson: {
          specialtyCode: 'CARDIOLOGY',
          sanitizedPii: true,
          bpReading: '146/90',
          lvefPercent: 62,
        },
        inputQualityPassed: true,
        consentVerified: true,
        status: 'COMPLETED',
        latencyMs: 640,
      })
      .returning();

    const [demoResult] = await db
      .insert(aiResults)
      .values({
        tenantId: demoTenantId,
        aiRequestId: demoReq.id,
        resultType: 'CLINICAL_COPILOT_DRAFT',
        structuredOutputJson: {
          specialtyCode: 'CARDIOLOGY',
          differentialConsiderations: [
            'ارتفاع ضغط دم أساسي غير مضبوط بالكامل على الجرعة الحالية (Stage 1–2 Borderline)',
            'احتمال تأثير القلق العيادي (White-Coat Effect) يستدعي مطابقة سجل القياس المنزلي',
          ],
          recommendedFollowUps: [
            'مراجعة سجل قراءات ضغط الدم المنزلية صباحاً ومساءً لمدة 7 أيام',
            'التحقق من وظائف الكلى (Serum Creatinine / eGFR) والبوتاسيوم قبل تعديل الخطة الدوائية',
          ],
        },
        summaryText:
          'مسودة مساعدة لطبيب القلب: المريض مسجل بارتفاع ضغط دم أساسي وقراءة حالية 146/90 مم زئبق مع كفاءة بطين أيسر محفوظة (LVEF 62%) ونظم جيبي منتظم. يُقترح التحقق من انتظام العلاج المنزلي وتحاليل الكلى قبل تعديل الجرعة.',
        basisOfRecommendation:
          'مشتق من قراءة ضغط الدم المسجلة بالفحص التخصصي (146/90 mmHg) مع LVEF 62% وتصنيف NYHA I.',
        missingInformationJson: [
          'متوسط قراءات ضغط الدم المنزلية خلال آخر أسبوعين',
          'أحدث تحليل لوظائف الكلى والأملاح (Creatinine & Potassium)',
        ],
        uncertaintyNotes:
          'قراءة عيادية منفردة لا تكفي لتأكيد عدم الاستجابة الدوائية دون قراءات منزلية أو ABPM.',
        confidenceScore: '0.84',
        reviewStatus: 'AI_SUGGESTION_PENDING',
        isPreliminary: true,
      })
      .returning();

    const [demoRec] = await db
      .insert(clinicalRecommendations)
      .values({
        tenantId: demoTenantId,
        patientId: cardioPatient.id,
        medicalSpecialtyId: cardioSpec.id,
        aiResultId: demoResult.id,
        title: 'مقترح متابعة ضبط ضغط الدم والتحاليل الدورية [مسودة AI]',
        recommendationText:
          'مراجعة الالتزام الدوائي بجرعة Bisoprolol 5mg وطلب سجل ضغط منزلي لسبعة أيام مع فحص وظائف الكلى.',
        basisOfRecommendation: 'قراءة الضغط العيادية 146/90 mmHg مقابل الهدف العلاجي <130/80 mmHg.',
        uncertaintyLevel: 'MODERATE',
        missingInfoText: 'سجل القياس المنزلي + تحليل Creatinine/K+ الحديث.',
        reviewStatus: 'AI_SUGGESTION',
      })
      .returning();

    await db.insert(clinicalEvidence).values([
      {
        tenantId: demoTenantId,
        recommendationId: demoRec.id,
        sourceType: 'VITAL_SIGNS',
        sourceReference: 'فحص أمراض القلب التخصصي المعتمد',
        evidenceExcerpt: 'BP 146/90 mmHg · HR 80 bpm · Sinus Rhythm · LVEF 62%',
      },
      {
        tenantId: demoTenantId,
        recommendationId: demoRec.id,
        sourceType: 'PATIENT_HISTORY',
        sourceReference: 'ملف الأمراض المزمنة والأدوية الحالية',
        evidenceExcerpt: 'Essential Hypertension (I10) — Bisoprolol 5mg OD',
      },
    ]);

    await db.insert(aiAuditLogs).values({
      tenantId: demoTenantId,
      userId: ownerUser?.id ?? null,
      patientId: cardioPatient.id,
      aiRequestId: demoReq.id,
      specialtyCode: 'CARDIOLOGY',
      action: 'CLINICAL_COPILOT_GENERATED',
      modelProvider: 'GOOGLE_GEMINI',
      modelVersion: '2.0.0-assistive',
      safetyCheckStatus: 'PASSED_ASSISTIVE_PENDING_DOCTOR_REVIEW',
      metadataJson: { isDemoSeed: true, piiStripped: true },
    });
  }
}

async function seedDemoDentalChartAndPlanData(demoTenantId: number): Promise<void> {
  const existingTeeth = await db
    .select({ id: dentalToothConditions.id })
    .from(dentalToothConditions)
    .where(eq(dentalToothConditions.tenantId, demoTenantId))
    .limit(1);

  if (existingTeeth.length > 0) return;

  const demoPatients = await db
    .select()
    .from(patients)
    .where(eq(patients.tenantId, demoTenantId));
  const demoDoctors = await db
    .select()
    .from(doctors)
    .where(eq(doctors.tenantId, demoTenantId));
  const [ownerUser] = await db
    .select()
    .from(users)
    .where(eq(users.tenantId, demoTenantId))
    .limit(1);

  if (demoPatients.length === 0 || demoDoctors.length === 0) return;

  const smilePatient =
    demoPatients.find((p) => p.fullName.includes('فاطمة')) ??
    demoPatients[1] ??
    demoPatients[0];
  const dentistDoc =
    demoDoctors.find((d) => d.qualification.includes('أسنان')) ?? demoDoctors[0];

  // 1. Seed Informed Patient Consent for Aesthetic Smile & Dental Treatment Plan
  const [demoConsent] = await db
    .insert(patientConsents)
    .values({
      tenantId: demoTenantId,
      patientId: smilePatient.id,
      consentType: 'DENTAL_TREATMENT_PLAN',
      consentTitle: 'إقرار موافقة مستنيرة لخطة تجميل وترميم الأسنان والمحاكاة البصرية [DEMO]',
      consentStatement:
        'أقر بالاطلاع على مراحل خطة العلاج السني والتكلفة التقديرية، وأدرك أن صور محاكاة الابتسامة وخارطة مراحل التقويم هي وسائل توضيحية غير سريرية وليست ضماناً لنتيجة مطابقة.',
      grantedByName: smilePatient.fullName,
      isGranted: true,
      recordedByUserId: ownerUser?.id ?? null,
      notes: 'موافقة موثقة إلكترونياً قبل بدء المرحلة التمهيدية [سجل تجريبي DEMO].',
    })
    .returning();

  // 2. Seed Per-Tooth FDI Conditions matching Fatma's OPG & Smile clinical exam
  await db
    .insert(dentalToothConditions)
    .values([
      {
        tenantId: demoTenantId,
        patientId: smilePatient.id,
        toothNumber: '11',
        conditionCode: 'ORTHODONTIC_TARGET',
        surfacesJson: ['M', 'B'],
        periodontalPocketMm: '2.0',
        mobilityGrade: 0,
        shadeCode: 'A3',
        clinicalNotes: 'فراغ وسطي (Midline Diastema 1.2mm) مرشح لإغلاق محافظ بقشرة خزفية أو رصف تقويمي.',
        updatedByDoctorId: dentistDoc.id,
        updatedByUserId: ownerUser?.id ?? null,
      },
      {
        tenantId: demoTenantId,
        patientId: smilePatient.id,
        toothNumber: '21',
        conditionCode: 'ORTHODONTIC_TARGET',
        surfacesJson: ['M', 'B'],
        periodontalPocketMm: '2.0',
        mobilityGrade: 0,
        shadeCode: 'A3',
        clinicalNotes: 'فراغ وسطي مقابل للسن 11 مع حافة قاطعة سليمة.',
        updatedByDoctorId: dentistDoc.id,
        updatedByUserId: ownerUser?.id ?? null,
      },
      {
        tenantId: demoTenantId,
        patientId: smilePatient.id,
        toothNumber: '12',
        conditionCode: 'CROWN_VENEER',
        surfacesJson: ['B'],
        periodontalPocketMm: '1.5',
        mobilityGrade: 0,
        shadeCode: 'BL2',
        clinicalNotes: 'مشمول بقوس تصميم الابتسامة المحافظ (13–23).',
        updatedByDoctorId: dentistDoc.id,
        updatedByUserId: ownerUser?.id ?? null,
      },
      {
        tenantId: demoTenantId,
        patientId: smilePatient.id,
        toothNumber: '22',
        conditionCode: 'CROWN_VENEER',
        surfacesJson: ['B'],
        periodontalPocketMm: '1.5',
        mobilityGrade: 0,
        shadeCode: 'BL2',
        clinicalNotes: 'مشمول بقوس تصميم الابتسامة المحافظ (13–23).',
        updatedByDoctorId: dentistDoc.id,
        updatedByUserId: ownerUser?.id ?? null,
      },
      {
        tenantId: demoTenantId,
        patientId: smilePatient.id,
        toothNumber: '16',
        conditionCode: 'FILLED',
        surfacesJson: ['M', 'O'],
        periodontalPocketMm: '2.5',
        mobilityGrade: 0,
        shadeCode: 'A3',
        clinicalNotes: 'حشوة كومبوزيت قديمة مستقرة مطابقة لأشعة البانوراما OPG.',
        updatedByDoctorId: dentistDoc.id,
        updatedByUserId: ownerUser?.id ?? null,
      },
      {
        tenantId: demoTenantId,
        patientId: smilePatient.id,
        toothNumber: '36',
        conditionCode: 'CARIES',
        surfacesJson: ['O'],
        periodontalPocketMm: '2.5',
        mobilityGrade: 0,
        clinicalNotes: 'تسوس مينا سطحي بالإطباق يحتاج ترميماً محافظاً قبل الإجراءات التجميلية.',
        updatedByDoctorId: dentistDoc.id,
        updatedByUserId: ownerUser?.id ?? null,
      },
    ])
    .onConflictDoNothing();

  // 3. Seed Phased Dental Treatment Plan with Illustrative Orthodontic Roadmap
  const roadmap = buildIllustrativeOrthodonticRoadmap(['13', '12', '11', '21', '22', '23'], 1.2);

  await db.insert(dentalTreatmentPlans).values({
    tenantId: demoTenantId,
    patientId: smilePatient.id,
    doctorId: dentistDoc.id,
    consentId: demoConsent.id,
    planTitle: 'خطة تجميل وترميم القوس الأمامي العلوي (13–23) مع إغلاق الفراغ الوسطي [DEMO]',
    clinicalDiagnosis:
      'فراغ وسطي أمامي 1.2 مم (11–21) وتلون مكتسب بالميناء A3 مع تسوس إطباقي بسيط بالرحى السفلية 36.',
    phasesJson: [
      {
        phaseOrder: 1,
        phaseTitle: 'المرحلة الوقائية والترميمية التمهيدية',
        toothNumber: '36',
        procedureCode: 'D2391',
        procedureName: 'إزالة تسوس سطحي وحشوة كومبوزيت ضوئية للسن 36 + تنظيف وتلميع اللثة',
        estimatedFee: 1450,
        status: 'COMPLETED',
        notes: 'تم الإنجاز بنجاح واستقرار اللثة.',
      },
      {
        phaseOrder: 2,
        phaseTitle: 'التبييض التمهيدي وتوحيد لون الأساس',
        toothNumber: '15-25',
        procedureCode: 'D9972',
        procedureName: 'جلسة تبييض احترافي بالعيادة لرفع الدرجة اللونية من A3 إلى A1',
        estimatedFee: 2800,
        status: 'IN_PROGRESS',
        notes: 'تهيئة اللون الأساسي لتقليل سماكة التحضير الخزفي.',
      },
      {
        phaseOrder: 3,
        phaseTitle: 'القشور الخزفية المحافظة وإغلاق الفراغ الوسطي (13–23)',
        toothNumber: '13-23',
        procedureCode: 'D2962',
        procedureName: 'تركيب 6 قشور خزفية عالية الشفافية (E-max Veneers Shade BL2)',
        estimatedFee: 18000,
        status: 'PLANNED',
        notes: 'بعد تجربة نموذج Mock-up السريري واعتماد المريضة.',
      },
    ],
    orthodonticStagesJson: roadmap.stages,
    totalEstimatedCost: '22250.00',
    currency: 'EGP',
    status: 'DOCTOR_APPROVED',
    clinicalDisclaimer: roadmap.disclaimerAr,
    approvedAt: new Date(),
  });
}


