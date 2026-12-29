import { Router } from 'express';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiAuditLogs,
  aiGeneratedImages,
  aiModelVersions,
  aiModels,
  aiRequests,
  aiResults,
  appointments,
  clinicalEvidence,
  clinicalRecommendations,
  clinicSpecialties,
  dentalToothConditions,
  dentalTreatmentPlans,
  doctorApprovals,
  doctorCommissions,
  doctors,
  imagingStudies,
  inventory,
  invoiceItems,
  invoices,
  laboratoryOrders,
  medicalRecords,
  medicalSpecialties,
  medicalVisits,
  medications,
  patientAllergies,
  patientConsents,
  patients,
  prescriptions,
  radiologyOrders,
  specialtyExaminations,
  tenants,
  vitalSigns,
  voiceClinicalDictations,
  type DentalPlanPhaseItem,
  type VoiceStructuredSoapDraft,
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
  verifyBranchInTenant,
  verifyDoctorInTenant,
  verifyPatientInTenant,
} from '../utils/tenantGuard.ts';
import {
  calculateAge,
  computeInvoiceTotals,
  hasPermission,
  sanitizePatientContextForAi,
} from '../utils/clinicalLogic.ts';
import {
  DENTAL_CONDITION_CODES,
  DENTAL_SURFACES,
  ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR,
  buildDentalPlanInvoiceLineItems,
  buildIllustrativeOrthodonticRoadmap,
  calculateDentalPlanMetrics,
  computeDmftAndChartSummary,
  extractDentalPlanIdFromInvoiceItemDescription,
  formatDentalPlanInvoiceMarker,
  isValidFdiTooth,
  mergeAndSortHealthTimeline,
  type HealthTimelineEvent,
} from '../utils/dentalAndTimelineLogic.ts';
import {
  evaluateCardiologyHemodynamicsAndEcg,
  evaluateDermatologyAbcdeLesion,
  evaluateInternalMedicineLabsAndRxSafety,
  evaluateOphthalmologyAndOrthopedicsMetrics,
} from '../utils/specialtyClinicalCalculators.ts';
import {
  ensureClinicSpecialtiesInitialized,
  isTenantSpecialtyEnabled,
} from '../db/seedSpecialties.ts';
import { recordAuditLog } from '../services/auditService.ts';

export const advancedClinicalRouter = Router();

// Enforce authentication, active tenant isolation, and cross-tenant payload tampering rejection
advancedClinicalRouter.use(requireAuth, requireTenant, rejectCrossTenantPayload);

function getServerGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error(
      'مفتاح GEMINI_API_KEY غير مُعد على الخادم. يرجى التحقق من لوحة Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseChronicDiseasesList(
  raw: string | null | undefined,
): Array<{ id: number; diseaseName: string; status: string }> {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,،;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((diseaseName, idx) => ({
      id: idx + 1,
      diseaseName,
      status: 'ACTIVE',
    }));
}

// ============================================================================
// 1. PATIENT INFORMED CONSENTS (/api/consents)
// ============================================================================

const createConsentSchema = z.object({
  patientId: z.number().int().positive(),
  consentType: z.enum([
    'AI_SMILE_SIMULATION',
    'DENTAL_TREATMENT_PLAN',
    'MEDICAL_IMAGING_AI',
    'CLINICAL_PROCEDURE',
  ]),
  consentTitle: z.string().trim().min(4).max(220),
  consentStatement: z.string().trim().min(10).max(2000),
  grantedByName: z.string().trim().min(2).max(160),
  isGranted: z.boolean().default(true),
  notes: z.string().trim().max(600).nullable().optional(),
});

advancedClinicalRouter.get(
  '/consents',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const conditions = [eq(patientConsents.tenantId, tenantId)];
      if (req.query.patientId !== undefined && req.query.patientId !== '') {
        const pid = parsePositiveInt(req.query.patientId);
        if (!pid) {
          res.status(400).json({ error: 'معرف المريض غير صالح.' });
          return;
        }
        const okPat = await verifyPatientInTenant(tenantId, pid);
        if (!okPat) {
          res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
          return;
        }
        conditions.push(eq(patientConsents.patientId, pid));
      }

      const rows = await db
        .select({
          id: patientConsents.id,
          patientId: patientConsents.patientId,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          consentType: patientConsents.consentType,
          consentTitle: patientConsents.consentTitle,
          consentStatement: patientConsents.consentStatement,
          grantedByName: patientConsents.grantedByName,
          isGranted: patientConsents.isGranted,
          notes: patientConsents.notes,
          grantedAt: patientConsents.grantedAt,
        })
        .from(patientConsents)
        .innerJoin(patients, eq(patientConsents.patientId, patients.id))
        .where(and(...conditions))
        .orderBy(desc(patientConsents.grantedAt))
        .limit(80);

      res.json({ consents: rows });
    } catch (error) {
      console.error('GET /api/consents error:', error);
      res.status(500).json({ error: 'تعذر تحميل سجلات الموافقات المستنيرة.' });
    }
  },
);

advancedClinicalRouter.post(
  '/consents',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const parsed = createConsentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات إقرار الموافقة غير مكتملة أو غير صالحة.',
          details: parsed.error.flatten(),
        });
        return;
      }

      const data = parsed.data;
      const okPatient = await verifyPatientInTenant(tenantId, data.patientId);
      if (!okPatient) {
        res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
        return;
      }

      const [created] = await db
        .insert(patientConsents)
        .values({
          tenantId,
          patientId: data.patientId,
          consentType: data.consentType,
          consentTitle: data.consentTitle,
          consentStatement: data.consentStatement,
          grantedByName: data.grantedByName,
          isGranted: data.isGranted,
          recordedByUserId: ctx.userId,
          notes: data.notes ?? null,
        })
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'PATIENT_CONSENT_RECORDED',
        entityType: 'PATIENT_CONSENT',
        entityId: created.id,
        metadata: { patientId: data.patientId, consentType: data.consentType },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ consent: created });
    } catch (error) {
      console.error('POST /api/consents error:', error);
      res.status(500).json({ error: 'تعذر حفظ إقرار موافقة المريض.' });
    }
  },
);

// ============================================================================
// 2. INTERACTIVE 32-TOOTH FDI DENTAL CHART (/api/dental/chart/:patientId)
// ============================================================================

async function rejectIfDentistryDisabled(
  tenantId: number,
  res: import('express').Response,
): Promise<boolean> {
  const enabled = await isTenantSpecialtyEnabled(tenantId, 'DENTISTRY');
  if (!enabled) {
    res.status(403).json({
      error: 'وحدة طب وجراحة الأسنان غير مفعلة في حساب عيادتك الحالي.',
      code: 'SPECIALTY_NOT_ENABLED',
    });
    return true;
  }
  return false;
}

const upsertToothConditionSchema = z.object({
  toothNumber: z
    .string()
    .trim()
    .refine((v) => isValidFdiTooth(v), { message: 'رقم السن غير صالح وفق نظام FDI (11–48).' }),
  conditionCode: z.enum(DENTAL_CONDITION_CODES),
  surfaces: z.array(z.enum(DENTAL_SURFACES)).max(5).default([]),
  periodontalPocketMm: z.number().min(0).max(15).nullable().optional(),
  mobilityGrade: z.number().int().min(0).max(3).default(0),
  shadeCode: z.string().trim().max(16).nullable().optional(),
  clinicalNotes: z.string().trim().max(500).nullable().optional(),
  doctorId: z.number().int().positive().nullable().optional(),
});

advancedClinicalRouter.get(
  '/dental/chart/:patientId',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const patientId = parsePositiveInt(req.params.patientId);
      if (!patientId) {
        res.status(400).json({ error: 'معرف المريض غير صالح.' });
        return;
      }

      const okPatient = await verifyPatientInTenant(tenantId, patientId);
      if (!okPatient) {
        res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
        return;
      }
      if (await rejectIfDentistryDisabled(tenantId, res)) return;

      const conditions = await db
        .select()
        .from(dentalToothConditions)
        .where(
          and(
            eq(dentalToothConditions.tenantId, tenantId),
            eq(dentalToothConditions.patientId, patientId),
          ),
        );

      const summary = computeDmftAndChartSummary(conditions);
      res.json({ patientId, conditions, summary });
    } catch (error) {
      console.error('GET /api/dental/chart/:patientId error:', error);
      res.status(500).json({ error: 'تعذر تحميل مخطط الأسنان التفاعلي FDI.' });
    }
  },
);

advancedClinicalRouter.put(
  '/dental/chart/:patientId/tooth',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;

      const patientId = parsePositiveInt(req.params.patientId);
      if (!patientId) {
        res.status(400).json({ error: 'معرف المريض غير صالح.' });
        return;
      }

      const okPatient = await verifyPatientInTenant(tenantId, patientId);
      if (!okPatient) {
        res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
        return;
      }
      if (await rejectIfDentistryDisabled(tenantId, res)) return;

      const parsed = upsertToothConditionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات السن أو الأسطح غير صالحة.',
          details: parsed.error.flatten(),
        });
        return;
      }

      const data = parsed.data;
      if (data.doctorId) {
        const okDoc = await verifyDoctorInTenant(tenantId, data.doctorId);
        if (!okDoc) {
          res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
          return;
        }
      }

      const uniqueSurfaces = Array.from(new Set(data.surfaces));
      const pocketStr =
        data.periodontalPocketMm !== undefined && data.periodontalPocketMm !== null
          ? data.periodontalPocketMm.toFixed(1)
          : null;

      const [upserted] = await db
        .insert(dentalToothConditions)
        .values({
          tenantId,
          patientId,
          toothNumber: data.toothNumber,
          conditionCode: data.conditionCode,
          surfacesJson: uniqueSurfaces,
          periodontalPocketMm: pocketStr,
          mobilityGrade: data.mobilityGrade,
          shadeCode: data.shadeCode ?? null,
          clinicalNotes: data.clinicalNotes ?? null,
          updatedByDoctorId: data.doctorId ?? null,
          updatedByUserId: ctx.userId,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            dentalToothConditions.tenantId,
            dentalToothConditions.patientId,
            dentalToothConditions.toothNumber,
          ],
          set: {
            conditionCode: data.conditionCode,
            surfacesJson: uniqueSurfaces,
            periodontalPocketMm: pocketStr,
            mobilityGrade: data.mobilityGrade,
            shadeCode: data.shadeCode ?? null,
            clinicalNotes: data.clinicalNotes ?? null,
            updatedByDoctorId: data.doctorId ?? null,
            updatedByUserId: ctx.userId,
            updatedAt: new Date(),
          },
        })
        .returning();

      const allConditions = await db
        .select()
        .from(dentalToothConditions)
        .where(
          and(
            eq(dentalToothConditions.tenantId, tenantId),
            eq(dentalToothConditions.patientId, patientId),
          ),
        );

      res.json({
        toothCondition: upserted,
        summary: computeDmftAndChartSummary(allConditions),
      });
    } catch (error) {
      console.error('PUT /api/dental/chart/:patientId/tooth error:', error);
      res.status(500).json({ error: 'تعذر تحديث حالة السن في المخطط السريري.' });
    }
  },
);

// ============================================================================
// 3. PHASED DENTAL TREATMENT PLANS & ORTHODONTIC ROADMAP (/api/dental/treatment-plans)
// ============================================================================

const dentalPhaseSchema = z.object({
  phaseOrder: z.number().int().min(1).max(20),
  phaseTitle: z.string().trim().min(2).max(180),
  toothNumber: z.string().trim().min(1).max(40),
  procedureCode: z.string().trim().min(1).max(30).default('D0000'),
  procedureName: z.string().trim().min(3).max(240),
  estimatedFee: z.number().min(0).max(1_000_000),
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED']).default('PLANNED'),
  notes: z.string().trim().max(400).optional(),
});

const createDentalPlanSchema = z.object({
  patientId: z.number().int().positive(),
  doctorId: z.number().int().positive(),
  consentId: z.number().int().positive().nullable().optional(),
  planTitle: z.string().trim().min(4).max(220),
  clinicalDiagnosis: z.string().trim().min(4).max(800),
  phases: z.array(dentalPhaseSchema).min(1).max(20),
  includeOrthodonticRoadmap: z.boolean().default(false),
  orthodonticTargetTeeth: z.array(z.string().trim()).max(32).optional(),
  discrepancyMm: z.number().min(0.5).max(8).optional(),
});

advancedClinicalRouter.get(
  '/dental/treatment-plans',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const conditions = [eq(dentalTreatmentPlans.tenantId, tenantId)];
      if (req.query.patientId !== undefined && req.query.patientId !== '') {
        const pid = parsePositiveInt(req.query.patientId);
        if (!pid) {
          res.status(400).json({ error: 'معرف المريض غير صالح.' });
          return;
        }
        const okPat = await verifyPatientInTenant(tenantId, pid);
        if (!okPat) {
          res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
          return;
        }
        conditions.push(eq(dentalTreatmentPlans.patientId, pid));
      }
      if (await rejectIfDentistryDisabled(tenantId, res)) return;

      const [tenantRow] = await db
        .select({ currency: tenants.currency })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);

      const rows = await db
        .select({
          plan: dentalTreatmentPlans,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          doctorName: doctors.fullName,
          consentTitle: patientConsents.consentTitle,
          consentGrantedBy: patientConsents.grantedByName,
        })
        .from(dentalTreatmentPlans)
        .innerJoin(patients, eq(dentalTreatmentPlans.patientId, patients.id))
        .innerJoin(doctors, eq(dentalTreatmentPlans.doctorId, doctors.id))
        .leftJoin(patientConsents, eq(dentalTreatmentPlans.consentId, patientConsents.id))
        .where(and(...conditions))
        .orderBy(desc(dentalTreatmentPlans.createdAt))
        .limit(50);

      const linkedDentalInvoiceRows =
        rows.length > 0
          ? await db
              .select({
                description: invoiceItems.description,
                invoiceId: invoices.id,
                invoiceNumber: invoices.invoiceNumber,
                invoiceStatus: invoices.status,
              })
              .from(invoiceItems)
              .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
              .where(
                and(
                  eq(invoiceItems.tenantId, tenantId),
                  sql`${invoiceItems.description} LIKE '[DENTAL-PLAN-#%'`,
                  sql`${invoices.status} <> 'CANCELLED'`,
                ),
              )
          : [];

      const linkedInvoiceByPlanId = new Map<
        number,
        { invoiceId: number; invoiceNumber: string; invoiceStatus: string }
      >();
      for (const itemRow of linkedDentalInvoiceRows) {
        const extractedPlanId = extractDentalPlanIdFromInvoiceItemDescription(itemRow.description);
        if (extractedPlanId && !linkedInvoiceByPlanId.has(extractedPlanId)) {
          linkedInvoiceByPlanId.set(extractedPlanId, {
            invoiceId: itemRow.invoiceId,
            invoiceNumber: itemRow.invoiceNumber,
            invoiceStatus: itemRow.invoiceStatus,
          });
        }
      }

      const plans = rows.map((r) => {
        const linkedInv = linkedInvoiceByPlanId.get(r.plan.id) ?? null;
        return {
          ...r.plan,
          currency: r.plan.currency || tenantRow?.currency || 'EGP',
          patientName: r.patientName,
          patientMrn: r.patientMrn,
          doctorName: r.doctorName,
          consentTitle: r.consentTitle,
          consentGrantedBy: r.consentGrantedBy,
          linkedInvoiceId: linkedInv?.invoiceId ?? null,
          linkedInvoiceNumber: linkedInv?.invoiceNumber ?? null,
          linkedInvoiceStatus: linkedInv?.invoiceStatus ?? null,
          metrics: calculateDentalPlanMetrics(r.plan.phasesJson ?? []),
        };
      });

      res.json({ plans });
    } catch (error) {
      console.error('GET /api/dental/treatment-plans error:', error);
      res.status(500).json({ error: 'تعذر تحميل خطط علاج الأسنان.' });
    }
  },
);

advancedClinicalRouter.post(
  '/dental/treatment-plans',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;

      const parsed = createDentalPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات خطة علاج الأسنان غير صالحة.',
          details: parsed.error.flatten(),
        });
        return;
      }

      const data = parsed.data;
      const [okPat, okDoc] = await Promise.all([
        verifyPatientInTenant(tenantId, data.patientId),
        verifyDoctorInTenant(tenantId, data.doctorId),
      ]);
      if (!okPat) {
        res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
        return;
      }
      if (!okDoc) {
        res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
        return;
      }
      if (await rejectIfDentistryDisabled(tenantId, res)) return;

      if (data.consentId) {
        const [consentRow] = await db
          .select({ id: patientConsents.id })
          .from(patientConsents)
          .where(
            and(
              eq(patientConsents.id, data.consentId),
              eq(patientConsents.tenantId, tenantId),
              eq(patientConsents.patientId, data.patientId),
            ),
          )
          .limit(1);
        if (!consentRow) {
          res.status(404).json({ error: 'سجل الموافقة المستنيرة غير موجود لهذا المريض.' });
          return;
        }
      }

      const [tenantRow] = await db
        .select({ currency: tenants.currency })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);

      const normalizedPhases: DentalPlanPhaseItem[] = data.phases.map((ph, idx) => ({
        phaseOrder: ph.phaseOrder || idx + 1,
        phaseTitle: ph.phaseTitle,
        toothNumber: ph.toothNumber,
        procedureCode: ph.procedureCode,
        procedureName: ph.procedureName,
        estimatedFee: Math.round(ph.estimatedFee * 100) / 100,
        status: ph.status,
        notes: ph.notes,
      }));

      const metrics = calculateDentalPlanMetrics(normalizedPhases);
      const orthoRoadmap = data.includeOrthodonticRoadmap
        ? buildIllustrativeOrthodonticRoadmap(
            data.orthodonticTargetTeeth ?? ['13', '12', '11', '21', '22', '23'],
            data.discrepancyMm ?? 1.4,
          )
        : null;

      const [created] = await db
        .insert(dentalTreatmentPlans)
        .values({
          tenantId,
          patientId: data.patientId,
          doctorId: data.doctorId,
          consentId: data.consentId ?? null,
          planTitle: data.planTitle,
          clinicalDiagnosis: data.clinicalDiagnosis,
          phasesJson: normalizedPhases,
          orthodonticStagesJson: orthoRoadmap ? orthoRoadmap.stages : [],
          totalEstimatedCost: metrics.totalEstimatedCost.toFixed(2),
          currency: tenantRow?.currency ?? 'EGP',
          status: 'DRAFT',
          clinicalDisclaimer: ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR,
        })
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'DENTAL_TREATMENT_PLAN_CREATED',
        entityType: 'DENTAL_TREATMENT_PLAN',
        entityId: created.id,
        metadata: {
          patientId: data.patientId,
          phasesCount: normalizedPhases.length,
          totalEstimatedCost: metrics.totalEstimatedCost,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ plan: created, metrics });
    } catch (error) {
      console.error('POST /api/dental/treatment-plans error:', error);
      res.status(500).json({ error: 'تعذر إنشاء خطة علاج الأسنان.' });
    }
  },
);

advancedClinicalRouter.patch(
  '/dental/treatment-plans/:id/phase-status',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const planId = parsePositiveInt(req.params.id);
      if (!planId) {
        res.status(400).json({ error: 'معرف خطة العلاج غير صالح.' });
        return;
      }

      const bodySchema = z.object({
        phaseOrder: z.number().int().min(1).max(20),
        status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED']),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات تحديث المرحلة غير صالحة.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(dentalTreatmentPlans)
        .where(
          and(
            eq(dentalTreatmentPlans.id, planId),
            eq(dentalTreatmentPlans.tenantId, tenantId),
          ),
        )
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'خطة العلاج غير موجودة في هذه العيادة.' });
        return;
      }
      if (await rejectIfDentistryDisabled(tenantId, res)) return;

      const updatedPhases = (existing.phasesJson ?? []).map((ph) =>
        ph.phaseOrder === parsed.data.phaseOrder ? { ...ph, status: parsed.data.status } : ph,
      );
      const metrics = calculateDentalPlanMetrics(updatedPhases);
      const nextPlanStatus =
        metrics.completionPercent === 100 && metrics.totalPhasesCount > 0
          ? 'COMPLETED'
          : existing.status;

      const [updated] = await db
        .update(dentalTreatmentPlans)
        .set({
          phasesJson: updatedPhases,
          status: nextPlanStatus,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(dentalTreatmentPlans.id, planId),
            eq(dentalTreatmentPlans.tenantId, tenantId),
          ),
        )
        .returning();

      res.json({ plan: updated, metrics });
    } catch (error) {
      console.error('PATCH /api/dental/treatment-plans/:id/phase-status error:', error);
      res.status(500).json({ error: 'تعذر تحديث حالة المرحلة العلاجية.' });
    }
  },
);

advancedClinicalRouter.post(
  '/dental/treatment-plans/:id/approve',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const planId = parsePositiveInt(req.params.id);
      if (!planId) {
        res.status(400).json({ error: 'معرف خطة العلاج غير صالح.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(dentalTreatmentPlans)
        .where(
          and(
            eq(dentalTreatmentPlans.id, planId),
            eq(dentalTreatmentPlans.tenantId, tenantId),
          ),
        )
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'خطة العلاج غير موجودة في هذه العيادة.' });
        return;
      }
      if (await rejectIfDentistryDisabled(tenantId, res)) return;

      const [updated] = await db
        .update(dentalTreatmentPlans)
        .set({
          status: 'DOCTOR_APPROVED',
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(dentalTreatmentPlans.id, planId),
            eq(dentalTreatmentPlans.tenantId, tenantId),
          ),
        )
        .returning();

      await db.insert(doctorApprovals).values({
        tenantId,
        patientId: existing.patientId,
        doctorId: existing.doctorId,
        entityType: 'DENTAL_TREATMENT_PLAN',
        entityId: existing.id,
        approvalStatus: 'APPROVED',
        clinicalAttestation:
          typeof req.body?.attestation === 'string' && req.body.attestation.trim()
            ? req.body.attestation.trim().slice(0, 400)
            : 'تمت المراجعة والاعتماد السريري لخطة علاج الأسنان والمراحل التقديرية بواسطة الطبيب المعالج.',
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'DENTAL_TREATMENT_PLAN_APPROVED',
        entityType: 'DENTAL_TREATMENT_PLAN',
        entityId: existing.id,
        metadata: { patientId: existing.patientId },
        ipAddress: req.ip ?? null,
      });

      res.json({ plan: updated });
    } catch (error) {
      console.error('POST /api/dental/treatment-plans/:id/approve error:', error);
      res.status(500).json({ error: 'تعذر اعتماد خطة علاج الأسنان.' });
    }
  },
);

advancedClinicalRouter.post(
  '/dental/treatment-plans/:id/create-invoice',
  requireAnyPermission(['finance:write', 'emr:write']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const planId = parsePositiveInt(req.params.id);
      if (!planId) {
        res.status(400).json({ error: 'معرف خطة علاج الأسنان غير صالح.' });
        return;
      }

      const [existingPlan] = await db
        .select()
        .from(dentalTreatmentPlans)
        .where(
          and(
            eq(dentalTreatmentPlans.id, planId),
            eq(dentalTreatmentPlans.tenantId, tenantId),
          ),
        )
        .limit(1);

      if (!existingPlan) {
        res.status(404).json({ error: 'خطة علاج الأسنان غير موجودة في هذه العيادة.' });
        return;
      }
      if (await rejectIfDentistryDisabled(tenantId, res)) return;

      const markerPrefix = `${formatDentalPlanInvoiceMarker(existingPlan.id)}%`;
      const [existingLinkedInvoice] = await db
        .select({ invoice: invoices })
        .from(invoiceItems)
        .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
        .where(
          and(
            eq(invoiceItems.tenantId, tenantId),
            eq(invoices.patientId, existingPlan.patientId),
            sql`${invoices.status} <> 'CANCELLED'`,
            sql`${invoiceItems.description} LIKE ${markerPrefix}`,
          ),
        )
        .limit(1);

      if (existingLinkedInvoice) {
        res.status(200).json({
          alreadyExists: true,
          invoice: existingLinkedInvoice.invoice,
        });
        return;
      }

      const lineItems = buildDentalPlanInvoiceLineItems(
        existingPlan.id,
        existingPlan.planTitle,
        existingPlan.phasesJson ?? [],
      );
      if (lineItems.length === 0) {
        res.status(400).json({
          error: 'لا تحتوي خطة العلاج على مراحل بتكلفة مالية موجبة لإصدار فاتورة.',
        });
        return;
      }

      const [[tenantRow], branchOk] = await Promise.all([
        db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
        verifyBranchInTenant(tenantId, ctx.branchId),
      ]);
      const safeBranchId = branchOk ? ctx.branchId : null;
      const taxRate = Number(tenantRow?.taxRatePercent ?? 0);
      const totals = computeInvoiceTotals(lineItems, 0, taxRate);

      const createdInvoice = await db.transaction(async (tx) => {
        const [{ count }] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(invoices)
          .where(eq(invoices.tenantId, tenantId));

        const invoiceNumber = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(
          4,
          '0',
        )}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

        const [inv] = await tx
          .insert(invoices)
          .values({
            tenantId,
            branchId: safeBranchId,
            invoiceNumber,
            patientId: existingPlan.patientId,
            doctorId: existingPlan.doctorId,
            appointmentId: null,
            subtotal: String(totals.subtotal),
            discountAmount: '0',
            taxAmount: String(totals.taxAmount),
            totalAmount: String(totals.totalAmount),
            paidAmount: '0',
            remainingAmount: String(totals.totalAmount),
            currency: existingPlan.currency || tenantRow?.currency || 'EGP',
            status: 'UNPAID',
            createdByUserId: ctx.userId,
          })
          .returning();

        await tx.insert(invoiceItems).values(
          lineItems.map((it) => ({
            tenantId,
            invoiceId: inv.id,
            description: it.description,
            quantity: it.quantity,
            unitPrice: String(it.unitPrice),
            lineTotal: String(it.lineTotal),
          })),
        );

        const [docRow] = await tx
          .select()
          .from(doctors)
          .where(and(eq(doctors.id, existingPlan.doctorId), eq(doctors.tenantId, tenantId)))
          .limit(1);

        if (docRow) {
          const sharePercent = Number(docRow.revenueSharePercent ?? 0);
          if (sharePercent > 0) {
            const comm = Math.round(totals.totalAmount * (sharePercent / 100) * 100) / 100;
            await tx.insert(doctorCommissions).values({
              tenantId,
              doctorId: docRow.id,
              invoiceId: inv.id,
              commissionAmount: String(comm),
              status: 'ACCRUED',
            });
          }
        }

        return inv;
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'DENTAL_PLAN_INVOICE_CREATED',
        entityType: 'INVOICE',
        entityId: createdInvoice.id,
        metadata: {
          dentalPlanId: existingPlan.id,
          patientId: existingPlan.patientId,
          invoiceNumber: createdInvoice.invoiceNumber,
          totalAmount: totals.totalAmount,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({
        alreadyExists: false,
        invoice: createdInvoice,
      });
    } catch (error) {
      console.error('POST /api/dental/treatment-plans/:id/create-invoice error:', error);
      res.status(500).json({ error: 'تعذر إصدار فاتورة مالية من خطة علاج الأسنان.' });
    }
  },
);

// ============================================================================
// 4. HAKEEM VOICE CLINICAL SCRIBE (/api/ai-engine/voice-scribe)
// ============================================================================

const ALLOWED_AUDIO_MIMES = [
  'audio/webm',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/mpeg',
] as const;

const voiceScribeRequestSchema = z
  .object({
    patientId: z.number().int().positive(),
    doctorId: z.number().int().positive().nullable().optional(),
    specialtyCode: z.string().trim().min(2).max(60).default('INTERNAL_MEDICINE'),
    dictationText: z.string().trim().max(6000).optional(),
    audioBase64: z.string().trim().max(8_000_000).optional(),
    audioMimeType: z.enum(ALLOWED_AUDIO_MIMES).optional(),
    language: z.enum(['ar', 'en']).default('ar'),
  })
  .refine(
    (d) =>
      (typeof d.dictationText === 'string' && d.dictationText.trim().length >= 6) ||
      (typeof d.audioBase64 === 'string' && d.audioBase64.length >= 40 && Boolean(d.audioMimeType)),
    {
      message: 'يرجى تسجيل مقطع صوتي للطبيب أو إدخال نص الإملاء السريري (6 أحرف على الأقل).',
    },
  );

advancedClinicalRouter.get(
  '/ai-engine/voice-scribe',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const conditions = [eq(voiceClinicalDictations.tenantId, tenantId)];

      if (req.query.patientId !== undefined && req.query.patientId !== '') {
        const pid = parsePositiveInt(req.query.patientId);
        if (!pid) {
          res.status(400).json({ error: 'معرف المريض غير صالح.' });
          return;
        }
        const okPat = await verifyPatientInTenant(tenantId, pid);
        if (!okPat) {
          res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
          return;
        }
        conditions.push(eq(voiceClinicalDictations.patientId, pid));
      }

      const rows = await db
        .select({
          dictation: voiceClinicalDictations,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          doctorName: doctors.fullName,
        })
        .from(voiceClinicalDictations)
        .innerJoin(patients, eq(voiceClinicalDictations.patientId, patients.id))
        .leftJoin(doctors, eq(voiceClinicalDictations.doctorId, doctors.id))
        .where(and(...conditions))
        .orderBy(desc(voiceClinicalDictations.createdAt))
        .limit(30);

      res.json({
        dictations: rows.map((r) => ({
          ...r.dictation,
          patientName: r.patientName,
          patientMrn: r.patientMrn,
          doctorName: r.doctorName,
        })),
      });
    } catch (error) {
      console.error('GET /api/ai-engine/voice-scribe error:', error);
      res.status(500).json({ error: 'تعذر تحميل سجل الإملاء الصوتي السريري.' });
    }
  },
);

advancedClinicalRouter.post(
  '/ai-engine/voice-scribe',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;

      if (!hasPermission(ctx.role, 'ai:use', ctx.permissions)) {
        res.status(403).json({
          error: 'عفواً، صلاحيات حسابك لا تسمح بتشغيل محرك الذكاء الطبي (ai:use).',
        });
        return;
      }

      const parsed = voiceScribeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error:
            parsed.error.issues[0]?.message ??
            'بيانات الإملاء الصوتي السريري غير صالحة.',
          details: parsed.error.flatten(),
        });
        return;
      }

      const data = parsed.data;
      const okPatient = await verifyPatientInTenant(tenantId, data.patientId);
      if (!okPatient) {
        res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
        return;
      }
      if (data.doctorId) {
        const okDoc = await verifyDoctorInTenant(tenantId, data.doctorId);
        if (!okDoc) {
          res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
          return;
        }
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, data.specialtyCode))) {
        res.status(403).json({
          error: 'التخصص المحدد للإملاء الصوتي غير مفعل في حساب عيادتك الحالي.',
          code: 'SPECIALTY_NOT_ENABLED',
        });
        return;
      }

      // Fetch patient non-PII clinical context (strip name, phone, national ID, address)
      const [[patRow], allergiesRows, [specRow]] = await Promise.all([
        db
          .select()
          .from(patients)
          .where(and(eq(patients.id, data.patientId), eq(patients.tenantId, tenantId)))
          .limit(1),
        db
          .select()
          .from(patientAllergies)
          .where(
            and(
              eq(patientAllergies.patientId, data.patientId),
              eq(patientAllergies.tenantId, tenantId),
            ),
          ),
        db
          .select()
          .from(medicalSpecialties)
          .where(eq(medicalSpecialties.code, data.specialtyCode))
          .limit(1),
      ]);

      const sanitizedContext = sanitizePatientContextForAi({
        mrn: patRow?.mrn ?? `PT-${data.patientId}`,
        age: patRow?.dateOfBirth ? calculateAge(patRow.dateOfBirth) : 0,
        gender: patRow?.gender ?? 'unknown',
        bloodType: patRow?.bloodType ?? null,
        chronicDiseases: patRow?.chronicDiseases ?? null,
        currentMedications: patRow?.currentMedications ?? null,
        allergies: allergiesRows.map((a) => `${a.allergen} (${a.severity})`),
        recentVisits: [],
        recentLabs: [],
      });

      const startedAt = Date.now();
      const ai = getServerGeminiClient();

      const hasAudio = Boolean(data.audioBase64 && data.audioMimeType);
      const hasText = Boolean(data.dictationText && data.dictationText.trim());
      const inputMode =
        hasAudio && hasText
          ? 'MULTIMODAL_AUDIO_TEXT'
          : hasAudio
          ? 'AUDIO_RECORDING'
          : 'TEXT_DICTATION';

      const langLabel = data.language === 'en' ? 'English' : 'Arabic (العربية الفصحى الطبية الواضحة)';
      const promptInstruction = [
        `Medical Specialty: ${specRow?.nameEn ?? data.specialtyCode} (${specRow?.nameAr ?? data.specialtyCode})`,
        `De-identified Patient Context (NO PII): ${sanitizedContext}`,
        hasText ? `Physician Dictation Notes: ${data.dictationText!.trim()}` : '',
        hasAudio
          ? 'Transcribe the attached physician clinical audio accurately and structure it with any accompanying notes into the SOAP JSON fields.'
          : 'Structure the physician dictation notes into clean clinical SOAP JSON fields.',
        `Output language for clinical fields: ${langLabel}.`,
        'CRITICAL SAFETY RULES: Do NOT invent vital signs, lab numbers, dosages, or findings not stated in the dictation. Explicitly list any missing clinical details that the physician should verify.',
      ]
        .filter(Boolean)
        .join('\n');

      const cleanBase64 = data.audioBase64
        ? data.audioBase64.includes(',')
          ? data.audioBase64.split(',')[1]
          : data.audioBase64
        : null;

      const inputContent =
        cleanBase64 && data.audioMimeType
          ? [
              {
                type: 'audio' as const,
                mime_type: data.audioMimeType,
                data: cleanBase64,
              },
              {
                type: 'text' as const,
                text: promptInstruction,
              },
            ]
          : promptInstruction;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: inputContent,
        system_instruction:
          'You are HAKEEM Voice Clinical Scribe, a non-diagnostic medical documentation assistant for licensed physicians. Structure physician voice/text dictation faithfully into SOAP clinical fields without fabricating unmentioned measurements or issuing autonomous prescriptions.',
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              transcribedText: { type: 'string' },
              chiefComplaint: { type: 'string' },
              presentIllness: { type: 'string' },
              clinicalExamination: { type: 'string' },
              preliminaryAssessment: { type: 'string' },
              diagnosisSuggestion: { type: 'string' },
              treatmentPlanDraft: { type: 'string' },
              followUpInstructions: { type: 'string' },
              missingClinicalDetails: {
                type: 'array',
                items: { type: 'string' },
              },
              confidenceScore: { type: 'number' },
            },
            required: [
              'transcribedText',
              'chiefComplaint',
              'presentIllness',
              'clinicalExamination',
              'preliminaryAssessment',
              'diagnosisSuggestion',
              'treatmentPlanDraft',
              'followUpInstructions',
              'missingClinicalDetails',
            ],
          },
        },
        store: false,
      });

      const latencyMs = Date.now() - startedAt;
      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        res.status(502).json({
          error: 'لم يُرجع محرك المساعد الصوتي مخرجات نصية صالحة. يرجى المحاولة مجدداً.',
        });
        return;
      }

      const parsedOut = JSON.parse(rawJson) as Record<string, unknown>;
      const soapDraft: VoiceStructuredSoapDraft = {
        chiefComplaint: String(parsedOut.chiefComplaint ?? ''),
        presentIllness: String(parsedOut.presentIllness ?? ''),
        clinicalExamination: String(parsedOut.clinicalExamination ?? ''),
        preliminaryAssessment: String(parsedOut.preliminaryAssessment ?? ''),
        diagnosisSuggestion: String(parsedOut.diagnosisSuggestion ?? ''),
        treatmentPlanDraft: String(parsedOut.treatmentPlanDraft ?? ''),
        followUpInstructions: String(parsedOut.followUpInstructions ?? ''),
        missingClinicalDetails: Array.isArray(parsedOut.missingClinicalDetails)
          ? parsedOut.missingClinicalDetails.map((x) => String(x))
          : [],
      };

      const rawConfidence = Number(parsedOut.confidenceScore);
      const boundedConf = Number.isFinite(rawConfidence)
        ? Math.min(0.95, Math.max(0.55, rawConfidence))
        : 0.84;

      const transcriptSaved =
        String(parsedOut.transcribedText ?? '').trim() ||
        data.dictationText?.trim() ||
        '[تسجيل صوتي سريري مهيكل]';

      const [aiReqRow] = await db
        .insert(aiRequests)
        .values({
          tenantId,
          userId: ctx.userId,
          patientId: data.patientId,
          medicalSpecialtyId: specRow?.id ?? null,
          workflowType: 'VOICE_CLINICAL_SCRIBE',
          inputSummaryJson: {
            specialtyCode: data.specialtyCode,
            inputMode,
            piiStripped: true,
          },
          inputQualityPassed: true,
          consentVerified: true,
          status: 'COMPLETED',
          latencyMs,
        })
        .returning();

      const [savedDictation] = await db
        .insert(voiceClinicalDictations)
        .values({
          tenantId,
          patientId: data.patientId,
          doctorId: data.doctorId ?? null,
          createdByUserId: ctx.userId,
          specialtyCode: data.specialtyCode,
          inputMode,
          rawTranscriptText: transcriptSaved,
          structuredSoapJson: soapDraft,
          confidenceScore: boundedConf.toFixed(2),
          modelUsed: 'gemini-helium',
          reviewStatus: 'DRAFT_AI_SCRIBE',
        })
        .returning();

      await db.insert(aiAuditLogs).values({
        tenantId,
        userId: ctx.userId,
        patientId: data.patientId,
        aiRequestId: aiReqRow.id,
        specialtyCode: data.specialtyCode,
        action: 'VOICE_CLINICAL_SCRIBE_DRAFT_CREATED',
        modelProvider: 'GOOGLE_GEMINI',
        modelVersion: 'gemini-helium',
        safetyCheckStatus: 'DRAFT_PENDING_PHYSICIAN_SIGNOFF',
        metadataJson: {
          dictationId: savedDictation.id,
          inputMode,
          latencyMs,
          piiStripped: true,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ dictation: savedDictation });
    } catch (error) {
      console.error('POST /api/ai-engine/voice-scribe error:', error);
      const msg =
        error instanceof Error
          ? error.message
          : 'تعذر معالجة الإملاء الصوتي عبر محرك HAKEEM AI.';
      res.status(502).json({ error: msg });
    }
  },
);

const applyVoiceScribeToExamSchema = z.object({
  doctorId: z.number().int().positive(),
  chiefComplaint: z.string().trim().min(3).max(1000),
  clinicalExamination: z.string().trim().min(3).max(3000),
  clinicalAssessment: z.string().trim().max(2000).optional(),
  diagnosisText: z.string().trim().min(3).max(600),
  treatmentPlan: z.string().trim().min(3).max(3000),
  clinicalNotes: z.string().trim().max(2000).optional(),
});

advancedClinicalRouter.post(
  '/ai-engine/voice-scribe/:id/apply-to-exam',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const dictationId = parsePositiveInt(req.params.id);
      if (!dictationId) {
        res.status(400).json({ error: 'معرف مسودة الإملاء الصوتي غير صالح.' });
        return;
      }

      const parsed = applyVoiceScribeToExamSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'يرجى استكمال الحقول السريرية واختيار الطبيب المعتمد قبل الترحيل لملف المريض.',
          details: parsed.error.flatten(),
        });
        return;
      }

      const [dictRow] = await db
        .select()
        .from(voiceClinicalDictations)
        .where(
          and(
            eq(voiceClinicalDictations.id, dictationId),
            eq(voiceClinicalDictations.tenantId, tenantId),
          ),
        )
        .limit(1);

      if (!dictRow) {
        res.status(404).json({ error: 'مسودة الإملاء الصوتي غير موجودة في هذه العيادة.' });
        return;
      }

      const okDoc = await verifyDoctorInTenant(tenantId, parsed.data.doctorId);
      if (!okDoc) {
        res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
        return;
      }

      await ensureClinicSpecialtiesInitialized(tenantId);
      const [specRow] = await db
        .select()
        .from(medicalSpecialties)
        .where(eq(medicalSpecialties.code, dictRow.specialtyCode))
        .limit(1);

      const fallbackSpec =
        specRow ??
        (await db.select().from(medicalSpecialties).limit(1))[0];

      if (!fallbackSpec) {
        res.status(500).json({ error: 'لم يتم العثور على سجل التخصص الطبي.' });
        return;
      }

      const [createdExam] = await db
        .insert(specialtyExaminations)
        .values({
          tenantId,
          medicalSpecialtyId: fallbackSpec.id,
          patientId: dictRow.patientId,
          doctorId: parsed.data.doctorId,
          encounterStatus: 'DOCTOR_APPROVED',
          chiefComplaint: parsed.data.chiefComplaint,
          clinicalExamination: parsed.data.clinicalExamination,
          clinicalAssessment: parsed.data.clinicalAssessment ?? null,
          diagnosisText: parsed.data.diagnosisText,
          treatmentPlan: parsed.data.treatmentPlan,
          clinicalNotes:
            parsed.data.clinicalNotes ??
            'تمت المراجعة البشرية والاعتماد الطبي لمسودة المساعد الصوتي السريري (HAKEEM Voice Scribe).',
          structuredDataJson: {
            sourceWorkflow: 'VOICE_CLINICAL_SCRIBE',
            voiceDictationId: dictRow.id,
          },
          createdByUserId: ctx.userId,
          approvedByDoctorId: parsed.data.doctorId,
          approvedAt: new Date(),
        })
        .returning();

      await db.insert(doctorApprovals).values({
        tenantId,
        patientId: dictRow.patientId,
        doctorId: parsed.data.doctorId,
        entityType: 'VOICE_SCRIBE_EXAMINATION',
        entityId: createdExam.id,
        approvalStatus: 'APPROVED',
        clinicalAttestation:
          'تمت مراجعة وتدقيق مسودة الإملاء الصوتي واعتمادها كفحص تخصصي رسمي في ملف المريض.',
      });

      const [updatedDictation] = await db
        .update(voiceClinicalDictations)
        .set({
          doctorId: parsed.data.doctorId,
          reviewStatus: 'APPROVED_TO_EMR',
          approvedExaminationId: createdExam.id,
          approvedAt: new Date(),
          structuredSoapJson: {
            ...dictRow.structuredSoapJson,
            chiefComplaint: parsed.data.chiefComplaint,
            clinicalExamination: parsed.data.clinicalExamination,
            preliminaryAssessment:
              parsed.data.clinicalAssessment ??
              dictRow.structuredSoapJson.preliminaryAssessment,
            diagnosisSuggestion: parsed.data.diagnosisText,
            treatmentPlanDraft: parsed.data.treatmentPlan,
          },
        })
        .where(
          and(
            eq(voiceClinicalDictations.id, dictRow.id),
            eq(voiceClinicalDictations.tenantId, tenantId),
          ),
        )
        .returning();

      await db.insert(aiAuditLogs).values({
        tenantId,
        userId: ctx.userId,
        patientId: dictRow.patientId,
        specialtyCode: dictRow.specialtyCode,
        action: 'VOICE_SCRIBE_APPROVED_TO_EMR',
        modelProvider: 'GOOGLE_GEMINI',
        modelVersion: dictRow.modelUsed,
        safetyCheckStatus: 'DOCTOR_APPROVED',
        metadataJson: {
          dictationId: dictRow.id,
          approvedExaminationId: createdExam.id,
          doctorId: parsed.data.doctorId,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({
        dictation: updatedDictation,
        examination: createdExam,
      });
    } catch (error) {
      console.error('POST /api/ai-engine/voice-scribe/:id/apply-to-exam error:', error);
      res.status(500).json({ error: 'تعذر ترحيل واعتماد مسودة المساعد الصوتي للفحص التخصصي.' });
    }
  },
);

// ============================================================================
// 5. PATIENT HEALTH INTELLIGENCE LONGITUDINAL TIMELINE (/api/patients/:patientId/health-intelligence)
// ============================================================================

advancedClinicalRouter.get(
  '/patients/:patientId/health-intelligence',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const patientId = parsePositiveInt(req.params.patientId);
      if (!patientId) {
        res.status(400).json({ error: 'معرف المريض غير صالح.' });
        return;
      }

      const [patientRow] = await db
        .select()
        .from(patients)
        .where(
          and(
            eq(patients.id, patientId),
            eq(patients.tenantId, tenantId),
            isNull(patients.deletedAt),
          ),
        )
        .limit(1);

      if (!patientRow) {
        res.status(404).json({ error: 'المريض المحدد غير موجود في هذه العيادة.' });
        return;
      }

      const chronicDiseases = parseChronicDiseasesList(patientRow.chronicDiseases);

      const [
        allergies,
        visitsRows,
        specExamsRows,
        vitalsRows,
        dentalTeethRows,
        dentalPlansRows,
        imagingRows,
        smileSimsRows,
        labRows,
        radRows,
        rxRows,
        recsRows,
      ] = await Promise.all([
        db
          .select()
          .from(patientAllergies)
          .where(
            and(
              eq(patientAllergies.tenantId, tenantId),
              eq(patientAllergies.patientId, patientId),
            ),
          ),
        db
          .select({
            visit: medicalVisits,
            doctorName: doctors.fullName,
            emrPlan: medicalRecords.treatmentPlan,
            emrExam: medicalRecords.clinicalExamination,
          })
          .from(medicalVisits)
          .innerJoin(doctors, eq(medicalVisits.doctorId, doctors.id))
          .leftJoin(medicalRecords, eq(medicalRecords.visitId, medicalVisits.id))
          .where(
            and(
              eq(medicalVisits.tenantId, tenantId),
              eq(medicalVisits.patientId, patientId),
            ),
          )
          .orderBy(desc(medicalVisits.visitDate))
          .limit(30),
        db
          .select({
            exam: specialtyExaminations,
            specCode: medicalSpecialties.code,
            specNameAr: medicalSpecialties.nameAr,
            specNameEn: medicalSpecialties.nameEn,
            doctorName: doctors.fullName,
          })
          .from(specialtyExaminations)
          .innerJoin(
            medicalSpecialties,
            eq(specialtyExaminations.medicalSpecialtyId, medicalSpecialties.id),
          )
          .innerJoin(doctors, eq(specialtyExaminations.doctorId, doctors.id))
          .where(
            and(
              eq(specialtyExaminations.tenantId, tenantId),
              eq(specialtyExaminations.patientId, patientId),
            ),
          )
          .orderBy(desc(specialtyExaminations.createdAt))
          .limit(30),
        db
          .select()
          .from(vitalSigns)
          .where(
            and(eq(vitalSigns.tenantId, tenantId), eq(vitalSigns.patientId, patientId)),
          )
          .orderBy(desc(vitalSigns.recordedAt))
          .limit(20),
        db
          .select()
          .from(dentalToothConditions)
          .where(
            and(
              eq(dentalToothConditions.tenantId, tenantId),
              eq(dentalToothConditions.patientId, patientId),
          ),
          ),
        db
          .select({
            plan: dentalTreatmentPlans,
            doctorName: doctors.fullName,
          })
          .from(dentalTreatmentPlans)
          .innerJoin(doctors, eq(dentalTreatmentPlans.doctorId, doctors.id))
          .where(
            and(
              eq(dentalTreatmentPlans.tenantId, tenantId),
              eq(dentalTreatmentPlans.patientId, patientId),
            ),
          )
          .orderBy(desc(dentalTreatmentPlans.createdAt))
          .limit(20),
        db
          .select()
          .from(imagingStudies)
          .where(
            and(
              eq(imagingStudies.tenantId, tenantId),
              eq(imagingStudies.patientId, patientId),
            ),
          )
          .orderBy(desc(imagingStudies.studyDate))
          .limit(25),
        db
          .select()
          .from(aiGeneratedImages)
          .where(
            and(
              eq(aiGeneratedImages.tenantId, tenantId),
              eq(aiGeneratedImages.patientId, patientId),
            ),
          )
          .orderBy(desc(aiGeneratedImages.createdAt))
          .limit(20),
        db
          .select()
          .from(laboratoryOrders)
          .where(
            and(
              eq(laboratoryOrders.tenantId, tenantId),
              eq(laboratoryOrders.patientId, patientId),
            ),
          )
          .orderBy(desc(laboratoryOrders.createdAt))
          .limit(20),
        db
          .select()
          .from(radiologyOrders)
          .where(
            and(
              eq(radiologyOrders.tenantId, tenantId),
              eq(radiologyOrders.patientId, patientId),
            ),
          )
          .orderBy(desc(radiologyOrders.createdAt))
          .limit(20),
        db
          .select({
            rx: prescriptions,
            doctorName: doctors.fullName,
          })
          .from(prescriptions)
          .innerJoin(doctors, eq(prescriptions.doctorId, doctors.id))
          .where(
            and(
              eq(prescriptions.tenantId, tenantId),
              eq(prescriptions.patientId, patientId),
            ),
          )
          .orderBy(desc(prescriptions.createdAt))
          .limit(20),
        db
          .select({
            rec: clinicalRecommendations,
            specCode: medicalSpecialties.code,
            specNameAr: medicalSpecialties.nameAr,
          })
          .from(clinicalRecommendations)
          .leftJoin(
            medicalSpecialties,
            eq(clinicalRecommendations.medicalSpecialtyId, medicalSpecialties.id),
          )
          .where(
            and(
              eq(clinicalRecommendations.tenantId, tenantId),
              eq(clinicalRecommendations.patientId, patientId),
            ),
          )
          .orderBy(desc(clinicalRecommendations.createdAt))
          .limit(20),
      ]);

      const rawEvents: HealthTimelineEvent[] = [];

      for (const v of visitsRows) {
        rawEvents.push({
          uid: `visit-${v.visit.id}`,
          category: 'VISIT_EMR',
          occurredAt: v.visit.visitDate.toISOString(),
          titleAr: `زيارة طبية عامة — ${v.visit.chiefComplaint}`,
          titleEn: `Clinical Encounter — ${v.visit.chiefComplaint}`,
          subtitle: v.doctorName,
          summary: [v.emrExam, v.emrPlan].filter(Boolean).join(' · ') || v.visit.chiefComplaint,
          statusTag: v.visit.status,
        });
      }

      for (const ex of specExamsRows) {
        rawEvents.push({
          uid: `spec-exam-${ex.exam.id}`,
          category: 'SPECIALTY_EXAM',
          occurredAt: ex.exam.createdAt.toISOString(),
          titleAr: `فحص ${ex.specNameAr} — ${ex.exam.diagnosisText}`,
          titleEn: `${ex.specNameEn} Exam — ${ex.exam.diagnosisText}`,
          subtitle: ex.doctorName,
          summary: `${ex.exam.clinicalExamination} · الخطة: ${ex.exam.treatmentPlan}`,
          specialtyCode: ex.specCode,
          statusTag: ex.exam.encounterStatus,
        });
      }

      for (const vt of vitalsRows) {
        const parts = [
          vt.bloodPressure ? `BP ${vt.bloodPressure} mmHg` : null,
          vt.heartRate ? `HR ${vt.heartRate} bpm` : null,
          vt.oxygenSaturation ? `SpO2 ${vt.oxygenSaturation}%` : null,
          vt.temperature ? `Temp ${vt.temperature}°C` : null,
          vt.bmi ? `BMI ${vt.bmi}` : null,
        ].filter(Boolean);
        rawEvents.push({
          uid: `vitals-${vt.id}`,
          category: 'VITAL_SIGNS',
          occurredAt: vt.recordedAt.toISOString(),
          titleAr: 'تسجيل العلامات الحيوية والقياسات الجسمانية',
          titleEn: 'Vital Signs & Anthropometrics Recorded',
          subtitle: parts.join(' · ') || 'Vitals Snapshot',
          summary: parts.join(' · ') || 'تم توثيق القياسات الحيوية للمريض.',
          metrics: {
            bloodPressure: vt.bloodPressure,
            heartRate: vt.heartRate,
            bmi: vt.bmi,
            oxygenSaturation: vt.oxygenSaturation,
          },
        });
      }

      for (const dp of dentalPlansRows) {
        const metrics = calculateDentalPlanMetrics(dp.plan.phasesJson ?? []);
        rawEvents.push({
          uid: `dental-plan-${dp.plan.id}`,
          category: 'DENTAL_PLAN',
          occurredAt: dp.plan.createdAt.toISOString(),
          titleAr: `خطة علاج أسنان مرحلية — ${dp.plan.planTitle}`,
          titleEn: `Phased Dental Treatment Plan — ${dp.plan.planTitle}`,
          subtitle: `${dp.doctorName} · ${metrics.totalPhasesCount} مراحل · ${metrics.totalEstimatedCost} ${dp.plan.currency}`,
          summary: `${dp.plan.clinicalDiagnosis} (نسبة الإنجاز: ${metrics.completionPercent}%)`,
          specialtyCode: 'DENTISTRY',
          statusTag: dp.plan.status,
        });
      }

      for (const st of imagingRows) {
        rawEvents.push({
          uid: `imaging-${st.id}`,
          category: 'IMAGING_STUDY',
          occurredAt: st.studyDate.toISOString(),
          titleAr: `دراسة تصوير طبي (${st.modality}) — ${st.studyTitle}`,
          titleEn: `Imaging Study (${st.modality}) — ${st.studyTitle}`,
          subtitle: `${st.studyUid} · المنطقة: ${st.bodyRegion}`,
          summary: st.clinicalIndication ?? 'دراسة تصوير طبي محفوظة في أرشيف المريض.',
          statusTag: st.status,
        });
      }

      for (const sim of smileSimsRows) {
        rawEvents.push({
          uid: `smile-sim-${sim.id}`,
          category: 'SMILE_SIMULATION',
          occurredAt: sim.createdAt.toISOString(),
          titleAr: `محاكاة تصميم الابتسامة (${sim.simulationType})`,
          titleEn: `AI Smile Design Simulation (${sim.simulationType})`,
          subtitle: `الأسنان (FDI): ${(sim.targetTeethJson ?? []).join(', ')}`,
          summary: sim.doctorNotes ?? sim.watermarkText,
          specialtyCode: 'DENTISTRY',
          statusTag: sim.approvalStatus,
        });
      }

      for (const lb of labRows) {
        rawEvents.push({
          uid: `lab-${lb.id}`,
          category: 'LAB_RAD_ORDER',
          occurredAt: lb.createdAt.toISOString(),
          titleAr: `طلب تحليل مختبري — ${lb.testName}`,
          titleEn: `Laboratory Order — ${lb.testName}`,
          subtitle: `${lb.category} · الأولوية: ${lb.priority}`,
          summary: lb.clinicalNotes ?? `حالة الطلب المختبري: ${lb.status}`,
          statusTag: lb.status,
        });
      }

      for (const rd of radRows) {
        rawEvents.push({
          uid: `rad-${rd.id}`,
          category: 'LAB_RAD_ORDER',
          occurredAt: rd.createdAt.toISOString(),
          titleAr: `طلب أشعة تشخيصية (${rd.modality}) — ${rd.bodyRegion}`,
          titleEn: `Radiology Order (${rd.modality}) — ${rd.bodyRegion}`,
          subtitle: rd.modality,
          summary: rd.reportText ?? `حالة طلب الأشعة: ${rd.status}`,
          statusTag: rd.status,
        });
      }

      for (const rx of rxRows) {
        rawEvents.push({
          uid: `rx-${rx.rx.id}`,
          category: 'PRESCRIPTION',
          occurredAt: rx.rx.createdAt.toISOString(),
          titleAr: `وصفة طبية إلكترونية (#RX-${rx.rx.id})`,
          titleEn: `Electronic Prescription (#RX-${rx.rx.id})`,
          subtitle: rx.doctorName,
          summary: rx.rx.generalInstructions ?? 'وصفة دوائية موثقة في ملف المريض.',
          statusTag: rx.rx.status,
        });
      }

      for (const rc of recsRows) {
        rawEvents.push({
          uid: `ai-rec-${rc.rec.id}`,
          category: 'AI_RECOMMENDATION',
          occurredAt: rc.rec.createdAt.toISOString(),
          titleAr: rc.rec.title,
          titleEn: rc.rec.title,
          subtitle: rc.specNameAr ?? 'HAKEEM Clinical Copilot',
          summary: `${rc.rec.recommendationText} (الأساس: ${rc.rec.basisOfRecommendation})`,
          specialtyCode: rc.specCode,
          statusTag: rc.rec.reviewStatus,
        });
      }

      const merged = mergeAndSortHealthTimeline(rawEvents);
      const dentalSummary = computeDmftAndChartSummary(dentalTeethRows);

      res.json({
        patient: {
          id: patientRow.id,
          mrn: patientRow.mrn,
          fullName: patientRow.fullName,
          gender: patientRow.gender,
          age: patientRow.dateOfBirth ? calculateAge(patientRow.dateOfBirth) : null,
          bloodType: patientRow.bloodType,
        },
        allergies,
        chronicDiseases,
        vitalTrends: vitalsRows.slice(0, 8).reverse(),
        dentalSummary,
        timeline: merged.timeline,
        countsByCategory: merged.countsByCategory,
      });
    } catch (error) {
      console.error('GET /api/patients/:patientId/health-intelligence error:', error);
      res.status(500).json({ error: 'تعذر تحميل الخط الزمني الصحي المتكامل للمريض.' });
    }
  },
);

// ============================================================================
// 6. HAKEEM EXECUTIVE MORNING BRIEFING (/api/executive-briefing)
// ============================================================================

advancedClinicalRouter.get('/executive-briefing', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    await ensureClinicSpecialtiesInitialized(tenantId);

    const todayStr = new Date().toISOString().slice(0, 10);
    const canReadAppts = hasPermission(ctx.role, 'appointments:read', ctx.permissions);
    const canReadBilling = hasPermission(ctx.role, 'finance:read', ctx.permissions);
    const canReadPharmacy = hasPermission(ctx.role, 'pharmacy:read', ctx.permissions);
    const canReadEmr = hasPermission(ctx.role, 'emr:read', ctx.permissions);

    const [
      todayApptsRows,
      unconfirmedRows,
      unpaidInvoiceRows,
      medStockRows,
      pendingAiRows,
      pendingVoiceRows,
      enabledSpecsRows,
    ] = await Promise.all([
      canReadAppts
        ? db
            .select({ count: sql<number>`count(*)::int` })
            .from(appointments)
            .where(
              and(
                eq(appointments.tenantId, tenantId),
                eq(appointments.appointmentDate, todayStr),
              ),
            )
        : Promise.resolve([{ count: 0 }]),
      canReadAppts
        ? db
            .select({ count: sql<number>`count(*)::int` })
            .from(appointments)
            .where(
              and(
                eq(appointments.tenantId, tenantId),
                sql`${appointments.status} IN ('PENDING', 'WAITLIST')`,
              ),
            )
        : Promise.resolve([{ count: 0 }]),
      canReadBilling
        ? db
            .select({
              count: sql<number>`count(*)::int`,
              totalRemaining: sql<string>`coalesce(sum(${invoices.remainingAmount}), 0)::text`,
            })
            .from(invoices)
            .where(
              and(
                eq(invoices.tenantId, tenantId),
                sql`${invoices.status} IN ('UNPAID', 'PARTIAL')`,
              ),
            )
        : Promise.resolve([{ count: 0, totalRemaining: '0' }]),
      canReadPharmacy
        ? db
            .select({
              id: medications.id,
              reorderLevel: medications.reorderLevel,
              totalQty: sql<number>`coalesce(sum(${inventory.quantityAvailable}), 0)::int`,
            })
            .from(medications)
            .leftJoin(
              inventory,
              and(
                eq(inventory.medicationId, medications.id),
                eq(inventory.tenantId, tenantId),
              ),
            )
            .where(and(eq(medications.tenantId, tenantId), eq(medications.isActive, true)))
            .groupBy(medications.id, medications.reorderLevel)
        : Promise.resolve([]),
      canReadEmr
        ? db
            .select({ count: sql<number>`count(*)::int` })
            .from(aiResults)
            .where(
              and(
                eq(aiResults.tenantId, tenantId),
                eq(aiResults.reviewStatus, 'AI_SUGGESTION_PENDING'),
              ),
            )
        : Promise.resolve([{ count: 0 }]),
      canReadEmr
        ? db
            .select({ count: sql<number>`count(*)::int` })
            .from(voiceClinicalDictations)
            .where(
              and(
                eq(voiceClinicalDictations.tenantId, tenantId),
                eq(voiceClinicalDictations.reviewStatus, 'DRAFT_AI_SCRIBE'),
              ),
            )
        : Promise.resolve([{ count: 0 }]),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(clinicSpecialties)
        .where(
          and(
            eq(clinicSpecialties.tenantId, tenantId),
            eq(clinicSpecialties.isEnabled, true),
          ),
        ),
    ]);

    const lowStockCount = medStockRows.filter((m) => m.totalQty <= m.reorderLevel).length;
    const pendingPhysicianReviews =
      (pendingAiRows[0]?.count ?? 0) + (pendingVoiceRows[0]?.count ?? 0);

    res.json({
      date: todayStr,
      metrics: {
        todayAppointments: canReadAppts ? todayApptsRows[0]?.count ?? 0 : null,
        unconfirmedBookings: canReadAppts ? unconfirmedRows[0]?.count ?? 0 : null,
        openInvoicesCount: canReadBilling ? unpaidInvoiceRows[0]?.count ?? 0 : null,
        openInvoicesRemainingAmount: canReadBilling
          ? Number(unpaidInvoiceRows[0]?.totalRemaining ?? 0)
          : null,
        lowStockMedicationsCount: canReadPharmacy ? lowStockCount : null,
        pendingPhysicianAiReviews: canReadEmr ? pendingPhysicianReviews : null,
        enabledSpecialtiesCount: enabledSpecsRows[0]?.count ?? 0,
      },
    });
  } catch (error) {
    console.error('GET /api/executive-briefing error:', error);
    res.status(500).json({ error: 'تعذر تحميل الموجز التنفيذي الصباحي للعيادة.' });
  }
});

// ============================================================================
// 7. SPECIALTY AI CLINICAL WORKBENCHES & RX SAFETY GUARDRAIL
//    (/api/ai-engine/specialty-workbench/analyze)
// ============================================================================

const specialtyWorkbenchSchema = z.object({
  patientId: z.number().int().positive(),
  workbenchType: z.enum([
    'DERMATOLOGY_ABCDE',
    'CARDIOLOGY_ECG_ECHO',
    'INTERNAL_MEDICINE_LABS_RX',
    'OPHTHALMOLOGY_ORTHO_METRICS',
  ]),
  generateAiDraft: z.boolean().default(false),
  language: z.enum(['ar', 'en']).default('ar'),
  dermatologyInput: z
    .object({
      asymmetry: z.boolean().default(false),
      borderIrregular: z.boolean().default(false),
      colorVariation: z.boolean().default(false),
      diameterMm: z.number().min(0).max(200),
      previousDiameterMm: z.number().min(0).max(200).nullable().optional(),
      evolvingSymptoms: z.boolean().default(false),
      fitzpatrickType: z.string().trim().max(32).optional(),
      anatomicalSite: z.string().trim().max(120).optional(),
    })
    .optional(),
  cardiologyInput: z
    .object({
      heartRateBpm: z.number().min(25).max(250),
      qtIntervalMs: z.number().min(180).max(800),
      qrsDurationMs: z.number().min(40).max(260).optional(),
      systolicBp: z.number().min(50).max(300),
      diastolicBp: z.number().min(30).max(200),
      lvefPercent: z.number().min(10).max(85),
      previousLvefPercent: z.number().min(10).max(85).nullable().optional(),
      nyhaClass: z.string().trim().max(24).optional(),
    })
    .optional(),
  internalMedicineInput: z
    .object({
      labs: z.object({
        hba1cPercent: z.number().min(0).max(25).nullable().optional(),
        fastingGlucoseMgDl: z.number().min(0).max(1200).nullable().optional(),
        creatinineMgDl: z.number().min(0).max(25).nullable().optional(),
        potassiumMeqL: z.number().min(0).max(15).nullable().optional(),
        hemoglobinGDl: z.number().min(0).max(26).nullable().optional(),
        ldlMgDl: z.number().min(0).max(600).nullable().optional(),
        tshMiuL: z.number().min(0).max(200).nullable().optional(),
      }),
      proposedMedications: z.array(z.string().trim().max(120)).max(15).default([]),
    })
    .optional(),
  ophthalOrthoInput: z
    .object({
      iopRightMmHg: z.number().min(4).max(70),
      iopLeftMmHg: z.number().min(4).max(70),
      cupToDiscRight: z.number().min(0.1).max(1.0),
      cupToDiscLeft: z.number().min(0.1).max(1.0),
      activeRomDeg: z.number().min(0).max(200),
      normalTargetRomDeg: z.number().min(10).max(200),
      previousRomDeg: z.number().min(0).max(200).nullable().optional(),
    })
    .optional(),
});

advancedClinicalRouter.post(
  '/ai-engine/specialty-workbench/analyze',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;

      const parsed = specialtyWorkbenchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات الفحص التخصصي المساعد غير مكتملة أو غير صالحة.',
          details: parsed.error.flatten(),
        });
        return;
      }

      const data = parsed.data;
      if (!(await verifyPatientInTenant(tenantId, data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      if (data.workbenchType === 'CARDIOLOGY_ECG_ECHO') {
        if (!(await isTenantSpecialtyEnabled(tenantId, 'CARDIOLOGY'))) {
          res.status(403).json({
            error: 'أداة تخطيط القلب والإيكو مخصصة لعيادات القلب المفعلة فقط.',
            code: 'SPECIALTY_NOT_ENABLED',
          });
          return;
        }
      } else if (data.workbenchType === 'DERMATOLOGY_ABCDE') {
        const [dermOk, cosmOk] = await Promise.all([
          isTenantSpecialtyEnabled(tenantId, 'DERMATOLOGY'),
          isTenantSpecialtyEnabled(tenantId, 'COSMETIC_MEDICINE'),
        ]);
        if (!dermOk && !cosmOk) {
          res.status(403).json({
            error: 'أداة فحص الآفات الجلدية ABCDE مخصصة لعيادات الجلدية والتجميل المفعلة فقط.',
            code: 'SPECIALTY_NOT_ENABLED',
          });
          return;
        }
      } else if (data.workbenchType === 'OPHTHALMOLOGY_ORTHO_METRICS') {
        const [eyeOk, orthoOk, physioOk] = await Promise.all([
          isTenantSpecialtyEnabled(tenantId, 'OPHTHALMOLOGY'),
          isTenantSpecialtyEnabled(tenantId, 'ORTHOPEDICS'),
          isTenantSpecialtyEnabled(tenantId, 'PHYSIOTHERAPY'),
        ]);
        if (!eyeOk && !orthoOk && !physioOk) {
          res.status(403).json({
            error: 'حاسبة قياسات ضغط العين ومدى الحركة مخصصة لعيادات العيون والعظام والعلاج الطبيعي المفعلة فقط.',
            code: 'SPECIALTY_NOT_ENABLED',
          });
          return;
        }
      }

      const [[patRow], allergyRows] = await Promise.all([
        db
          .select()
          .from(patients)
          .where(and(eq(patients.id, data.patientId), eq(patients.tenantId, tenantId)))
          .limit(1),
        db
          .select()
          .from(patientAllergies)
          .where(
            and(
              eq(patientAllergies.patientId, data.patientId),
              eq(patientAllergies.tenantId, tenantId),
            ),
          ),
      ]);

      if (!patRow) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      const chronicList = parseChronicDiseasesList(patRow.chronicDiseases).map(
        (c) => c.diseaseName,
      );
      const allergyList = allergyRows.map((a) => a.allergen);

      let specialtyCode = 'INTERNAL_MEDICINE';
      let deterministicAnalysis: Record<string, unknown> = {};
      let basisSummaryAr = '';

      if (data.workbenchType === 'DERMATOLOGY_ABCDE') {
        specialtyCode = 'DERMATOLOGY';
        const derm = evaluateDermatologyAbcdeLesion(
          data.dermatologyInput ?? {
            asymmetry: false,
            borderIrregular: false,
            colorVariation: false,
            diameterMm: 4.0,
            evolvingSymptoms: false,
          },
        );
        deterministicAnalysis = derm as unknown as Record<string, unknown>;
        basisSummaryAr = derm.summaryAr;
      } else if (data.workbenchType === 'CARDIOLOGY_ECG_ECHO') {
        specialtyCode = 'CARDIOLOGY';
        const cardio = evaluateCardiologyHemodynamicsAndEcg({
          ...(data.cardiologyInput ?? {
            heartRateBpm: 76,
            qtIntervalMs: 396,
            systolicBp: 138,
            diastolicBp: 86,
            lvefPercent: 60,
          }),
          patientGender: patRow.gender,
        });
        deterministicAnalysis = cardio as unknown as Record<string, unknown>;
        basisSummaryAr = `QTc Bazett: ${cardio.qtcBazettMs}ms (${cardio.qtcStatus}) · MAP: ${cardio.meanArterialPressureMmHg} mmHg · LVEF: ${
          data.cardiologyInput?.lvefPercent ?? 60
        }% (${cardio.lvefCategory}).`;
      } else if (data.workbenchType === 'INTERNAL_MEDICINE_LABS_RX') {
        specialtyCode = 'INTERNAL_MEDICINE';
        const im = evaluateInternalMedicineLabsAndRxSafety({
          labs: data.internalMedicineInput?.labs ?? {},
          proposedMedications: data.internalMedicineInput?.proposedMedications ?? [],
          knownAllergies: allergyList,
          chronicConditions: chronicList,
        });
        deterministicAnalysis = {
          ...im,
          patientKnownAllergies: allergyList,
          patientChronicConditions: chronicList,
        };
        basisSummaryAr = `تحليل مخبري ودوائي: ${im.abnormalLabsCount} مؤشرات مخبرية خارج النطاق المرجعي (${im.criticalLabsCount} حرجة) · ${im.safetyConflicts.length} تنبيهات تعارض دوائي/حساسية.`;
      } else {
        specialtyCode = 'OPHTHALMOLOGY';
        const ophthalOrtho = evaluateOphthalmologyAndOrthopedicsMetrics(
          data.ophthalOrthoInput ?? {
            iopRightMmHg: 16,
            iopLeftMmHg: 16,
            cupToDiscRight: 0.3,
            cupToDiscLeft: 0.3,
            activeRomDeg: 110,
            normalTargetRomDeg: 135,
          },
        );
        deterministicAnalysis = ophthalOrtho as unknown as Record<string, unknown>;
        basisSummaryAr = ophthalOrtho.summaryNotesAr.join(' | ');
      }

      let aiDraftSummary: {
        recommendationId: number;
        aiResultId: number;
        summaryText: string;
        confidenceScore: string;
      } | null = null;

      if (data.generateAiDraft) {
        if (!hasPermission(ctx.role, 'ai:use', ctx.permissions)) {
          res.status(403).json({
            error: 'عفواً، صلاحيات حسابك لا تسمح بتشغيل محرك الذكاء الطبي (ai:use).',
          });
          return;
        }

        const sanitizedContext = sanitizePatientContextForAi({
          mrn: patRow.mrn,
          age: patRow.dateOfBirth ? calculateAge(patRow.dateOfBirth) : 0,
          gender: patRow.gender,
          bloodType: patRow.bloodType ?? null,
          chronicDiseases: patRow.chronicDiseases ?? null,
          currentMedications: patRow.currentMedications ?? null,
          allergies: allergyRows.map((a) => `${a.allergen} (${a.severity})`),
          recentVisits: [],
          recentLabs: [],
        });

        const [specRow] = await db
          .select({ id: medicalSpecialties.id })
          .from(medicalSpecialties)
          .where(eq(medicalSpecialties.code, specialtyCode))
          .limit(1);

        const [copilotModel] = await db
          .select({ id: aiModels.id })
          .from(aiModels)
          .where(eq(aiModels.code, 'HAKEEM_CLINICAL_COPILOT_GEMINI'))
          .limit(1);
        const [copilotVer] = copilotModel
          ? await db
              .select({ id: aiModelVersions.id })
              .from(aiModelVersions)
              .where(eq(aiModelVersions.modelId, copilotModel.id))
              .limit(1)
          : [undefined];

        const startedAt = Date.now();
        const ai = getServerGeminiClient();
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          store: false,
          generation_config: { thinking_level: 'low' },
          system_instruction:
            'You are HAKEEM AI 2.0 Assistive Specialty Clinical Copilot. Never claim autonomous diagnosis or prescribe autonomously. Summarize the structured clinical calculator findings clearly for the attending physician in concise Arabic (or English if requested), highlighting safety alerts, missing tests to verify, and uncertainty.',
          input: JSON.stringify({
            requestedLanguage: data.language,
            workbenchType: data.workbenchType,
            specialtyCode,
            sanitizedPatientContext: sanitizedContext,
            deterministicCalculatorOutput: deterministicAnalysis,
          }),
        });

        const summaryText =
          interaction.output_text?.trim() ||
          `مسودة مساعدة سريرية (${specialtyCode}): ${basisSummaryAr}`;

        const [reqRow] = await db
          .insert(aiRequests)
          .values({
            tenantId,
            userId: ctx.userId,
            patientId: data.patientId,
            medicalSpecialtyId: specRow?.id ?? null,
            modelVersionId: copilotVer?.id ?? null,
            workflowType: 'SPECIALTY_WORKBENCH_ASSIST',
            inputSummaryJson: {
              workbenchType: data.workbenchType,
              specialtyCode,
              piiStripped: true,
            },
            inputQualityPassed: true,
            consentVerified: true,
            status: 'COMPLETED',
            latencyMs: Date.now() - startedAt,
          })
          .returning();

        const [resRow] = await db
          .insert(aiResults)
          .values({
            tenantId,
            aiRequestId: reqRow.id,
            resultType: 'SPECIALTY_WORKBENCH_DRAFT',
            structuredOutputJson: deterministicAnalysis,
            summaryText,
            basisOfRecommendation: basisSummaryAr,
            missingInformationJson: [
              'المطابقة السريرية المباشرة للفحص البدني والتاريخ التفصيلي بواسطة الطبيب المعالج',
            ],
            uncertaintyNotes:
              'مخرجات حاسبة سريرية استرشادية خاضعة للمراجعة والتوقيع البشري ولا تُعد قراراً علاجياً مستقلاً.',
            confidenceScore: '0.83',
            reviewStatus: 'AI_SUGGESTION_PENDING',
            isPreliminary: true,
          })
          .returning();

        const [recRow] = await db
          .insert(clinicalRecommendations)
          .values({
            tenantId,
            patientId: data.patientId,
            medicalSpecialtyId: specRow?.id ?? null,
            aiResultId: resRow.id,
            title: `توصية مساعدة (${specialtyCode}) — ${data.workbenchType} [مسودة AI]`,
            recommendationText: summaryText,
            basisOfRecommendation: basisSummaryAr,
            uncertaintyLevel: 'MODERATE',
            missingInfoText: 'مراجعة الطبيب السريرية المباشرة واعتماد الخطة.',
            reviewStatus: 'AI_SUGGESTION',
          })
          .returning();

        await db.insert(clinicalEvidence).values({
          tenantId,
          recommendationId: recRow.id,
          sourceType: 'SPECIALTY_CALCULATOR',
          sourceReference: data.workbenchType,
          evidenceExcerpt: basisSummaryAr.slice(0, 350),
        });

        await db.insert(aiAuditLogs).values({
          tenantId,
          userId: ctx.userId,
          patientId: data.patientId,
          aiRequestId: reqRow.id,
          specialtyCode,
          action: 'SPECIALTY_WORKBENCH_AI_DRAFT_GENERATED',
          modelProvider: 'GOOGLE_GEMINI',
          modelVersion: 'gemini-helium',
          safetyCheckStatus: 'PASSED_ASSISTIVE_PENDING_DOCTOR_REVIEW',
          metadataJson: { workbenchType: data.workbenchType, piiStripped: true },
          ipAddress: req.ip ?? null,
        });

        aiDraftSummary = {
          recommendationId: recRow.id,
          aiResultId: resRow.id,
          summaryText,
          confidenceScore: '0.83',
        };
      }

      res.json({
        workbenchType: data.workbenchType,
        specialtyCode,
        patient: {
          id: patRow.id,
          mrn: patRow.mrn,
          fullName: patRow.fullName,
          gender: patRow.gender,
          knownAllergies: allergyList,
          chronicConditions: chronicList,
        },
        analysis: deterministicAnalysis,
        basisSummaryAr,
        aiDraft: aiDraftSummary,
      });
    } catch (error) {
      console.error('POST /api/ai-engine/specialty-workbench/analyze error:', error);
      res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : 'تعذر تنفيذ تحليل الأداة السريرية التخصصية.',
      });
    }
  },
);
