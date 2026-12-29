import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiModelVersions,
  aiModels,
  attachments,
  clinicSpecialties,
  diagnoses,
  doctorApprovals,
  doctors,
  imagingStudies,
  medicalImages,
  medicalRecords,
  medicalSpecialties,
  medicalVisits,
  patients,
  specialties,
  specialtyExaminations,
  specialtyModules,
  specialtyTemplates,
} from '../db/schema.ts';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
  requireTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  parsePositiveInt,
  rejectCrossTenantPayload,
  verifyDoctorInTenant,
  verifyPatientInTenant,
  verifyVisitInTenant,
} from '../utils/tenantGuard.ts';
import { hasPermission } from '../utils/clinicalLogic.ts';
import { recordAuditLog } from '../services/auditService.ts';
import {
  ensureClinicSpecialtiesInitialized,
  getTenantEnabledSpecialtyCodes,
  isTenantSpecialtyEnabled,
} from '../db/seedSpecialties.ts';
import {
  buildSpecialtyStructuredReportLines,
  getSpecialtyDescriptor,
  validateAndSanitizeSpecialtyData,
} from '../specialties/registry.ts';

export const specialtyRouter = Router();

// Enforce authentication, active tenant context, and anti-tenant-injection on every route
specialtyRouter.use(requireAuth, requireTenant, rejectCrossTenantPayload);

async function resolveSpecialtyByCode(rawCode: string) {
  const code = rawCode.trim().toUpperCase();
  const [spec] = await db
    .select()
    .from(medicalSpecialties)
    .where(eq(medicalSpecialties.code, code))
    .limit(1);
  return spec ?? null;
}

// 1. GET /api/specialties/catalog — Full 12-Specialty Catalog + Clinic Activation + Modules + AI Governance Models
specialtyRouter.get(
  '/specialties/catalog',
  requireAnyPermission(['dashboard:read', 'emr:read', 'settings:read', 'appointments:read']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const [allSpecs, clinicSpecs, allModules, modelsList, modelVersions] = await Promise.all([
        db.select().from(medicalSpecialties).orderBy(medicalSpecialties.sortOrder),
        db.select().from(clinicSpecialties).where(eq(clinicSpecialties.tenantId, tenantId)),
        db.select().from(specialtyModules),
        db.select().from(aiModels),
        db.select().from(aiModelVersions),
      ]);

      const clinicMap = new Map(clinicSpecs.map((cs) => [cs.medicalSpecialtyId, cs]));
      const modulesBySpec = new Map<number, typeof allModules>();
      for (const m of allModules) {
        const list = modulesBySpec.get(m.medicalSpecialtyId) ?? [];
        list.push(m);
        modulesBySpec.set(m.medicalSpecialtyId, list);
      }

      const catalog = allSpecs.map((spec) => {
        const cs = clinicMap.get(spec.id);
        const descriptor = getSpecialtyDescriptor(spec.code);
        return {
          id: spec.id,
          code: spec.code,
          nameAr: spec.nameAr,
          nameEn: spec.nameEn,
          category: spec.category,
          iconKey: spec.iconKey,
          descriptionAr: spec.descriptionAr,
          descriptionEn: spec.descriptionEn,
          defaultDurationMin: spec.defaultDurationMin,
          defaultFee: spec.defaultFee,
          supportsImaging: spec.supportsImaging,
          supportsVisualSimulation: spec.supportsVisualSimulation,
          formSchema: descriptor?.formSchema ?? spec.formSchemaJson,
          aiCapabilities: descriptor?.aiCapabilities ?? spec.aiCapabilitiesJson,
          sortOrder: spec.sortOrder,
          clinicActivation: {
            isEnabled: cs?.isEnabled ?? false,
            defaultConsultationFee: cs?.defaultConsultationFee ?? spec.defaultFee,
            defaultDurationMin: cs?.defaultDurationMin ?? spec.defaultDurationMin,
            legacySpecialtyId: cs?.legacySpecialtyId ?? null,
          },
          modules: (modulesBySpec.get(spec.id) ?? []).sort((a, b) => a.phaseNumber - b.phaseNumber),
        };
      });

      const versionsByModel = new Map<number, typeof modelVersions>();
      for (const v of modelVersions) {
        const arr = versionsByModel.get(v.modelId) ?? [];
        arr.push(v);
        versionsByModel.set(v.modelId, arr);
      }

      res.json({
        specialties: catalog,
        activeCount: catalog.filter((c) => c.clinicActivation.isEnabled).length,
        aiGovernanceModels: modelsList.map((m) => ({
          ...m,
          versions: versionsByModel.get(m.id) ?? [],
        })),
      });
    } catch (error) {
      console.error('GET /api/specialties/catalog error:', error);
      res.status(500).json({ error: 'تعذر تحميل كتالوج التخصصات الطبية.' });
    }
  },
);

// 2. PUT /api/specialties/clinic-activation — Enable / Disable Multiple Specialties per Clinic
const clinicActivationSchema = z.object({
  items: z
    .array(
      z.object({
        code: z.string().min(2).max(40),
        isEnabled: z.boolean(),
        defaultConsultationFee: z.coerce.number().min(0).max(1_000_000).optional(),
        defaultDurationMin: z.coerce.number().int().min(5).max(240).optional(),
      }),
    )
    .min(1, 'يرجى تحديد تخصص واحد على الأقل.'),
});

specialtyRouter.put(
  '/specialties/clinic-activation',
  requirePermission('settings:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const parsed = clinicActivationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات التفعيل غير صالحة.' });
        return;
      }

      const allMedSpecs = await db.select().from(medicalSpecialties);
      const specByCode = new Map(allMedSpecs.map((s) => [s.code, s]));

      for (const item of parsed.data.items) {
        if (!specByCode.has(item.code.trim().toUpperCase())) {
          res.status(400).json({ error: `رمز التخصص غير معروف: ${item.code}` });
          return;
        }
      }

      const currentClinicSpecs = await db
        .select()
        .from(clinicSpecialties)
        .where(eq(clinicSpecialties.tenantId, tenantId));

      // Compute projected enabled count so a clinic never ends up with 0 enabled specialties
      const projectedState = new Map<number, boolean>(
        currentClinicSpecs.map((c) => [c.medicalSpecialtyId, c.isEnabled]),
      );
      for (const item of parsed.data.items) {
        const med = specByCode.get(item.code.trim().toUpperCase())!;
        projectedState.set(med.id, item.isEnabled);
      }
      const totalEnabledAfter = Array.from(projectedState.values()).filter(Boolean).length;
      if (totalEnabledAfter === 0) {
        res.status(400).json({
          error: 'يجب الإبقاء على تخصص طبي واحد مفعل على الأقل داخل المؤسسة الطبية.',
        });
        return;
      }

      await db.transaction(async (tx) => {
        for (const item of parsed.data.items) {
          const med = specByCode.get(item.code.trim().toUpperCase())!;
          const existing = currentClinicSpecs.find((c) => c.medicalSpecialtyId === med.id);
          const nextFee =
            item.defaultConsultationFee !== undefined
              ? String(item.defaultConsultationFee)
              : existing?.defaultConsultationFee ?? med.defaultFee;
          const nextDuration =
            item.defaultDurationMin !== undefined
              ? item.defaultDurationMin
              : existing?.defaultDurationMin ?? med.defaultDurationMin;

          let legacyId = existing?.legacySpecialtyId ?? null;

          // Sync with legacy `specialties` table so doctor assignment & appointment booking work seamlessly
          if (item.isEnabled) {
            if (legacyId) {
              await tx
                .update(specialties)
                .set({ isActive: true, defaultDurationMin: nextDuration })
                .where(and(eq(specialties.id, legacyId), eq(specialties.tenantId, tenantId)));
            } else {
              const [foundLegacy] = await tx
                .select()
                .from(specialties)
                .where(and(eq(specialties.tenantId, tenantId), eq(specialties.nameEn, med.nameEn)))
                .limit(1);

              if (foundLegacy) {
                legacyId = foundLegacy.id;
                await tx
                  .update(specialties)
                  .set({ isActive: true, defaultDurationMin: nextDuration })
                  .where(eq(specialties.id, foundLegacy.id));
              } else {
                const [insertedLegacy] = await tx
                  .insert(specialties)
                  .values({
                    tenantId,
                    nameAr: med.nameAr,
                    nameEn: med.nameEn,
                    defaultDurationMin: nextDuration,
                    isActive: true,
                  })
                  .returning();
                legacyId = insertedLegacy.id;
              }
            }
          } else if (legacyId) {
            await tx
              .update(specialties)
              .set({ isActive: false })
              .where(and(eq(specialties.id, legacyId), eq(specialties.tenantId, tenantId)));
          }

          if (existing) {
            await tx
              .update(clinicSpecialties)
              .set({
                isEnabled: item.isEnabled,
                defaultConsultationFee: nextFee,
                defaultDurationMin: nextDuration,
                legacySpecialtyId: legacyId,
                activatedByUserId: ctx.userId,
                updatedAt: new Date(),
              })
              .where(and(eq(clinicSpecialties.id, existing.id), eq(clinicSpecialties.tenantId, tenantId)));
          } else {
            await tx.insert(clinicSpecialties).values({
              tenantId,
              medicalSpecialtyId: med.id,
              legacySpecialtyId: legacyId,
              isEnabled: item.isEnabled,
              defaultConsultationFee: nextFee,
              defaultDurationMin: nextDuration,
              activatedByUserId: ctx.userId,
            });
          }
        }
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'CLINIC_SPECIALTIES_UPDATED',
        entityType: 'CLINIC_SPECIALTIES',
        entityId: String(tenantId),
        metadata: { updatedCount: parsed.data.items.length, activeTotal: totalEnabledAfter },
        ipAddress: req.ip ?? null,
      });

      const enabledSpecialtyCodes = await getTenantEnabledSpecialtyCodes(tenantId);
      res.json({ ok: true, activeCount: totalEnabledAfter, enabledSpecialtyCodes });
    } catch (error) {
      console.error('PUT /api/specialties/clinic-activation error:', error);
      res.status(500).json({ error: 'تعذر تحديث إعدادات تخصصات العيادة.' });
    }
  },
);

// 3. GET /api/specialties/:code/dashboard — Independent Specialty Dashboard Scoped to Tenant
specialtyRouter.get(
  '/specialties/:code/dashboard',
  requireAnyPermission(['dashboard:read', 'emr:read']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const spec = await resolveSpecialtyByCode(req.params.code);
      if (!spec) {
        res.status(404).json({ error: 'التخصص الطبي المطلوب غير موجود.' });
        return;
      }

      const [clinicSpec] = await db
        .select()
        .from(clinicSpecialties)
        .where(
          and(
            eq(clinicSpecialties.tenantId, tenantId),
            eq(clinicSpecialties.medicalSpecialtyId, spec.id),
          ),
        )
        .limit(1);

      const canReadEmr = hasPermission(ctx.role, 'emr:read', ctx.permissions);
      const canSeeFinancialShare =
        hasPermission(ctx.role, 'staff:read', ctx.permissions) ||
        (hasPermission(ctx.role, 'finance:read', ctx.permissions) &&
          hasPermission(ctx.role, 'reports:read', ctx.permissions));

      const [examStatsRows, templateRows, studyCountRows, modulesRows] = await Promise.all([
        db
          .select({
            status: specialtyExaminations.encounterStatus,
            count: sql<number>`count(*)::int`,
            uniquePatients: sql<number>`count(distinct ${specialtyExaminations.patientId})::int`,
          })
          .from(specialtyExaminations)
          .where(
            and(
              eq(specialtyExaminations.tenantId, tenantId),
              eq(specialtyExaminations.medicalSpecialtyId, spec.id),
            ),
          )
          .groupBy(specialtyExaminations.encounterStatus),
        db
          .select({ id: specialtyTemplates.id })
          .from(specialtyTemplates)
          .where(
            and(
              eq(specialtyTemplates.medicalSpecialtyId, spec.id),
              eq(specialtyTemplates.isActive, true),
              or(isNull(specialtyTemplates.tenantId), eq(specialtyTemplates.tenantId, tenantId)),
            ),
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(imagingStudies)
          .where(
            and(
              eq(imagingStudies.tenantId, tenantId),
              eq(imagingStudies.medicalSpecialtyId, spec.id),
            ),
          ),
        db
          .select()
          .from(specialtyModules)
          .where(eq(specialtyModules.medicalSpecialtyId, spec.id)),
      ]);

      const totalExaminations = examStatsRows.reduce((acc, r) => acc + r.count, 0);
      const approvedExaminations =
        examStatsRows.find((r) => r.status === 'DOCTOR_APPROVED')?.count ?? 0;
      const draftExaminations = examStatsRows.find((r) => r.status === 'DRAFT')?.count ?? 0;

      const [distinctPatRow] = await db
        .select({
          cnt: sql<number>`count(distinct ${specialtyExaminations.patientId})::int`,
        })
        .from(specialtyExaminations)
        .where(
          and(
            eq(specialtyExaminations.tenantId, tenantId),
            eq(specialtyExaminations.medicalSpecialtyId, spec.id),
          ),
        );

      // Assigned doctors for this specialty (matching legacySpecialtyId or active clinic doctors)
      const allClinicDoctors = await db
        .select()
        .from(doctors)
        .where(and(eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt), eq(doctors.isActive, true)));

      const specialtyDoctors = clinicSpec?.legacySpecialtyId
        ? allClinicDoctors.filter((d) => d.specialtyId === clinicSpec.legacySpecialtyId)
        : [];

      const safeDoctors = (specialtyDoctors.length > 0 ? specialtyDoctors : allClinicDoctors.slice(0, 3)).map(
        (d) => ({
          id: d.id,
          fullName: d.fullName,
          qualification: d.qualification,
          experienceYears: d.experienceYears,
          consultationFee: d.consultationFee,
          revenueSharePercent: canSeeFinancialShare ? d.revenueSharePercent : '0',
          isSpecialtyDedicated:
            Boolean(clinicSpec?.legacySpecialtyId) && d.specialtyId === clinicSpec?.legacySpecialtyId,
        }),
      );

      let recentExaminations: Array<Record<string, unknown>> = [];
      if (canReadEmr) {
        const recentRows = await db
          .select({
            exam: specialtyExaminations,
            patientName: patients.fullName,
            patientMrn: patients.mrn,
            doctorName: doctors.fullName,
          })
          .from(specialtyExaminations)
          .innerJoin(patients, eq(specialtyExaminations.patientId, patients.id))
          .innerJoin(doctors, eq(specialtyExaminations.doctorId, doctors.id))
          .where(
            and(
              eq(specialtyExaminations.tenantId, tenantId),
              eq(specialtyExaminations.medicalSpecialtyId, spec.id),
            ),
          )
          .orderBy(desc(specialtyExaminations.createdAt))
          .limit(6);

        recentExaminations = recentRows.map((r) => ({
          id: r.exam.id,
          patientId: r.exam.patientId,
          patientName: r.patientName,
          patientMrn: r.patientMrn,
          doctorId: r.exam.doctorId,
          doctorName: r.doctorName,
          encounterStatus: r.exam.encounterStatus,
          chiefComplaint: r.exam.chiefComplaint,
          diagnosisText: r.exam.diagnosisText,
          reportSummaryAr: r.exam.reportSummaryAr,
          approvedAt: r.exam.approvedAt,
          createdAt: r.exam.createdAt,
        }));
      }

      res.json({
        specialty: {
          id: spec.id,
          code: spec.code,
          nameAr: spec.nameAr,
          nameEn: spec.nameEn,
          descriptionAr: spec.descriptionAr,
          descriptionEn: spec.descriptionEn,
          isEnabled: clinicSpec?.isEnabled ?? false,
          defaultConsultationFee: clinicSpec?.defaultConsultationFee ?? spec.defaultFee,
          defaultDurationMin: clinicSpec?.defaultDurationMin ?? spec.defaultDurationMin,
        },
        kpis: {
          totalExaminations,
          approvedExaminations,
          draftExaminations,
          uniquePatientsCount: distinctPatRow?.cnt ?? 0,
          assignedDoctorsCount: specialtyDoctors.length,
          templatesCount: templateRows.length,
          imagingStudiesCount: studyCountRows[0]?.count ?? 0,
        },
        doctors: safeDoctors,
        recentExaminations,
        clinicalRestricted: !canReadEmr,
        modules: modulesRows.sort((a, b) => a.phaseNumber - b.phaseNumber),
      });
    } catch (error) {
      console.error('GET /api/specialties/:code/dashboard error:', error);
      res.status(500).json({ error: 'تعذر تحميل لوحة مؤشرات التخصص.' });
    }
  },
);

// 4. GET /api/specialties/:code/templates — List System Default + Clinic Custom Examination Templates
specialtyRouter.get(
  '/specialties/:code/templates',
  requireAnyPermission(['emr:read', 'settings:read']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const spec = await resolveSpecialtyByCode(req.params.code);
      if (!spec) {
        res.status(404).json({ error: 'التخصص الطبي غير موجود.' });
        return;
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, spec.code))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي. يرجى تفعيله من إعدادات تخصصات العيادة أولاً.',
          code: 'SPECIALTY_NOT_ENABLED',
        });
        return;
      }

      const templates = await db
        .select()
        .from(specialtyTemplates)
        .where(
          and(
            eq(specialtyTemplates.medicalSpecialtyId, spec.id),
            eq(specialtyTemplates.isActive, true),
            or(isNull(specialtyTemplates.tenantId), eq(specialtyTemplates.tenantId, tenantId)),
          ),
        )
        .orderBy(desc(specialtyTemplates.isSystemDefault), desc(specialtyTemplates.createdAt));

      res.json({ templates });
    } catch (error) {
      console.error('GET /api/specialties/:code/templates error:', error);
      res.status(500).json({ error: 'تعذر تحميل قوالب الفحص التخصصية.' });
    }
  },
);

// 5. POST /api/specialties/:code/templates — Create Custom Clinic Examination Template
const createTemplateSchema = z.object({
  titleAr: z.string().min(3, 'عنوان القالب بالعربية مطلوب (3 أحرف على الأقل).').max(160),
  titleEn: z.string().min(2).max(160).optional(),
  category: z.string().min(2).max(60).default('CUSTOM_CLINIC'),
  chiefComplaintTemplate: z.string().min(3, 'نص الشكوى الرئيسية في القالب مطلوب.').max(2000),
  examinationTemplate: z.string().min(3, 'نص الفحص السريري في القالب مطلوب.').max(4000),
  assessmentTemplate: z.string().min(3, 'التقييم والتشخيص المبدئي في القالب مطلوب.').max(2000),
  planTemplate: z.string().min(3, 'الخطة العلاجية في القالب مطلوبة.').max(4000),
  structuredDefaults: z.record(z.string(), z.unknown()).optional(),
});

specialtyRouter.post(
  '/specialties/:code/templates',
  requireAnyPermission(['emr:write', 'settings:write']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const spec = await resolveSpecialtyByCode(req.params.code);
      if (!spec) {
        res.status(404).json({ error: 'التخصص الطبي غير موجود.' });
        return;
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, spec.code))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي. لا يمكن إنشاء قوالب لتخصص غير مفعل.',
          code: 'SPECIALTY_NOT_ENABLED',
        });
        return;
      }

      const parsed = createTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات القالب غير مكتملة.' });
        return;
      }

      const validatedDefaults = parsed.data.structuredDefaults
        ? validateAndSanitizeSpecialtyData(spec.code, parsed.data.structuredDefaults).sanitized
        : {};

      const [created] = await db
        .insert(specialtyTemplates)
        .values({
          tenantId,
          medicalSpecialtyId: spec.id,
          code: `CUSTOM_${spec.code}_${Date.now().toString(36).toUpperCase()}`,
          titleAr: parsed.data.titleAr.trim(),
          titleEn: (parsed.data.titleEn || parsed.data.titleAr).trim(),
          category: parsed.data.category.trim(),
          chiefComplaintTemplate: parsed.data.chiefComplaintTemplate.trim(),
          examinationTemplate: parsed.data.examinationTemplate.trim(),
          assessmentTemplate: parsed.data.assessmentTemplate.trim(),
          planTemplate: parsed.data.planTemplate.trim(),
          structuredDefaultsJson: validatedDefaults,
          isSystemDefault: false,
          isActive: true,
          createdByUserId: ctx.userId,
        })
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'SPECIALTY_TEMPLATE_CREATED',
        entityType: 'SPECIALTY_TEMPLATE',
        entityId: created.id,
        metadata: { specialtyCode: spec.code, titleAr: created.titleAr },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ template: created });
    } catch (error) {
      console.error('POST /api/specialties/:code/templates error:', error);
      res.status(500).json({ error: 'تعذر حفظ قالب الفحص المخصص.' });
    }
  },
);

// 6. DELETE /api/specialties/templates/:id — Delete Tenant-Owned Custom Template (Anti-IDOR Protected)
specialtyRouter.delete(
  '/specialties/templates/:id',
  requireAnyPermission(['emr:write', 'settings:write']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const templateId = parsePositiveInt(req.params.id);
      if (!templateId) {
        res.status(400).json({ error: 'معرف القالب غير صالح.' });
        return;
      }

      const [found] = await db
        .select()
        .from(specialtyTemplates)
        .where(eq(specialtyTemplates.id, templateId))
        .limit(1);

      if (!found || (found.tenantId !== null && found.tenantId !== tenantId)) {
        res.status(404).json({ error: 'قالب الفحص غير موجود في عيادتك.' });
        return;
      }

      if (found.isSystemDefault || found.tenantId === null) {
        res.status(400).json({ error: 'لا يمكن حذف القوالب السريرية القياسية الخاصة بالنظام.' });
        return;
      }

      await db
        .delete(specialtyTemplates)
        .where(and(eq(specialtyTemplates.id, templateId), eq(specialtyTemplates.tenantId, tenantId)));

      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/specialties/templates/:id error:', error);
      res.status(500).json({ error: 'تعذر حذف قالب الفحص.' });
    }
  },
);

// 7. GET /api/specialties/:code/examinations — List Specialty-Specific Clinical Records (Strictly emr:read)
specialtyRouter.get(
  '/specialties/:code/examinations',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const spec = await resolveSpecialtyByCode(req.params.code);
      if (!spec) {
        res.status(404).json({ error: 'التخصص الطبي غير موجود.' });
        return;
      }

      const statusFilter =
        typeof req.query.status === 'string' && req.query.status.trim() !== ''
          ? req.query.status.trim().toUpperCase()
          : null;
      const searchFilter =
        typeof req.query.search === 'string' && req.query.search.trim() !== ''
          ? req.query.search.trim()
          : null;

      let patientIdFilter: number | null = null;
      if (req.query.patientId !== undefined && req.query.patientId !== '') {
        patientIdFilter = parsePositiveInt(req.query.patientId);
        if (!patientIdFilter) {
          res.status(400).json({ error: 'معرف المريض في الفلتر غير صالح.' });
          return;
        }
        if (!(await verifyPatientInTenant(tenantId, patientIdFilter))) {
          res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
          return;
        }
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, spec.code))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي.',
          code: 'SPECIALTY_NOT_ENABLED',
        });
        return;
      }

      const conditions = [
        eq(specialtyExaminations.tenantId, tenantId),
        eq(specialtyExaminations.medicalSpecialtyId, spec.id),
      ];
      if (statusFilter && statusFilter !== 'ALL') {
        conditions.push(eq(specialtyExaminations.encounterStatus, statusFilter));
      }
      if (patientIdFilter) {
        conditions.push(eq(specialtyExaminations.patientId, patientIdFilter));
      }
      if (searchFilter) {
        conditions.push(
          or(
            ilike(patients.fullName, `%${searchFilter}%`),
            ilike(patients.mrn, `%${searchFilter}%`),
            ilike(specialtyExaminations.diagnosisText, `%${searchFilter}%`),
            ilike(specialtyExaminations.chiefComplaint, `%${searchFilter}%`),
          )!,
        );
      }

      const rows = await db
        .select({
          exam: specialtyExaminations,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          patientGender: patients.gender,
          patientDob: patients.dateOfBirth,
          doctorName: doctors.fullName,
          doctorQualification: doctors.qualification,
        })
        .from(specialtyExaminations)
        .innerJoin(patients, eq(specialtyExaminations.patientId, patients.id))
        .innerJoin(doctors, eq(specialtyExaminations.doctorId, doctors.id))
        .where(and(...conditions))
        .orderBy(desc(specialtyExaminations.createdAt))
        .limit(100);

      res.json({
        examinations: rows.map((r) => ({
          ...r.exam,
          specialtyCode: spec.code,
          specialtyNameAr: spec.nameAr,
          specialtyNameEn: spec.nameEn,
          patientName: r.patientName,
          patientMrn: r.patientMrn,
          patientGender: r.patientGender,
          patientDob: r.patientDob,
          doctorName: r.doctorName,
          doctorQualification: r.doctorQualification,
        })),
      });
    } catch (error) {
      console.error('GET /api/specialties/:code/examinations error:', error);
      res.status(500).json({ error: 'تعذر تحميل السجلات السريرية التخصصية.' });
    }
  },
);

// 8. POST /api/specialties/:code/examinations — Create Specialty Examination & Optional Unified EMR Approval
const createExaminationSchema = z.object({
  patientId: z.coerce.number().int().positive('يرجى اختيار المريض.'),
  doctorId: z.coerce.number().int().positive('يرجى اختيار الطبيب الفاحص.'),
  visitId: z.coerce.number().int().positive().nullable().optional(),
  templateId: z.coerce.number().int().positive().nullable().optional(),
  chiefComplaint: z.string().min(3, 'الشكوى الرئيسية مطلوبة.').max(2000),
  clinicalExamination: z.string().min(3, 'نتائج الفحص السريري التخصصي مطلوبة.').max(5000),
  clinicalAssessment: z.string().max(3000).optional().default(''),
  diagnosisCode: z.string().max(32).optional().default(''),
  diagnosisText: z.string().min(2, 'التشخيص السريري مطلوب.').max(1000),
  treatmentPlan: z.string().min(3, 'الخطة العلاجية مطلوبة.').max(5000),
  clinicalNotes: z.string().max(4000).optional().default(''),
  structuredData: z.record(z.string(), z.unknown()).default({}),
  approveNow: z.boolean().optional().default(false),
});

specialtyRouter.post(
  '/specialties/:code/examinations',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const spec = await resolveSpecialtyByCode(req.params.code);
      if (!spec) {
        res.status(404).json({ error: 'التخصص الطبي غير موجود.' });
        return;
      }

      const parsed = createExaminationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الفحص التخصصي غير صالحة.' });
        return;
      }

      const data = parsed.data;

      // Strict Multi-Tenant FK Ownership Verification (Anti-IDOR -> 404)
      const [patientOk, doctorOk, visitOk] = await Promise.all([
        verifyPatientInTenant(tenantId, data.patientId),
        verifyDoctorInTenant(tenantId, data.doctorId),
        verifyVisitInTenant(tenantId, data.visitId ?? null, data.patientId),
      ]);

      if (!patientOk || !doctorOk || !visitOk) {
        res.status(404).json({ error: 'المريض أو الطبيب أو الزيارة المرتبطة غير موجودة في عيادتك.' });
        return;
      }

      if (data.templateId) {
        const [tpl] = await db
          .select()
          .from(specialtyTemplates)
          .where(
            and(
              eq(specialtyTemplates.id, data.templateId),
              eq(specialtyTemplates.medicalSpecialtyId, spec.id),
              or(isNull(specialtyTemplates.tenantId), eq(specialtyTemplates.tenantId, tenantId)),
            ),
          )
          .limit(1);
        if (!tpl) {
          res.status(404).json({ error: 'قالب الفحص المرجعي غير موجود في عيادتك.' });
          return;
        }
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, spec.code))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي. لا يمكن تسجيل كشف سريري لتخصص غير مفعل.',
          code: 'SPECIALTY_NOT_ENABLED',
        });
        return;
      }

      // Validate structured specialty clinical fields
      const formValidation = validateAndSanitizeSpecialtyData(spec.code, data.structuredData);
      if (!formValidation.ok) {
        res.status(400).json({
          error: formValidation.errors[0],
          errors: formValidation.errors,
        });
        return;
      }

      const summaryAr = buildSpecialtyStructuredReportLines(
        spec.code,
        formValidation.sanitized,
        'ar',
      ).join(' | ');
      const summaryEn = buildSpecialtyStructuredReportLines(
        spec.code,
        formValidation.sanitized,
        'en',
      ).join(' | ');

      const created = await db.transaction(async (tx) => {
        let linkedVisitId = data.visitId ?? null;
        let linkedEmrRecordId: number | null = null;

        if (data.approveNow) {
          if (!linkedVisitId) {
            const [visit] = await tx
              .insert(medicalVisits)
              .values({
                tenantId,
                patientId: data.patientId,
                doctorId: data.doctorId,
                chiefComplaint: `[${spec.nameAr}] ${data.chiefComplaint.trim()}`,
                status: 'COMPLETED',
                createdByUserId: ctx.userId,
              })
              .returning();
            linkedVisitId = visit.id;
          }

          const combinedClinicalNotes = [
            summaryAr ? `القياسات التخصصية (${spec.nameAr}): ${summaryAr}` : '',
            data.clinicalNotes.trim(),
          ]
            .filter(Boolean)
            .join('\n');

          const [record] = await tx
            .insert(medicalRecords)
            .values({
              tenantId,
              visitId: linkedVisitId,
              patientId: data.patientId,
              doctorId: data.doctorId,
              chiefComplaint: data.chiefComplaint.trim(),
              clinicalExamination: data.clinicalExamination.trim(),
              treatmentPlan: data.treatmentPlan.trim(),
              medicalNotes: combinedClinicalNotes || null,
              followUpNotes: data.clinicalAssessment.trim() || null,
              changeHistoryJson: [
                {
                  editedBy: ctx.fullName,
                  editedAt: new Date().toISOString(),
                  summary: `اعتماد فحص تخصصي (${spec.nameAr}) ومزامنته بالسجل الطبي الموحد`,
                },
              ],
              lastEditedByUserId: ctx.userId,
            })
            .returning();
          linkedEmrRecordId = record.id;

          await tx.insert(diagnoses).values({
            tenantId,
            visitId: linkedVisitId,
            patientId: data.patientId,
            icdCode: data.diagnosisCode.trim() || null,
            diagnosisText: data.diagnosisText.trim(),
            diagnosisType: 'PRIMARY',
          });
        }

        const [exam] = await tx
          .insert(specialtyExaminations)
          .values({
            tenantId,
            medicalSpecialtyId: spec.id,
            patientId: data.patientId,
            doctorId: data.doctorId,
            visitId: linkedVisitId,
            templateId: data.templateId ?? null,
            encounterStatus: data.approveNow ? 'DOCTOR_APPROVED' : 'DRAFT',
            chiefComplaint: data.chiefComplaint.trim(),
            clinicalExamination: data.clinicalExamination.trim(),
            clinicalAssessment: data.clinicalAssessment.trim() || null,
            diagnosisCode: data.diagnosisCode.trim() || null,
            diagnosisText: data.diagnosisText.trim(),
            treatmentPlan: data.treatmentPlan.trim(),
            clinicalNotes: data.clinicalNotes.trim() || null,
            structuredDataJson: formValidation.sanitized,
            reportSummaryAr: summaryAr || null,
            reportSummaryEn: summaryEn || null,
            createdByUserId: ctx.userId,
            approvedByDoctorId: data.approveNow ? data.doctorId : null,
            approvedAt: data.approveNow ? new Date() : null,
          })
          .returning();

        if (data.approveNow) {
          await tx.insert(doctorApprovals).values({
            tenantId,
            patientId: data.patientId,
            doctorId: data.doctorId,
            entityType: 'SPECIALTY_EXAMINATION',
            entityId: exam.id,
            approvalStatus: 'APPROVED',
            clinicalAttestation: `اعتماد الطبيب الفاحص لتقرير تخصص ${spec.nameAr} وحفظه في السجل الطبي.`,
            finalEmrRecordId: linkedEmrRecordId,
          });
        }

        return exam;
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: data.approveNow ? 'SPECIALTY_EXAM_CREATED_APPROVED' : 'SPECIALTY_EXAM_DRAFT_CREATED',
        entityType: 'SPECIALTY_EXAMINATION',
        entityId: created.id,
        metadata: { specialtyCode: spec.code, patientId: data.patientId },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ examination: created });
    } catch (error) {
      console.error('POST /api/specialties/:code/examinations error:', error);
      res.status(500).json({ error: 'تعذر حفظ الفحص السريري التخصصي.' });
    }
  },
);

// 9. GET /api/specialties/examinations/:id — Detailed Specialty Examination + Linked Images/Attachments
specialtyRouter.get(
  '/specialties/examinations/:id',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const examId = parsePositiveInt(req.params.id);
      if (!examId) {
        res.status(400).json({ error: 'معرف الفحص التخصصي غير صالح.' });
        return;
      }

      const rows = await db
        .select({
          exam: specialtyExaminations,
          specCode: medicalSpecialties.code,
          specNameAr: medicalSpecialties.nameAr,
          specNameEn: medicalSpecialties.nameEn,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          patientPhone: patients.phone,
          patientDob: patients.dateOfBirth,
          patientGender: patients.gender,
          doctorName: doctors.fullName,
          doctorQualification: doctors.qualification,
        })
        .from(specialtyExaminations)
        .innerJoin(medicalSpecialties, eq(specialtyExaminations.medicalSpecialtyId, medicalSpecialties.id))
        .innerJoin(patients, eq(specialtyExaminations.patientId, patients.id))
        .innerJoin(doctors, eq(specialtyExaminations.doctorId, doctors.id))
        .where(
          and(
            eq(specialtyExaminations.id, examId),
            eq(specialtyExaminations.tenantId, tenantId),
          ),
        )
        .limit(1);

      const found = rows[0];
      if (!found) {
        res.status(404).json({ error: 'الفحص التخصصي المطلوب غير موجود في هذه العيادة.' });
        return;
      }

      const [patientAttachments, studies, approvals] = await Promise.all([
        db
          .select()
          .from(attachments)
          .where(
            and(
              eq(attachments.tenantId, tenantId),
              eq(attachments.patientId, found.exam.patientId),
            ),
          )
          .orderBy(desc(attachments.createdAt))
          .limit(20),
        db
          .select()
          .from(imagingStudies)
          .where(
            and(
              eq(imagingStudies.tenantId, tenantId),
              eq(imagingStudies.patientId, found.exam.patientId),
            ),
          )
          .orderBy(desc(imagingStudies.createdAt))
          .limit(20),
        db
          .select()
          .from(doctorApprovals)
          .where(
            and(
              eq(doctorApprovals.tenantId, tenantId),
              eq(doctorApprovals.entityType, 'SPECIALTY_EXAMINATION'),
              eq(doctorApprovals.entityId, examId),
            ),
          ),
      ]);

      res.json({
        examination: {
          ...found.exam,
          specialtyCode: found.specCode,
          specialtyNameAr: found.specNameAr,
          specialtyNameEn: found.specNameEn,
          patientName: found.patientName,
          patientMrn: found.patientMrn,
          patientPhone: found.patientPhone,
          patientDob: found.patientDob,
          patientGender: found.patientGender,
          doctorName: found.doctorName,
          doctorQualification: found.doctorQualification,
        },
        attachments: patientAttachments,
        imagingStudies: studies,
        approvals,
      });
    } catch (error) {
      console.error('GET /api/specialties/examinations/:id error:', error);
      res.status(500).json({ error: 'تعذر تحميل تفاصيل الفحص التخصصي.' });
    }
  },
);

// 10. PUT /api/specialties/examinations/:id — Update / Amend Specialty Examination (Anti-IDOR Protected)
const updateExaminationSchema = z.object({
  doctorId: z.coerce.number().int().positive().optional(),
  chiefComplaint: z.string().min(3).max(2000).optional(),
  clinicalExamination: z.string().min(3).max(5000).optional(),
  clinicalAssessment: z.string().max(3000).optional(),
  diagnosisCode: z.string().max(32).optional(),
  diagnosisText: z.string().min(2).max(1000).optional(),
  treatmentPlan: z.string().min(3).max(5000).optional(),
  clinicalNotes: z.string().max(4000).optional(),
  structuredData: z.record(z.string(), z.unknown()).optional(),
});

specialtyRouter.put(
  '/specialties/examinations/:id',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const examId = parsePositiveInt(req.params.id);
      if (!examId) {
        res.status(400).json({ error: 'معرف الفحص التخصصي غير صالح.' });
        return;
      }

      const [existingRow] = await db
        .select({
          exam: specialtyExaminations,
          specCode: medicalSpecialties.code,
        })
        .from(specialtyExaminations)
        .innerJoin(medicalSpecialties, eq(specialtyExaminations.medicalSpecialtyId, medicalSpecialties.id))
        .where(
          and(
            eq(specialtyExaminations.id, examId),
            eq(specialtyExaminations.tenantId, tenantId),
          ),
        )
        .limit(1);

      if (!existingRow) {
        res.status(404).json({ error: 'الفحص التخصصي غير موجود في هذه العيادة.' });
        return;
      }

      const parsed = updateExaminationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات التعديل غير صالحة.' });
        return;
      }

      if (parsed.data.doctorId && !(await verifyDoctorInTenant(tenantId, parsed.data.doctorId))) {
        res.status(404).json({ error: 'الطبيب المحدد غير موجود في عيادتك.' });
        return;
      }

      let nextStructured = existingRow.exam.structuredDataJson;
      let nextSummaryAr = existingRow.exam.reportSummaryAr;
      let nextSummaryEn = existingRow.exam.reportSummaryEn;

      if (parsed.data.structuredData !== undefined) {
        const validated = validateAndSanitizeSpecialtyData(
          existingRow.specCode,
          parsed.data.structuredData,
        );
        if (!validated.ok) {
          res.status(400).json({ error: validated.errors[0], errors: validated.errors });
          return;
        }
        nextStructured = validated.sanitized;
        nextSummaryAr =
          buildSpecialtyStructuredReportLines(existingRow.specCode, nextStructured, 'ar').join(' | ') ||
          null;
        nextSummaryEn =
          buildSpecialtyStructuredReportLines(existingRow.specCode, nextStructured, 'en').join(' | ') ||
          null;
      }

      const nextStatus =
        existingRow.exam.encounterStatus === 'DOCTOR_APPROVED'
          ? 'AMENDED'
          : existingRow.exam.encounterStatus;

      const [updated] = await db
        .update(specialtyExaminations)
        .set({
          doctorId: parsed.data.doctorId ?? existingRow.exam.doctorId,
          chiefComplaint: parsed.data.chiefComplaint?.trim() ?? existingRow.exam.chiefComplaint,
          clinicalExamination:
            parsed.data.clinicalExamination?.trim() ?? existingRow.exam.clinicalExamination,
          clinicalAssessment:
            parsed.data.clinicalAssessment !== undefined
              ? parsed.data.clinicalAssessment.trim() || null
              : existingRow.exam.clinicalAssessment,
          diagnosisCode:
            parsed.data.diagnosisCode !== undefined
              ? parsed.data.diagnosisCode.trim() || null
              : existingRow.exam.diagnosisCode,
          diagnosisText: parsed.data.diagnosisText?.trim() ?? existingRow.exam.diagnosisText,
          treatmentPlan: parsed.data.treatmentPlan?.trim() ?? existingRow.exam.treatmentPlan,
          clinicalNotes:
            parsed.data.clinicalNotes !== undefined
              ? parsed.data.clinicalNotes.trim() || null
              : existingRow.exam.clinicalNotes,
          structuredDataJson: nextStructured,
          reportSummaryAr: nextSummaryAr,
          reportSummaryEn: nextSummaryEn,
          encounterStatus: nextStatus,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(specialtyExaminations.id, examId),
            eq(specialtyExaminations.tenantId, tenantId),
          ),
        )
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'SPECIALTY_EXAM_UPDATED',
        entityType: 'SPECIALTY_EXAMINATION',
        entityId: examId,
        ipAddress: req.ip ?? null,
      });

      res.json({ examination: updated });
    } catch (error) {
      console.error('PUT /api/specialties/examinations/:id error:', error);
      res.status(500).json({ error: 'تعذر تحديث الفحص التخصصي.' });
    }
  },
);

// 11. POST /api/specialties/examinations/:id/approve — Mandatory Physician Sign-Off & Unified EMR Sync
specialtyRouter.post(
  '/specialties/examinations/:id/approve',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const examId = parsePositiveInt(req.params.id);
      if (!examId) {
        res.status(400).json({ error: 'معرف الفحص التخصصي غير صالح.' });
        return;
      }

      const [existingRow] = await db
        .select({
          exam: specialtyExaminations,
          specNameAr: medicalSpecialties.nameAr,
        })
        .from(specialtyExaminations)
        .innerJoin(medicalSpecialties, eq(specialtyExaminations.medicalSpecialtyId, medicalSpecialties.id))
        .where(
          and(
            eq(specialtyExaminations.id, examId),
            eq(specialtyExaminations.tenantId, tenantId),
          ),
        )
        .limit(1);

      if (!existingRow) {
        res.status(404).json({ error: 'الفحص التخصصي غير موجود في هذه العيادة.' });
        return;
      }

      const attestation =
        typeof req.body?.clinicalAttestation === 'string' && req.body.clinicalAttestation.trim().length >= 3
          ? req.body.clinicalAttestation.trim().slice(0, 1000)
          : `تمت المراجعة والاعتماد الطبي النهائي لتقرير ${existingRow.specNameAr}.`;

      const approved = await db.transaction(async (tx) => {
        let visitId = existingRow.exam.visitId;
        let emrRecordId: number | null = null;

        if (!visitId) {
          const [newVisit] = await tx
            .insert(medicalVisits)
            .values({
              tenantId,
              patientId: existingRow.exam.patientId,
              doctorId: existingRow.exam.doctorId,
              chiefComplaint: `[${existingRow.specNameAr}] ${existingRow.exam.chiefComplaint}`,
              status: 'COMPLETED',
              createdByUserId: ctx.userId,
            })
            .returning();
          visitId = newVisit.id;

          const [newRecord] = await tx
            .insert(medicalRecords)
            .values({
              tenantId,
              visitId: newVisit.id,
              patientId: existingRow.exam.patientId,
              doctorId: existingRow.exam.doctorId,
              chiefComplaint: existingRow.exam.chiefComplaint,
              clinicalExamination: existingRow.exam.clinicalExamination,
              treatmentPlan: existingRow.exam.treatmentPlan,
              medicalNotes: [
                existingRow.exam.reportSummaryAr
                  ? `القياسات التخصصية (${existingRow.specNameAr}): ${existingRow.exam.reportSummaryAr}`
                  : '',
                existingRow.exam.clinicalNotes ?? '',
              ]
                .filter(Boolean)
                .join('\n'),
              followUpNotes: existingRow.exam.clinicalAssessment,
              changeHistoryJson: [
                {
                  editedBy: ctx.fullName,
                  editedAt: new Date().toISOString(),
                  summary: `اعتماد الطبيب لتقرير تخصص ${existingRow.specNameAr}`,
                },
              ],
              lastEditedByUserId: ctx.userId,
            })
            .returning();
          emrRecordId = newRecord.id;

          await tx.insert(diagnoses).values({
            tenantId,
            visitId: newVisit.id,
            patientId: existingRow.exam.patientId,
            icdCode: existingRow.exam.diagnosisCode,
            diagnosisText: existingRow.exam.diagnosisText,
            diagnosisType: 'PRIMARY',
          });
        }

        const [updatedExam] = await tx
          .update(specialtyExaminations)
          .set({
            visitId,
            encounterStatus: 'DOCTOR_APPROVED',
            approvedByDoctorId: existingRow.exam.doctorId,
            approvedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(specialtyExaminations.id, examId),
              eq(specialtyExaminations.tenantId, tenantId),
            ),
          )
          .returning();

        await tx.insert(doctorApprovals).values({
          tenantId,
          patientId: existingRow.exam.patientId,
          doctorId: existingRow.exam.doctorId,
          entityType: 'SPECIALTY_EXAMINATION',
          entityId: examId,
          approvalStatus: 'APPROVED',
          clinicalAttestation: attestation,
          finalEmrRecordId: emrRecordId,
        });

        return { updatedExam, visitId, emrRecordId };
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'SPECIALTY_EXAM_DOCTOR_APPROVED',
        entityType: 'SPECIALTY_EXAMINATION',
        entityId: examId,
        ipAddress: req.ip ?? null,
      });

      res.json({
        examination: approved.updatedExam,
        visitId: approved.visitId,
        emrRecordId: approved.emrRecordId,
      });
    } catch (error) {
      console.error('POST /api/specialties/examinations/:id/approve error:', error);
      res.status(500).json({ error: 'تعذر اعتماد التقرير التخصصي.' });
    }
  },
);

// 12. GET /api/patients/:id/specialty-records — Cross-Specialty Clinical Timeline for a Patient
specialtyRouter.get(
  '/patients/:id/specialty-records',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const patientId = parsePositiveInt(req.params.id);
      if (!patientId) {
        res.status(400).json({ error: 'معرف المريض غير صالح.' });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      const [records, studies, images] = await Promise.all([
        db
          .select({
            exam: specialtyExaminations,
            specialtyCode: medicalSpecialties.code,
            specialtyNameAr: medicalSpecialties.nameAr,
            specialtyNameEn: medicalSpecialties.nameEn,
            doctorName: doctors.fullName,
          })
          .from(specialtyExaminations)
          .innerJoin(medicalSpecialties, eq(specialtyExaminations.medicalSpecialtyId, medicalSpecialties.id))
          .innerJoin(doctors, eq(specialtyExaminations.doctorId, doctors.id))
          .where(
            and(
              eq(specialtyExaminations.tenantId, tenantId),
              eq(specialtyExaminations.patientId, patientId),
            ),
          )
          .orderBy(desc(specialtyExaminations.createdAt)),
        db
          .select()
          .from(imagingStudies)
          .where(
            and(
              eq(imagingStudies.tenantId, tenantId),
              eq(imagingStudies.patientId, patientId),
            ),
          )
          .orderBy(desc(imagingStudies.createdAt)),
        db
          .select({
            id: medicalImages.id,
            studyId: medicalImages.studyId,
            imageCategory: medicalImages.imageCategory,
            fileName: medicalImages.fileName,
            mimeType: medicalImages.mimeType,
            qualityPassed: medicalImages.qualityPassed,
            isOriginal: medicalImages.isOriginal,
            createdAt: medicalImages.createdAt,
          })
          .from(medicalImages)
          .where(
            and(
              eq(medicalImages.tenantId, tenantId),
              eq(medicalImages.patientId, patientId),
            ),
          )
          .orderBy(desc(medicalImages.createdAt)),
      ]);

      res.json({
        specialtyExaminations: records.map((r) => ({
          ...r.exam,
          specialtyCode: r.specialtyCode,
          specialtyNameAr: r.specialtyNameAr,
          specialtyNameEn: r.specialtyNameEn,
          doctorName: r.doctorName,
        })),
        imagingStudies: studies,
        medicalImages: images,
      });
    } catch (error) {
      console.error('GET /api/patients/:id/specialty-records error:', error);
      res.status(500).json({ error: 'تعذر تحميل السجلات التخصصية للمريض.' });
    }
  },
);
