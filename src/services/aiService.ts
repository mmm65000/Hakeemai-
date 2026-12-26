import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiInteractions,
  appointments,
  diagnoses,
  doctors,
  expenses,
  inventory,
  invoices,
  laboratoryOrders,
  laboratoryResults,
  medicalRecords,
  medicalVisits,
  medications,
  patientAllergies,
  patients,
  specialties,
  tenants,
  vitalSigns,
} from '../db/schema.ts';
import { calculateAge, hasPermission, sanitizePatientContextForAi } from '../utils/clinicalLogic.ts';
import type { AuthContext } from '../middleware/auth.ts';
import { recordAuditLog } from './auditService.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY غير مُعد على الخادم. يرجى التحقق من لوحة Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function buildAuthorizedOperationalSnapshot(tenantId: number, ctx: AuthContext): Promise<string> {
  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const currency = tenantRow?.currency ?? 'EGP';

  const [{ totalPatients }] = await db
    .select({ totalPatients: sql<number>`count(*)::int` })
    .from(patients)
    .where(and(eq(patients.tenantId, tenantId), eq(patients.isArchived, false)));

  const apptRows = await db
    .select({
      status: appointments.status,
      date: appointments.appointmentDate,
      startTime: appointments.startTime,
      serviceName: appointments.serviceName,
      doctorName: doctors.fullName,
      specialtyName: specialties.nameAr,
    })
    .from(appointments)
    .leftJoin(doctors, and(eq(appointments.doctorId, doctors.id), eq(doctors.tenantId, tenantId)))
    .leftJoin(specialties, and(eq(appointments.specialtyId, specialties.id), eq(specialties.tenantId, tenantId)))
    .where(eq(appointments.tenantId, tenantId))
    .orderBy(desc(appointments.appointmentDate))
    .limit(50);

  const statusCounts: Record<string, number> = {};
  const specialtyCounts: Record<string, number> = {};
  for (const a of apptRows) {
    statusCounts[a.status] = (statusCounts[a.status] ?? 0) + 1;
    const sp = a.specialtyName ?? 'عام';
    specialtyCounts[sp] = (specialtyCounts[sp] ?? 0) + 1;
  }

  let financeBlock: Record<string, unknown> = { restricted: 'المستخدم الحالي لا يملك صلاحية التقارير المالية' };
  if (hasPermission(ctx.role, 'finance:read', ctx.permissions)) {
    const invRows = await db.select().from(invoices).where(eq(invoices.tenantId, tenantId));
    const expRows = await db.select().from(expenses).where(eq(expenses.tenantId, tenantId));
    const docRows = await db.select().from(doctors).where(eq(doctors.tenantId, tenantId));

    const totalBilled = invRows.reduce((s, r) => s + Number(r.totalAmount), 0);
    const totalCollected = invRows.reduce((s, r) => s + Number(r.paidAmount), 0);
    const totalUnpaid = invRows.reduce((s, r) => s + Number(r.remainingAmount), 0);
    const totalExpenses = expRows.reduce((s, r) => s + Number(r.amount), 0);

    const revByDoc: Record<string, number> = {};
    for (const inv of invRows) {
      const docName = docRows.find((d) => d.id === inv.doctorId)?.fullName ?? 'غير محدد';
      revByDoc[docName] = (revByDoc[docName] ?? 0) + Number(inv.paidAmount);
    }

    financeBlock = {
      currency,
      totalBilled,
      totalCollectedRevenue: totalCollected,
      outstandingReceivables: totalUnpaid,
      totalExpenses,
      netOperatingIncome: totalCollected - totalExpenses,
      unpaidOrPartialInvoicesCount: invRows.filter((i) => Number(i.remainingAmount) > 0).length,
      revenueByDoctor: revByDoc,
    };
  }

  let pharmacyAlerts: Array<{ name: string; available: number; reorderLevel: number }> = [];
  if (hasPermission(ctx.role, 'pharmacy:read', ctx.permissions)) {
    const meds = await db
      .select({
        name: medications.name,
        reorderLevel: medications.reorderLevel,
        qty: sql<number>`coalesce(sum(${inventory.quantityAvailable}), 0)::int`,
      })
      .from(medications)
      .leftJoin(inventory, and(eq(inventory.medicationId, medications.id), eq(inventory.tenantId, tenantId)))
      .where(eq(medications.tenantId, tenantId))
      .groupBy(medications.id);

    pharmacyAlerts = meds
      .filter((m) => m.qty <= m.reorderLevel)
      .map((m) => ({ name: m.name, available: m.qty, reorderLevel: m.reorderLevel }));
  }

  return JSON.stringify(
    {
      clinicName: tenantRow?.nameAr ?? 'عيادة حكيم',
      isDemoClinic: tenantRow?.isDemo ?? false,
      activePatientsCount: totalPatients,
      appointmentsSummary: {
        sampledRecentAppointments: apptRows.length,
        byStatus: statusCounts,
        bySpecialty: specialtyCounts,
      },
      financialSummary: financeBlock,
      lowStockMedications: pharmacyAlerts,
    },
    null,
    2,
  );
}

async function buildAuthorizedClinicalPatientContext(
  tenantId: number,
  patientId: number,
  ctx: AuthContext,
): Promise<string | null> {
  if (!hasPermission(ctx.role, 'emr:read', ctx.permissions)) {
    return null;
  }

  const [patient] = await db
    .select()
    .from(patients)
    .where(and(eq(patients.id, patientId), eq(patients.tenantId, tenantId)))
    .limit(1);

  if (!patient) return null;

  const allergyRows = await db
    .select()
    .from(patientAllergies)
    .where(and(eq(patientAllergies.patientId, patient.id), eq(patientAllergies.tenantId, tenantId)));

  const visitRows = await db
    .select()
    .from(medicalVisits)
    .where(and(eq(medicalVisits.patientId, patient.id), eq(medicalVisits.tenantId, tenantId)))
    .orderBy(desc(medicalVisits.visitDate))
    .limit(5);

  const recordRows = await db
    .select()
    .from(medicalRecords)
    .where(and(eq(medicalRecords.patientId, patient.id), eq(medicalRecords.tenantId, tenantId)));

  const diagRows = await db
    .select()
    .from(diagnoses)
    .where(and(eq(diagnoses.patientId, patient.id), eq(diagnoses.tenantId, tenantId)));

  const vitalRows = await db
    .select()
    .from(vitalSigns)
    .where(and(eq(vitalSigns.patientId, patient.id), eq(vitalSigns.tenantId, tenantId)));

  const labRows = await db
    .select({
      order: laboratoryOrders,
      result: laboratoryResults,
    })
    .from(laboratoryOrders)
    .leftJoin(
      laboratoryResults,
      and(eq(laboratoryResults.labOrderId, laboratoryOrders.id), eq(laboratoryResults.tenantId, tenantId)),
    )
    .where(and(eq(laboratoryOrders.patientId, patient.id), eq(laboratoryOrders.tenantId, tenantId)))
    .limit(8);

  return sanitizePatientContextForAi({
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
        vitals: vt ? `BP ${vt.bloodPressure ?? '-'}, HR ${vt.heartRate ?? '-'}, BMI ${vt.bmi ?? '-'}` : undefined,
      };
    }),
    recentLabs: labRows.map((l) => ({
      testName: l.order.testName,
      status: l.order.status,
      resultSummary: l.result?.resultSummary,
    })),
  });
}

export async function runHakeemAiAssistant(params: {
  tenantId: number;
  ctx: AuthContext;
  prompt: string;
  contextType: 'ADMIN_ANALYTICS' | 'CLINICAL_SUMMARY' | 'OPERATIONAL';
  patientId?: number | null;
  language?: 'ar' | 'en';
}): Promise<{ reply: string; modelUsed: string; interactionLogId: number }> {
  const ai = getGeminiClient();
  const operationalSnapshot = await buildAuthorizedOperationalSnapshot(params.tenantId, params.ctx);

  let patientSnapshotBlock = 'لا يوجد ملف مريض محدد في هذا السياق.';
  if (params.patientId) {
    const sanitized = await buildAuthorizedClinicalPatientContext(
      params.tenantId,
      params.patientId,
      params.ctx,
    );
    if (!sanitized) {
      throw new Error('غير مصرح بالوصول إلى السجل الطبي لهذا المريض أو أن المريض لا يتبع هذه العيادة.');
    }
    patientSnapshotBlock = sanitized;
  }

  const systemInstruction = `أنت "مساعد حكيم الذكي (HAKEEM AI Assistant)"، المساعد الطبي والإداري والتشغيلي المدمج داخل نظام إدارة العيادات HAKEEM AI.
قواعد وضوابط طبية وأمنية إلزامية لا يمكن تجاوزها:
1. لا تقدم أبداً تشخيصاً طبياً نهائياً مستقلاً، ولا تصدر وصفة دوائية ملزمة أو تغير خطة علاجية دون مراجعة واعتماد الطبيب البشري المعالج.
2. لا تخترع أي أرقام مالية أو نتائج تحاليل أو أسماء مرضى غير موجودة في البيانات المرفقة. إذا كانت المعلومة غير متوفرة، وضح درجة عدم اليقين واطلب مراجعة الطبيب أو السجل.
3. جميع مخرجاتك تعتبر "مسودة مساعدة قابلة للمراجعة والاعتماد البشري".
4. التزم ببيانات العيادة المرفقة فقط (عزل تام للبيانات). تم إخفاء بيانات الاتصال والهوية الشخصية للمريض حفاظاً على الخصوصية الطبية.
5. أجب بلغة واضحة ومنظمة ومهنية (${params.language === 'en' ? 'English' : 'العربية'}) في نقاط مختصرة وعملية.`;

  const fullInput = `بيانات العيادة المصرح بها حالياً (JSON):
${operationalSnapshot}

سياق الملف السريري الخالي من بيانات الهوية المباشرة (إن وجد):
${patientSnapshotBlock}

سؤال أو طلب المستخدم (${params.ctx.role}):
${params.prompt}`;

  const modelName = 'gemini-helium';
  const interaction = await ai.interactions.create({
    model: modelName,
    input: fullInput,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: 'low',
    },
    store: false,
  });

  const reply =
    interaction.output_text?.trim() ||
    'تعذر توليد مسودة الرد في الوقت الحالي. يرجى إعادة المحاولة أو مراجعة البيانات المدخلة.';

  const [savedLog] = await db
    .insert(aiInteractions)
    .values({
      tenantId: params.tenantId,
      userId: params.ctx.userId,
      contextType: params.contextType,
      promptSummary: params.prompt.slice(0, 300),
      responseDraft: reply,
      modelUsed: modelName,
    })
    .returning();

  await recordAuditLog({
    tenantId: params.tenantId,
    userId: params.ctx.userId,
    actorEmail: params.ctx.email,
    action: 'AI_ASSISTANT_QUERY',
    entityType: params.patientId ? 'PATIENT_EMR' : 'CLINIC_ANALYTICS',
    entityId: params.patientId ?? params.tenantId,
    metadata: { contextType: params.contextType, modelUsed: modelName },
  });

  return {
    reply,
    modelUsed: modelName,
    interactionLogId: savedLog.id,
  };
}
