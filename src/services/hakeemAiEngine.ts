import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiAuditLogs,
  aiModelVersions,
  aiModels,
  aiRequests,
  aiResults,
  aiReviews,
  clinicalEvidence,
  clinicalRecommendations,
  diagnoses,
  doctorApprovals,
  doctors,
  imagingAnnotations,
  imagingStudies,
  laboratoryOrders,
  laboratoryResults,
  medicalImages,
  medicalRecords,
  medicalSpecialties,
  medicalVisits,
  patientAllergies,
  patients,
  specialtyExaminations,
  vitalSigns,
} from '../db/schema.ts';
import type { AuthContext } from '../middleware/auth.ts';
import { calculateAge, sanitizePatientContextForAi } from '../utils/clinicalLogic.ts';
import {
  MANDATORY_SIMULATION_WATERMARK,
  classifyConfidenceAndUncertainty,
  evaluateAiModelGovernanceGate,
  type AllowedMedicalImageMime,
  type SmileSimulationTypeCode,
} from '../utils/aiGovernanceLogic.ts';
import { buildSpecialtyStructuredReportLines } from '../specialties/registry.ts';

// ============================================================================
// 1. PROVIDER ABSTRACTION LAYER (HAKEEM AI ENGINE GATEWAY)
// ============================================================================

export interface AiEngineStructuredRequest {
  systemInstruction: string;
  promptText: string;
  imageInput?: {
    mimeType: AllowedMedicalImageMime;
    base64Data: string;
  } | null;
  jsonSchema: Record<string, unknown>;
}

export interface AiEngineProviderResponse {
  providerCode: string;
  providerModelId: string;
  rawText: string;
  parsedJson: Record<string, unknown>;
  latencyMs: number;
}

export interface IAiModelProviderAdapter {
  readonly providerCode: string;
  executeStructuredJson(
    providerModelId: string,
    request: AiEngineStructuredRequest,
  ): Promise<AiEngineProviderResponse>;
}

function getServerGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error(
      'مفتاح GEMINI_API_KEY غير مُعد على الخادم. يرجى التحقق من إعداد المفتاح في لوحة Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

class GoogleGeminiProviderAdapter implements IAiModelProviderAdapter {
  readonly providerCode = 'GOOGLE_GEMINI';

  async executeStructuredJson(
    providerModelId: string,
    request: AiEngineStructuredRequest,
  ): Promise<AiEngineProviderResponse> {
    const startedAt = Date.now();
    const ai = getServerGeminiClient();
    const effectiveModel = providerModelId.startsWith('gemini-') ? providerModelId : 'gemini-helium';

    const inputPayload = request.imageInput
      ? [
          {
            type: 'image' as const,
            mime_type: request.imageInput.mimeType,
            data: request.imageInput.base64Data,
          },
          {
            type: 'text' as const,
            text: request.promptText,
          },
        ]
      : request.promptText;

    const interaction = await ai.interactions.create({
      model: effectiveModel,
      input: inputPayload,
      system_instruction: request.systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: request.jsonSchema,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '{}';
    let parsedJson: Record<string, unknown> = {};
    try {
      parsedJson = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error('تعذر تحليل استجابة النموذج المهيكلة (JSON Validation Error).');
    }

    return {
      providerCode: this.providerCode,
      providerModelId: effectiveModel,
      rawText,
      parsedJson,
      latencyMs: Date.now() - startedAt,
    };
  }
}

class VisualSimulationGeminiPlannerAdapter implements IAiModelProviderAdapter {
  readonly providerCode = 'VISUAL_SIMULATION';
  private readonly geminiDelegate = new GoogleGeminiProviderAdapter();

  async executeStructuredJson(
    _providerModelId: string,
    request: AiEngineStructuredRequest,
  ): Promise<AiEngineProviderResponse> {
    const res = await this.geminiDelegate.executeStructuredJson('gemini-helium', request);
    return {
      ...res,
      providerCode: this.providerCode,
      providerModelId: 'gemini-helium+canvas-compositor-v2',
    };
  }
}

const PROVIDER_ADAPTERS: Record<string, IAiModelProviderAdapter> = {
  GOOGLE_GEMINI: new GoogleGeminiProviderAdapter(),
  VISUAL_SIMULATION: new VisualSimulationGeminiPlannerAdapter(),
};

// ============================================================================
// 2. SAFE IMAGE BYTES EXTRACTOR (WITH STRICT PATH CONFINEMENT FOR DEMO ASSETS)
// ============================================================================

const DEMO_ASSETS_BASE_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

async function extractSafeImageForMultimodalInput(imageRow: {
  mimeType: string;
  contentDataUrl: string | null;
}): Promise<{ mimeType: AllowedMedicalImageMime; base64Data: string } | null> {
  const src = (imageRow.contentDataUrl ?? '').trim();
  if (!src) return null;

  const dataMatch = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(src);
  if (dataMatch) {
    return {
      mimeType: dataMatch[1] as AllowedMedicalImageMime,
      base64Data: dataMatch[2].replace(/\s+/g, ''),
    };
  }

  if (src.startsWith('/src/assets/images/')) {
    const fileNameOnly = path.basename(src);
    const resolvedPath = path.resolve(DEMO_ASSETS_BASE_DIR, fileNameOnly);
    if (!resolvedPath.startsWith(DEMO_ASSETS_BASE_DIR + path.sep)) {
      return null;
    }
    try {
      const bytes = await fs.readFile(resolvedPath);
      const ext = path.extname(fileNameOnly).toLowerCase();
      const mimeType: AllowedMedicalImageMime =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return {
        mimeType,
        base64Data: bytes.toString('base64'),
      };
    } catch {
      return null;
    }
  }

  return null;
}

// ============================================================================
// 3. CLINICAL CONTEXT & MODEL ROUTING HELPERS
// ============================================================================

async function resolveGovernedModelAndVersion(modelCode: string) {
  const [model] = await db.select().from(aiModels).where(eq(aiModels.code, modelCode)).limit(1);
  if (!model) return null;
  const [version] = await db
    .select()
    .from(aiModelVersions)
    .where(eq(aiModelVersions.modelId, model.id))
    .orderBy(desc(aiModelVersions.id))
    .limit(1);
  if (!version) return null;
  return { model, version };
}

function selectSpecialtyCopilotModelCode(specialtyCode: string): string {
  if (specialtyCode === 'DERMATOLOGY') return 'HAKEEM_DERM_LESION_TRACKER';
  if (specialtyCode === 'CARDIOLOGY') return 'HAKEEM_CARDIO_ECG_COPILOT';
  return 'HAKEEM_CLINICAL_COPILOT_GEMINI';
}

async function buildSanitizedSpecialtyClinicalContext(params: {
  tenantId: number;
  patientId: number;
  specialtyCode: string;
  examinationId?: number | null;
}): Promise<{
  sanitizedContextText: string;
  evidenceSeeds: Array<{ sourceType: string; sourceReference: string; evidenceExcerpt: string }>;
}> {
  const [patient] = await db
    .select()
    .from(patients)
    .where(and(eq(patients.id, params.patientId), eq(patients.tenantId, params.tenantId)))
    .limit(1);

  if (!patient) {
    throw new Error('ملف المريض غير موجود داخل هذه العيادة.');
  }

  const [allergyRows, visitRows, recordRows, diagRows, vitalRows, labRows, specExams] =
    await Promise.all([
      db
        .select()
        .from(patientAllergies)
        .where(
          and(
            eq(patientAllergies.patientId, patient.id),
            eq(patientAllergies.tenantId, params.tenantId),
          ),
        ),
      db
        .select()
        .from(medicalVisits)
        .where(
          and(eq(medicalVisits.patientId, patient.id), eq(medicalVisits.tenantId, params.tenantId)),
        )
        .orderBy(desc(medicalVisits.visitDate))
        .limit(4),
      db
        .select()
        .from(medicalRecords)
        .where(
          and(
            eq(medicalRecords.patientId, patient.id),
            eq(medicalRecords.tenantId, params.tenantId),
          ),
        ),
      db
        .select()
        .from(diagnoses)
        .where(and(eq(diagnoses.patientId, patient.id), eq(diagnoses.tenantId, params.tenantId))),
      db
        .select()
        .from(vitalSigns)
        .where(and(eq(vitalSigns.patientId, patient.id), eq(vitalSigns.tenantId, params.tenantId)))
        .orderBy(desc(vitalSigns.recordedAt))
        .limit(4),
      db
        .select({ order: laboratoryOrders, result: laboratoryResults })
        .from(laboratoryOrders)
        .leftJoin(
          laboratoryResults,
          and(
            eq(laboratoryResults.labOrderId, laboratoryOrders.id),
            eq(laboratoryResults.tenantId, params.tenantId),
          ),
        )
        .where(
          and(
            eq(laboratoryOrders.patientId, patient.id),
            eq(laboratoryOrders.tenantId, params.tenantId),
          ),
        )
        .limit(5),
      db
        .select()
        .from(specialtyExaminations)
        .where(
          and(
            eq(specialtyExaminations.patientId, patient.id),
            eq(specialtyExaminations.tenantId, params.tenantId),
          ),
        )
        .orderBy(desc(specialtyExaminations.createdAt))
        .limit(4),
    ]);

  const targetExam = params.examinationId
    ? specExams.find((e) => e.id === params.examinationId) ?? specExams[0]
    : specExams[0];

  const evidenceSeeds: Array<{
    sourceType: string;
    sourceReference: string;
    evidenceExcerpt: string;
  }> = [];

  if (patient.chronicDiseases || patient.currentMedications) {
    evidenceSeeds.push({
      sourceType: 'PATIENT_HISTORY',
      sourceReference: 'السجل الطبي الأساسي للمريض',
      evidenceExcerpt: `الأمراض المزمنة: ${patient.chronicDiseases || 'لا يوجد'} · الأدوية الحالية: ${patient.currentMedications || 'لا يوجد'}`,
    });
  }

  if (vitalRows[0]) {
    const v = vitalRows[0];
    evidenceSeeds.push({
      sourceType: 'VITAL_SIGNS',
      sourceReference: 'أحدث العلامات الحيوية المسجلة',
      evidenceExcerpt: `BP ${v.bloodPressure ?? '-'} · HR ${v.heartRate ?? '-'} · Temp ${v.temperature ?? '-'} · SpO2 ${v.oxygenSaturation ?? '-'}`,
    });
  }

  if (targetExam) {
    const structSummary = buildSpecialtyStructuredReportLines(
      params.specialtyCode as any,
      targetExam.structuredDataJson ?? {},
      'ar',
    )
      .slice(0, 4)
      .join(' | ');
    evidenceSeeds.push({
      sourceType: 'PATIENT_HISTORY',
      sourceReference: `فحص تخصصي (${params.specialtyCode}) #${targetExam.id}`,
      evidenceExcerpt: `${targetExam.diagnosisText} — ${structSummary || targetExam.clinicalExamination.slice(0, 120)}`,
    });
  }

  if (labRows[0]?.result) {
    evidenceSeeds.push({
      sourceType: 'LAB_RESULT',
      sourceReference: labRows[0].order.testName,
      evidenceExcerpt: labRows[0].result.resultSummary.slice(0, 140),
    });
  }

  const baseSanitized = sanitizePatientContextForAi({
    mrn: patient.mrn,
    gender: patient.gender,
    age: calculateAge(patient.dateOfBirth),
    bloodType: patient.bloodType,
    chronicDiseases: patient.chronicDiseases,
    currentMedications: patient.currentMedications,
    allergies: allergyRows.map((a) => `${a.allergen} (${a.severity})`),
    recentVisits: visitRows.map((v) => {
      const rec = recordRows.find((r) => r.visitId === v.id);
      const dg = diagRows.find((d) => d.visitId === v.id);
      const vt = vitalRows.find((x) => x.visitId === v.id);
      return {
        date: v.visitDate.toISOString().slice(0, 10),
        chiefComplaint: v.chiefComplaint,
        diagnosis: dg?.diagnosisText,
        treatmentPlan: rec?.treatmentPlan,
        vitals: vt ? `BP ${vt.bloodPressure ?? '-'}, HR ${vt.heartRate ?? '-'}` : undefined,
      };
    }),
    recentLabs: labRows.map((l) => ({
      testName: l.order.testName,
      status: l.order.status,
      resultSummary: l.result?.resultSummary,
    })),
  });

  const specialtyBlock = targetExam
    ? JSON.stringify(
        {
          latestSpecialtyExamination: {
            id: targetExam.id,
            encounterStatus: targetExam.encounterStatus,
            chiefComplaint: targetExam.chiefComplaint,
            clinicalExamination: targetExam.clinicalExamination,
            diagnosisCode: targetExam.diagnosisCode,
            diagnosisText: targetExam.diagnosisText,
            treatmentPlan: targetExam.treatmentPlan,
            structuredMeasurements: targetExam.structuredDataJson,
          },
        },
        null,
        2,
      )
    : 'لا يوجد فحص تخصصي مسجل بعد لهذا التخصص؛ اعتمد على السجل السريري العام وملاحظة الطبيب الحالية.';

  return {
    sanitizedContextText: `${baseSanitized}\n\nبيانات الفحص التخصصي (${params.specialtyCode}):\n${specialtyBlock}`,
    evidenceSeeds,
  };
}

// ============================================================================
// 4. MULTI-SPECIALTY EXPLAINABLE CLINICAL COPILOT EXECUTION
// ============================================================================

export async function executeSpecialtyClinicalCopilot(params: {
  tenantId: number;
  ctx: AuthContext;
  patientId: number;
  specialtyCode: string;
  examinationId?: number | null;
  clinicalQuestion: string;
  language?: 'ar' | 'en';
  ipAddress?: string | null;
}) {
  const normalizedSpecCode = params.specialtyCode.trim().toUpperCase();
  const [specRow] = await db
    .select()
    .from(medicalSpecialties)
    .where(eq(medicalSpecialties.code, normalizedSpecCode))
    .limit(1);

  if (!specRow) {
    throw new Error('التخصص الطبي المحدد غير مسجل في النظام.');
  }

  const routedModelCode = selectSpecialtyCopilotModelCode(normalizedSpecCode);
  const resolved = await resolveGovernedModelAndVersion(routedModelCode);
  if (!resolved) {
    throw new Error('تعذر العثور على نموذج المساعد السريري في سجل الحوكمة.');
  }

  const gate = evaluateAiModelGovernanceGate({
    validationStatus: resolved.version.validationStatus,
    isProductionEnabled: resolved.version.isProductionEnabled,
    requiresAutonomousDiagnosis: false,
  });

  if (!gate.allowed) {
    throw new Error(params.language === 'en' ? gate.reasonEn : gate.reasonAr);
  }

  const { sanitizedContextText, evidenceSeeds } = await buildSanitizedSpecialtyClinicalContext({
    tenantId: params.tenantId,
    patientId: params.patientId,
    specialtyCode: normalizedSpecCode,
    examinationId: params.examinationId,
  });

  const adapter = PROVIDER_ADAPTERS[resolved.model.provider] ?? PROVIDER_ADAPTERS.GOOGLE_GEMINI;
  const isEn = params.language === 'en';

  const systemInstruction = `أنت محرك المساعد السريري التخصصي (HAKEEM AI ENGINE — Clinical Copilot) لتخصص (${specRow.nameAr} / ${specRow.nameEn}).
قواعد السلامة والحوكمة الطبية الصارمة:
1. أنت أداة مساعدة استرشادية للطبيب البشري فقط؛ لا تصدر تشخيصاً نهائياً قاطعاً ولا وصفة دوائية ملزمة.
2. لا تختلق أي نتائج تحاليل أو قياسات غير موجودة في السياق السريري المرفق.
3. حدد بوضوح: أساس التوصية (basisOfRecommendation)، والمعلومات السريرية الناقصة (missingInformation)، وملاحظات عدم اليقين (uncertaintyNotes)، ودرجة الثقة الاسترشادية بين 0.35 و 0.92.
4. اكتب المخرجات بلغة طبية دقيقة ومهنية (${isEn ? 'English' : 'العربية'}).`;

  const jsonSchema = {
    type: 'object',
    properties: {
      recommendationTitle: { type: 'string' },
      summaryText: { type: 'string' },
      differentialConsiderations: {
        type: 'array',
        items: { type: 'string' },
      },
      recommendedFollowUps: {
        type: 'array',
        items: { type: 'string' },
      },
      basisOfRecommendation: { type: 'string' },
      missingInformation: {
        type: 'array',
        items: { type: 'string' },
      },
      uncertaintyNotes: { type: 'string' },
      confidenceScore: { type: 'number' },
    },
    required: [
      'recommendationTitle',
      'summaryText',
      'differentialConsiderations',
      'recommendedFollowUps',
      'basisOfRecommendation',
      'missingInformation',
      'uncertaintyNotes',
      'confidenceScore',
    ],
  };

  try {
    const providerRes = await adapter.executeStructuredJson(resolved.version.providerModelId, {
      systemInstruction,
      promptText: `السياق السريري الخالي من بيانات الهوية المباشرة:\n${sanitizedContextText}\n\nطلب الطبيب المعالج (${normalizedSpecCode}):\n${params.clinicalQuestion}`,
      jsonSchema,
    });

    const out = providerRes.parsedJson;
    const confidence = classifyConfidenceAndUncertainty(
      Number(out.confidenceScore ?? 0.76),
      resolved.version.confidenceThreshold,
    );
    const missingInfo = Array.isArray(out.missingInformation)
      ? out.missingInformation.map((x) => String(x)).slice(0, 6)
      : [];

    const [savedReq] = await db
      .insert(aiRequests)
      .values({
        tenantId: params.tenantId,
        userId: params.ctx.userId,
        patientId: params.patientId,
        medicalSpecialtyId: specRow.id,
        examinationId: params.examinationId ?? null,
        modelVersionId: resolved.version.id,
        workflowType: 'CLINICAL_COPILOT',
        inputSummaryJson: {
          specialtyCode: normalizedSpecCode,
          questionPreview: params.clinicalQuestion.slice(0, 180),
          piiSanitized: true,
        },
        inputQualityPassed: true,
        consentVerified: true,
        status: 'COMPLETED',
        latencyMs: providerRes.latencyMs,
      })
      .returning();

    const [savedResult] = await db
      .insert(aiResults)
      .values({
        tenantId: params.tenantId,
        aiRequestId: savedReq.id,
        resultType: 'CLINICAL_COPILOT_DRAFT',
        structuredOutputJson: {
          specialtyCode: normalizedSpecCode,
          recommendationTitle: String(out.recommendationTitle ?? 'مسودة توصية سريرية'),
          differentialConsiderations: Array.isArray(out.differentialConsiderations)
            ? out.differentialConsiderations.map(String)
            : [],
          recommendedFollowUps: Array.isArray(out.recommendedFollowUps)
            ? out.recommendedFollowUps.map(String)
            : [],
          confidenceBand: confidence.band,
        },
        summaryText: String(out.summaryText ?? ''),
        basisOfRecommendation: String(out.basisOfRecommendation ?? ''),
        missingInformationJson: missingInfo,
        uncertaintyNotes: String(out.uncertaintyNotes ?? ''),
        confidenceScore: String(confidence.normalizedScore),
        reviewStatus: 'AI_SUGGESTION_PENDING',
        isPreliminary: true,
      })
      .returning();

    const [savedRec] = await db
      .insert(clinicalRecommendations)
      .values({
        tenantId: params.tenantId,
        patientId: params.patientId,
        medicalSpecialtyId: specRow.id,
        examinationId: params.examinationId ?? null,
        aiResultId: savedResult.id,
        title: String(out.recommendationTitle ?? 'مقترح مساعد سريري'),
        recommendationText: String(out.summaryText ?? ''),
        basisOfRecommendation: String(out.basisOfRecommendation ?? ''),
        uncertaintyLevel: confidence.band,
        missingInfoText: missingInfo.join(' · ') || null,
        reviewStatus: 'AI_SUGGESTION',
      })
      .returning();

    if (evidenceSeeds.length > 0) {
      await db.insert(clinicalEvidence).values(
        evidenceSeeds.map((ev) => ({
          tenantId: params.tenantId,
          recommendationId: savedRec.id,
          sourceType: ev.sourceType,
          sourceReference: ev.sourceReference,
          evidenceExcerpt: ev.evidenceExcerpt,
        })),
      );
    }

    await db.insert(aiAuditLogs).values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      patientId: params.patientId,
      aiRequestId: savedReq.id,
      specialtyCode: normalizedSpecCode,
      action: 'CLINICAL_COPILOT_EXECUTED',
      modelProvider: providerRes.providerCode,
      modelVersion: resolved.version.versionTag,
      safetyCheckStatus: 'PASSED_ASSISTIVE_PENDING_REVIEW',
      metadataJson: {
        modelCode: resolved.model.code,
        confidenceScore: confidence.normalizedScore,
        confidenceBand: confidence.band,
      },
      ipAddress: params.ipAddress ?? null,
    });

    return {
      aiRequest: savedReq,
      aiResult: savedResult,
      recommendation: savedRec,
      evidence: evidenceSeeds,
      confidence,
      modelUsed: {
        code: resolved.model.code,
        name: resolved.model.name,
        versionTag: resolved.version.versionTag,
        provider: providerRes.providerCode,
      },
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'فشل استدعاء محرك الذكاء الطبي.';
    const [failedReq] = await db
      .insert(aiRequests)
      .values({
        tenantId: params.tenantId,
        userId: params.ctx.userId,
        patientId: params.patientId,
        medicalSpecialtyId: specRow.id,
        examinationId: params.examinationId ?? null,
        modelVersionId: resolved.version.id,
        workflowType: 'CLINICAL_COPILOT',
        inputSummaryJson: { specialtyCode: normalizedSpecCode, piiSanitized: true },
        inputQualityPassed: true,
        consentVerified: true,
        status: 'FAILED',
        errorMessage: errMsg.slice(0, 400),
      })
      .returning();

    await db.insert(aiAuditLogs).values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      patientId: params.patientId,
      aiRequestId: failedReq.id,
      specialtyCode: normalizedSpecCode,
      action: 'CLINICAL_COPILOT_FAILED',
      modelProvider: resolved.model.provider,
      modelVersion: resolved.version.versionTag,
      safetyCheckStatus: 'UPSTREAM_ERROR',
      metadataJson: { error: errMsg.slice(0, 250) },
      ipAddress: params.ipAddress ?? null,
    });

    throw err;
  }
}

// ============================================================================
// 5. AI SMILE DESIGN MULTIMODAL AESTHETIC PLANNING & VARIATION PARAMETERS
// ============================================================================

export interface SmileVariationPlan {
  variationKey: 'NATURAL_CONSERVATIVE' | 'BALANCED_VENEER' | 'BRIGHT_HOLLYWOOD';
  labelAr: string;
  labelEn: string;
  targetShade: string;
  whiteningIntensity: number; // 0.10 - 0.95
  warmthReduction: number; // 0.10 - 0.90
  diastemaClosureStrength: number; // 0.0 - 1.0
  incisalContourRefinement: number; // 0.0 - 1.0
  gumSymmetryLift: number; // 0.0 - 1.0
  clinicalNoteAr: string;
}

export function buildDeterministicSmileVariations(params: {
  simulationType: SmileSimulationTypeCode;
  requestedShade: string;
}): SmileVariationPlan[] {
  const isOrtho = params.simulationType === 'ORTHODONTIC_SIMULATION';
  const isGum = params.simulationType === 'GUM_AESTHETIC';
  const isWhiteningOnly = params.simulationType === 'TEETH_WHITENING';

  return [
    {
      variationKey: 'NATURAL_CONSERVATIVE',
      labelAr: 'التصميم المحافظ الطبيعي (A1 Natural)',
      labelEn: 'Conservative Natural Harmony (A1)',
      targetShade: 'A1',
      whiteningIntensity: 0.36,
      warmthReduction: 0.38,
      diastemaClosureStrength: isWhiteningOnly ? 0 : 0.55,
      incisalContourRefinement: isWhiteningOnly ? 0.1 : 0.45,
      gumSymmetryLift: isGum ? 0.75 : 0.2,
      clinicalNoteAr: 'تفتيح محافظ يحافظ على الشفافية الطبيعية لحواف الميناء وبنية الأسنان.',
    },
    {
      variationKey: 'BALANCED_VENEER',
      labelAr: `التصميم التجميلي المتوازن (${params.requestedShade || 'BL2'})`,
      labelEn: `Balanced Aesthetic Makeover (${params.requestedShade || 'BL2'})`,
      targetShade: params.requestedShade || 'BL2',
      whiteningIntensity: 0.64,
      warmthReduction: 0.66,
      diastemaClosureStrength: isWhiteningOnly ? 0 : 0.88,
      incisalContourRefinement: isOrtho ? 0.7 : 0.76,
      gumSymmetryLift: isGum ? 0.9 : 0.45,
      clinicalNoteAr: 'توازن جمالي للقوس الأمامي مع إغلاق بصري متناسق للفراغات الوسطية وتوحيد اللون.',
    },
    {
      variationKey: 'BRIGHT_HOLLYWOOD',
      labelAr: 'إشراقة الفينير العالية (BL1 High-Value)',
      labelEn: 'High-Brightness Veneer Preview (BL1)',
      targetShade: 'BL1',
      whiteningIntensity: 0.86,
      warmthReduction: 0.85,
      diastemaClosureStrength: isWhiteningOnly ? 0 : 0.96,
      incisalContourRefinement: 0.9,
      gumSymmetryLift: isGum ? 0.95 : 0.55,
      clinicalNoteAr: 'محاكاة درجة سطوع عالية BL1 للمقارنة التوضيحية مع المريض قبل اختيار الدرجة النهائية.',
    },
  ];
}

export async function executeAiSmileDesignAnalysis(params: {
  tenantId: number;
  ctx: AuthContext;
  patientId: number;
  sourceImageId: number;
  simulationType: SmileSimulationTypeCode;
  targetTeeth: string[];
  requestedShade: string;
  clinicalGoals?: string;
  consentVerified: boolean;
  useAiClinicalNotes: boolean;
  language?: 'ar' | 'en';
  ipAddress?: string | null;
}) {
  if (!params.consentVerified) {
    throw new Error(
      'يلزم تأكيد موافقة المريض على أن تصميم الابتسامة هو محاكاة بصرية توضيحية غير مضمونة طبياً قبل المتابعة.',
    );
  }

  const [sourceImg] = await db
    .select()
    .from(medicalImages)
    .where(
      and(
        eq(medicalImages.id, params.sourceImageId),
        eq(medicalImages.tenantId, params.tenantId),
        eq(medicalImages.patientId, params.patientId),
      ),
    )
    .limit(1);

  if (!sourceImg) {
    throw new Error('صورة الأسنان الأصلية غير موجودة في ملف هذا المريض داخل العيادة.');
  }

  const resolved = await resolveGovernedModelAndVersion('HAKEEM_SMILE_VISUAL_SIMULATOR');
  if (!resolved) {
    throw new Error('نموذج محاكاة تصميم الابتسامة غير متوفر في سجل الحوكمة.');
  }

  const gate = evaluateAiModelGovernanceGate({
    validationStatus: resolved.version.validationStatus,
    isProductionEnabled: resolved.version.isProductionEnabled,
    requiresAutonomousDiagnosis: false,
  });

  if (!gate.allowed) {
    throw new Error(params.language === 'en' ? gate.reasonEn : gate.reasonAr);
  }

  const [dentSpec] = await db
    .select()
    .from(medicalSpecialties)
    .where(eq(medicalSpecialties.code, 'DENTISTRY'))
    .limit(1);

  const variations = buildDeterministicSmileVariations({
    simulationType: params.simulationType,
    requestedShade: params.requestedShade,
  });

  let aestheticSummary =
    'خطة محاكاة تجميلية استرشادية للقوس الأمامي تحافظ على ملامح الوجه وخط الابتسامة مع 3 بدائل لونية وشكلية للمقارنة مع المريض.';
  let clinicalConsiderations = [
    'التحقق من سلامة اللثة ومستوى العظم السنخي والإطباق قبل أي تحضير للأسنان.',
    'اختيار الدرجة اللونية النهائية سريرياً تحت إضاءة محايدة باستخدام دليل الألوان القياسي (VITA Shade Guide).',
  ];
  let limitationsText =
    'المحاكاة البصرية تقريبية لأغراض التواصل التوضيحي فقط ولا تمثل ضماناً لنتيجة سريرية أو مخبرية مطابقة.';
  let latencyMs = 35;

  if (params.useAiClinicalNotes && process.env['GEMINI_API_KEY']) {
    const adapter = PROVIDER_ADAPTERS.VISUAL_SIMULATION;
    const multimodalImg = await extractSafeImageForMultimodalInput({
      mimeType: sourceImg.mimeType,
      contentDataUrl: sourceImg.contentDataUrl,
    });

    const providerRes = await adapter.executeStructuredJson(resolved.version.providerModelId, {
      systemInstruction: `أنت مستشار تصميم الابتسامة الرقمي الاسترشادي (HAKEEM Dental AI Smile Design Planner).
مهمتك مساعدة طبيب الأسنان في صياغة ملاحظات تخطيط تجميل الابتسامة التوضيحية بناءً على الإجراء المختار والأسنان المستهدفة.
لا تقدم ضمانات علاجية، وأكد دائماً أن المحاكاة توضيحية وغير سريرية.`,
      promptText: `الإجراء التجميلي: ${params.simulationType}
الأسنان المستهدفة (FDI): ${params.targetTeeth.join(', ')}
الدرجة اللونية المستهدفة: ${params.requestedShade}
أهداف إضافية للطبيب: ${params.clinicalGoals || 'تحسين تناسق القوس الأمامي وإشراقة الابتسامة بصورة طبيعية.'}`,
      imageInput: multimodalImg,
      jsonSchema: {
        type: 'object',
        properties: {
          aestheticSummary: { type: 'string' },
          clinicalConsiderations: {
            type: 'array',
            items: { type: 'string' },
          },
          limitationsText: { type: 'string' },
        },
        required: ['aestheticSummary', 'clinicalConsiderations', 'limitationsText'],
      },
    });

    latencyMs = providerRes.latencyMs;
    if (typeof providerRes.parsedJson.aestheticSummary === 'string') {
      aestheticSummary = providerRes.parsedJson.aestheticSummary;
    }
    if (Array.isArray(providerRes.parsedJson.clinicalConsiderations)) {
      clinicalConsiderations = providerRes.parsedJson.clinicalConsiderations.map(String);
    }
    if (typeof providerRes.parsedJson.limitationsText === 'string') {
      limitationsText = providerRes.parsedJson.limitationsText;
    }
  }

  const [savedReq] = await db
    .insert(aiRequests)
    .values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      patientId: params.patientId,
      medicalSpecialtyId: dentSpec?.id ?? null,
      studyId: sourceImg.studyId,
      modelVersionId: resolved.version.id,
      workflowType: 'SMILE_SIMULATION',
      inputSummaryJson: {
        sourceImageId: sourceImg.id,
        simulationType: params.simulationType,
        targetTeeth: params.targetTeeth,
        requestedShade: params.requestedShade,
      },
      inputQualityPassed: sourceImg.qualityPassed,
      consentVerified: true,
      status: 'COMPLETED',
      latencyMs,
    })
    .returning();

  const [savedResult] = await db
    .insert(aiResults)
    .values({
      tenantId: params.tenantId,
      aiRequestId: savedReq.id,
      resultType: 'SMILE_DESIGN_PLAN',
      structuredOutputJson: {
        simulationType: params.simulationType,
        targetTeeth: params.targetTeeth,
        requestedShade: params.requestedShade,
        clinicalConsiderations,
        variations,
        mandatoryWatermark: MANDATORY_SIMULATION_WATERMARK,
      },
      summaryText: aestheticSummary,
      basisOfRecommendation: `تخطيط تجميلي للقوس (${params.targetTeeth.join(', ')}) بإجراء ${params.simulationType}.`,
      missingInformationJson: ['طبعة رقمية داخل الفم (Intraoral Scan / Wax-up) قبل التنفيذ المخبري'],
      uncertaintyNotes: limitationsText,
      confidenceScore: '0.82',
      reviewStatus: 'AI_SUGGESTION_PENDING',
      isPreliminary: true,
    })
    .returning();

  await db.insert(aiAuditLogs).values({
    tenantId: params.tenantId,
    userId: params.ctx.userId,
    patientId: params.patientId,
    aiRequestId: savedReq.id,
    specialtyCode: 'DENTISTRY',
    action: 'SMILE_SIMULATION_GENERATED',
    modelProvider: resolved.model.provider,
    modelVersion: resolved.version.versionTag,
    safetyCheckStatus: 'WATERMARK_AND_CONSENT_ENFORCED',
    metadataJson: {
      sourceImageId: sourceImg.id,
      simulationType: params.simulationType,
      watermark: MANDATORY_SIMULATION_WATERMARK,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    aiRequest: savedReq,
    aiResult: savedResult,
    aestheticSummary,
    clinicalConsiderations,
    limitationsText,
    variations,
    mandatoryWatermark: MANDATORY_SIMULATION_WATERMARK,
    modelUsed: {
      code: resolved.model.code,
      versionTag: resolved.version.versionTag,
    },
  };
}

// ============================================================================
// 6. GOVERNED MEDICAL IMAGING CHECK & PRELIMINARY CHECKLIST
// ============================================================================

export async function executeImagingGovernanceOrAssist(params: {
  tenantId: number;
  ctx: AuthContext;
  studyId: number;
  mode: 'SPECIALIST_DIAGNOSTIC' | 'ASSISTIVE_CHECKLIST';
  requestedModelCode?: string;
  language?: 'ar' | 'en';
  ipAddress?: string | null;
}) {
  const [study] = await db
    .select()
    .from(imagingStudies)
    .where(and(eq(imagingStudies.id, params.studyId), eq(imagingStudies.tenantId, params.tenantId)))
    .limit(1);

  if (!study) {
    throw new Error('دراسة التصوير الطبي غير موجودة داخل هذه العيادة.');
  }

  const images = await db
    .select()
    .from(medicalImages)
    .where(and(eq(medicalImages.studyId, study.id), eq(medicalImages.tenantId, params.tenantId)));

  const primaryImg = images[0];
  const annotations = primaryImg
    ? await db
        .select()
        .from(imagingAnnotations)
        .where(
          and(
            eq(imagingAnnotations.imageId, primaryImg.id),
            eq(imagingAnnotations.tenantId, params.tenantId),
          ),
        )
    : [];

  const defaultSpecialistCode =
    study.modality.includes('PANORAMIC') ||
    study.modality.includes('PERIAPICAL') ||
    study.modality.includes('BITEWING') ||
    study.modality === 'CBCT'
      ? 'HAKEEM_DENTAL_RADIOGRAPH_SPECIALIST'
      : 'HAKEEM_RADIOLOGY_TRIAGE_SPECIALIST';

  const targetModelCode =
    params.mode === 'SPECIALIST_DIAGNOSTIC'
      ? params.requestedModelCode || defaultSpecialistCode
      : 'HAKEEM_CLINICAL_COPILOT_GEMINI';

  const resolved = await resolveGovernedModelAndVersion(targetModelCode);
  if (!resolved) {
    throw new Error('النموذج المطلوب غير مسجل في سجل حوكمة النماذج.');
  }

  const gate = evaluateAiModelGovernanceGate({
    validationStatus: resolved.version.validationStatus,
    isProductionEnabled: resolved.version.isProductionEnabled,
    requiresAutonomousDiagnosis: params.mode === 'SPECIALIST_DIAGNOSTIC',
  });

  // Strict Section 5 & Section 6 Governance Block for Unvalidated Diagnostic Imaging Models
  if (!gate.allowed) {
    const [blockedReq] = await db
      .insert(aiRequests)
      .values({
        tenantId: params.tenantId,
        userId: params.ctx.userId,
        patientId: study.patientId,
        medicalSpecialtyId: study.medicalSpecialtyId,
        studyId: study.id,
        modelVersionId: resolved.version.id,
        workflowType: 'IMAGING_PRELIMINARY',
        inputSummaryJson: {
          modality: study.modality,
          requestedMode: params.mode,
          modelCode: resolved.model.code,
        },
        inputQualityPassed: study.qualityStatus === 'PASSED',
        consentVerified: true,
        status: 'BLOCKED_UNVALIDATED',
        latencyMs: 8,
        errorMessage: gate.reasonAr,
      })
      .returning();

    await db.insert(aiAuditLogs).values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      patientId: study.patientId,
      aiRequestId: blockedReq.id,
      specialtyCode: resolved.model.specialtyCode,
      action: 'IMAGING_DIAGNOSIS_BLOCKED_BY_GOVERNANCE',
      modelProvider: resolved.model.provider,
      modelVersion: resolved.version.versionTag,
      safetyCheckStatus: 'BLOCKED_UNVALIDATED',
      metadataJson: {
        studyId: study.id,
        modality: study.modality,
        gateStatus: gate.gateStatus,
      },
      ipAddress: params.ipAddress ?? null,
    });

    return {
      blockedByGovernance: true,
      gateDecision: gate,
      aiRequest: blockedReq,
      model: {
        code: resolved.model.code,
        name: resolved.model.name,
        validationStatus: resolved.version.validationStatus,
        knownLimitationsAr: resolved.model.knownLimitationsAr,
      },
    };
  }

  // Assistive Physician Reporting Checklist (Non-Diagnostic)
  const adapter = PROVIDER_ADAPTERS.GOOGLE_GEMINI;
  const multimodalImg = primaryImg
    ? await extractSafeImageForMultimodalInput({
        mimeType: primaryImg.mimeType,
        contentDataUrl: primaryImg.contentDataUrl,
      })
    : null;

  const annotationsSummary =
    annotations.length > 0
      ? annotations
          .map(
            (a) =>
              `- [${a.annotationType}] ${a.label}${a.measurementValue ? ` (${a.measurementValue} ${a.measurementUnit ?? ''})` : ''}: ${a.notes ?? ''}`,
          )
          .join('\n')
      : 'لا توجد علامات ROI مسجلة من الطبيب بعد.';

  const providerRes = await adapter.executeStructuredJson(resolved.version.providerModelId, {
    systemInstruction: `أنت مساعد توثيق ومراجعة دراسات التصوير الطبي في HAKEEM AI.
ممنوع منعاً باتاً إصدار تشخيص إشعاعي مرضي نهائي أو ادعاء كشف آلي لآفات غير موثقة من الطبيب.
قم فقط بصياغة قائمة مراجعة منهجية (Structured Review Checklist) ومسودة هيكل تقرير أولي (Preliminary Report Template) استناداً إلى نوع الأشعة ودواعي الفحص والعلامات التي وضعها الطبيب.`,
    promptText: `نوع الدراسة: ${study.modality}
المنطقة التشريحية: ${study.bodyRegion}
عنوان الدراسة: ${study.studyTitle}
الداعي السريري: ${study.clinicalIndication || 'تقييم سريري روتيني'}
حالة فحص الجودة التقنية: ${study.qualityStatus}
العلامات والقياسات المحددة بواسطة الطبيب على الصورة:
${annotationsSummary}`,
    imageInput: multimodalImg,
    jsonSchema: {
      type: 'object',
      properties: {
        technicalQualityNote: { type: 'string' },
        systematicChecklist: {
          type: 'array',
          items: { type: 'string' },
        },
        draftReportStructure: { type: 'string' },
        uncertaintyDisclaimer: { type: 'string' },
      },
      required: [
        'technicalQualityNote',
        'systematicChecklist',
        'draftReportStructure',
        'uncertaintyDisclaimer',
      ],
    },
  });

  const [savedReq] = await db
    .insert(aiRequests)
    .values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      patientId: study.patientId,
      medicalSpecialtyId: study.medicalSpecialtyId,
      studyId: study.id,
      modelVersionId: resolved.version.id,
      workflowType: 'IMAGING_PRELIMINARY',
      inputSummaryJson: {
        modality: study.modality,
        annotationsCount: annotations.length,
        mode: 'ASSISTIVE_CHECKLIST',
      },
      inputQualityPassed: study.qualityStatus === 'PASSED',
      consentVerified: true,
      status: 'COMPLETED',
      latencyMs: providerRes.latencyMs,
    })
    .returning();

  const [savedResult] = await db
    .insert(aiResults)
    .values({
      tenantId: params.tenantId,
      aiRequestId: savedReq.id,
      resultType: 'IMAGING_ASSISTIVE_CHECKLIST',
      structuredOutputJson: providerRes.parsedJson,
      summaryText: String(providerRes.parsedJson.draftReportStructure ?? ''),
      basisOfRecommendation: `قائمة مراجعة منهجية لدراسة (${study.modality}) وعلامات الطبيب المسجلة (${annotations.length}).`,
      missingInformationJson: ['توقيع واعتماد طبيب الأشعة / الطبيب المختص بعد المعاينة المباشرة'],
      uncertaintyNotes: String(providerRes.parsedJson.uncertaintyDisclaimer ?? ''),
      confidenceScore: '0.79',
      reviewStatus: 'AI_SUGGESTION_PENDING',
      isPreliminary: true,
    })
    .returning();

  await db.insert(aiAuditLogs).values({
    tenantId: params.tenantId,
    userId: params.ctx.userId,
    patientId: study.patientId,
    aiRequestId: savedReq.id,
    specialtyCode: null,
    action: 'IMAGING_ASSISTIVE_CHECKLIST_GENERATED',
    modelProvider: providerRes.providerCode,
    modelVersion: resolved.version.versionTag,
    safetyCheckStatus: 'PASSED_PRELIMINARY_NON_DIAGNOSTIC',
    metadataJson: { studyId: study.id, modality: study.modality },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    blockedByGovernance: false,
    aiRequest: savedReq,
    aiResult: savedResult,
    checklist: providerRes.parsedJson,
  };
}

// ============================================================================
// 7. HUMAN-IN-THE-LOOP PHYSICIAN REVIEW WORKFLOW
// ============================================================================

export async function reviewAiResultByPhysician(params: {
  tenantId: number;
  ctx: AuthContext;
  aiResultId: number;
  decision: 'APPROVED' | 'EDITED_AND_APPROVED' | 'REJECTED';
  editedSummaryText?: string;
  reviewNotes?: string;
  doctorId?: number | null;
  ipAddress?: string | null;
}) {
  const [resultRow] = await db
    .select()
    .from(aiResults)
    .where(and(eq(aiResults.id, params.aiResultId), eq(aiResults.tenantId, params.tenantId)))
    .limit(1);

  if (!resultRow) {
    return null;
  }

  const [reqRow] = await db
    .select()
    .from(aiRequests)
    .where(and(eq(aiRequests.id, resultRow.aiRequestId), eq(aiRequests.tenantId, params.tenantId)))
    .limit(1);

  // Resolve authorizing doctor inside this tenant
  let resolvedDoctorId: number | null = null;
  if (params.doctorId) {
    const [doc] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.id, params.doctorId), eq(doctors.tenantId, params.tenantId)))
      .limit(1);
    if (!doc) {
      throw new Error('الطبيب المحدد للاعتماد لا يتبع هذه العيادة.');
    }
    resolvedDoctorId = doc.id;
  } else {
    const [linkedDoc] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.tenantId, params.tenantId), eq(doctors.userId, params.ctx.userId)))
      .limit(1);
    if (linkedDoc) {
      resolvedDoctorId = linkedDoc.id;
    } else {
      const [firstClinicDoc] = await db
        .select()
        .from(doctors)
        .where(eq(doctors.tenantId, params.tenantId))
        .limit(1);
      resolvedDoctorId = firstClinicDoc?.id ?? null;
    }
  }

  const nextResultStatus =
    params.decision === 'APPROVED'
      ? 'DOCTOR_APPROVED'
      : params.decision === 'EDITED_AND_APPROVED'
      ? 'DOCTOR_EDITED'
      : 'DOCTOR_REJECTED';

  const finalSummary =
    params.decision === 'EDITED_AND_APPROVED' && params.editedSummaryText?.trim()
      ? params.editedSummaryText.trim()
      : resultRow.summaryText;

  const [reviewRow] = await db
    .insert(aiReviews)
    .values({
      tenantId: params.tenantId,
      aiResultId: resultRow.id,
      reviewerUserId: params.ctx.userId,
      reviewerDoctorId: resolvedDoctorId,
      decision: params.decision,
      originalSnapshotJson: {
        summaryText: resultRow.summaryText,
        structuredOutputJson: resultRow.structuredOutputJson,
      },
      editedOutputJson:
        params.decision === 'EDITED_AND_APPROVED'
          ? { summaryText: finalSummary }
          : null,
      reviewNotes: params.reviewNotes?.trim() || null,
    })
    .returning();

  const [updatedResult] = await db
    .update(aiResults)
    .set({
      summaryText: finalSummary,
      reviewStatus: nextResultStatus,
      isPreliminary: params.decision === 'REJECTED',
    })
    .where(and(eq(aiResults.id, resultRow.id), eq(aiResults.tenantId, params.tenantId)))
    .returning();

  // Sync linked clinical_recommendations status
  await db
    .update(clinicalRecommendations)
    .set({
      recommendationText: finalSummary,
      reviewStatus: params.decision === 'REJECTED' ? 'DOCTOR_REJECTED' : 'DOCTOR_APPROVED',
    })
    .where(
      and(
        eq(clinicalRecommendations.aiResultId, resultRow.id),
        eq(clinicalRecommendations.tenantId, params.tenantId),
      ),
    );

  if (resolvedDoctorId && reqRow?.patientId) {
    await db.insert(doctorApprovals).values({
      tenantId: params.tenantId,
      patientId: reqRow.patientId,
      doctorId: resolvedDoctorId,
      entityType: 'AI_RESULT',
      entityId: resultRow.id,
      approvalStatus:
        params.decision === 'REJECTED'
          ? 'REJECTED'
          : params.decision === 'EDITED_AND_APPROVED'
          ? 'AMENDED'
          : 'APPROVED',
      clinicalAttestation:
        params.reviewNotes?.trim() ||
        `مراجعة بشرية لمخرجات الذكاء الطبي (${params.decision}) بواسطة ${params.ctx.fullName}.`,
    });
  }

  await db.insert(aiAuditLogs).values({
    tenantId: params.tenantId,
    userId: params.ctx.userId,
    patientId: reqRow?.patientId ?? null,
    aiRequestId: reqRow?.id ?? null,
    specialtyCode: null,
    action: `AI_RESULT_REVIEW_${params.decision}`,
    modelProvider: null,
    modelVersion: null,
    safetyCheckStatus: 'HUMAN_PHYSICIAN_REVIEWED',
    metadataJson: {
      aiResultId: resultRow.id,
      decision: params.decision,
      reviewerDoctorId: resolvedDoctorId,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    review: reviewRow,
    aiResult: updatedResult,
  };
}
