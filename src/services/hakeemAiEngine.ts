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
  inventory,
  laboratoryOrders,
  laboratoryResults,
  medicalImages,
  medicalRecords,
  medicalSpecialties,
  medicalVisits,
  medications,
  patientAllergies,
  patients,
  prescriptionItems,
  prescriptions,
  radiologyOrders,
  specialtyExaminations,
  vitalSigns,
} from '../db/schema.ts';
import type { AuthContext } from '../middleware/auth.ts';
import type { MedicalSpecialtyCode } from '../types/hakeem.ts';
import { calculateAge, sanitizePatientContextForAi } from '../utils/clinicalLogic.ts';
import {
  MANDATORY_SIMULATION_WATERMARK,
  classifyConfidenceAndUncertainty,
  evaluateAiModelGovernanceGate,
  validateMedicalImageUpload,
  type AllowedMedicalImageMime,
  type ImagingModalityCode,
  type SmileSimulationTypeCode,
} from '../utils/aiGovernanceLogic.ts';
import {
  classifyInvestigationOrderType,
  evaluateSpecialtyMedicationSafety,
  getSpecialtyAiSuiteProfile,
  type ProposedAiMedicationDraft,
} from '../utils/specialtyAiClinicalSuiteLogic.ts';
import { issueSignedMedicalImageToken } from '../utils/specialtyClinicalCalculators.ts';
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
    const baseModel = providerModelId.startsWith('gemini-') ? providerModelId : 'gemini-helium';
    const effectiveModel = baseModel === 'gemini-helium' ? 'gemini-3.5-flash-lite' : baseModel;
    const supportsMinimalThinking =
      effectiveModel === 'gemini-helium' || effectiveModel === 'gemini-3.5-flash-lite';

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
        thinking_level: supportsMinimalThinking ? 'minimal' : 'low',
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

// ============================================================================
// 8. ALL-SPECIALTY AI CLINICAL SUITE (IMAGING READER, DIAGNOSIS & SMART RX)
// ============================================================================

export async function executeSpecialtyMedicalImagingAiReader(params: {
  tenantId: number;
  ctx: AuthContext;
  patientId: number;
  specialtyCode: MedicalSpecialtyCode;
  studyId?: number | null;
  inlineImage?: {
    fileName: string;
    mimeType: string;
    contentDataUrl: string;
    modality: ImagingModalityCode;
    bodyRegion: string;
    studyTitle: string;
    widthPx?: number | null;
    heightPx?: number | null;
  } | null;
  clinicalIndication: string;
  saveRoiAnnotations?: boolean;
  language: 'ar' | 'en';
  ipAddress?: string | null;
}) {
  const [specialtyRow] = await db
    .select()
    .from(medicalSpecialties)
    .where(eq(medicalSpecialties.code, params.specialtyCode))
    .limit(1);

  if (!specialtyRow) {
    throw new Error('التخصص الطبي المحدد غير موجود في السجل.');
  }

  const profile = getSpecialtyAiSuiteProfile(params.specialtyCode);

  let targetStudy: typeof imagingStudies.$inferSelect | null = null;
  let targetImage: typeof medicalImages.$inferSelect | null = null;

  if (params.studyId) {
    const [existingStudy] = await db
      .select()
      .from(imagingStudies)
      .where(
        and(
          eq(imagingStudies.id, params.studyId),
          eq(imagingStudies.tenantId, params.tenantId),
          eq(imagingStudies.patientId, params.patientId),
        ),
      )
      .limit(1);

    if (!existingStudy) {
      throw new Error('دراسة التصوير المحددة غير موجودة لهذا المريض داخل العيادة.');
    }

    const [img] = await db
      .select()
      .from(medicalImages)
      .where(
        and(
          eq(medicalImages.studyId, existingStudy.id),
          eq(medicalImages.tenantId, params.tenantId),
        ),
      )
      .orderBy(medicalImages.id)
      .limit(1);

    targetStudy = existingStudy;
    targetImage = img ?? null;
  } else if (params.inlineImage) {
    const validated = validateMedicalImageUpload({
      fileName: params.inlineImage.fileName,
      mimeType: params.inlineImage.mimeType,
      contentDataUrl: params.inlineImage.contentDataUrl,
      widthPx: params.inlineImage.widthPx ?? null,
      heightPx: params.inlineImage.heightPx ?? null,
    });

    if (!validated.valid) {
      throw new Error(validated.errorAr ?? 'ملف الصورة الطبية غير صالح أمنياً أو سريرياً.');
    }

    const [linkedDoc] = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.tenantId, params.tenantId), eq(doctors.userId, params.ctx.userId)))
      .limit(1);

    const studyUid = `HKM-${params.tenantId}-${params.specialtyCode}-${Date.now()}`;
    const [createdStudy] = await db
      .insert(imagingStudies)
      .values({
        tenantId: params.tenantId,
        patientId: params.patientId,
        doctorId: linkedDoc?.id ?? null,
        medicalSpecialtyId: specialtyRow.id,
        studyUid,
        modality: params.inlineImage.modality,
        bodyRegion: params.inlineImage.bodyRegion,
        studyTitle: params.inlineImage.studyTitle,
        clinicalIndication: params.clinicalIndication,
        status: 'UNDER_REVIEW',
        qualityStatus: validated.qualityStatus,
      })
      .returning();

    const [createdImg] = await db
      .insert(medicalImages)
      .values({
        tenantId: params.tenantId,
        studyId: createdStudy.id,
        patientId: params.patientId,
        medicalSpecialtyId: specialtyRow.id,
        imageCategory:
          params.inlineImage.modality === 'DERMOSCOPY' || params.inlineImage.modality === 'DENTAL_PHOTO'
            ? 'ORIGINAL_CLINICAL'
            : 'RADIOGRAPH',
        fileName: params.inlineImage.fileName,
        mimeType: validated.normalizedMimeType,
        fileSizeBytes: validated.estimatedByteSize,
        widthPx: params.inlineImage.widthPx ?? null,
        heightPx: params.inlineImage.heightPx ?? null,
        storageKey: `tenant_${params.tenantId}/studies/${createdStudy.id}/${params.inlineImage.fileName}`,
        contentDataUrl: params.inlineImage.contentDataUrl,
        sha256Checksum: validated.sha256Checksum,
        qualityScore: String(validated.qualityScore),
        qualityPassed: validated.qualityPassed,
        isOriginal: true,
        uploadedByUserId: params.ctx.userId,
      })
      .returning();

    targetStudy = createdStudy;
    targetImage = createdImg;
  } else {
    throw new Error('يرجى اختيار دراسة تصوير مسجلة للمريض أو رفع صورة أشعة/فحص جديدة للتحليل.');
  }

  const multimodalImg = targetImage
    ? await extractSafeImageForMultimodalInput({
        mimeType: targetImage.mimeType,
        contentDataUrl: targetImage.contentDataUrl,
      })
    : null;

  if (!multimodalImg) {
    throw new Error('تعذر قراءة بيانات الصورة الطبية لتحليلها بالذكاء الاصطناعي.');
  }

  const modelCode = selectSpecialtyCopilotModelCode(params.specialtyCode);
  const resolved =
    (await resolveGovernedModelAndVersion(modelCode)) ??
    (await resolveGovernedModelAndVersion('HAKEEM_CLINICAL_COPILOT_GEMINI'));

  if (!resolved) {
    throw new Error('نموذج الذكاء السريري غير مسجل في سجل الحوكمة.');
  }

  const gate = evaluateAiModelGovernanceGate({
    validationStatus: resolved.version.validationStatus,
    isProductionEnabled: resolved.version.isProductionEnabled,
    requiresAutonomousDiagnosis: false,
  });

  if (!gate.allowed) {
    throw new Error(gate.reasonAr);
  }

  const { sanitizedContextText } = await buildSanitizedSpecialtyClinicalContext({
    tenantId: params.tenantId,
    patientId: params.patientId,
    specialtyCode: params.specialtyCode,
  });

  const langRule =
    params.language === 'en'
      ? 'Respond in concise clinical English.'
      : 'اكتب جميع المخرجات الطبية باللغة العربية السريرية الواضحة والدقيقة (مع رموز ICD-10 القياسية).';

  const adapter = PROVIDER_ADAPTERS.GOOGLE_GEMINI;
  const providerRes = await adapter.executeStructuredJson(resolved.version.providerModelId, {
    systemInstruction: `أنت مساعد فحص وقراءة الصور الطبية والأشعة التخصصية في منصة HAKEEM AI لتخصص (${specialtyRow.nameAr} / ${specialtyRow.nameEn}).
قواعد السلامة السريرية الإلزامية:
1) جميع مخرجاتك قراءة استرشادية أولية (Preliminary Assistive Imaging Review) لمساعدة الطبيب المختص وليست تشخيصاً نهائياً مستقلاً.
2) افحص الصورة المرفقة بدقة وفق نقاط الفحص التخصصية التالية:
${profile.imagingFocusPointsAr.map((pt, idx) => `   ${idx + 1}. ${pt}`).join('\n')}
3) حدد من 2 إلى 4 نقاط اهتمام بصرية (roiHighlights) بإحداثيات مئوية تقريبية على الصورة (xPercent بين 15 و 85، yPercent بين 15 و 85) لتوجيه نظر الطبيب الفاحص.
4) اقترح التشخيصات التفريقية المحتملة مع أكواد ICD-10 والخطوات الاستكمالية الموصى بها.
${langRule}`,
    promptText: `تقنية التصوير: ${targetStudy.modality}
المنطقة التشريحية: ${targetStudy.bodyRegion}
عنوان الفحص: ${targetStudy.studyTitle}
الداعي السريري للفحص: ${params.clinicalIndication || targetStudy.clinicalIndication || profile.defaultStudyTitleAr}

السياق السريري للمريض (بدون بيانات هوية شخصية):
${sanitizedContextText}`,
    imageInput: multimodalImg,
    jsonSchema: {
      type: 'object',
      properties: {
        technicalQualityAssessment: { type: 'string' },
        anatomicalFindings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              region: { type: 'string' },
              observation: { type: 'string' },
              status: { type: 'string', enum: ['NORMAL', 'ATTENTION', 'ABNORMAL'] },
            },
            required: ['region', 'observation', 'status'],
          },
        },
        roiHighlights: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              severity: { type: 'string', enum: ['NORMAL', 'ATTENTION', 'URGENT'] },
              xPercent: { type: 'number' },
              yPercent: { type: 'number' },
              clinicalNote: { type: 'string' },
            },
            required: ['label', 'severity', 'xPercent', 'yPercent', 'clinicalNote'],
          },
        },
        preliminaryImpression: { type: 'string' },
        differentialDiagnoses: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              diagnosisText: { type: 'string' },
              icd10Code: { type: 'string' },
              likelihood: { type: 'string', enum: ['HIGH', 'MODERATE', 'LOW'] },
            },
            required: ['diagnosisText', 'icd10Code', 'likelihood'],
          },
        },
        recommendedNextSteps: {
          type: 'array',
          items: { type: 'string' },
        },
        confidenceScore: { type: 'number' },
        uncertaintyDisclaimer: { type: 'string' },
      },
      required: [
        'technicalQualityAssessment',
        'anatomicalFindings',
        'roiHighlights',
        'preliminaryImpression',
        'differentialDiagnoses',
        'recommendedNextSteps',
        'confidenceScore',
        'uncertaintyDisclaimer',
      ],
    },
  });

  const out = providerRes.parsedJson;
  const conf = classifyConfidenceAndUncertainty(
    Number(out.confidenceScore ?? 0.8),
    resolved.version.confidenceThreshold,
  );

  // Clamp ROI coordinates safely inside [10, 90]
  const rawRois = Array.isArray(out.roiHighlights) ? out.roiHighlights : [];
  const normalizedRois = rawRois.slice(0, 6).map((r: any) => ({
    label: String(r?.label ?? 'منطقة فحص'),
    severity:
      r?.severity === 'URGENT' || r?.severity === 'ATTENTION' ? r.severity : ('NORMAL' as const),
    xPercent: Math.max(10, Math.min(90, Math.round(Number(r?.xPercent) || 50))),
    yPercent: Math.max(10, Math.min(90, Math.round(Number(r?.yPercent) || 50))),
    clinicalNote: String(r?.clinicalNote ?? ''),
  }));

  if (params.saveRoiAnnotations && targetImage && normalizedRois.length > 0) {
    await db.insert(imagingAnnotations).values(
      normalizedRois.map((roi) => ({
        tenantId: params.tenantId,
        imageId: targetImage!.id,
        authorType: 'AI_PRELIMINARY',
        label: roi.label,
        annotationType: 'POINT',
        coordinatesJson: {
          xPercent: roi.xPercent,
          yPercent: roi.yPercent,
          severity: roi.severity,
        },
        notes: roi.clinicalNote,
        createdByUserId: params.ctx.userId,
      })),
    );
  }

  const [savedReq] = await db
    .insert(aiRequests)
    .values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      patientId: params.patientId,
      medicalSpecialtyId: specialtyRow.id,
      studyId: targetStudy.id,
      modelVersionId: resolved.version.id,
      workflowType: 'SPECIALTY_IMAGING_AI_READER',
      inputSummaryJson: {
        specialtyCode: params.specialtyCode,
        modality: targetStudy.modality,
        bodyRegion: targetStudy.bodyRegion,
      },
      inputQualityPassed: targetStudy.qualityStatus !== 'REJECTED',
      consentVerified: true,
      status: 'COMPLETED',
      latencyMs: providerRes.latencyMs,
    })
    .returning();

  const structuredPayload = {
    ...out,
    roiHighlights: normalizedRois,
  };

  const [savedResult] = await db
    .insert(aiResults)
    .values({
      tenantId: params.tenantId,
      aiRequestId: savedReq.id,
      resultType: 'SPECIALTY_IMAGING_AI_READ',
      structuredOutputJson: structuredPayload,
      summaryText: String(out.preliminaryImpression ?? ''),
      basisOfRecommendation: `فحص بصري متعدد الوسائط (${targetStudy.modality} - ${targetStudy.bodyRegion}) لتخصص ${specialtyRow.nameAr}.`,
      missingInformationJson: ['اعتماد وتوقيع الطبيب المختص بعد المعاينة السريرية المباشرة للصورة الأصلية'],
      uncertaintyNotes: String(out.uncertaintyDisclaimer ?? ''),
      confidenceScore: String(conf.normalizedScore),
      reviewStatus: 'AI_SUGGESTION_PENDING',
      isPreliminary: true,
    })
    .returning();

  await db.insert(clinicalRecommendations).values({
    tenantId: params.tenantId,
    aiResultId: savedResult.id,
    patientId: params.patientId,
    medicalSpecialtyId: specialtyRow.id,
    title: `قراءة استرشادية للأشعة (${targetStudy.modality}) — ${specialtyRow.nameAr}`,
    recommendationText: String(out.preliminaryImpression ?? ''),
    basisOfRecommendation: String(out.technicalQualityAssessment ?? ''),
    uncertaintyLevel: conf.band,
    missingInfoText: 'بانتظار مراجعة واعتماد الطبيب المختص',
    reviewStatus: 'AI_SUGGESTION',
  });

  await db.insert(aiAuditLogs).values({
    tenantId: params.tenantId,
    userId: params.ctx.userId,
    patientId: params.patientId,
    aiRequestId: savedReq.id,
    specialtyCode: params.specialtyCode,
    action: 'SPECIALTY_IMAGING_AI_READ_COMPLETED',
    modelProvider: providerRes.providerCode,
    modelVersion: resolved.version.versionTag,
    safetyCheckStatus: 'PASSED_ASSISTIVE_PHYSICIAN_IN_LOOP',
    metadataJson: {
      studyId: targetStudy.id,
      modality: targetStudy.modality,
      roiCount: normalizedRois.length,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const signedStream = targetImage
    ? issueSignedMedicalImageToken({
        tenantId: params.tenantId,
        imageId: targetImage.id,
        patientId: params.patientId,
        ttlSeconds: 600,
      })
    : null;

  return {
    aiRequest: savedReq,
    aiResult: savedResult,
    study: targetStudy,
    signedStreamUrl: signedStream ? `/api/imaging/stream/${signedStream.token}` : null,
    confidence: conf,
    imagingAnalysis: {
      technicalQualityAssessment: String(out.technicalQualityAssessment ?? ''),
      anatomicalFindings: Array.isArray(out.anatomicalFindings) ? out.anatomicalFindings : [],
      roiHighlights: normalizedRois,
      preliminaryImpression: String(out.preliminaryImpression ?? ''),
      differentialDiagnoses: Array.isArray(out.differentialDiagnoses)
        ? out.differentialDiagnoses
        : [],
      recommendedNextSteps: Array.isArray(out.recommendedNextSteps) ? out.recommendedNextSteps : [],
      uncertaintyDisclaimer: String(out.uncertaintyDisclaimer ?? ''),
    },
  };
}

export async function executeSpecialtyDiagnosisAndPrescriptionAi(params: {
  tenantId: number;
  ctx: AuthContext;
  patientId: number;
  specialtyCode: MedicalSpecialtyCode;
  chiefComplaint: string;
  clinicalFindings: string;
  measurementsSummary?: string;
  numericContext?: {
    weightKg?: number | null;
    ageYears?: number | null;
    creatinineMgDl?: number | null;
    potassiumMeqL?: number | null;
    iopMaxMmHg?: number | null;
    qtcMs?: number | null;
    isPregnant?: boolean | null;
  };
  language: 'ar' | 'en';
  ipAddress?: string | null;
}) {
  const [specialtyRow] = await db
    .select()
    .from(medicalSpecialties)
    .where(eq(medicalSpecialties.code, params.specialtyCode))
    .limit(1);

  if (!specialtyRow) {
    throw new Error('التخصص الطبي المحدد غير موجود في السجل.');
  }

  const [patientRow] = await db
    .select()
    .from(patients)
    .where(and(eq(patients.id, params.patientId), eq(patients.tenantId, params.tenantId)))
    .limit(1);

  if (!patientRow) {
    throw new Error('ملف المريض غير موجود في هذه العيادة.');
  }

  const [allergyRows, clinicMedsRows, invRows] = await Promise.all([
    db
      .select()
      .from(patientAllergies)
      .where(
        and(
          eq(patientAllergies.patientId, patientRow.id),
          eq(patientAllergies.tenantId, params.tenantId),
        ),
      ),
    db
      .select()
      .from(medications)
      .where(and(eq(medications.tenantId, params.tenantId), eq(medications.isActive, true)))
      .limit(80),
    db.select().from(inventory).where(eq(inventory.tenantId, params.tenantId)),
  ]);

  const stockByMedId = new Map<number, number>();
  for (const b of invRows) {
    stockByMedId.set(b.medicationId, (stockByMedId.get(b.medicationId) ?? 0) + b.quantityAvailable);
  }

  const clinicCatalog = clinicMedsRows.map((m) => ({
    id: m.id,
    name: m.name,
    activeIngredient: m.activeIngredient,
    concentration: m.concentration,
    quantityAvailable: stockByMedId.get(m.id) ?? 0,
  }));

  const profile = getSpecialtyAiSuiteProfile(params.specialtyCode);
  const modelCode = selectSpecialtyCopilotModelCode(params.specialtyCode);
  const resolved =
    (await resolveGovernedModelAndVersion(modelCode)) ??
    (await resolveGovernedModelAndVersion('HAKEEM_CLINICAL_COPILOT_GEMINI'));

  if (!resolved) {
    throw new Error('نموذج المساعد السريري غير متاح في سجل الحوكمة.');
  }

  const { sanitizedContextText, evidenceSeeds } = await buildSanitizedSpecialtyClinicalContext({
    tenantId: params.tenantId,
    patientId: params.patientId,
    specialtyCode: params.specialtyCode,
  });

  const knownAllergiesList = allergyRows.map((a) => `${a.allergen} (${a.severity})`);
  const chronicList = patientRow.chronicDiseases
    ? patientRow.chronicDiseases
        .split(/[،,|;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const currentMedsList = patientRow.currentMedications
    ? patientRow.currentMedications
        .split(/[،,|;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const computedPatientAge = calculateAge(patientRow.dateOfBirth);
  const clinicFormularyHint =
    clinicCatalog.length > 0
      ? `الأدوية المتوفرة حالياً في صيدلية العيادة (استخدم منها فقط ما يناسب الحالة سريرياً ولا يتعارض مع الحساسيات، أو اقترح الدواء العلمي الأنسب): ${clinicCatalog
          .slice(0, 25)
          .map((c) => `${c.name} (${c.activeIngredient})`)
          .join(' | ')}`
      : 'لا توجد قائمة صيدلية مقيدة؛ اقترح الأدوية العلمية القياسية الأنسب للتخصص.';

  const langRule =
    params.language === 'en'
      ? 'Respond in clear clinical English.'
      : 'اكتب جميع التشخيصات، المبررات، الفحوصات، وتعليمات الأدوية باللغة العربية السريرية الدقيقة مع كتابة اسم الدواء العلمي/التجاري وأكواد ICD-10 بوضوح.';

  const adapter = PROVIDER_ADAPTERS.GOOGLE_GEMINI;
  const providerRes = await adapter.executeStructuredJson(resolved.version.providerModelId, {
    systemInstruction: `أنت محرك دعم القرار السريري واقتراح التشخيص والأدوية في HAKEEM AI لتخصص (${specialtyRow.nameAr} / ${specialtyRow.nameEn}).
قواعد السلامة السريرية الصارمة:
1) جميع مخرجاتك مسودة استرشادية للطبيب المعالج (Preliminary Clinical Decision Support) تتطلب المراجعة والتوقيع البشري قبل الاعتماد.
2) التزم بدليل السلامة الدوائية للتخصص: ${profile.prescriptionGuidanceAr}
3) راجع بدقة حساسيات المريض المسجلة (${knownAllergiesList.join('، ') || 'لا توجد حساسية مسجلة'}) والأمراض المزمنة والأدوية الحالية لتجنب أي دواء متعارض تماماً.
4) اقترح تشخيصاً أولياً مرجحاً مع كود ICD-10 دقيق، و2 إلى 4 تشخيصات تفريقية مرتبة، وعلامات الخطورة (Red Flags)، والفحوصات التأكيدية، ومن 1 إلى 4 أدوية علاجية مناسبة بجرعات وتكرار ومدة واضحة.
${langRule}`,
    promptText: `التخصص الطبي: ${specialtyRow.nameAr} (${params.specialtyCode})
الشكوى الرئيسية للمريض: ${params.chiefComplaint}
موجودات الفحص السريري: ${params.clinicalFindings}
القياسات والمؤشرات التخصصية الحالية: ${params.measurementsSummary || 'حسب السجل المرفق'}

${clinicFormularyHint}

السجل السريري المجرد من بيانات الهوية الشخصية:
${sanitizedContextText}`,
    jsonSchema: {
      type: 'object',
      properties: {
        primaryDiagnosis: {
          type: 'object',
          properties: {
            diagnosisText: { type: 'string' },
            icd10Code: { type: 'string' },
            confidenceScore: { type: 'number' },
            clinicalReasoning: { type: 'string' },
          },
          required: ['diagnosisText', 'icd10Code', 'confidenceScore', 'clinicalReasoning'],
        },
        differentialDiagnoses: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              diagnosisText: { type: 'string' },
              icd10Code: { type: 'string' },
              likelihood: { type: 'string', enum: ['HIGH', 'MODERATE', 'LOW'] },
              distinguishingFeatures: { type: 'string' },
              confirmatoryTests: { type: 'string' },
            },
            required: [
              'diagnosisText',
              'icd10Code',
              'likelihood',
              'distinguishingFeatures',
              'confirmatoryTests',
            ],
          },
        },
        redFlags: {
          type: 'array',
          items: { type: 'string' },
        },
        suggestedMedications: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              drugName: { type: 'string' },
              genericName: { type: 'string' },
              dosage: { type: 'string' },
              frequency: { type: 'string' },
              duration: { type: 'string' },
              route: { type: 'string' },
              indication: { type: 'string' },
              precautions: { type: 'string' },
            },
            required: [
              'drugName',
              'genericName',
              'dosage',
              'frequency',
              'duration',
              'route',
              'indication',
              'precautions',
            ],
          },
        },
        recommendedInvestigations: {
          type: 'array',
          items: { type: 'string' },
        },
        nonPharmacologicalPlan: {
          type: 'array',
          items: { type: 'string' },
        },
        followUpSchedule: { type: 'string' },
        uncertaintyDisclaimer: { type: 'string' },
      },
      required: [
        'primaryDiagnosis',
        'differentialDiagnoses',
        'redFlags',
        'suggestedMedications',
        'recommendedInvestigations',
        'nonPharmacologicalPlan',
        'followUpSchedule',
        'uncertaintyDisclaimer',
      ],
    },
  });

  const out = providerRes.parsedJson as Record<string, any>;
  const primaryDiag = out.primaryDiagnosis ?? {
    diagnosisText: '',
    icd10Code: '',
    confidenceScore: 0.78,
    clinicalReasoning: '',
  };

  const rawMeds: ProposedAiMedicationDraft[] = Array.isArray(out.suggestedMedications)
    ? out.suggestedMedications.slice(0, 6).map((m: any) => ({
        drugName: String(m?.drugName ?? ''),
        genericName: String(m?.genericName ?? ''),
        dosage: String(m?.dosage ?? ''),
        frequency: String(m?.frequency ?? ''),
        duration: String(m?.duration ?? ''),
        route: String(m?.route ?? 'عن طريق الفم'),
        indication: String(m?.indication ?? ''),
        precautions: String(m?.precautions ?? ''),
      }))
    : [];

  // Deterministic Server-Side Drug Safety Cross-Check & Clinic Stock Match
  const safetyEval = evaluateSpecialtyMedicationSafety({
    specialtyCode: params.specialtyCode,
    medications: rawMeds,
    knownAllergies: knownAllergiesList,
    chronicConditions: chronicList,
    currentMedications: currentMedsList,
    patientAgeYears: params.numericContext?.ageYears ?? computedPatientAge,
    patientGender: patientRow.gender,
    isPregnant: Boolean(params.numericContext?.isPregnant),
    pediatricWeightKg: params.numericContext?.weightKg ?? null,
    creatinineMgDl: params.numericContext?.creatinineMgDl ?? null,
    potassiumMeqL: params.numericContext?.potassiumMeqL ?? null,
    iopMaxMmHg: params.numericContext?.iopMaxMmHg ?? null,
    qtcMs: params.numericContext?.qtcMs ?? null,
    clinicCatalog,
  });

  const conf = classifyConfidenceAndUncertainty(
    Number(primaryDiag.confidenceScore ?? 0.8),
    resolved.version.confidenceThreshold,
  );

  const [savedReq] = await db
    .insert(aiRequests)
    .values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      patientId: params.patientId,
      medicalSpecialtyId: specialtyRow.id,
      modelVersionId: resolved.version.id,
      workflowType: 'SPECIALTY_DIAGNOSIS_AND_RX_AI',
      inputSummaryJson: {
        specialtyCode: params.specialtyCode,
        chiefComplaintPreview: params.chiefComplaint.slice(0, 120),
        allergiesCheckedCount: knownAllergiesList.length,
      },
      inputQualityPassed: true,
      consentVerified: true,
      status: 'COMPLETED',
      latencyMs: providerRes.latencyMs,
    })
    .returning();

  const structuredPayload = {
    primaryDiagnosis: {
      diagnosisText: String(primaryDiag.diagnosisText ?? ''),
      icd10Code: String(primaryDiag.icd10Code ?? ''),
      confidenceScore: conf.normalizedScore,
      clinicalReasoning: String(primaryDiag.clinicalReasoning ?? ''),
    },
    differentialDiagnoses: Array.isArray(out.differentialDiagnoses)
      ? out.differentialDiagnoses
      : [],
    redFlags: Array.isArray(out.redFlags) ? out.redFlags : [],
    suggestedMedications: safetyEval.enrichedMedications,
    hasCriticalContraindication: safetyEval.hasCriticalContraindication,
    totalSafetyAlertsCount: safetyEval.totalSafetyAlertsCount,
    recommendedInvestigations: Array.isArray(out.recommendedInvestigations)
      ? out.recommendedInvestigations
      : [],
    nonPharmacologicalPlan: Array.isArray(out.nonPharmacologicalPlan)
      ? out.nonPharmacologicalPlan
      : [],
    followUpSchedule: String(out.followUpSchedule ?? ''),
    uncertaintyDisclaimer: String(out.uncertaintyDisclaimer ?? ''),
  };

  const summaryLine = `${structuredPayload.primaryDiagnosis.diagnosisText} (${structuredPayload.primaryDiagnosis.icd10Code}) — ${structuredPayload.primaryDiagnosis.clinicalReasoning}`;

  const [savedResult] = await db
    .insert(aiResults)
    .values({
      tenantId: params.tenantId,
      aiRequestId: savedReq.id,
      resultType: 'SPECIALTY_DIAGNOSIS_AND_RX',
      structuredOutputJson: structuredPayload,
      summaryText: summaryLine,
      basisOfRecommendation: structuredPayload.primaryDiagnosis.clinicalReasoning,
      missingInformationJson: structuredPayload.recommendedInvestigations,
      uncertaintyNotes: structuredPayload.uncertaintyDisclaimer,
      confidenceScore: String(conf.normalizedScore),
      reviewStatus: 'AI_SUGGESTION_PENDING',
      isPreliminary: true,
    })
    .returning();

  const [savedRec] = await db
    .insert(clinicalRecommendations)
    .values({
      tenantId: params.tenantId,
      aiResultId: savedResult.id,
      patientId: params.patientId,
      medicalSpecialtyId: specialtyRow.id,
      title: `تشخيص وخطة دوائية مقترحة (${specialtyRow.nameAr}): ${structuredPayload.primaryDiagnosis.diagnosisText}`,
      recommendationText: summaryLine,
      basisOfRecommendation: structuredPayload.primaryDiagnosis.clinicalReasoning,
      uncertaintyLevel: conf.band,
      missingInfoText:
        structuredPayload.recommendedInvestigations.slice(0, 3).join(' · ') || null,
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
    specialtyCode: params.specialtyCode,
    action: 'SPECIALTY_DIAGNOSIS_AND_RX_GENERATED',
    modelProvider: providerRes.providerCode,
    modelVersion: resolved.version.versionTag,
    safetyCheckStatus: safetyEval.hasCriticalContraindication
      ? 'FLAGGED_MEDICATION_SAFETY_ALERT'
      : 'PASSED_MEDICATION_GUARDRAILS',
    metadataJson: {
      medicationsCount: safetyEval.enrichedMedications.length,
      safetyAlertsCount: safetyEval.totalSafetyAlertsCount,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    aiRequest: savedReq,
    aiResult: savedResult,
    recommendationId: savedRec.id,
    confidence: conf,
    patientSafetyContext: {
      ageYears: computedPatientAge,
      gender: patientRow.gender,
      knownAllergies: knownAllergiesList,
      chronicConditions: chronicList,
      currentMedications: currentMedsList,
    },
    clinicalPlan: structuredPayload,
  };
}

export async function approveSpecialtyAiDraftToEmrAndPrescription(params: {
  tenantId: number;
  ctx: AuthContext;
  patientId: number;
  doctorId: number;
  specialtyCode: MedicalSpecialtyCode;
  aiResultId?: number | null;
  chiefComplaint: string;
  clinicalExamination: string;
  diagnosisCode: string;
  diagnosisText: string;
  clinicalAssessment?: string;
  treatmentPlanText: string;
  generalPrescriptionInstructions?: string;
  selectedMedications: Array<{
    medicationId?: number | null;
    drugName: string;
    genericName?: string;
    concentration?: string | null;
    dosage: string;
    frequency: string;
    duration: string;
    route: string;
    instructions?: string;
  }>;
  physicianOverrideNote?: string;
  isPregnant?: boolean;
  pediatricWeightKg?: number | null;
  ipAddress?: string | null;
}) {
  const [specialtyRow] = await db
    .select()
    .from(medicalSpecialties)
    .where(eq(medicalSpecialties.code, params.specialtyCode))
    .limit(1);

  if (!specialtyRow) {
    throw new Error('التخصص الطبي المحدد غير موجود.');
  }

  const [patientRow] = await db
    .select()
    .from(patients)
    .where(and(eq(patients.id, params.patientId), eq(patients.tenantId, params.tenantId)))
    .limit(1);

  if (!patientRow) {
    throw new Error('ملف المريض غير موجود في هذه العيادة.');
  }

  const allergyRows = await db
    .select()
    .from(patientAllergies)
    .where(
      and(
        eq(patientAllergies.patientId, patientRow.id),
        eq(patientAllergies.tenantId, params.tenantId),
      ),
    );

  // Server-Side Mandatory Re-Verification of Drug Safety Before Creating Official Prescription
  if (params.selectedMedications.length > 0) {
    const knownAllergiesList = allergyRows.map((a) => `${a.allergen} (${a.severity})`);
    const chronicList = patientRow.chronicDiseases
      ? patientRow.chronicDiseases
          .split(/[،,|;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const currentMedsList = patientRow.currentMedications
      ? patientRow.currentMedications
          .split(/[،,|;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const safetyRecheck = evaluateSpecialtyMedicationSafety({
      specialtyCode: params.specialtyCode,
      medications: params.selectedMedications.map((m) => ({
        drugName: m.drugName,
        genericName: m.genericName ?? '',
        dosage: m.dosage,
        frequency: m.frequency,
        duration: m.duration,
        route: m.route,
        indication: params.diagnosisText,
      })),
      knownAllergies: knownAllergiesList,
      chronicConditions: chronicList,
      currentMedications: currentMedsList,
      patientAgeYears: calculateAge(patientRow.dateOfBirth),
      patientGender: patientRow.gender,
      isPregnant: Boolean(params.isPregnant),
      pediatricWeightKg: params.pediatricWeightKg ?? null,
    });

    if (
      safetyRecheck.hasCriticalContraindication &&
      (!params.physicianOverrideNote || params.physicianOverrideNote.trim().length < 8)
    ) {
      const blockedItem = safetyRecheck.enrichedMedications.find(
        (m) => m.safetyStatus === 'CRITICAL_BLOCKED',
      );
      throw new Error(
        blockedItem?.safetyAlerts[0]?.warningAr ??
          'تم حجب إصدار الروشتة لوجود تعارض دوائي حرج مع حساسية المريض أو الحمل أو عمر الطفل. يرجى إزالة الدواء المتعارض أو تدوين مبرر التجاوز الطبي.',
      );
    }
  }

  const txResult = await db.transaction(async (tx) => {
    // 1. Create Medical Visit
    const [visit] = await tx
      .insert(medicalVisits)
      .values({
        tenantId: params.tenantId,
        patientId: params.patientId,
        doctorId: params.doctorId,
        chiefComplaint: params.chiefComplaint,
        status: 'COMPLETED',
        createdByUserId: params.ctx.userId,
      })
      .returning();

    // 2. Create Unified EMR Record
    await tx.insert(medicalRecords).values({
      tenantId: params.tenantId,
      visitId: visit.id,
      patientId: params.patientId,
      doctorId: params.doctorId,
      chiefComplaint: params.chiefComplaint,
      clinicalExamination: params.clinicalExamination,
      treatmentPlan: params.treatmentPlanText,
      medicalNotes: params.clinicalAssessment ?? null,
      followUpNotes: params.physicianOverrideNote?.trim() || null,
      changeHistoryJson: [
        {
          editedBy: params.ctx.fullName,
          editedAt: new Date().toISOString(),
          summary: `اعتماد تشخيص وروشتة تخصصية (${specialtyRow.nameAr}) من استوديو الذكاء السريري`,
        },
      ],
      lastEditedByUserId: params.ctx.userId,
    });

    // 3. Create ICD-10 Primary Diagnosis
    const [diag] = await tx
      .insert(diagnoses)
      .values({
        tenantId: params.tenantId,
        visitId: visit.id,
        patientId: params.patientId,
        icdCode: params.diagnosisCode || null,
        diagnosisText: params.diagnosisText,
        diagnosisType: 'PRIMARY',
      })
      .returning();

    // 4. Create Approved Specialty Examination Record
    const [specExam] = await tx
      .insert(specialtyExaminations)
      .values({
        tenantId: params.tenantId,
        medicalSpecialtyId: specialtyRow.id,
        patientId: params.patientId,
        doctorId: params.doctorId,
        visitId: visit.id,
        encounterStatus: 'DOCTOR_APPROVED',
        chiefComplaint: params.chiefComplaint,
        clinicalExamination: params.clinicalExamination,
        clinicalAssessment: params.clinicalAssessment ?? null,
        diagnosisCode: params.diagnosisCode || null,
        diagnosisText: params.diagnosisText,
        treatmentPlan: params.treatmentPlanText,
        clinicalNotes: params.physicianOverrideNote?.trim() || null,
        reportSummaryAr: `${specialtyRow.nameAr}: ${params.diagnosisText} (${params.diagnosisCode || 'ICD-10'})`,
        createdByUserId: params.ctx.userId,
        approvedByDoctorId: params.doctorId,
        approvedAt: new Date(),
      })
      .returning();

    // 5. Issue Official Prescription & Items if medications were selected by the doctor
    let createdPrescription: typeof prescriptions.$inferSelect | null = null;
    if (params.selectedMedications.length > 0) {
      const [rx] = await tx
        .insert(prescriptions)
        .values({
          tenantId: params.tenantId,
          visitId: visit.id,
          patientId: params.patientId,
          doctorId: params.doctorId,
          status: 'ISSUED',
          generalInstructions:
            params.generalPrescriptionInstructions?.trim() || params.treatmentPlanText,
        })
        .returning();

      let validMedIds = new Set<number>();
      const candidateIds = params.selectedMedications
        .map((m) => m.medicationId)
        .filter((id): id is number => typeof id === 'number' && id > 0);
      if (candidateIds.length > 0) {
        const tenantMeds = await tx
          .select({ id: medications.id })
          .from(medications)
          .where(eq(medications.tenantId, params.tenantId));
        validMedIds = new Set(tenantMeds.map((m) => m.id));
      }

      await tx.insert(prescriptionItems).values(
        params.selectedMedications.map((m) => ({
          tenantId: params.tenantId,
          prescriptionId: rx.id,
          medicationId:
            m.medicationId && validMedIds.has(m.medicationId) ? m.medicationId : null,
          medicationName: m.drugName,
          activeIngredient: m.genericName || null,
          concentration: m.concentration || null,
          dosage: m.dosage,
          frequency: m.frequency,
          duration: m.duration,
          route: m.route || 'عن طريق الفم',
          instructions: m.instructions || null,
          quantityToDispense: 1,
        })),
      );

      createdPrescription = rx;
    }

    // 6. Record Doctor Approval
    await tx.insert(doctorApprovals).values({
      tenantId: params.tenantId,
      patientId: params.patientId,
      doctorId: params.doctorId,
      entityType: 'SPECIALTY_EXAMINATION',
      entityId: specExam.id,
      approvalStatus: 'APPROVED',
      clinicalAttestation: `اعتماد الطبيب للتشخيص التخصصي (${params.diagnosisText})${
        createdPrescription ? ` وإصدار الروشتة #${createdPrescription.id}` : ''
      }.`,
    });

    return {
      visit,
      diagnosis: diag,
      specialtyExamination: specExam,
      prescription: createdPrescription,
    };
  });

  if (params.aiResultId) {
    await reviewAiResultByPhysician({
      tenantId: params.tenantId,
      ctx: params.ctx,
      aiResultId: params.aiResultId,
      decision: 'APPROVED',
      reviewNotes: `تم الاعتماد وحفظ الفحص التخصصي #${txResult.specialtyExamination.id}${
        txResult.prescription ? ` وإصدار الروشتة الطبية #${txResult.prescription.id}` : ''
      }.`,
      doctorId: params.doctorId,
      ipAddress: params.ipAddress ?? null,
    });
  }

  return txResult;
}

// ============================================================================
// 6. CROSS-MODULE CLINICAL AI: 1-CLICK INVESTIGATION DISPATCH, LAB/RAD RESULT
//    INTERPRETER & PHARMACIST PRESCRIPTION SAFETY CHECK
// ============================================================================

export async function dispatchRecommendedInvestigationsToOrders(params: {
  tenantId: number;
  ctx: AuthContext;
  patientId: number;
  doctorId: number;
  specialtyCode: MedicalSpecialtyCode;
  investigations: string[];
  priority?: 'NORMAL' | 'URGENT';
  clinicalNotes?: string;
}) {
  const [patientRow] = await db
    .select({ id: patients.id })
    .from(patients)
    .where(and(eq(patients.id, params.patientId), eq(patients.tenantId, params.tenantId)))
    .limit(1);

  if (!patientRow) {
    throw new Error('ملف المريض غير موجود في هذه العيادة.');
  }

  const cleanedItems = params.investigations
    .map((item) => item.trim())
    .filter((item) => item.length >= 2)
    .slice(0, 12);

  if (cleanedItems.length === 0) {
    throw new Error('لا توجد فحوصات أو أشعة محددة لإرسالها إلى المختبر.');
  }

  const priority = params.priority === 'URGENT' ? 'URGENT' : 'NORMAL';

  return db.transaction(async (tx) => {
    const createdLabOrders: Array<typeof laboratoryOrders.$inferSelect> = [];
    const createdRadiologyOrders: Array<typeof radiologyOrders.$inferSelect> = [];

    for (const rawInv of cleanedItems) {
      const classified = classifyInvestigationOrderType(rawInv);
      if (classified.orderType === 'RADIOLOGY') {
        const [rad] = await tx
          .insert(radiologyOrders)
          .values({
            tenantId: params.tenantId,
            patientId: params.patientId,
            doctorId: params.doctorId,
            modality: classified.modality,
            bodyRegion: classified.bodyRegion,
            status: 'REQUESTED',
            reportText: null,
          })
          .returning();
        createdRadiologyOrders.push(rad);
      } else {
        const [lab] = await tx
          .insert(laboratoryOrders)
          .values({
            tenantId: params.tenantId,
            patientId: params.patientId,
            doctorId: params.doctorId,
            testName: classified.testName,
            category: classified.category,
            priority,
            status: 'REQUESTED',
            clinicalNotes:
              params.clinicalNotes?.trim() ||
              `طلب تلقائي من استوديو الذكاء السريري (${params.specialtyCode})`,
          })
          .returning();
        createdLabOrders.push(lab);
      }
    }

    return {
      totalDispatched: createdLabOrders.length + createdRadiologyOrders.length,
      createdLabOrders,
      createdRadiologyOrders,
    };
  });
}

export async function executeLabOrRadiologyAiInterpretation(params: {
  tenantId: number;
  ctx: AuthContext;
  orderType: 'LAB' | 'RADIOLOGY';
  orderId?: number | null;
  patientId?: number | null;
  testOrStudyTitle?: string;
  rawResultOrReportText?: string;
  language?: 'ar' | 'en';
  ipAddress?: string | null;
}) {
  let resolvedPatientId = params.patientId ?? null;
  let resolvedTitle = (params.testOrStudyTitle ?? '').trim();
  let resolvedResultText = (params.rawResultOrReportText ?? '').trim();

  if (params.orderId) {
    if (params.orderType === 'LAB') {
      const [labOrd] = await db
        .select()
        .from(laboratoryOrders)
        .where(
          and(
            eq(laboratoryOrders.id, params.orderId),
            eq(laboratoryOrders.tenantId, params.tenantId),
          ),
        )
        .limit(1);
      if (!labOrd) {
        throw new Error('طلب التحليل المخبري غير موجود في هذه العيادة.');
      }
      resolvedPatientId = labOrd.patientId;
      if (!resolvedTitle) {
        resolvedTitle = `${labOrd.testName} (${labOrd.category})`;
      }
      if (!resolvedResultText) {
        const resRows = await db
          .select()
          .from(laboratoryResults)
          .where(
            and(
              eq(laboratoryResults.labOrderId, labOrd.id),
              eq(laboratoryResults.tenantId, params.tenantId),
            ),
          )
          .orderBy(desc(laboratoryResults.id));
        resolvedResultText = resRows
          .map(
            (r) =>
              `${r.resultSummary}${r.referenceRange ? ` [المدى المرجعي: ${r.referenceRange}]` : ''}`,
          )
          .join(' | ');
      }
    } else {
      const [radOrd] = await db
        .select()
        .from(radiologyOrders)
        .where(
          and(
            eq(radiologyOrders.id, params.orderId),
            eq(radiologyOrders.tenantId, params.tenantId),
          ),
        )
        .limit(1);
      if (!radOrd) {
        throw new Error('طلب الأشعة التشخيصية غير موجود في هذه العيادة.');
      }
      resolvedPatientId = radOrd.patientId;
      if (!resolvedTitle) {
        resolvedTitle = `${radOrd.modality} — ${radOrd.bodyRegion}`;
      }
      if (!resolvedResultText && radOrd.reportText) {
        resolvedResultText = radOrd.reportText;
      }
    }
  }

  if (!resolvedResultText || resolvedResultText.length < 3) {
    throw new Error('يرجى إدخال نص النتيجة المخبرية أو تقرير الأشعة أولاً لتفسيرها بالذكاء الاصطناعي.');
  }

  let sanitizedClinicalBackground = 'لا يتوفر ملف مريض مرتبط';
  if (resolvedPatientId) {
    const [pat] = await db
      .select()
      .from(patients)
      .where(and(eq(patients.id, resolvedPatientId), eq(patients.tenantId, params.tenantId)))
      .limit(1);
    if (pat) {
      const allergies = await db
        .select()
        .from(patientAllergies)
        .where(
          and(
            eq(patientAllergies.patientId, pat.id),
            eq(patientAllergies.tenantId, params.tenantId),
          ),
        );
      sanitizedClinicalBackground = sanitizePatientContextForAi({
        mrn: pat.mrn,
        age: calculateAge(pat.dateOfBirth) ?? 0,
        gender: pat.gender,
        bloodType: pat.bloodType,
        chronicDiseases: pat.chronicDiseases,
        currentMedications: pat.currentMedications,
        allergies: allergies.map((a) => `${a.allergen} (${a.severity})`),
        recentVisits: [],
        recentLabs: [],
      });
    }
  }

  const isAr = (params.language ?? 'ar') === 'ar';
  const adapter = PROVIDER_ADAPTERS.GOOGLE_GEMINI;
  const providerRes = await adapter.executeStructuredJson('gemini-helium', {
    systemInstruction: isAr
      ? 'أنت استشاري طب مختبرات وأشعة تشخيصية في منصة HAKEEM AI. حلل نتيجة الفحص أو تقرير الأشعة بدقة سريرية موجزة باللغة العربية، وحدد القيم غير الطبيعية أو الحرجة، والتشخيص التفريقي المحتمل بكود ICD-10، وتأثير النتيجة على الأدوية الحالية، والخطوات التالية المقترحة للطبيب.'
      : 'You are a clinical pathology and diagnostic radiology consultant in HAKEEM AI. Interpret the laboratory result or radiology report concisely, flag abnormal/critical findings, suggest ICD-10 follow-up correlation, note medication adjustments, and list recommended next steps.',
    promptText: [
      `نوع الفحص: ${params.orderType === 'LAB' ? 'تحليل مخبري (Laboratory)' : 'تقرير أشعة تشخيصية (Radiology)'}`,
      `اسم الفحص / الدراسة: ${resolvedTitle || 'فحص سريري'}`,
      `النص / القيم المسجلة: ${resolvedResultText}`,
      `خلفية المريض السريرية المنزوعة الهوية: ${sanitizedClinicalBackground}`,
    ].join('\n'),
    jsonSchema: {
      type: 'object',
      properties: {
        clinicalSummary: { type: 'string' },
        isCriticalOrAbnormal: { type: 'boolean' },
        keyFindings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              parameter: { type: 'string' },
              status: { type: 'string', enum: ['NORMAL', 'HIGH', 'LOW', 'CRITICAL'] },
              clinicalMeaning: { type: 'string' },
            },
            required: ['parameter', 'status', 'clinicalMeaning'],
          },
        },
        suggestedFollowUpDiagnosis: {
          type: 'object',
          properties: {
            diagnosisText: { type: 'string' },
            icd10Code: { type: 'string' },
          },
          required: ['diagnosisText', 'icd10Code'],
        },
        medicationAdjustmentAlerts: {
          type: 'array',
          items: { type: 'string' },
        },
        recommendedNextActions: {
          type: 'array',
          items: { type: 'string' },
        },
        uncertaintyDisclaimer: { type: 'string' },
      },
      required: [
        'clinicalSummary',
        'isCriticalOrAbnormal',
        'keyFindings',
        'suggestedFollowUpDiagnosis',
        'medicationAdjustmentAlerts',
        'recommendedNextActions',
        'uncertaintyDisclaimer',
      ],
    },
  });

  const out = providerRes.parsedJson as Record<string, any>;

  await db.insert(aiAuditLogs).values({
    tenantId: params.tenantId,
    userId: params.ctx.userId,
    patientId: resolvedPatientId,
    aiRequestId: null,
    specialtyCode: params.orderType === 'RADIOLOGY' ? 'RADIOLOGY' : 'INTERNAL_MEDICINE',
    action: 'LAB_OR_RAD_AI_INTERPRETED',
    modelProvider: providerRes.providerCode,
    modelVersion: providerRes.providerModelId,
    safetyCheckStatus: out.isCriticalOrAbnormal ? 'ABNORMAL_FLAGGED' : 'WITHIN_EXPECTED_LIMITS',
    metadataJson: {
      orderType: params.orderType,
      orderId: params.orderId ?? null,
      latencyMs: providerRes.latencyMs,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    orderType: params.orderType,
    orderId: params.orderId ?? null,
    patientId: resolvedPatientId,
    title: resolvedTitle,
    latencyMs: providerRes.latencyMs,
    interpretation: {
      clinicalSummary: String(out.clinicalSummary ?? ''),
      isCriticalOrAbnormal: Boolean(out.isCriticalOrAbnormal),
      keyFindings: Array.isArray(out.keyFindings) ? out.keyFindings : [],
      suggestedFollowUpDiagnosis: {
        diagnosisText: String(out.suggestedFollowUpDiagnosis?.diagnosisText ?? ''),
        icd10Code: String(out.suggestedFollowUpDiagnosis?.icd10Code ?? ''),
      },
      medicationAdjustmentAlerts: Array.isArray(out.medicationAdjustmentAlerts)
        ? out.medicationAdjustmentAlerts
        : [],
      recommendedNextActions: Array.isArray(out.recommendedNextActions)
        ? out.recommendedNextActions
        : [],
      uncertaintyDisclaimer: String(out.uncertaintyDisclaimer ?? ''),
    },
  };
}

export async function executePharmacistPrescriptionSafetyCheck(params: {
  tenantId: number;
  ctx: AuthContext;
  prescriptionId: number;
  language?: 'ar' | 'en';
  ipAddress?: string | null;
}) {
  const [rxRow] = await db
    .select()
    .from(prescriptions)
    .where(
      and(
        eq(prescriptions.id, params.prescriptionId),
        eq(prescriptions.tenantId, params.tenantId),
      ),
    )
    .limit(1);

  if (!rxRow) {
    throw new Error('الوصفة الطبية غير موجودة في هذه العيادة.');
  }

  const items = await db
    .select()
    .from(prescriptionItems)
    .where(
      and(
        eq(prescriptionItems.prescriptionId, rxRow.id),
        eq(prescriptionItems.tenantId, params.tenantId),
      ),
    );

  if (items.length === 0) {
    throw new Error('لا تحتوي هذه الوصفة على بنود دوائية لفحصها.');
  }

  const [patientRow] = await db
    .select()
    .from(patients)
    .where(and(eq(patients.id, rxRow.patientId), eq(patients.tenantId, params.tenantId)))
    .limit(1);

  if (!patientRow) {
    throw new Error('ملف المريض المرتبط بالوصفة غير موجود.');
  }

  const allergyRows = await db
    .select()
    .from(patientAllergies)
    .where(
      and(
        eq(patientAllergies.patientId, patientRow.id),
        eq(patientAllergies.tenantId, params.tenantId),
      ),
    );

  const knownAllergies = allergyRows.map((a) => `${a.allergen} (${a.severity})`);
  const chronicConditions = patientRow.chronicDiseases
    ? patientRow.chronicDiseases
        .split(/[،,|;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const currentMedications = patientRow.currentMedications
    ? patientRow.currentMedications
        .split(/[،,|;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const ageYears = calculateAge(patientRow.dateOfBirth);

  // 1. Deterministic Hard-Guardrail Drug Safety Check
  const deterministicSafety = evaluateSpecialtyMedicationSafety({
    specialtyCode: 'INTERNAL_MEDICINE',
    medications: items.map((it) => ({
      drugName: it.medicationName,
      genericName: it.activeIngredient ?? '',
      dosage: it.dosage,
      frequency: it.frequency,
      duration: it.duration,
      route: it.route,
      indication: it.instructions ?? '',
    })),
    knownAllergies,
    chronicConditions,
    currentMedications,
    patientAgeYears: ageYears,
    patientGender: patientRow.gender,
  });

  // 2. Server-Side Gemini Clinical Pharmacist Interaction & Counseling Review
  const safeCtx = sanitizePatientContextForAi({
    mrn: patientRow.mrn,
    age: ageYears ?? 0,
    gender: patientRow.gender,
    bloodType: patientRow.bloodType,
    chronicDiseases: patientRow.chronicDiseases,
    currentMedications: patientRow.currentMedications,
    allergies: knownAllergies,
    recentVisits: [],
    recentLabs: [],
  });

  const isAr = (params.language ?? 'ar') === 'ar';
  const adapter = PROVIDER_ADAPTERS.GOOGLE_GEMINI;
  const providerRes = await adapter.executeStructuredJson('gemini-helium', {
    systemInstruction: isAr
      ? 'أنت صيدلي إكلينيكي خبير في منصة HAKEEM AI. راجع بنود الوصفة الطبية قبل صرفها من الصيدلية مقارنة بحساسيات المريض وأمراضه المزمنة وأدويته المستمرة وعمره. قدم قرار السلامة للصرف، وأي تداخلات دوائية (Drug-Drug / Drug-Disease)، وإرشادات الصرف للمريض باللغة العربية.'
      : 'You are a clinical pharmacist in HAKEEM AI. Screen the prescription items before dispensing against patient allergies, chronic illnesses, active medications, and age. Return dispensing clearance level, interaction warnings, and patient counseling points.',
    promptText: [
      `خلفية المريض السريرية المنزوعة الهوية: ${safeCtx}`,
      `أدوية الوصفة المطلوب صرفها:`,
      ...items.map(
        (it, idx) =>
          `${idx + 1}. ${it.medicationName}${it.activeIngredient ? ` (${it.activeIngredient})` : ''} — ${it.dosage} · ${it.frequency} · ${it.duration} (${it.route})`,
      ),
    ].join('\n'),
    jsonSchema: {
      type: 'object',
      properties: {
        dispenseClearance: {
          type: 'string',
          enum: ['CLEARED_TO_DISPENSE', 'CAUTION_COUNSELING_REQUIRED', 'HOLD_CONTACT_PRESCRIBER'],
        },
        overallSummary: { type: 'string' },
        interactionWarnings: {
          type: 'array',
          items: { type: 'string' },
        },
        patientCounselingTips: {
          type: 'array',
          items: { type: 'string' },
        },
      },
      required: [
        'dispenseClearance',
        'overallSummary',
        'interactionWarnings',
        'patientCounselingTips',
      ],
    },
  });

  const aiOut = providerRes.parsedJson as Record<string, any>;
  const effectiveClearance = deterministicSafety.hasCriticalContraindication
    ? 'HOLD_CONTACT_PRESCRIBER'
    : deterministicSafety.totalSafetyAlertsCount > 0 &&
      aiOut.dispenseClearance === 'CLEARED_TO_DISPENSE'
    ? 'CAUTION_COUNSELING_REQUIRED'
    : String(aiOut.dispenseClearance ?? 'CLEARED_TO_DISPENSE');

  await db.insert(aiAuditLogs).values({
    tenantId: params.tenantId,
    userId: params.ctx.userId,
    patientId: patientRow.id,
    aiRequestId: null,
    specialtyCode: 'INTERNAL_MEDICINE',
    action: 'PHARMACIST_PRESCRIPTION_SAFETY_CHECK',
    modelProvider: providerRes.providerCode,
    modelVersion: providerRes.providerModelId,
    safetyCheckStatus: effectiveClearance,
    metadataJson: {
      prescriptionId: rxRow.id,
      itemsCount: items.length,
      deterministicAlertsCount: deterministicSafety.totalSafetyAlertsCount,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    prescriptionId: rxRow.id,
    patientContext: {
      ageYears,
      gender: patientRow.gender,
      knownAllergies,
      chronicConditions,
      currentMedications,
    },
    dispenseClearance: effectiveClearance as
      | 'CLEARED_TO_DISPENSE'
      | 'CAUTION_COUNSELING_REQUIRED'
      | 'HOLD_CONTACT_PRESCRIBER',
    hasCriticalContraindication: deterministicSafety.hasCriticalContraindication,
    itemSafetyBreakdown: deterministicSafety.enrichedMedications,
    pharmacistAiReview: {
      overallSummary: String(aiOut.overallSummary ?? ''),
      interactionWarnings: Array.isArray(aiOut.interactionWarnings)
        ? aiOut.interactionWarnings
        : [],
      patientCounselingTips: Array.isArray(aiOut.patientCounselingTips)
        ? aiOut.patientCounselingTips
        : [],
    },
  };
}


