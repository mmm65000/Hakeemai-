import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiAuditLogs,
  aiGeneratedImages,
  aiModelValidations,
  aiModelVersions,
  aiModels,
  aiRequests,
  aiResults,
  clinicalEvidence,
  clinicalRecommendations,
  doctorApprovals,
  doctors,
  imagingAnnotations,
  imagingStudies,
  medicalImages,
  medicalSpecialties,
  patients,
  specialtyExaminations,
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
} from '../utils/tenantGuard.ts';
import { hasPermission } from '../utils/clinicalLogic.ts';
import {
  ALLOWED_IMAGING_MODALITIES,
  ALLOWED_SMILE_SIMULATION_TYPES,
  MANDATORY_SIMULATION_WATERMARK,
  enforceSimulationWatermark,
  validateMedicalImageUpload,
} from '../utils/aiGovernanceLogic.ts';
import {
  evaluateLongitudinalStudyComparison,
  issueSignedMedicalImageToken,
  verifySignedMedicalImageToken,
} from '../utils/specialtyClinicalCalculators.ts';
import {
  ensureClinicSpecialtiesInitialized,
  isTenantSpecialtyEnabled,
} from '../db/seedSpecialties.ts';
import { recordAuditLog } from '../services/auditService.ts';
import { normalizeMedicalSpecialtyCode } from '../utils/specialtyIsolationLogic.ts';
import {
  approveSpecialtyAiDraftToEmrAndPrescription,
  dispatchRecommendedInvestigationsToOrders,
  executeAiSmileDesignAnalysis,
  executeImagingGovernanceOrAssist,
  executeLabOrRadiologyAiInterpretation,
  executePharmacistPrescriptionSafetyCheck,
  executeSpecialtyClinicalCopilot,
  executeSpecialtyDiagnosisAndPrescriptionAi,
  executeSpecialtyMedicalImagingAiReader,
  reviewAiResultByPhysician,
} from '../services/hakeemAiEngine.ts';

export const signedMedicalImageStreamRouter = Router();
export const imagingAndAiRouter = Router();

const ALLOWED_STREAM_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SAFE_ASSETS_BASE_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

// Short-lived HMAC-SHA256 signed private image stream endpoint (verifies cryptographic signature, TTL expiry, and tenant/patient DB ownership)
signedMedicalImageStreamRouter.get('/imaging/stream/:token', async (req, res) => {
  try {
    const rawToken = typeof req.params['token'] === 'string' ? req.params['token'].trim() : '';
    const verified = verifySignedMedicalImageToken(rawToken);
    if (!verified.valid) {
      const status = verified.reason === 'EXPIRED' ? 410 : 403;
      res.status(status).json({
        error:
          verified.reason === 'EXPIRED'
            ? 'انتهت صلاحية رابط الصورة الطبية المؤقت. يرجى طلب رابط معاينة جديد.'
            : 'رابط الصورة الطبية المحمي غير صالح أو غير مصرح به.',
        code: verified.reason,
      });
      return;
    }

    const { tenantId, imageId, patientId } = verified.payload;
    const [img] = await db
      .select()
      .from(medicalImages)
      .where(
        and(
          eq(medicalImages.id, imageId),
          eq(medicalImages.tenantId, tenantId),
          eq(medicalImages.patientId, patientId),
        ),
      )
      .limit(1);

    if (!img || !img.contentDataUrl) {
      res.status(404).json({ error: 'الصورة الطبية غير متاحة.' });
      return;
    }

    const safeMime = ALLOWED_STREAM_MIMES.has(img.mimeType) ? img.mimeType : 'image/jpeg';
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");

    if (img.contentDataUrl.startsWith('data:image/')) {
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(
        img.contentDataUrl,
      );
      if (!match) {
        res.status(400).json({ error: 'تنسيق بيانات الصورة المخزنة غير مدعوم للبث المحمي.' });
        return;
      }
      const buffer = Buffer.from(match[2], 'base64');
      res.setHeader('Content-Type', match[1]);
      res.send(buffer);
      return;
    }

    if (img.contentDataUrl.startsWith('/src/assets/images/')) {
      const relativeClean = img.contentDataUrl.replace(/^\/+/, '');
      const resolvedFilePath = path.resolve(process.cwd(), relativeClean);
      if (!resolvedFilePath.startsWith(SAFE_ASSETS_BASE_DIR + path.sep)) {
        res.status(403).json({ error: 'مسار الملف المحمي غير مصرح به.' });
        return;
      }
      const fileBuffer = await fs.readFile(resolvedFilePath);
      res.setHeader('Content-Type', safeMime);
      res.send(fileBuffer);
      return;
    }

    res.status(400).json({ error: 'مصدر الصورة الطبية غير مدعوم للبث المؤقت.' });
  } catch (error) {
    console.error('GET /api/imaging/stream/:token error:', error);
    res.status(500).json({ error: 'تعذر بث الصورة الطبية المحمية.' });
  }
});

// Enforce authentication, active clinic tenant isolation, and anti-tenant-injection on every subsequent route
imagingAndAiRouter.use(requireAuth, requireTenant, rejectCrossTenantPayload);

// POST /api/imaging/images/:id/signed-url — Issue short-lived (5-minute) protected signed URL for an authorized medical image
imagingAndAiRouter.post(
  '/imaging/images/:id/signed-url',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const imageId = parsePositiveInt(req.params['id']);
      if (!imageId) {
        res.status(400).json({ error: 'معرف الصورة الطبية غير صالح.' });
        return;
      }

      const [img] = await db
        .select()
        .from(medicalImages)
        .where(and(eq(medicalImages.id, imageId), eq(medicalImages.tenantId, tenantId)))
        .limit(1);

      if (!img) {
        res.status(404).json({ error: 'الصورة الطبية غير موجودة في هذه العيادة.' });
        return;
      }

      const issued = issueSignedMedicalImageToken({
        tenantId,
        imageId: img.id,
        patientId: img.patientId,
        ttlSeconds: 300,
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'MEDICAL_IMAGE_SIGNED_URL_ISSUED',
        entityType: 'MEDICAL_IMAGE',
        entityId: img.id,
        metadata: {
          patientId: img.patientId,
          studyId: img.studyId,
          ttlSeconds: issued.ttlSeconds,
          expiresAtIso: issued.expiresAtIso,
        },
        ipAddress: req.ip ?? null,
      });

      res.json({
        imageId: img.id,
        studyId: img.studyId,
        patientId: img.patientId,
        signedStreamUrl: `/api/imaging/stream/${issued.token}`,
        token: issued.token,
        expiresAtIso: issued.expiresAtIso,
        ttlSeconds: issued.ttlSeconds,
        sha256Checksum: img.sha256Checksum,
      });
    } catch (error) {
      console.error('POST /api/imaging/images/:id/signed-url error:', error);
      res.status(500).json({ error: 'تعذر إصدار رابط الصورة الطبية المؤقت والمحمي.' });
    }
  },
);

// GET /api/imaging/studies/:id/compare/:compareId — Governed Same-Patient Longitudinal Study Comparison
imagingAndAiRouter.get(
  '/imaging/studies/:id/compare/:compareId',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const studyAId = parsePositiveInt(req.params['id']);
      const studyBId = parsePositiveInt(req.params['compareId']);

      if (!studyAId || !studyBId) {
        res.status(400).json({ error: 'معرفا الدراستين غير صالحين للمقارنة.' });
        return;
      }

      const studyRows = await db
        .select({
          study: imagingStudies,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
        })
        .from(imagingStudies)
        .innerJoin(
          patients,
          and(eq(imagingStudies.patientId, patients.id), eq(patients.tenantId, tenantId)),
        )
        .where(
          and(
            eq(imagingStudies.tenantId, tenantId),
            inArray(imagingStudies.id, [studyAId, studyBId]),
          ),
        );

      const rowA = studyRows.find((r) => r.study.id === studyAId);
      const rowB = studyRows.find((r) => r.study.id === studyBId);

      if (!rowA || !rowB) {
        res.status(404).json({ error: 'إحدى دراستي التصوير غير موجودة في هذه العيادة.' });
        return;
      }

      const images = await db
        .select()
        .from(medicalImages)
        .where(
          and(
            eq(medicalImages.tenantId, tenantId),
            inArray(medicalImages.studyId, [studyAId, studyBId]),
          ),
        )
        .orderBy(medicalImages.id);

      const imgA = images.find((i) => i.studyId === studyAId) ?? null;
      const imgB = images.find((i) => i.studyId === studyBId) ?? null;

      const imageIds = [imgA?.id, imgB?.id].filter((id): id is number => Boolean(id));
      const annotations =
        imageIds.length > 0
          ? await db
              .select()
              .from(imagingAnnotations)
              .where(
                and(
                  eq(imagingAnnotations.tenantId, tenantId),
                  inArray(imagingAnnotations.imageId, imageIds),
                ),
              )
              .orderBy(imagingAnnotations.id)
          : [];

      const annsA = imgA ? annotations.filter((a) => a.imageId === imgA.id) : [];
      const annsB = imgB ? annotations.filter((a) => a.imageId === imgB.id) : [];

      const firstNumericMeasure = (list: typeof annotations): number | null => {
        const hit = list.find(
          (a) => a.measurementValue !== null && Number.isFinite(Number(a.measurementValue)),
        );
        return hit ? Number(hit.measurementValue) : null;
      };

      const comparison = evaluateLongitudinalStudyComparison(
        {
          id: rowA.study.id,
          tenantId,
          patientId: rowA.study.patientId,
          modality: rowA.study.modality,
          studyTitle: rowA.study.studyTitle,
          studyDate: rowA.study.studyDate,
          qualityStatus: rowA.study.qualityStatus,
          annotationsCount: annsA.length,
          primaryMeasurementMm: firstNumericMeasure(annsA),
        },
        {
          id: rowB.study.id,
          tenantId,
          patientId: rowB.study.patientId,
          modality: rowB.study.modality,
          studyTitle: rowB.study.studyTitle,
          studyDate: rowB.study.studyDate,
          qualityStatus: rowB.study.qualityStatus,
          annotationsCount: annsB.length,
          primaryMeasurementMm: firstNumericMeasure(annsB),
        },
      );

      if (!comparison.allowed) {
        res.status(400).json({
          error: comparison.errorAr ?? 'تعذر إجراء المقارنة بين الدراستين.',
          code: comparison.errorCode,
        });
        return;
      }

      const signedA = imgA
        ? issueSignedMedicalImageToken({
            tenantId,
            imageId: imgA.id,
            patientId: rowA.study.patientId,
            ttlSeconds: 300,
          })
        : null;
      const signedB = imgB
        ? issueSignedMedicalImageToken({
            tenantId,
            imageId: imgB.id,
            patientId: rowB.study.patientId,
            ttlSeconds: 300,
          })
        : null;

      res.json({
        comparison,
        studyA: {
          ...rowA.study,
          patientName: rowA.patientName,
          patientMrn: rowA.patientMrn,
          primaryImage: imgA,
          signedStreamUrl: signedA ? `/api/imaging/stream/${signedA.token}` : null,
          annotations: annsA,
        },
        studyB: {
          ...rowB.study,
          patientName: rowB.patientName,
          patientMrn: rowB.patientMrn,
          primaryImage: imgB,
          signedStreamUrl: signedB ? `/api/imaging/stream/${signedB.token}` : null,
          annotations: annsB,
        },
      });
    } catch (error) {
      console.error('GET /api/imaging/studies/:id/compare/:compareId error:', error);
      res.status(500).json({ error: 'تعذر تحميل مقارنة الدراسات الطبية.' });
    }
  },
);

// ============================================================================
// 1. MEDICAL IMAGING CENTER ENDPOINTS (/api/imaging/*)
// ============================================================================

const createImagingStudySchema = z.object({
  patientId: z.number().int().positive(),
  doctorId: z.number().int().positive().nullable().optional(),
  specialtyCode: z.string().trim().min(2).max(60).nullable().optional(),
  examinationId: z.number().int().positive().nullable().optional(),
  modality: z.enum(ALLOWED_IMAGING_MODALITIES),
  bodyRegion: z.string().trim().min(2).max(160),
  studyTitle: z.string().trim().min(3).max(220),
  clinicalIndication: z.string().trim().max(600).nullable().optional(),
  imageCategory: z
    .enum(['ORIGINAL_CLINICAL', 'SMILE_PHOTO', 'INTRAORAL_PHOTO', 'RADIOGRAPH', 'DICOM_FRAME'])
    .default('ORIGINAL_CLINICAL'),
  fileName: z.string().trim().min(1).max(220),
  mimeType: z.string().trim().min(3).max(80),
  contentDataUrl: z.string().trim().min(20),
  widthPx: z.number().int().positive().max(12000).nullable().optional(),
  heightPx: z.number().int().positive().max(12000).nullable().optional(),
  metadataJson: z.record(z.string(), z.unknown()).optional(),
});

// GET /api/imaging/studies — List clinic's imaging studies with primary image & counts
imagingAndAiRouter.get(
  '/imaging/studies',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      await ensureClinicSpecialtiesInitialized(tenantId);

      const patientIdFilter = req.query['patientId']
        ? parsePositiveInt(req.query['patientId'])
        : null;
      const specialtyCodeFilter =
        typeof req.query['specialtyCode'] === 'string' && req.query['specialtyCode'].trim()
          ? req.query['specialtyCode'].trim().toUpperCase()
          : null;
      const modalityFilter =
        typeof req.query['modality'] === 'string' && req.query['modality'].trim()
          ? req.query['modality'].trim().toUpperCase()
          : null;

      if (req.query['patientId'] && !patientIdFilter) {
        res.status(400).json({ error: 'معرف المريض غير صالح.' });
        return;
      }

      if (patientIdFilter && !(await verifyPatientInTenant(tenantId, patientIdFilter))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      const conditions = [eq(imagingStudies.tenantId, tenantId)];
      if (patientIdFilter) {
        conditions.push(eq(imagingStudies.patientId, patientIdFilter));
      }
      if (modalityFilter) {
        conditions.push(eq(imagingStudies.modality, modalityFilter));
      }

      if (specialtyCodeFilter) {
        const [spec] = await db
          .select({ id: medicalSpecialties.id })
          .from(medicalSpecialties)
          .where(eq(medicalSpecialties.code, specialtyCodeFilter))
          .limit(1);
        if (spec) {
          conditions.push(eq(imagingStudies.medicalSpecialtyId, spec.id));
        }
      }

      const studyRows = await db
        .select({
          study: imagingStudies,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          doctorName: doctors.fullName,
          specialtyCode: medicalSpecialties.code,
          specialtyNameAr: medicalSpecialties.nameAr,
          specialtyNameEn: medicalSpecialties.nameEn,
        })
        .from(imagingStudies)
        .innerJoin(
          patients,
          and(eq(imagingStudies.patientId, patients.id), eq(patients.tenantId, tenantId)),
        )
        .leftJoin(
          doctors,
          and(eq(imagingStudies.doctorId, doctors.id), eq(doctors.tenantId, tenantId)),
        )
        .leftJoin(medicalSpecialties, eq(imagingStudies.medicalSpecialtyId, medicalSpecialties.id))
        .where(and(...conditions))
        .orderBy(desc(imagingStudies.studyDate), desc(imagingStudies.id));

      const studyIds = studyRows.map((r) => r.study.id);
      const imageRows =
        studyIds.length > 0
          ? await db
              .select()
              .from(medicalImages)
              .where(
                and(
                  eq(medicalImages.tenantId, tenantId),
                  inArray(medicalImages.studyId, studyIds),
                ),
              )
          : [];

      const imageIds = imageRows.map((img) => img.id);
      const [annotationCounts, simCounts] = await Promise.all([
        imageIds.length > 0
          ? db
              .select({
                imageId: imagingAnnotations.imageId,
                count: sql<number>`count(*)::int`,
              })
              .from(imagingAnnotations)
              .where(
                and(
                  eq(imagingAnnotations.tenantId, tenantId),
                  inArray(imagingAnnotations.imageId, imageIds),
                ),
              )
              .groupBy(imagingAnnotations.imageId)
          : Promise.resolve([]),
        imageIds.length > 0
          ? db
              .select({
                sourceImageId: aiGeneratedImages.sourceImageId,
                count: sql<number>`count(*)::int`,
              })
              .from(aiGeneratedImages)
              .where(
                and(
                  eq(aiGeneratedImages.tenantId, tenantId),
                  inArray(aiGeneratedImages.sourceImageId, imageIds),
                ),
              )
              .groupBy(aiGeneratedImages.sourceImageId)
          : Promise.resolve([]),
      ]);

      const annMap = new Map(annotationCounts.map((a) => [a.imageId, a.count]));
      const simMap = new Map(simCounts.map((s) => [s.sourceImageId, s.count]));
      const imagesByStudy = new Map<number, typeof imageRows>();
      for (const img of imageRows) {
        const list = imagesByStudy.get(img.studyId) ?? [];
        list.push(img);
        imagesByStudy.set(img.studyId, list);
      }

      const studies = studyRows.map((row) => {
        const imgs = imagesByStudy.get(row.study.id) ?? [];
        const primary = imgs[0] ?? null;
        const annotationsTotal = imgs.reduce((s, i) => s + (annMap.get(i.id) ?? 0), 0);
        const simulationsTotal = imgs.reduce((s, i) => s + (simMap.get(i.id) ?? 0), 0);
        return {
          ...row.study,
          patientName: row.patientName,
          patientMrn: row.patientMrn,
          doctorName: row.doctorName,
          specialtyCode: row.specialtyCode,
          specialtyNameAr: row.specialtyNameAr,
          specialtyNameEn: row.specialtyNameEn,
          imagesCount: imgs.length,
          annotationsCount: annotationsTotal,
          simulationsCount: simulationsTotal,
          primaryImage: primary
            ? {
                id: primary.id,
                imageCategory: primary.imageCategory,
                fileName: primary.fileName,
                mimeType: primary.mimeType,
                widthPx: primary.widthPx,
                heightPx: primary.heightPx,
                contentDataUrl: primary.contentDataUrl,
                qualityScore: primary.qualityScore,
                qualityPassed: primary.qualityPassed,
                isOriginal: primary.isOriginal,
                sha256Checksum: primary.sha256Checksum,
              }
            : null,
        };
      });

      res.json({ studies });
    } catch (error) {
      console.error('GET /api/imaging/studies error:', error);
      res.status(500).json({ error: 'تعذر تحميل دراسات التصوير الطبي.' });
    }
  },
);

// POST /api/imaging/studies — Upload new original medical image & create study
imagingAndAiRouter.post(
  '/imaging/studies',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = createImagingStudySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات دراسة التصوير غير مكتملة أو غير صالحة.',
          details: parsed.error.issues,
        });
        return;
      }

      const data = parsed.data;

      // Strict Multi-Tenant Ownership Verification (Anti-IDOR)
      if (!(await verifyPatientInTenant(tenantId, data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }
      if (data.doctorId && !(await verifyDoctorInTenant(tenantId, data.doctorId))) {
        res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
        return;
      }
      if (data.examinationId) {
        const [exam] = await db
          .select({ id: specialtyExaminations.id })
          .from(specialtyExaminations)
          .where(
            and(
              eq(specialtyExaminations.id, data.examinationId),
              eq(specialtyExaminations.tenantId, tenantId),
            ),
          )
          .limit(1);
        if (!exam) {
          res.status(404).json({ error: 'الفحص التخصصي المحدد غير موجود في هذه العيادة.' });
          return;
        }
      }

      // Validate Medical Image MIME, XSS Safety, Size, Checksum & Clinical Resolution Quality
      const imgValidation = validateMedicalImageUpload({
        fileName: data.fileName,
        mimeType: data.mimeType,
        contentDataUrl: data.contentDataUrl,
        widthPx: data.widthPx ?? null,
        heightPx: data.heightPx ?? null,
      });

      if (!imgValidation.valid) {
        res.status(400).json({
          error: imgValidation.errorAr || 'فشل فحص سلامة وجودة الصورة الطبية المرفوعة.',
          qualityStatus: imgValidation.qualityStatus,
        });
        return;
      }

      let medicalSpecialtyId: number | null = null;
      if (data.specialtyCode) {
        const [spec] = await db
          .select({ id: medicalSpecialties.id })
          .from(medicalSpecialties)
          .where(eq(medicalSpecialties.code, data.specialtyCode.trim().toUpperCase()))
          .limit(1);
        medicalSpecialtyId = spec?.id ?? null;
      }

      const studyUid = `HKM-STD-${tenantId}-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;

      const [createdStudy] = await db
        .insert(imagingStudies)
        .values({
          tenantId,
          patientId: data.patientId,
          doctorId: data.doctorId ?? null,
          medicalSpecialtyId,
          examinationId: data.examinationId ?? null,
          studyUid,
          modality: data.modality,
          bodyRegion: data.bodyRegion,
          studyTitle: data.studyTitle,
          clinicalIndication: data.clinicalIndication ?? null,
          status: 'UPLOADED',
          qualityStatus: imgValidation.qualityStatus,
        })
        .returning();

      const [createdImage] = await db
        .insert(medicalImages)
        .values({
          tenantId,
          studyId: createdStudy.id,
          patientId: data.patientId,
          medicalSpecialtyId,
          imageCategory: data.imageCategory,
          fileName: data.fileName,
          mimeType: imgValidation.normalizedMimeType,
          fileSizeBytes: imgValidation.estimatedByteSize,
          widthPx: data.widthPx ?? null,
          heightPx: data.heightPx ?? null,
          storageKey: `tenant_${tenantId}/studies/${createdStudy.id}/${data.fileName}`,
          contentDataUrl: data.contentDataUrl,
          sha256Checksum: imgValidation.sha256Checksum,
          metadataJson: {
            ...(data.metadataJson ?? {}),
            qualityReasonsAr: imgValidation.qualityReasonsAr,
          },
          qualityScore: String(imgValidation.qualityScore),
          qualityPassed: imgValidation.qualityPassed,
          isOriginal: true,
          uploadedByUserId: ctx.userId,
        })
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'MEDICAL_IMAGE_UPLOADED',
        entityType: 'IMAGING_STUDY',
        entityId: createdStudy.id,
        metadata: {
          patientId: data.patientId,
          modality: data.modality,
          imageId: createdImage.id,
          qualityStatus: imgValidation.qualityStatus,
          sha256Checksum: imgValidation.sha256Checksum,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({
        study: createdStudy,
        image: createdImage,
        qualityInspection: imgValidation,
      });
    } catch (error) {
      console.error('POST /api/imaging/studies error:', error);
      res.status(500).json({ error: 'تعذر حفظ دراسة التصوير الطبي.' });
    }
  },
);

// GET /api/imaging/studies/:id — Detailed study view with original images, ROI annotations & linked simulations
imagingAndAiRouter.get(
  '/imaging/studies/:id',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const studyId = parsePositiveInt(req.params['id']);
      if (!studyId) {
        res.status(400).json({ error: 'معرف الدراسة غير صالح.' });
        return;
      }

      const [studyRow] = await db
        .select({
          study: imagingStudies,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          doctorName: doctors.fullName,
          specialtyCode: medicalSpecialties.code,
          specialtyNameAr: medicalSpecialties.nameAr,
          specialtyNameEn: medicalSpecialties.nameEn,
        })
        .from(imagingStudies)
        .innerJoin(
          patients,
          and(eq(imagingStudies.patientId, patients.id), eq(patients.tenantId, tenantId)),
        )
        .leftJoin(
          doctors,
          and(eq(imagingStudies.doctorId, doctors.id), eq(doctors.tenantId, tenantId)),
        )
        .leftJoin(medicalSpecialties, eq(imagingStudies.medicalSpecialtyId, medicalSpecialties.id))
        .where(and(eq(imagingStudies.id, studyId), eq(imagingStudies.tenantId, tenantId)))
        .limit(1);

      if (!studyRow) {
        res.status(404).json({ error: 'دراسة التصوير غير موجودة في هذه العيادة.' });
        return;
      }

      const images = await db
        .select()
        .from(medicalImages)
        .where(and(eq(medicalImages.studyId, studyId), eq(medicalImages.tenantId, tenantId)))
        .orderBy(medicalImages.id);

      const imageIds = images.map((i) => i.id);
      const [annotations, generatedSimulations] = await Promise.all([
        imageIds.length > 0
          ? db
              .select()
              .from(imagingAnnotations)
              .where(
                and(
                  eq(imagingAnnotations.tenantId, tenantId),
                  inArray(imagingAnnotations.imageId, imageIds),
                ),
              )
              .orderBy(imagingAnnotations.id)
          : Promise.resolve([]),
        imageIds.length > 0
          ? db
              .select()
              .from(aiGeneratedImages)
              .where(
                and(
                  eq(aiGeneratedImages.tenantId, tenantId),
                  inArray(aiGeneratedImages.sourceImageId, imageIds),
                ),
              )
              .orderBy(desc(aiGeneratedImages.createdAt))
          : Promise.resolve([]),
      ]);

      res.json({
        study: {
          ...studyRow.study,
          patientName: studyRow.patientName,
          patientMrn: studyRow.patientMrn,
          doctorName: studyRow.doctorName,
          specialtyCode: studyRow.specialtyCode,
          specialtyNameAr: studyRow.specialtyNameAr,
          specialtyNameEn: studyRow.specialtyNameEn,
        },
        images,
        annotations,
        generatedSimulations,
      });
    } catch (error) {
      console.error('GET /api/imaging/studies/:id error:', error);
      res.status(500).json({ error: 'تعذر تحميل تفاصيل دراسة التصوير.' });
    }
  },
);

// PATCH /api/imaging/studies/:id/status — Update clinical review status of an imaging study
imagingAndAiRouter.patch(
  '/imaging/studies/:id/status',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const studyId = parsePositiveInt(req.params['id']);
      if (!studyId) {
        res.status(400).json({ error: 'معرف الدراسة غير صالح.' });
        return;
      }

      const statusSchema = z.object({
        status: z.enum(['UPLOADED', 'UNDER_REVIEW', 'REVIEWED']),
      });
      const parsed = statusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'حالة المراجعة غير صالحة.' });
        return;
      }

      const [updated] = await db
        .update(imagingStudies)
        .set({
          status: parsed.data.status,
          updatedAt: new Date(),
        })
        .where(and(eq(imagingStudies.id, studyId), eq(imagingStudies.tenantId, tenantId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'دراسة التصوير غير موجودة في هذه العيادة.' });
        return;
      }

      res.json({ study: updated });
    } catch (error) {
      console.error('PATCH /api/imaging/studies/:id/status error:', error);
      res.status(500).json({ error: 'تعذر تحديث حالة الدراسة.' });
    }
  },
);

const createAnnotationSchema = z.object({
  label: z.string().trim().min(2).max(180),
  annotationType: z.enum(['ROI_BOX', 'POLYGON', 'MEASUREMENT', 'TOOTH_MARKER', 'POINT']),
  coordinatesJson: z.record(z.string(), z.unknown()),
  measurementValue: z.number().min(0).max(9999).nullable().optional(),
  measurementUnit: z.string().trim().max(24).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

// POST /api/imaging/images/:id/annotations — Add ROI / Tooth Marker / Measurement annotation
imagingAndAiRouter.post(
  '/imaging/images/:id/annotations',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const imageId = parsePositiveInt(req.params['id']);
      if (!imageId) {
        res.status(400).json({ error: 'معرف الصورة الطبية غير صالح.' });
        return;
      }

      const parsed = createAnnotationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات العلامة التشريحية أو القياس غير صالحة.',
          details: parsed.error.issues,
        });
        return;
      }

      const [img] = await db
        .select()
        .from(medicalImages)
        .where(and(eq(medicalImages.id, imageId), eq(medicalImages.tenantId, tenantId)))
        .limit(1);

      if (!img) {
        res.status(404).json({ error: 'الصورة الطبية غير موجودة في هذه العيادة.' });
        return;
      }

      const [created] = await db
        .insert(imagingAnnotations)
        .values({
          tenantId,
          imageId: img.id,
          authorType: 'DOCTOR',
          label: parsed.data.label,
          annotationType: parsed.data.annotationType,
          coordinatesJson: parsed.data.coordinatesJson,
          measurementValue:
            parsed.data.measurementValue !== undefined && parsed.data.measurementValue !== null
              ? String(parsed.data.measurementValue)
              : null,
          measurementUnit: parsed.data.measurementUnit ?? null,
          notes: parsed.data.notes ?? null,
          createdByUserId: ctx.userId,
        })
        .returning();

      await db
        .update(imagingStudies)
        .set({ status: 'UNDER_REVIEW', updatedAt: new Date() })
        .where(
          and(
            eq(imagingStudies.id, img.studyId),
            eq(imagingStudies.tenantId, tenantId),
            eq(imagingStudies.status, 'UPLOADED'),
          ),
        );

      res.status(201).json({ annotation: created });
    } catch (error) {
      console.error('POST /api/imaging/images/:id/annotations error:', error);
      res.status(500).json({ error: 'تعذر حفظ العلامة على الصورة الطبية.' });
    }
  },
);

// DELETE /api/imaging/annotations/:id — Delete tenant-owned annotation
imagingAndAiRouter.delete(
  '/imaging/annotations/:id',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const annotationId = parsePositiveInt(req.params['id']);
      if (!annotationId) {
        res.status(400).json({ error: 'معرف العلامة غير صالح.' });
        return;
      }

      const [deleted] = await db
        .delete(imagingAnnotations)
        .where(
          and(
            eq(imagingAnnotations.id, annotationId),
            eq(imagingAnnotations.tenantId, tenantId),
          ),
        )
        .returning();

      if (!deleted) {
        res.status(404).json({ error: 'العلامة المحددة غير موجودة في هذه العيادة.' });
        return;
      }

      res.json({ deletedId: deleted.id });
    } catch (error) {
      console.error('DELETE /api/imaging/annotations/:id error:', error);
      res.status(500).json({ error: 'تعذر حذف العلامة.' });
    }
  },
);

// ============================================================================
// 2. CENTRAL HAKEEM AI ENGINE & GOVERNANCE ENDPOINTS (/api/ai-engine/*)
// ============================================================================

// GET /api/ai-engine/overview — Model Governance Registry, Usage Stats, Recommendations & Audit Trail
imagingAndAiRouter.get(
  '/ai-engine/overview',
  requireAnyPermission(['ai:use', 'emr:read', 'settings:read']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const canReadEmr = hasPermission(ctx.role, 'emr:read', ctx.permissions);

      await ensureClinicSpecialtiesInitialized(tenantId);

      const [modelsList, versionsList, validationsList, reqRows, resRows, simCountRows, auditRows] =
        await Promise.all([
          db.select().from(aiModels).orderBy(aiModels.id),
          db.select().from(aiModelVersions).orderBy(desc(aiModelVersions.id)),
          db.select().from(aiModelValidations).orderBy(desc(aiModelValidations.id)),
          db
            .select({
              status: aiRequests.status,
              workflowType: aiRequests.workflowType,
            })
            .from(aiRequests)
            .where(eq(aiRequests.tenantId, tenantId)),
          db
            .select({
              reviewStatus: aiResults.reviewStatus,
            })
            .from(aiResults)
            .where(eq(aiResults.tenantId, tenantId)),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(aiGeneratedImages)
            .where(eq(aiGeneratedImages.tenantId, tenantId)),
          db
            .select()
            .from(aiAuditLogs)
            .where(eq(aiAuditLogs.tenantId, tenantId))
            .orderBy(desc(aiAuditLogs.createdAt), desc(aiAuditLogs.id))
            .limit(40),
        ]);

      const models = modelsList.map((m) => {
        const vers = versionsList
          .filter((v) => v.modelId === m.id)
          .map((v) => ({
            ...v,
            validations: validationsList.filter((val) => val.modelVersionId === v.id),
          }));
        return {
          ...m,
          versions: vers,
        };
      });

      const usageStats = {
        totalRequests: reqRows.length,
        completedRequests: reqRows.filter((r) => r.status === 'COMPLETED').length,
        blockedGovernanceRequests: reqRows.filter((r) => r.status === 'BLOCKED_UNVALIDATED').length,
        pendingHumanReviews: resRows.filter((r) => r.reviewStatus === 'AI_SUGGESTION_PENDING')
          .length,
        approvedByDoctors: resRows.filter(
          (r) => r.reviewStatus === 'DOCTOR_APPROVED' || r.reviewStatus === 'DOCTOR_EDITED',
        ).length,
        rejectedByDoctors: resRows.filter((r) => r.reviewStatus === 'DOCTOR_REJECTED').length,
        savedSmileSimulations: simCountRows[0]?.count ?? 0,
      };

      let recommendations: Array<Record<string, unknown>> = [];
      if (canReadEmr) {
        const recRows = await db
          .select({
            rec: clinicalRecommendations,
            result: aiResults,
            patientName: patients.fullName,
            patientMrn: patients.mrn,
            specialtyCode: medicalSpecialties.code,
            specialtyNameAr: medicalSpecialties.nameAr,
            specialtyNameEn: medicalSpecialties.nameEn,
          })
          .from(clinicalRecommendations)
          .innerJoin(
            patients,
            and(
              eq(clinicalRecommendations.patientId, patients.id),
              eq(patients.tenantId, tenantId),
            ),
          )
          .leftJoin(
            aiResults,
            and(
              eq(clinicalRecommendations.aiResultId, aiResults.id),
              eq(aiResults.tenantId, tenantId),
            ),
          )
          .leftJoin(
            medicalSpecialties,
            eq(clinicalRecommendations.medicalSpecialtyId, medicalSpecialties.id),
          )
          .where(eq(clinicalRecommendations.tenantId, tenantId))
          .orderBy(desc(clinicalRecommendations.createdAt), desc(clinicalRecommendations.id))
          .limit(30);

        const recIds = recRows.map((r) => r.rec.id);
        const evidenceRows =
          recIds.length > 0
            ? await db
                .select()
                .from(clinicalEvidence)
                .where(
                  and(
                    eq(clinicalEvidence.tenantId, tenantId),
                    inArray(clinicalEvidence.recommendationId, recIds),
                  ),
                )
            : [];

        const evByRec = new Map<number, typeof evidenceRows>();
        for (const ev of evidenceRows) {
          const list = evByRec.get(ev.recommendationId) ?? [];
          list.push(ev);
          evByRec.set(ev.recommendationId, list);
        }

        recommendations = recRows.map((r) => ({
          id: r.rec.id,
          aiResultId: r.rec.aiResultId,
          patientId: r.rec.patientId,
          patientName: r.patientName,
          patientMrn: r.patientMrn,
          specialtyCode: r.specialtyCode ?? 'INTERNAL_MEDICINE',
          specialtyNameAr: r.specialtyNameAr ?? 'عام',
          specialtyNameEn: r.specialtyNameEn ?? 'General',
          title: r.rec.title,
          recommendationText: r.rec.recommendationText,
          basisOfRecommendation: r.rec.basisOfRecommendation,
          uncertaintyLevel: r.rec.uncertaintyLevel,
          missingInfoText: r.rec.missingInfoText,
          reviewStatus: r.rec.reviewStatus,
          resultReviewStatus: r.result?.reviewStatus ?? 'AI_SUGGESTION_PENDING',
          confidenceScore: r.result?.confidenceScore ?? '0.78',
          uncertaintyNotes: r.result?.uncertaintyNotes ?? null,
          structuredOutputJson: r.result?.structuredOutputJson ?? {},
          evidence: evByRec.get(r.rec.id) ?? [],
          createdAt: r.rec.createdAt,
        }));
      }

      const sanitizedAuditLogs = auditRows.map((log) => ({
        id: log.id,
        specialtyCode: log.specialtyCode,
        action: log.action,
        modelProvider: log.modelProvider,
        modelVersion: log.modelVersion,
        safetyCheckStatus: log.safetyCheckStatus,
        patientId: canReadEmr ? log.patientId : null,
        metadataJson: canReadEmr ? log.metadataJson : { redactedClinicalMetadata: true },
        createdAt: log.createdAt,
      }));

      res.json({
        models,
        usageStats,
        clinicalRestricted: !canReadEmr,
        recommendations,
        auditLogs: sanitizedAuditLogs,
      });
    } catch (error) {
      console.error('GET /api/ai-engine/overview error:', error);
      res.status(500).json({ error: 'تعذر تحميل بيانات محرك الذكاء الطبي.' });
    }
  },
);

// POST /api/ai-engine/clinical-copilot — Execute Explainable Multi-Specialty Clinical Copilot
const clinicalCopilotSchema = z.object({
  patientId: z.number().int().positive(),
  specialtyCode: z.string().trim().min(2).max(60),
  examinationId: z.number().int().positive().nullable().optional(),
  clinicalQuestion: z.string().trim().min(5).max(2000),
  language: z.enum(['ar', 'en']).optional(),
});

imagingAndAiRouter.post(
  '/ai-engine/clinical-copilot',
  requirePermission('emr:read'),
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = clinicalCopilotSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات استفسار المساعد السريري غير مكتملة.',
          details: parsed.error.issues,
        });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, parsed.data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      if (parsed.data.examinationId) {
        const [exam] = await db
          .select({ id: specialtyExaminations.id })
          .from(specialtyExaminations)
          .where(
            and(
              eq(specialtyExaminations.id, parsed.data.examinationId),
              eq(specialtyExaminations.tenantId, tenantId),
            ),
          )
          .limit(1);
        if (!exam) {
          res.status(404).json({ error: 'الفحص التخصصي المحدد غير موجود في هذه العيادة.' });
          return;
        }
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, parsed.data.specialtyCode))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي.',
          code: 'SPECIALTY_NOT_ENABLED',
        });
        return;
      }

      const output = await executeSpecialtyClinicalCopilot({
        tenantId,
        ctx,
        patientId: parsed.data.patientId,
        specialtyCode: parsed.data.specialtyCode,
        examinationId: parsed.data.examinationId ?? null,
        clinicalQuestion: parsed.data.clinicalQuestion,
        language: parsed.data.language ?? 'ar',
        ipAddress: req.ip ?? null,
      });

      res.status(201).json(output);
    } catch (error) {
      console.error('POST /api/ai-engine/clinical-copilot error:', error);
      res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : 'تعذر تنفيذ تحليل المساعد السريري في الوقت الحالي.',
      });
    }
  },
);

// POST /api/ai-engine/imaging-assist — Governed Imaging Safety Gate & Assistive Checklist
const imagingAssistSchema = z.object({
  studyId: z.number().int().positive(),
  mode: z.enum(['SPECIALIST_DIAGNOSTIC', 'ASSISTIVE_CHECKLIST']),
  requestedModelCode: z.string().trim().max(80).optional(),
  language: z.enum(['ar', 'en']).optional(),
});

imagingAndAiRouter.post(
  '/ai-engine/imaging-assist',
  requirePermission('emr:read'),
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = imagingAssistSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات طلب مراجعة التصوير غير صالحة.' });
        return;
      }

      const [study] = await db
        .select({ id: imagingStudies.id })
        .from(imagingStudies)
        .where(and(eq(imagingStudies.id, parsed.data.studyId), eq(imagingStudies.tenantId, tenantId)))
        .limit(1);

      if (!study) {
        res.status(404).json({ error: 'دراسة التصوير غير موجودة في هذه العيادة.' });
        return;
      }

      const result = await executeImagingGovernanceOrAssist({
        tenantId,
        ctx,
        studyId: parsed.data.studyId,
        mode: parsed.data.mode,
        requestedModelCode: parsed.data.requestedModelCode,
        language: parsed.data.language ?? 'ar',
        ipAddress: req.ip ?? null,
      });

      res.json(result);
    } catch (error) {
      console.error('POST /api/ai-engine/imaging-assist error:', error);
      res.status(502).json({
        error:
          error instanceof Error ? error.message : 'تعذر تنفيذ فحص التصوير الطبي عبر المحرك.',
      });
    }
  },
);

// ============================================================================
// 3. HAKEEM DENTAL AI & AI SMILE DESIGN ENDPOINTS
// ============================================================================

async function rejectIfSmileDentistryDisabled(
  tenantId: number,
  res: import('express').Response,
): Promise<boolean> {
  if (!(await isTenantSpecialtyEnabled(tenantId, 'DENTISTRY'))) {
    res.status(403).json({
      error: 'استوديو طب وتجميل الأسنان غير مفعل في حساب عيادتك الحالي.',
      code: 'SPECIALTY_NOT_ENABLED',
    });
    return true;
  }
  return false;
}

const analyzeSmileDesignSchema = z.object({
  patientId: z.number().int().positive(),
  sourceImageId: z.number().int().positive(),
  simulationType: z.enum(ALLOWED_SMILE_SIMULATION_TYPES),
  targetTeeth: z.array(z.string().trim().min(2).max(4)).min(1).max(32),
  requestedShade: z.string().trim().min(2).max(16).default('BL2'),
  clinicalGoals: z.string().trim().max(500).optional(),
  consentVerified: z.boolean(),
  useAiClinicalNotes: z.boolean().default(false),
  language: z.enum(['ar', 'en']).optional(),
});

// POST /api/ai-engine/smile-design/analyze — Run Smile Design Planning & Generate 3 Variation Parameters
imagingAndAiRouter.post(
  '/ai-engine/smile-design/analyze',
  requirePermission('emr:write'),
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = analyzeSmileDesignSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات طلب تصميم الابتسامة غير مكتملة.',
          details: parsed.error.issues,
        });
        return;
      }

      if (!parsed.data.consentVerified) {
        res.status(400).json({
          error:
            'لا يمكن توليد محاكاة تصميم الابتسامة قبل تأكيد إقرار وموافقة المريض بأن المحاكاة توضيحية وغير مضمونة طبياً.',
          code: 'CONSENT_REQUIRED',
        });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, parsed.data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      const [sourceImg] = await db
        .select({ id: medicalImages.id })
        .from(medicalImages)
        .where(
          and(
            eq(medicalImages.id, parsed.data.sourceImageId),
            eq(medicalImages.tenantId, tenantId),
            eq(medicalImages.patientId, parsed.data.patientId),
          ),
        )
        .limit(1);

      if (!sourceImg) {
        res.status(404).json({ error: 'الصورة الأصلية المحددة غير موجودة في ملف هذا المريض.' });
        return;
      }

      if (await rejectIfSmileDentistryDisabled(tenantId, res)) return;

      const output = await executeAiSmileDesignAnalysis({
        tenantId,
        ctx,
        patientId: parsed.data.patientId,
        sourceImageId: parsed.data.sourceImageId,
        simulationType: parsed.data.simulationType,
        targetTeeth: parsed.data.targetTeeth,
        requestedShade: parsed.data.requestedShade,
        clinicalGoals: parsed.data.clinicalGoals,
        consentVerified: parsed.data.consentVerified,
        useAiClinicalNotes: parsed.data.useAiClinicalNotes,
        language: parsed.data.language ?? 'ar',
        ipAddress: req.ip ?? null,
      });

      res.status(201).json(output);
    } catch (error) {
      console.error('POST /api/ai-engine/smile-design/analyze error:', error);
      res.status(502).json({
        error:
          error instanceof Error ? error.message : 'تعذر تنفيذ تخطيط تصميم الابتسامة الرقمي.',
      });
    }
  },
);

const saveSmileSimulationSchema = z.object({
  patientId: z.number().int().positive(),
  sourceImageId: z.number().int().positive(),
  aiRequestId: z.number().int().positive().nullable().optional(),
  simulationType: z.enum(ALLOWED_SMILE_SIMULATION_TYPES),
  targetTeeth: z.array(z.string().trim().min(2).max(4)).min(1).max(32),
  parametersJson: z.record(z.string(), z.unknown()),
  generatedDataUrl: z.string().trim().min(40),
  doctorNotes: z.string().trim().max(800).nullable().optional(),
  consentVerified: z.boolean(),
});

// POST /api/ai-engine/smile-design/save-simulation — Persist Watermarked Simulation Separately in ai_generated_images
imagingAndAiRouter.post(
  '/ai-engine/smile-design/save-simulation',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = saveSmileSimulationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'بيانات حفظ تصميم الابتسامة غير صالحة.',
          details: parsed.error.issues,
        });
        return;
      }

      const data = parsed.data;
      if (!data.consentVerified) {
        res.status(400).json({
          error: 'يلزم تأكيد موافقة المريض لحفظ المحاكاة التوضيحية في الملف.',
          code: 'CONSENT_REQUIRED',
        });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      // Verify original source image belongs to this tenant & patient (never modified!)
      const [sourceImg] = await db
        .select()
        .from(medicalImages)
        .where(
          and(
            eq(medicalImages.id, data.sourceImageId),
            eq(medicalImages.tenantId, tenantId),
            eq(medicalImages.patientId, data.patientId),
          ),
        )
        .limit(1);

      if (!sourceImg) {
        res.status(404).json({ error: 'الصورة الأصلية المحددة غير موجودة في ملف هذا المريض.' });
        return;
      }

      if (await rejectIfSmileDentistryDisabled(tenantId, res)) return;

      if (data.aiRequestId) {
        const [reqRow] = await db
          .select({ id: aiRequests.id })
          .from(aiRequests)
          .where(and(eq(aiRequests.id, data.aiRequestId), eq(aiRequests.tenantId, tenantId)))
          .limit(1);
        if (!reqRow) {
          res.status(404).json({ error: 'معرف طلب الذكاء الاصطناعي غير موجود في هذه العيادة.' });
          return;
        }
      }

      // Validate generated simulation image MIME/XSS safety
      const simImgCheck = validateMedicalImageUpload({
        fileName: `smile_simulation_${data.simulationType.toLowerCase()}.png`,
        mimeType: data.generatedDataUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png',
        contentDataUrl: data.generatedDataUrl,
      });

      if (!simImgCheck.valid) {
        res.status(400).json({
          error: simImgCheck.errorAr || 'بيانات صورة المحاكاة المولدة غير صالحة.',
        });
        return;
      }

      const watermark = enforceSimulationWatermark(MANDATORY_SIMULATION_WATERMARK);

      const [savedSim] = await db
        .insert(aiGeneratedImages)
        .values({
          tenantId,
          aiRequestId: data.aiRequestId ?? null,
          patientId: data.patientId,
          sourceImageId: sourceImg.id,
          simulationType: data.simulationType,
          targetTeethJson: data.targetTeeth,
          parametersJson: {
            ...data.parametersJson,
            sha256Checksum: simImgCheck.sha256Checksum,
            consentVerified: true,
          },
          modelUsed: 'HAKEEM_SMILE_VISUAL_SIMULATOR',
          modelVersion: '2.0.0-assistive-preview',
          watermarkText: watermark,
          generatedDataUrl: data.generatedDataUrl,
          doctorNotes: data.doctorNotes ?? null,
          approvalStatus: 'DRAFT_SIMULATION',
        })
        .returning();

      await db.insert(aiAuditLogs).values({
        tenantId,
        userId: ctx.userId,
        patientId: data.patientId,
        aiRequestId: data.aiRequestId ?? null,
        specialtyCode: 'DENTISTRY',
        action: 'SMILE_SIMULATION_SAVED_TO_PATIENT_FILE',
        modelProvider: 'VISUAL_SIMULATION',
        modelVersion: '2.0.0-assistive-preview',
        safetyCheckStatus: 'SEPARATE_STORAGE_AND_WATERMARK_VERIFIED',
        metadataJson: {
          simulationId: savedSim.id,
          sourceImageId: sourceImg.id,
          watermarkText: watermark,
        },
        ipAddress: req.ip ?? null,
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'AI_SMILE_SIMULATION_SAVED',
        entityType: 'AI_GENERATED_IMAGE',
        entityId: savedSim.id,
        metadata: {
          patientId: data.patientId,
          sourceImageId: sourceImg.id,
          simulationType: data.simulationType,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ simulation: savedSim });
    } catch (error) {
      console.error('POST /api/ai-engine/smile-design/save-simulation error:', error);
      res.status(500).json({ error: 'تعذر حفظ تصميم الابتسامة في ملف المريض.' });
    }
  },
);

// GET /api/ai-engine/smile-design/simulations — List Saved Smile Design Variations (with Before & After URLs)
imagingAndAiRouter.get(
  '/ai-engine/smile-design/simulations',
  requirePermission('emr:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const patientIdFilter = req.query['patientId']
        ? parsePositiveInt(req.query['patientId'])
        : null;

      if (req.query['patientId'] && !patientIdFilter) {
        res.status(400).json({ error: 'معرف المريض غير صالح.' });
        return;
      }

      if (patientIdFilter && !(await verifyPatientInTenant(tenantId, patientIdFilter))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      if (await rejectIfSmileDentistryDisabled(tenantId, res)) return;

      const conditions = [eq(aiGeneratedImages.tenantId, tenantId)];
      if (patientIdFilter) {
        conditions.push(eq(aiGeneratedImages.patientId, patientIdFilter));
      }

      const rows = await db
        .select({
          sim: aiGeneratedImages,
          patientName: patients.fullName,
          patientMrn: patients.mrn,
          sourceImageUrl: medicalImages.contentDataUrl,
          sourceFileName: medicalImages.fileName,
          approvedDoctorName: doctors.fullName,
        })
        .from(aiGeneratedImages)
        .innerJoin(
          patients,
          and(eq(aiGeneratedImages.patientId, patients.id), eq(patients.tenantId, tenantId)),
        )
        .innerJoin(
          medicalImages,
          and(
            eq(aiGeneratedImages.sourceImageId, medicalImages.id),
            eq(medicalImages.tenantId, tenantId),
          ),
        )
        .leftJoin(
          doctors,
          and(
            eq(aiGeneratedImages.approvedByDoctorId, doctors.id),
            eq(doctors.tenantId, tenantId),
          ),
        )
        .where(and(...conditions))
        .orderBy(desc(aiGeneratedImages.createdAt), desc(aiGeneratedImages.id));

      const simulations = rows.map((r) => ({
        ...r.sim,
        patientName: r.patientName,
        patientMrn: r.patientMrn,
        sourceImageUrl: r.sourceImageUrl,
        sourceFileName: r.sourceFileName,
        approvedDoctorName: r.approvedDoctorName,
      }));

      res.json({ simulations });
    } catch (error) {
      console.error('GET /api/ai-engine/smile-design/simulations error:', error);
      res.status(500).json({ error: 'تعذر تحميل سجل محاكاة تصميم الابتسامة.' });
    }
  },
);

// POST /api/ai-engine/smile-design/simulations/:id/approve — Doctor Approval of Smile Preview Concept
imagingAndAiRouter.post(
  '/ai-engine/smile-design/simulations/:id/approve',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const simulationId = parsePositiveInt(req.params['id']);
      if (!simulationId) {
        res.status(400).json({ error: 'معرف المحاكاة غير صالح.' });
        return;
      }

      const approveSchema = z.object({
        doctorId: z.number().int().positive().nullable().optional(),
        doctorNotes: z.string().trim().max(800).nullable().optional(),
      });
      const parsed = approveSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات اعتماد الطبيب غير صالحة.' });
        return;
      }

      const [sim] = await db
        .select()
        .from(aiGeneratedImages)
        .where(
          and(eq(aiGeneratedImages.id, simulationId), eq(aiGeneratedImages.tenantId, tenantId)),
        )
        .limit(1);

      if (!sim) {
        res.status(404).json({ error: 'تصميم المحاكاة المحدد غير موجود في هذه العيادة.' });
        return;
      }

      if (await rejectIfSmileDentistryDisabled(tenantId, res)) return;

      let resolvedDoctorId: number | null = null;
      if (parsed.data.doctorId) {
        if (!(await verifyDoctorInTenant(tenantId, parsed.data.doctorId))) {
          res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
          return;
        }
        resolvedDoctorId = parsed.data.doctorId;
      } else {
        const [firstDoc] = await db
          .select({ id: doctors.id })
          .from(doctors)
          .where(eq(doctors.tenantId, tenantId))
          .limit(1);
        resolvedDoctorId = firstDoc?.id ?? null;
      }

      const [updated] = await db
        .update(aiGeneratedImages)
        .set({
          approvalStatus: 'DOCTOR_APPROVED_PREVIEW',
          approvedByDoctorId: resolvedDoctorId,
          doctorNotes: parsed.data.doctorNotes ?? sim.doctorNotes,
        })
        .where(
          and(eq(aiGeneratedImages.id, simulationId), eq(aiGeneratedImages.tenantId, tenantId)),
        )
        .returning();

      if (resolvedDoctorId) {
        await db.insert(doctorApprovals).values({
          tenantId,
          patientId: sim.patientId,
          doctorId: resolvedDoctorId,
          entityType: 'SMILE_SIMULATION',
          entityId: sim.id,
          approvalStatus: 'APPROVED',
          clinicalAttestation:
            parsed.data.doctorNotes ||
            'اعتماد تصور مبدئي توضيحي (غير مضمون سريرياً) لمناقشته مع المريض.',
        });
      }

      await db.insert(aiAuditLogs).values({
        tenantId,
        userId: ctx.userId,
        patientId: sim.patientId,
        aiRequestId: sim.aiRequestId,
        specialtyCode: 'DENTISTRY',
        action: 'SMILE_SIMULATION_DOCTOR_APPROVED_PREVIEW',
        modelProvider: 'VISUAL_SIMULATION',
        modelVersion: sim.modelVersion,
        safetyCheckStatus: 'HUMAN_DOCTOR_PREVIEW_APPROVED',
        metadataJson: { simulationId: sim.id, doctorId: resolvedDoctorId },
        ipAddress: req.ip ?? null,
      });

      res.json({ simulation: updated });
    } catch (error) {
      console.error('POST /api/ai-engine/smile-design/simulations/:id/approve error:', error);
      res.status(500).json({ error: 'تعذر اعتماد تصور تصميم الابتسامة.' });
    }
  },
);

// POST /api/ai-engine/results/:id/review — Human-in-the-Loop Physician Review of AI Result
const reviewAiResultSchema = z.object({
  decision: z.enum(['APPROVED', 'EDITED_AND_APPROVED', 'REJECTED']),
  editedSummaryText: z.string().trim().max(4000).optional(),
  reviewNotes: z.string().trim().max(1000).optional(),
  doctorId: z.number().int().positive().nullable().optional(),
});

imagingAndAiRouter.post(
  '/ai-engine/results/:id/review',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const aiResultId = parsePositiveInt(req.params['id']);
      if (!aiResultId) {
        res.status(400).json({ error: 'معرف نتيجة الذكاء الاصطناعي غير صالح.' });
        return;
      }

      const parsed = reviewAiResultSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات المراجعة السريرية غير صالحة.' });
        return;
      }

      if (
        parsed.data.doctorId &&
        !(await verifyDoctorInTenant(tenantId, parsed.data.doctorId))
      ) {
        res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
        return;
      }

      const reviewed = await reviewAiResultByPhysician({
        tenantId,
        ctx,
        aiResultId,
        decision: parsed.data.decision,
        editedSummaryText: parsed.data.editedSummaryText,
        reviewNotes: parsed.data.reviewNotes,
        doctorId: parsed.data.doctorId ?? null,
        ipAddress: req.ip ?? null,
      });

      if (!reviewed) {
        res.status(404).json({ error: 'نتيجة الذكاء الاصطناعي غير موجودة في هذه العيادة.' });
        return;
      }

      res.json(reviewed);
    } catch (error) {
      console.error('POST /api/ai-engine/results/:id/review error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر حفظ قرار مراجعة الطبيب.',
      });
    }
  },
);

// ============================================================================
// 5. ALL-SPECIALTY AI CLINICAL SUITE ENDPOINTS (/api/ai-engine/specialty-suite/*)
// ============================================================================

const specialtyImagingReadSchema = z.object({
  patientId: z.number().int().positive(),
  specialtyCode: z.string().trim().min(2).max(60),
  studyId: z.number().int().positive().nullable().optional(),
  inlineImage: z
    .object({
      fileName: z.string().trim().min(1).max(220),
      mimeType: z.string().trim().min(3).max(80),
      contentDataUrl: z.string().trim().min(20),
      modality: z.enum(ALLOWED_IMAGING_MODALITIES),
      bodyRegion: z.string().trim().min(2).max(180),
      studyTitle: z.string().trim().min(3).max(220),
      widthPx: z.number().int().positive().max(12000).nullable().optional(),
      heightPx: z.number().int().positive().max(12000).nullable().optional(),
    })
    .nullable()
    .optional(),
  clinicalIndication: z.string().trim().min(3).max(1200),
  saveRoiAnnotations: z.boolean().optional(),
  language: z.enum(['ar', 'en']).default('ar'),
});

imagingAndAiRouter.post(
  '/ai-engine/specialty-suite/imaging-read',
  requirePermission('emr:read'),
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = specialtyImagingReadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات فحص وقراءة الأشعة الطبية غير مكتملة أو غير صالحة.' });
        return;
      }

      const specialtyCode = normalizeMedicalSpecialtyCode(parsed.data.specialtyCode);
      if (!specialtyCode) {
        res.status(400).json({ error: 'رمز التخصص الطبي غير معتمد.' });
        return;
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, specialtyCode))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي.',
          code: 'SPECIALTY_NOT_ENABLED_FOR_TENANT',
        });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, parsed.data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      if (parsed.data.inlineImage && !hasPermission(ctx.role, 'emr:write', ctx.permissions)) {
        res.status(403).json({ error: 'رفع صورة أشعة جديدة لملف المريض يتطلب صلاحية التوثيق السريري (emr:write).' });
        return;
      }

      const result = await executeSpecialtyMedicalImagingAiReader({
        tenantId,
        ctx,
        patientId: parsed.data.patientId,
        specialtyCode,
        studyId: parsed.data.studyId ?? null,
        inlineImage: parsed.data.inlineImage ?? null,
        clinicalIndication: parsed.data.clinicalIndication,
        saveRoiAnnotations: Boolean(parsed.data.saveRoiAnnotations),
        language: parsed.data.language,
        ipAddress: req.ip ?? null,
      });

      res.json(result);
    } catch (error) {
      console.error('POST /api/ai-engine/specialty-suite/imaging-read error:', error);
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'تعذر تنفيذ قراءة وفحص الأشعة بالذكاء الاصطناعي.',
      });
    }
  },
);

const specialtyDiagnoseAndRxSchema = z.object({
  patientId: z.number().int().positive(),
  specialtyCode: z.string().trim().min(2).max(60),
  chiefComplaint: z.string().trim().min(3).max(2000),
  clinicalFindings: z.string().trim().min(3).max(3000),
  measurementsSummary: z.string().trim().max(1200).optional(),
  numericContext: z
    .object({
      weightKg: z.number().positive().max(300).nullable().optional(),
      ageYears: z.number().min(0).max(130).nullable().optional(),
      creatinineMgDl: z.number().positive().max(25).nullable().optional(),
      potassiumMeqL: z.number().positive().max(12).nullable().optional(),
      iopMaxMmHg: z.number().positive().max(90).nullable().optional(),
      qtcMs: z.number().positive().max(800).nullable().optional(),
      isPregnant: z.boolean().nullable().optional(),
    })
    .optional(),
  language: z.enum(['ar', 'en']).default('ar'),
});

imagingAndAiRouter.post(
  '/ai-engine/specialty-suite/diagnose-and-prescribe',
  requirePermission('emr:read'),
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = specialtyDiagnoseAndRxSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات الشكوى والفحص السريري غير مكتملة لتحليل التشخيص والأدوية.' });
        return;
      }

      const specialtyCode = normalizeMedicalSpecialtyCode(parsed.data.specialtyCode);
      if (!specialtyCode) {
        res.status(400).json({ error: 'رمز التخصص الطبي غير معتمد.' });
        return;
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, specialtyCode))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي.',
          code: 'SPECIALTY_NOT_ENABLED_FOR_TENANT',
        });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, parsed.data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      const result = await executeSpecialtyDiagnosisAndPrescriptionAi({
        tenantId,
        ctx,
        patientId: parsed.data.patientId,
        specialtyCode,
        chiefComplaint: parsed.data.chiefComplaint,
        clinicalFindings: parsed.data.clinicalFindings,
        measurementsSummary: parsed.data.measurementsSummary,
        numericContext: parsed.data.numericContext,
        language: parsed.data.language,
        ipAddress: req.ip ?? null,
      });

      res.json(result);
    } catch (error) {
      console.error('POST /api/ai-engine/specialty-suite/diagnose-and-prescribe error:', error);
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : 'تعذر توليد التشخيص التفريقي واقتراح الأدوية بالذكاء الاصطناعي.',
      });
    }
  },
);

const approveSpecialtyAiToEmrSchema = z.object({
  patientId: z.number().int().positive(),
  doctorId: z.number().int().positive().nullable().optional(),
  specialtyCode: z.string().trim().min(2).max(60),
  aiResultId: z.number().int().positive().nullable().optional(),
  chiefComplaint: z.string().trim().min(3).max(2000),
  clinicalExamination: z.string().trim().min(3).max(3000),
  diagnosisCode: z.string().trim().max(40).default(''),
  diagnosisText: z.string().trim().min(2).max(600),
  clinicalAssessment: z.string().trim().max(1500).optional(),
  treatmentPlanText: z.string().trim().min(3).max(3000),
  generalPrescriptionInstructions: z.string().trim().max(1500).optional(),
  selectedMedications: z
    .array(
      z.object({
        medicationId: z.number().int().positive().nullable().optional(),
        drugName: z.string().trim().min(2).max(220),
        genericName: z.string().trim().max(220).optional(),
        concentration: z.string().trim().max(120).nullable().optional(),
        dosage: z.string().trim().min(1).max(160),
        frequency: z.string().trim().min(1).max(160),
        duration: z.string().trim().min(1).max(160),
        route: z.string().trim().min(1).max(120),
        instructions: z.string().trim().max(400).optional(),
      }),
    )
    .max(12)
    .default([]),
  physicianOverrideNote: z.string().trim().max(800).optional(),
  isPregnant: z.boolean().optional(),
  pediatricWeightKg: z.number().positive().max(300).nullable().optional(),
});

imagingAndAiRouter.post(
  '/ai-engine/specialty-suite/approve-to-emr',
  requirePermission('emr:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = approveSpecialtyAiToEmrSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات اعتماد التشخيص وإصدار الروشتة غير صالحة.' });
        return;
      }

      const specialtyCode = normalizeMedicalSpecialtyCode(parsed.data.specialtyCode);
      if (!specialtyCode) {
        res.status(400).json({ error: 'رمز التخصص الطبي غير معتمد.' });
        return;
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, specialtyCode))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي.',
          code: 'SPECIALTY_NOT_ENABLED_FOR_TENANT',
        });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, parsed.data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      let resolvedDoctorId = parsed.data.doctorId ?? null;
      if (resolvedDoctorId) {
        if (!(await verifyDoctorInTenant(tenantId, resolvedDoctorId))) {
          res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
          return;
        }
      } else {
        const [linkedDoc] = await db
          .select({ id: doctors.id })
          .from(doctors)
          .where(and(eq(doctors.tenantId, tenantId), eq(doctors.userId, ctx.userId)))
          .limit(1);
        if (linkedDoc) {
          resolvedDoctorId = linkedDoc.id;
        } else {
          const [firstDoc] = await db
            .select({ id: doctors.id })
            .from(doctors)
            .where(eq(doctors.tenantId, tenantId))
            .limit(1);
          resolvedDoctorId = firstDoc?.id ?? null;
        }
      }

      if (!resolvedDoctorId) {
        res.status(400).json({ error: 'يجب وجود طبيب مسجل بالعيادة لاعتماد التشخيص وإصدار الروشتة.' });
        return;
      }

      const approved = await approveSpecialtyAiDraftToEmrAndPrescription({
        tenantId,
        ctx,
        patientId: parsed.data.patientId,
        doctorId: resolvedDoctorId,
        specialtyCode,
        aiResultId: parsed.data.aiResultId ?? null,
        chiefComplaint: parsed.data.chiefComplaint,
        clinicalExamination: parsed.data.clinicalExamination,
        diagnosisCode: parsed.data.diagnosisCode,
        diagnosisText: parsed.data.diagnosisText,
        clinicalAssessment: parsed.data.clinicalAssessment,
        treatmentPlanText: parsed.data.treatmentPlanText,
        generalPrescriptionInstructions: parsed.data.generalPrescriptionInstructions,
        selectedMedications: parsed.data.selectedMedications,
        physicianOverrideNote: parsed.data.physicianOverrideNote,
        isPregnant: parsed.data.isPregnant,
        pediatricWeightKg: parsed.data.pediatricWeightKg ?? null,
        ipAddress: req.ip ?? null,
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'SPECIALTY_AI_DIAGNOSIS_AND_RX_APPROVED_TO_EMR',
        entityType: 'SPECIALTY_EXAMINATION',
        entityId: approved.specialtyExamination.id,
        metadata: {
          specialtyCode,
          patientId: parsed.data.patientId,
          doctorId: resolvedDoctorId,
          prescriptionId: approved.prescription?.id ?? null,
          medicationsCount: parsed.data.selectedMedications.length,
        },
        ipAddress: req.ip ?? null,
      });

      res.json(approved);
    } catch (error) {
      console.error('POST /api/ai-engine/specialty-suite/approve-to-emr error:', error);
      const msg =
        error instanceof Error ? error.message : 'تعذر اعتماد التشخيص وإصدار الروشتة في السجل الطبي.';
      const status = msg.includes('ممنوع') || msg.includes('حجب') ? 400 : 500;
      res.status(status).json({ error: msg });
    }
  },
);

const orderRecommendedInvestigationsSchema = z.object({
  patientId: z.number().int().positive(),
  doctorId: z.number().int().positive().nullable().optional(),
  specialtyCode: z.string().trim().min(2).max(60),
  investigations: z.array(z.string().trim().min(2).max(300)).min(1).max(12),
  priority: z.enum(['NORMAL', 'URGENT']).default('NORMAL'),
  clinicalNotes: z.string().trim().max(800).optional(),
});

imagingAndAiRouter.post(
  '/ai-engine/specialty-suite/order-investigations',
  requireAnyPermission(['emr:write', 'labs:write']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = orderRecommendedInvestigationsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات طلب الفحوصات والأشعة الموصى بها غير صالحة.' });
        return;
      }

      const specialtyCode = normalizeMedicalSpecialtyCode(parsed.data.specialtyCode);
      if (!specialtyCode) {
        res.status(400).json({ error: 'رمز التخصص الطبي غير معتمد.' });
        return;
      }

      if (!(await isTenantSpecialtyEnabled(tenantId, specialtyCode))) {
        res.status(403).json({
          error: 'هذا التخصص غير مفعل في حساب عيادتك الحالي.',
          code: 'SPECIALTY_NOT_ENABLED_FOR_TENANT',
        });
        return;
      }

      if (!(await verifyPatientInTenant(tenantId, parsed.data.patientId))) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      let resolvedDoctorId = parsed.data.doctorId ?? null;
      if (resolvedDoctorId) {
        if (!(await verifyDoctorInTenant(tenantId, resolvedDoctorId))) {
          res.status(404).json({ error: 'الطبيب المحدد غير موجود في هذه العيادة.' });
          return;
        }
      } else {
        const [linkedDoc] = await db
          .select({ id: doctors.id })
          .from(doctors)
          .where(and(eq(doctors.tenantId, tenantId), eq(doctors.userId, ctx.userId)))
          .limit(1);
        if (linkedDoc) {
          resolvedDoctorId = linkedDoc.id;
        } else {
          const [firstDoc] = await db
            .select({ id: doctors.id })
            .from(doctors)
            .where(eq(doctors.tenantId, tenantId))
            .limit(1);
          resolvedDoctorId = firstDoc?.id ?? null;
        }
      }

      if (!resolvedDoctorId) {
        res.status(400).json({ error: 'يجب وجود طبيب مسجل بالعيادة لإصدار طلبات المختبر والأشعة.' });
        return;
      }

      const dispatched = await dispatchRecommendedInvestigationsToOrders({
        tenantId,
        ctx,
        patientId: parsed.data.patientId,
        doctorId: resolvedDoctorId,
        specialtyCode,
        investigations: parsed.data.investigations,
        priority: parsed.data.priority,
        clinicalNotes: parsed.data.clinicalNotes,
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'SPECIALTY_AI_INVESTIGATIONS_DISPATCHED',
        entityType: 'PATIENT',
        entityId: parsed.data.patientId,
        metadata: {
          specialtyCode,
          labCount: dispatched.createdLabOrders.length,
          radiologyCount: dispatched.createdRadiologyOrders.length,
        },
        ipAddress: req.ip ?? null,
      });

      res.json(dispatched);
    } catch (error) {
      console.error('POST /api/ai-engine/specialty-suite/order-investigations error:', error);
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'تعذر إرسال طلبات التحاليل والأشعة للمختبر.',
      });
    }
  },
);

const interpretLabOrRadSchema = z.object({
  orderType: z.enum(['LAB', 'RADIOLOGY']),
  orderId: z.number().int().positive().nullable().optional(),
  patientId: z.number().int().positive().nullable().optional(),
  testOrStudyTitle: z.string().trim().max(240).optional(),
  rawResultOrReportText: z.string().trim().max(3500).optional(),
  language: z.enum(['ar', 'en']).default('ar'),
});

imagingAndAiRouter.post(
  '/ai-engine/specialty-suite/interpret-lab-or-rad',
  requireAnyPermission(['labs:read', 'emr:read']),
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = interpretLabOrRadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات طلب تفسير النتيجة بالذكاء الاصطناعي غير صالحة.' });
        return;
      }

      if (
        parsed.data.patientId &&
        !(await verifyPatientInTenant(tenantId, parsed.data.patientId))
      ) {
        res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
        return;
      }

      const interpreted = await executeLabOrRadiologyAiInterpretation({
        tenantId,
        ctx,
        orderType: parsed.data.orderType,
        orderId: parsed.data.orderId ?? null,
        patientId: parsed.data.patientId ?? null,
        testOrStudyTitle: parsed.data.testOrStudyTitle,
        rawResultOrReportText: parsed.data.rawResultOrReportText,
        language: parsed.data.language,
        ipAddress: req.ip ?? null,
      });

      res.json(interpreted);
    } catch (error) {
      console.error('POST /api/ai-engine/specialty-suite/interpret-lab-or-rad error:', error);
      const msg =
        error instanceof Error ? error.message : 'تعذر تفسير نتيجة الفحص بالذكاء الاصطناعي.';
      const status = msg.includes('يرجى إدخال') ? 400 : msg.includes('غير موجود') ? 404 : 500;
      res.status(status).json({ error: msg });
    }
  },
);

const pharmacistRxCheckSchema = z.object({
  prescriptionId: z.number().int().positive(),
  language: z.enum(['ar', 'en']).default('ar'),
});

imagingAndAiRouter.post(
  '/ai-engine/specialty-suite/pharmacist-rx-check',
  requireAnyPermission(['pharmacy:read', 'prescriptions:read', 'emr:read']),
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const ctx = req.authContext!;
      const parsed = pharmacistRxCheckSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'معرف الوصفة الطبية غير صالح.' });
        return;
      }

      const checkResult = await executePharmacistPrescriptionSafetyCheck({
        tenantId,
        ctx,
        prescriptionId: parsed.data.prescriptionId,
        language: parsed.data.language,
        ipAddress: req.ip ?? null,
      });

      res.json(checkResult);
    } catch (error) {
      console.error('POST /api/ai-engine/specialty-suite/pharmacist-rx-check error:', error);
      const msg =
        error instanceof Error ? error.message : 'تعذر تنفيذ فحص السلامة الصيدلاني للوصفة.';
      const status = msg.includes('غير موجود') ? 404 : 500;
      res.status(status).json({ error: msg });
    }
  },
);


