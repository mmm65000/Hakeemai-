import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appointmentServices,
  appointments,
  attachments,
  authSessions,
  branches,
  diagnoses,
  doctorSchedules,
  doctors,
  expenses,
  inventory,
  invoices,
  laboratoryOrders,
  laboratoryResults,
  medicalRecords,
  medicalVisits,
  medications,
  notifications,
  patientAllergies,
  patientContacts,
  patients,
  payments,
  prescriptionItems,
  prescriptions,
  radiologyOrders,
  specialties,
  users,
  vitalSigns,
} from '../db/schema.ts';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
  requireTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  calculateAge,
  calculateBmi,
  hasAppointmentOverlap,
  hasPermission,
  validateAssignableCustomPermissions,
  validateDoctorScheduleWindow,
} from '../utils/clinicalLogic.ts';
import {
  parsePositiveInt,
  rejectCrossTenantPayload,
  verifyAppointmentInTenant,
  verifyBranchInTenant,
  verifyDoctorInTenant,
  verifyMedicationInTenant,
  verifyPatientInTenant,
  verifySpecialtyInTenant,
  verifyVisitInTenant,
} from '../utils/tenantGuard.ts';
import { hashPassword } from '../lib/cryptoAuth.ts';
import { recordAuditLog } from '../services/auditService.ts';

export const clinicRouter = Router();
clinicRouter.use(requireAuth, requireTenant, rejectCrossTenantPayload);

const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
]);

const ALLOWED_DATA_URL_PREFIXES = [
  'data:application/pdf;base64,',
  'data:image/png;base64,',
  'data:image/jpeg;base64,',
  'data:image/webp;base64,',
  'data:text/plain;base64,',
];

const ALLOWED_APPOINTMENT_STATUSES = new Set([
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
  'WAITLIST',
]);

// ============================================================================
// 1. EXECUTIVE DASHBOARD (14 KPIs + 5 Charts from live PostgreSQL)
// ============================================================================
clinicRouter.get('/dashboard', requirePermission('dashboard:read'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const today = new Date().toISOString().slice(0, 10);
    const currentMonthPrefix = today.slice(0, 7); // YYYY-MM

    const [allPatients, allDoctors, allAppts, allInvoices, allExpenses, allSpecs, stockSummary] =
      await Promise.all([
        db
          .select()
          .from(patients)
          .where(
            and(
              eq(patients.tenantId, tenantId),
              eq(patients.isArchived, false),
              isNull(patients.deletedAt),
            ),
          ),
        db
          .select()
          .from(doctors)
          .where(
            and(eq(doctors.tenantId, tenantId), eq(doctors.isActive, true), isNull(doctors.deletedAt)),
          ),
        db.select().from(appointments).where(eq(appointments.tenantId, tenantId)),
        db.select().from(invoices).where(eq(invoices.tenantId, tenantId)),
        db.select().from(expenses).where(eq(expenses.tenantId, tenantId)),
        db.select().from(specialties).where(eq(specialties.tenantId, tenantId)),
        db
          .select({
            id: medications.id,
            reorderLevel: medications.reorderLevel,
            qty: sql<number>`coalesce(sum(${inventory.quantityAvailable}), 0)::int`,
          })
          .from(medications)
          .leftJoin(
            inventory,
            and(eq(inventory.medicationId, medications.id), eq(inventory.tenantId, tenantId)),
          )
          .where(eq(medications.tenantId, tenantId))
          .groupBy(medications.id),
      ]);

    const newPatientsToday = allPatients.filter(
      (p) => p.createdAt.toISOString().slice(0, 10) === today,
    ).length;

    const apptsToday = allAppts.filter((a) => a.appointmentDate === today && !a.isWaitlist);
    const upcomingAppts = allAppts.filter(
      (a) =>
        a.appointmentDate >= today &&
        (a.status === 'CONFIRMED' || a.status === 'PENDING' || a.status === 'CHECKED_IN'),
    );
    const cancelledAppts = allAppts.filter(
      (a) => a.status === 'CANCELLED' || a.status === 'NO_SHOW',
    );

    const dailyRevenue = allInvoices
      .filter((i) => i.status !== 'CANCELLED' && i.issuedAt.toISOString().slice(0, 10) === today)
      .reduce((s, i) => s + Number(i.paidAmount), 0);

    const monthlyRevenue = allInvoices
      .filter((i) => i.status !== 'CANCELLED' && i.issuedAt.toISOString().slice(0, 7) === currentMonthPrefix)
      .reduce((s, i) => s + Number(i.paidAmount), 0);

    const monthlyExpenses = allExpenses
      .filter((e) => e.expenseDate.slice(0, 7) === currentMonthPrefix)
      .reduce((s, e) => s + Number(e.amount), 0);

    const unpaidInvoices = allInvoices.filter(
      (i) => i.status !== 'CANCELLED' && Number(i.remainingAmount) > 0,
    );
    const unpaidInvoicesAmount = unpaidInvoices.reduce((s, i) => s + Number(i.remainingAmount), 0);

    const dailyCapacity = Math.max(1, allDoctors.length * 10);
    const occupancyRatePercent = Math.min(100, Math.round((apptsToday.length / dailyCapacity) * 100));
    const lowStockCount = stockSummary.filter((m) => m.qty <= m.reorderLevel).length;

    // Top Doctors
    const specMap = new Map(allSpecs.map((s) => [s.id, s.nameAr]));
    const topDoctors = allDoctors
      .map((doc) => {
        const docAppts = allAppts.filter((a) => a.doctorId === doc.id && a.status !== 'CANCELLED');
        const docRev = allInvoices
          .filter((i) => i.doctorId === doc.id && i.status !== 'CANCELLED')
          .reduce((s, i) => s + Number(i.paidAmount), 0);
        return {
          id: doc.id,
          fullName: doc.fullName,
          specialty: (doc.specialtyId && specMap.get(doc.specialtyId)) || 'تخصص عام',
          visitsCount: docAppts.length,
          revenue: docRev,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.visitsCount - a.visitsCount);

    // Top Services
    const serviceBuckets = new Map<string, { count: number; revenue: number }>();
    for (const appt of allAppts) {
      if (appt.status === 'CANCELLED') continue;
      const cur = serviceBuckets.get(appt.serviceName) ?? { count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue += Number(appt.servicePrice);
      serviceBuckets.set(appt.serviceName, cur);
    }
    const topServices = Array.from(serviceBuckets.entries())
      .map(([serviceName, v]) => ({ serviceName, ...v }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    // Last 12 Months Trend
    const monthNamesAr = [
      'يناير',
      'فبراير',
      'مارس',
      'أبريل',
      'مايو',
      'يونيو',
      'يوليو',
      'أغسطس',
      'سبتمبر',
      'أكتوبر',
      'نوفمبر',
      'ديسمبر',
    ];
    const now = new Date();
    const revenue12Months: Array<{ month: string; revenue: number; expenses: number }> = [];
    const newPatientsTrend: Array<{ month: string; count: number }> = [];

    for (let offset = 11; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = monthNamesAr[d.getMonth()];

      const mRev = allInvoices
        .filter((i) => i.status !== 'CANCELLED' && i.issuedAt.toISOString().slice(0, 7) === ym)
        .reduce((s, i) => s + Number(i.paidAmount), 0);
      const mExp = allExpenses
        .filter((e) => e.expenseDate.slice(0, 7) === ym)
        .reduce((s, e) => s + Number(e.amount), 0);
      const mPat = allPatients.filter((p) => p.createdAt.toISOString().slice(0, 7) === ym).length;

      revenue12Months.push({ month: label, revenue: mRev, expenses: mExp });
      newPatientsTrend.push({ month: label, count: mPat });
    }

    const specialtyDistribution = allSpecs.map((sp) => ({
      specialty: sp.nameAr,
      count: allAppts.filter((a) => a.specialtyId === sp.id).length,
    }));

    const doctorPerformance = topDoctors.map((d) => ({
      doctor: d.fullName.replace(' [DEMO]', ''),
      completed: d.visitsCount,
      revenue: d.revenue,
    }));

    res.json({
      kpis: {
        totalPatients: allPatients.length,
        newPatientsToday,
        totalDoctors: allDoctors.length,
        appointmentsToday: apptsToday.length,
        upcomingAppointments: upcomingAppts.length,
        cancelledAppointments: cancelledAppts.length,
        dailyRevenue,
        monthlyRevenue,
        monthlyExpenses,
        netProfit: monthlyRevenue - monthlyExpenses,
        unpaidInvoicesCount: unpaidInvoices.length,
        unpaidInvoicesAmount,
        occupancyRatePercent,
        lowStockCount,
      },
      topDoctors,
      topServices,
      charts: {
        revenue12Months,
        newPatientsTrend,
        specialtyDistribution,
        doctorPerformance,
      },
    });
  } catch (error) {
    console.error('Dashboard metrics query failed:', error);
    res.status(500).json({ error: 'تعذر تحميل مؤشرات لوحة التحكم.' });
  }
});

// ============================================================================
// 2. PATIENTS MANAGEMENT & MULTI-TAB PROFILE
// ============================================================================
clinicRouter.get('/patients', requirePermission('patients:read'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const includeArchived = req.query.archived === 'true';
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(5, parseInt(String(req.query.pageSize ?? '20'), 10) || 20));

    const conditions = [eq(patients.tenantId, tenantId), isNull(patients.deletedAt)];
    if (!includeArchived) {
      conditions.push(eq(patients.isArchived, false));
    }
    if (q) {
      conditions.push(
        or(
          ilike(patients.fullName, `%${q}%`),
          ilike(patients.phone, `%${q}%`),
          ilike(patients.mrn, `%${q}%`),
        )!,
      );
    }

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(patients)
      .where(and(...conditions));

    const rows = await db
      .select()
      .from(patients)
      .where(and(...conditions))
      .orderBy(desc(patients.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    res.json({
      patients: rows.map((p) => ({
        ...p,
        age: calculateAge(p.dateOfBirth),
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    console.error('List patients failed:', error);
    res.status(500).json({ error: 'تعذر تحميل قائمة المرضى.' });
  }
});

const patientInputSchema = z.object({
  fullName: z.string().min(3, 'اسم المريض الكامل مطلوب.'),
  gender: z.enum(['male', 'female']),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ الميلاد يجب أن يكون بصيغة YYYY-MM-DD.'),
  phone: z.string().min(7, 'رقم الهاتف مطلوب.'),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().optional(),
  nationalId: z.string().optional(),
  bloodType: z.string().optional(),
  chronicDiseases: z.string().optional(),
  currentMedications: z.string().optional(),
  notes: z.string().optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactRelation: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  initialAllergy: z.string().optional(),
});

clinicRouter.post('/patients', requirePermission('patients:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const parsed = patientInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات المريض غير صالحة.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(patients)
        .where(eq(patients.tenantId, tenantId));

      const year = new Date().getFullYear();
      let candidateMrn = `MRN-${year}-${String(count + 1001).padStart(4, '0')}`;
      const [collision] = await tx
        .select({ id: patients.id })
        .from(patients)
        .where(and(eq(patients.tenantId, tenantId), eq(patients.mrn, candidateMrn)))
        .limit(1);

      if (collision) {
        const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
        candidateMrn = `MRN-${year}-${String(count + 1001).padStart(4, '0')}-${suffix}`;
      }

      const [newPatient] = await tx
        .insert(patients)
        .values({
          tenantId,
          mrn: candidateMrn,
          fullName: parsed.data.fullName.trim(),
          gender: parsed.data.gender,
          dateOfBirth: parsed.data.dateOfBirth,
          phone: parsed.data.phone.trim(),
          email: parsed.data.email || null,
          address: parsed.data.address || null,
          nationalId: parsed.data.nationalId || null,
          bloodType: parsed.data.bloodType || null,
          chronicDiseases: parsed.data.chronicDiseases || null,
          currentMedications: parsed.data.currentMedications || null,
          notes: parsed.data.notes || null,
          isDemo: ctx.isDemo,
        })
        .returning();

      if (parsed.data.emergencyContactName && parsed.data.emergencyContactPhone) {
        await tx.insert(patientContacts).values({
          tenantId,
          patientId: newPatient.id,
          contactName: parsed.data.emergencyContactName.trim(),
          relationship: parsed.data.emergencyContactRelation?.trim() || 'قريب',
          phone: parsed.data.emergencyContactPhone.trim(),
        });
      }

      if (parsed.data.initialAllergy && parsed.data.initialAllergy.trim()) {
        await tx.insert(patientAllergies).values({
          tenantId,
          patientId: newPatient.id,
          allergen: parsed.data.initialAllergy.trim(),
          severity: 'MODERATE',
        });
      }

      return newPatient;
    });

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'PATIENT_CREATED',
      entityType: 'PATIENT',
      entityId: created.id,
      metadata: { mrn: created.mrn },
    });

    res.status(201).json({
      patient: { ...created, age: calculateAge(created.dateOfBirth) },
    });
  } catch (error) {
    console.error('Create patient failed:', error);
    res.status(500).json({ error: 'تعذر حفظ ملف المريض.' });
  }
});

clinicRouter.put('/patients/:id', requirePermission('patients:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const patientId = parsePositiveInt(req.params.id);
    const parsed = patientInputSchema.partial().safeParse(req.body);

    if (!parsed.success || patientId === null) {
      res.status(400).json({ error: 'بيانات التعديل غير صالحة.' });
      return;
    }

    const [updated] = await db
      .update(patients)
      .set({
        ...(parsed.data.fullName ? { fullName: parsed.data.fullName.trim() } : {}),
        ...(parsed.data.gender ? { gender: parsed.data.gender } : {}),
        ...(parsed.data.dateOfBirth ? { dateOfBirth: parsed.data.dateOfBirth } : {}),
        ...(parsed.data.phone ? { phone: parsed.data.phone.trim() } : {}),
        ...(parsed.data.email !== undefined ? { email: parsed.data.email || null } : {}),
        ...(parsed.data.address !== undefined ? { address: parsed.data.address || null } : {}),
        ...(parsed.data.nationalId !== undefined ? { nationalId: parsed.data.nationalId || null } : {}),
        ...(parsed.data.bloodType !== undefined ? { bloodType: parsed.data.bloodType || null } : {}),
        ...(parsed.data.chronicDiseases !== undefined ? { chronicDiseases: parsed.data.chronicDiseases || null } : {}),
        ...(parsed.data.currentMedications !== undefined
          ? { currentMedications: parsed.data.currentMedications || null }
          : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes || null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(patients.id, patientId), eq(patients.tenantId, tenantId), isNull(patients.deletedAt)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
      return;
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'PATIENT_UPDATED',
      entityType: 'PATIENT',
      entityId: updated.id,
    });

    res.json({ patient: { ...updated, age: calculateAge(updated.dateOfBirth) } });
  } catch (error) {
    console.error('Update patient failed:', error);
    res.status(500).json({ error: 'تعذر تحديث بيانات المريض.' });
  }
});

clinicRouter.patch('/patients/:id/archive', requirePermission('patients:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const patientId = parsePositiveInt(req.params.id);
    if (patientId === null) {
      res.status(400).json({ error: 'معرف المريض غير صالح.' });
      return;
    }
    const isArchived = Boolean(req.body?.isArchived ?? true);

    const [updated] = await db
      .update(patients)
      .set({ isArchived, updatedAt: new Date() })
      .where(and(eq(patients.id, patientId), eq(patients.tenantId, tenantId), isNull(patients.deletedAt)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'ملف المريض غير موجود.' });
      return;
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: isArchived ? 'PATIENT_ARCHIVED' : 'PATIENT_RESTORED',
      entityType: 'PATIENT',
      entityId: updated.id,
    });

    res.json({ patient: updated });
  } catch (error) {
    console.error('Archive patient failed:', error);
    res.status(500).json({ error: 'تعذر أرشفة ملف المريض.' });
  }
});

clinicRouter.delete('/patients/:id', requirePermission('patients:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const patientId = parsePositiveInt(req.params.id);
    if (patientId === null) {
      res.status(400).json({ error: 'معرف المريض غير صالح.' });
      return;
    }

    const [deleted] = await db
      .update(patients)
      .set({
        isArchived: true,
        deletedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(patients.id, patientId), eq(patients.tenantId, tenantId), isNull(patients.deletedAt)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'ملف المريض غير موجود في هذه العيادة.' });
      return;
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'PATIENT_DELETED',
      entityType: 'PATIENT',
      entityId: deleted.id,
    });

    res.json({ ok: true, deletedId: deleted.id });
  } catch (error) {
    console.error('Delete patient failed:', error);
    res.status(500).json({ error: 'تعذر حذف ملف المريض.' });
  }
});

clinicRouter.get('/patients/:id/full', requirePermission('patients:read'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const patientId = parsePositiveInt(req.params.id);
    if (patientId === null) {
      res.status(400).json({ error: 'معرف المريض غير صالح.' });
      return;
    }

    const [patient] = await db
      .select()
      .from(patients)
      .where(and(eq(patients.id, patientId), eq(patients.tenantId, tenantId), isNull(patients.deletedAt)))
      .limit(1);

    if (!patient) {
      res.status(404).json({ error: 'ملف المريض غير موجود أو لا يتبع عيادتك.' });
      return;
    }

    const canReadEmr = hasPermission(ctx.role, 'emr:read', ctx.permissions);
    const canReadPrescriptions =
      canReadEmr ||
      hasPermission(ctx.role, 'prescriptions:read', ctx.permissions) ||
      hasPermission(ctx.role, 'pharmacy:read', ctx.permissions);
    const canReadLabs = canReadEmr || hasPermission(ctx.role, 'labs:read', ctx.permissions);
    const canReadFinance = hasPermission(ctx.role, 'finance:read', ctx.permissions);
    const canReadClinicalMetadata = canReadEmr || canReadPrescriptions || canReadLabs;

    const [contacts, allergies, appts, docs, files] = await Promise.all([
      db
        .select()
        .from(patientContacts)
        .where(and(eq(patientContacts.patientId, patientId), eq(patientContacts.tenantId, tenantId))),
      canReadClinicalMetadata
        ? db
            .select()
            .from(patientAllergies)
            .where(and(eq(patientAllergies.patientId, patientId), eq(patientAllergies.tenantId, tenantId)))
        : Promise.resolve([]),
      db
        .select()
        .from(appointments)
        .where(and(eq(appointments.patientId, patientId), eq(appointments.tenantId, tenantId)))
        .orderBy(desc(appointments.appointmentDate)),
      db.select().from(doctors).where(eq(doctors.tenantId, tenantId)),
      canReadClinicalMetadata
        ? db
            .select()
            .from(attachments)
            .where(and(eq(attachments.patientId, patientId), eq(attachments.tenantId, tenantId)))
            .orderBy(desc(attachments.createdAt))
        : Promise.resolve([]),
    ]);

    const docMap = new Map(docs.map((d) => [d.id, d.fullName]));

    let emrData: {
      visits: unknown[];
      records: unknown[];
      vitals: unknown[];
      diagnoses: unknown[];
    } = { visits: [], records: [], vitals: [], diagnoses: [] };

    if (canReadEmr) {
      const [visits, records, vitals, diags] = await Promise.all([
        db
          .select()
          .from(medicalVisits)
          .where(and(eq(medicalVisits.patientId, patientId), eq(medicalVisits.tenantId, tenantId)))
          .orderBy(desc(medicalVisits.visitDate)),
        db
          .select()
          .from(medicalRecords)
          .where(and(eq(medicalRecords.patientId, patientId), eq(medicalRecords.tenantId, tenantId)))
          .orderBy(desc(medicalRecords.createdAt)),
        db
          .select()
          .from(vitalSigns)
          .where(and(eq(vitalSigns.patientId, patientId), eq(vitalSigns.tenantId, tenantId)))
          .orderBy(desc(vitalSigns.recordedAt)),
        db
          .select()
          .from(diagnoses)
          .where(and(eq(diagnoses.patientId, patientId), eq(diagnoses.tenantId, tenantId)))
          .orderBy(desc(diagnoses.createdAt)),
      ]);
      emrData = {
        visits: visits.map((v) => ({ ...v, doctorName: docMap.get(v.doctorId) ?? 'طبيب' })),
        records,
        vitals,
        diagnoses: diags,
      };
    }

    let prescriptionsWithItems: unknown[] = [];
    if (canReadPrescriptions) {
      const [rxList, rxItems] = await Promise.all([
        db
          .select()
          .from(prescriptions)
          .where(and(eq(prescriptions.patientId, patientId), eq(prescriptions.tenantId, tenantId)))
          .orderBy(desc(prescriptions.createdAt)),
        db.select().from(prescriptionItems).where(eq(prescriptionItems.tenantId, tenantId)),
      ]);
      prescriptionsWithItems = rxList.map((rx) => ({
        ...rx,
        doctorName: docMap.get(rx.doctorId) ?? 'طبيب',
        items: rxItems.filter((it) => it.prescriptionId === rx.id),
      }));
    }

    let formattedLabOrders: unknown[] = [];
    let formattedRadOrders: unknown[] = [];
    if (canReadLabs) {
      const [labOrders, labRes, radOrders] = await Promise.all([
        db
          .select()
          .from(laboratoryOrders)
          .where(and(eq(laboratoryOrders.patientId, patientId), eq(laboratoryOrders.tenantId, tenantId)))
          .orderBy(desc(laboratoryOrders.createdAt)),
        db.select().from(laboratoryResults).where(eq(laboratoryResults.tenantId, tenantId)),
        db
          .select()
          .from(radiologyOrders)
          .where(and(eq(radiologyOrders.patientId, patientId), eq(radiologyOrders.tenantId, tenantId)))
          .orderBy(desc(radiologyOrders.createdAt)),
      ]);
      formattedLabOrders = labOrders.map((o) => ({
        ...o,
        doctorName: docMap.get(o.doctorId) ?? 'طبيب',
        results: labRes.filter((r) => r.labOrderId === o.id),
      }));
      formattedRadOrders = radOrders.map((r) => ({
        ...r,
        doctorName: docMap.get(r.doctorId) ?? 'طبيب',
      }));
    }

    let patientInvoices: unknown[] = [];
    if (canReadFinance) {
      const invs = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.patientId, patientId), eq(invoices.tenantId, tenantId)))
        .orderBy(desc(invoices.issuedAt));
      const pays = await db.select().from(payments).where(eq(payments.tenantId, tenantId));
      patientInvoices = invs.map((inv) => ({
        ...inv,
        payments: pays.filter((p) => p.invoiceId === inv.id),
      }));
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: canReadEmr ? 'PATIENT_EMR_VIEWED' : 'PATIENT_PROFILE_VIEWED',
      entityType: 'PATIENT',
      entityId: patientId,
    });

    const sanitizedPatient = canReadClinicalMetadata
      ? { ...patient, age: calculateAge(patient.dateOfBirth) }
      : {
          ...patient,
          chronicDiseases: null,
          currentMedications: null,
          notes: null,
          age: calculateAge(patient.dateOfBirth),
        };

    res.json({
      patient: sanitizedPatient,
      contacts,
      allergies,
      appointments: appts.map((a) => ({ ...a, doctorName: docMap.get(a.doctorId) ?? 'طبيب' })),
      emrRestricted: !canReadEmr,
      ...emrData,
      prescriptions: prescriptionsWithItems,
      labOrders: formattedLabOrders,
      radiologyOrders: formattedRadOrders,
      invoices: patientInvoices,
      attachments: files,
    });
  } catch (error) {
    console.error('Patient full profile failed:', error);
    res.status(500).json({ error: 'تعذر تحميل الملف المتكامل للمريض.' });
  }
});

clinicRouter.post('/patients/:id/attachments', requirePermission('patients:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const patientId = parsePositiveInt(req.params.id);
    if (patientId === null) {
      res.status(400).json({ error: 'معرف المريض غير صالح.' });
      return;
    }

    if (!(await verifyPatientInTenant(tenantId, patientId))) {
      res.status(404).json({ error: 'المريض غير موجود.' });
      return;
    }

    const visitIdRaw = req.body?.visitId;
    let visitId: number | null = null;
    if (visitIdRaw !== undefined && visitIdRaw !== null && visitIdRaw !== '') {
      visitId = parsePositiveInt(visitIdRaw);
      if (visitId === null || !(await verifyVisitInTenant(tenantId, visitId, patientId))) {
        res.status(404).json({ error: 'الزيارة الطبية المحددة غير موجودة لهذا المريض.' });
        return;
      }
    }

    const fileName = String(req.body?.fileName ?? '').trim();
    const mimeType = String(req.body?.mimeType ?? 'application/pdf').trim().toLowerCase();
    const category = String(req.body?.category ?? 'MEDICAL_REPORT').trim();
    const rawDataUrl = typeof req.body?.contentDataUrl === 'string' ? req.body.contentDataUrl.trim() : null;
    const fileSizeBytes = Math.max(0, Number(req.body?.fileSizeBytes ?? 0) || 0);

    if (!fileName) {
      res.status(400).json({ error: 'اسم المستند الطبي مطلوب.' });
      return;
    }

    if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        error: 'نوع الملف غير مدعوم أمنياً. يُسمح فقط بملفات PDF والصور الطبية (PNG, JPEG, WEBP) والنصوص.',
      });
      return;
    }

    let safeContentDataUrl: string | null = null;
    if (rawDataUrl) {
      const lowerUrl = rawDataUrl.slice(0, 48).toLowerCase();
      if (!ALLOWED_DATA_URL_PREFIXES.some((prefix) => lowerUrl.startsWith(prefix))) {
        res.status(400).json({
          error: 'محتوى المرفق المرمّز غير صالح أو غير متوافق مع الصيغ الطبية المسموح بها.',
        });
        return;
      }
      safeContentDataUrl = rawDataUrl.slice(0, 2_000_000);
    }

    const [saved] = await db
      .insert(attachments)
      .values({
        tenantId,
        patientId,
        visitId,
        fileName,
        mimeType,
        fileSizeBytes,
        category,
        contentDataUrl: safeContentDataUrl,
        uploadedByUserId: ctx.userId,
      })
      .returning();

    res.status(201).json({ attachment: saved });
  } catch (error) {
    console.error('Upload attachment failed:', error);
    res.status(500).json({ error: 'تعذر حفظ المستند المرفق.' });
  }
});

// ============================================================================
// 3. APPOINTMENTS & CALENDAR (with Double-Booking & Schedule Validation)
// ============================================================================
clinicRouter.get('/appointments', requirePermission('appointments:read'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const dateFilter = typeof req.query.date === 'string' ? req.query.date : '';
    const doctorFilter = req.query.doctorId ? parsePositiveInt(req.query.doctorId) : null;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';

    const conditions = [eq(appointments.tenantId, tenantId)];
    if (dateFilter) conditions.push(eq(appointments.appointmentDate, dateFilter));
    if (doctorFilter !== null) conditions.push(eq(appointments.doctorId, doctorFilter));
    if (statusFilter) conditions.push(eq(appointments.status, statusFilter));

    const rows = await db
      .select({
        appointment: appointments,
        patientName: patients.fullName,
        patientMrn: patients.mrn,
        patientPhone: patients.phone,
        doctorName: doctors.fullName,
        specialtyName: specialties.nameAr,
        branchName: branches.nameAr,
      })
      .from(appointments)
      .innerJoin(patients, and(eq(appointments.patientId, patients.id), eq(patients.tenantId, tenantId)))
      .innerJoin(doctors, and(eq(appointments.doctorId, doctors.id), eq(doctors.tenantId, tenantId)))
      .leftJoin(specialties, and(eq(appointments.specialtyId, specialties.id), eq(specialties.tenantId, tenantId)))
      .leftJoin(branches, and(eq(appointments.branchId, branches.id), eq(branches.tenantId, tenantId)))
      .where(and(...conditions))
      .orderBy(appointments.appointmentDate, appointments.startTime);

    res.json({
      appointments: rows.map((r) => ({
        ...r.appointment,
        patientName: r.patientName,
        patientMrn: r.patientMrn,
        patientPhone: r.patientPhone,
        doctorName: r.doctorName,
        specialtyName: r.specialtyName,
        branchName: r.branchName,
      })),
    });
  } catch (error) {
    console.error('Fetch appointments failed:', error);
    res.status(500).json({ error: 'تعذر تحميل جدول المواعيد.' });
  }
});

const appointmentCreateSchema = z.object({
  patientId: z.number().int().positive(),
  doctorId: z.number().int().positive(),
  branchId: z.number().int().positive().optional().nullable(),
  specialtyId: z.number().int().positive().optional().nullable(),
  serviceName: z.string().min(2).default('كشف طبي'),
  servicePrice: z.number().nonnegative().default(400),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  durationMin: z.number().int().min(5).max(240).default(20),
  reason: z.string().optional(),
  status: z
    .enum(['PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW'])
    .default('CONFIRMED'),
  isWaitlist: z.boolean().default(false),
});

clinicRouter.post('/appointments', requirePermission('appointments:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const parsed = appointmentCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الحجز غير صالحة.' });
      return;
    }

    // Verify patient, doctor, branch, and specialty ALL belong to THIS tenant
    const [[pat], [doc], branchOk, specialtyOk] = await Promise.all([
      db
        .select()
        .from(patients)
        .where(and(eq(patients.id, parsed.data.patientId), eq(patients.tenantId, tenantId), isNull(patients.deletedAt)))
        .limit(1),
      db
        .select()
        .from(doctors)
        .where(and(eq(doctors.id, parsed.data.doctorId), eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
        .limit(1),
      verifyBranchInTenant(tenantId, parsed.data.branchId),
      verifySpecialtyInTenant(tenantId, parsed.data.specialtyId),
    ]);

    if (!pat || !doc || !branchOk || !specialtyOk) {
      res.status(404).json({ error: 'أحد العناصر المرتبطة بالموعد (المريض أو الطبيب أو الفرع أو التخصص) لا يتبع هذه العيادة.' });
      return;
    }

    if (!parsed.data.isWaitlist) {
      // Check doctor's working hours / leave day
      const dayOfWeek = new Date(`${parsed.data.appointmentDate}T00:00:00`).getDay();
      const [sched] = await db
        .select()
        .from(doctorSchedules)
        .where(
          and(
            eq(doctorSchedules.tenantId, tenantId),
            eq(doctorSchedules.doctorId, doc.id),
            eq(doctorSchedules.dayOfWeek, dayOfWeek),
          ),
        )
        .limit(1);

      const schedCheck = validateDoctorScheduleWindow(sched, parsed.data.startTime, parsed.data.durationMin);
      if (!schedCheck.allowed) {
        res.status(409).json({ error: schedCheck.reasonAr, code: 'SCHEDULE_RESTRICTED' });
        return;
      }

      // Prevent Double-Booking
      const sameDaySlots = await db
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.tenantId, tenantId),
            eq(appointments.doctorId, doc.id),
            eq(appointments.appointmentDate, parsed.data.appointmentDate),
          ),
        );

      if (hasAppointmentOverlap(sameDaySlots, parsed.data.startTime, parsed.data.durationMin)) {
        res.status(409).json({
          error: 'تعارض في المواعيد: الطبيب لديه حجز آخر يتداخل مع هذا الوقت ومدة الخدمة. اختر وقتاً آخر أو أضف المريض لقائمة الانتظار.',
          code: 'DOUBLE_BOOKING',
        });
        return;
      }
    }

    const [created] = await db
      .insert(appointments)
      .values({
        tenantId,
        branchId: parsed.data.branchId ?? doc.branchId,
        patientId: pat.id,
        doctorId: doc.id,
        specialtyId: parsed.data.specialtyId ?? doc.specialtyId,
        serviceName: parsed.data.serviceName,
        servicePrice: String(parsed.data.servicePrice),
        appointmentDate: parsed.data.appointmentDate,
        startTime: parsed.data.startTime,
        durationMin: parsed.data.durationMin,
        status: parsed.data.status,
        reason: parsed.data.reason ?? null,
        isWaitlist: parsed.data.isWaitlist,
        createdByUserId: ctx.userId,
        updatedByUserId: ctx.userId,
      })
      .returning();

    await db.insert(notifications).values({
      tenantId,
      type: 'APPOINTMENT',
      title: parsed.data.isWaitlist ? 'إضافة إلى قائمة الانتظار' : 'تأكيد حجز موعد جديد',
      message: `${pat.fullName} — مع ${doc.fullName} بتاريخ ${created.appointmentDate} الساعة ${created.startTime}`,
    });

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'APPOINTMENT_BOOKED',
      entityType: 'APPOINTMENT',
      entityId: created.id,
    });

    res.status(201).json({ appointment: created });
  } catch (error) {
    console.error('Create appointment failed:', error);
    res.status(500).json({ error: 'تعذر تسجيل الموعد.' });
  }
});

clinicRouter.patch('/appointments/:id', requirePermission('appointments:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const appointmentId = parsePositiveInt(req.params.id);
    if (appointmentId === null) {
      res.status(400).json({ error: 'معرف الموعد غير صالح.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, appointmentId), eq(appointments.tenantId, tenantId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'الموعد غير موجود.' });
      return;
    }

    if (req.body?.branchId !== undefined && req.body.branchId !== null) {
      const bId = parsePositiveInt(req.body.branchId);
      if (bId === null || !(await verifyBranchInTenant(tenantId, bId))) {
        res.status(404).json({ error: 'الفرع المحدد لا يتبع هذه العيادة.' });
        return;
      }
    }

    if (req.body?.doctorId !== undefined && req.body.doctorId !== null) {
      const dId = parsePositiveInt(req.body.doctorId);
      if (dId === null || !(await verifyDoctorInTenant(tenantId, dId))) {
        res.status(404).json({ error: 'الطبيب المحدد لا يتبع هذه العيادة.' });
        return;
      }
    }

    const nextDate = typeof req.body?.appointmentDate === 'string' ? req.body.appointmentDate : existing.appointmentDate;
    const nextTime = typeof req.body?.startTime === 'string' ? req.body.startTime : existing.startTime;
    const nextDuration = typeof req.body?.durationMin === 'number' ? req.body.durationMin : existing.durationMin;
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status : existing.status;

    if (!ALLOWED_APPOINTMENT_STATUSES.has(nextStatus)) {
      res.status(400).json({ error: 'حالة الموعد المحددة غير صالحة.' });
      return;
    }

    if ((nextDate !== existing.appointmentDate || nextTime !== existing.startTime) && !existing.isWaitlist) {
      const sameDaySlots = await db
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.tenantId, tenantId),
            eq(appointments.doctorId, existing.doctorId),
            eq(appointments.appointmentDate, nextDate),
          ),
        );

      if (hasAppointmentOverlap(sameDaySlots, nextTime, nextDuration, existing.id)) {
        res.status(409).json({
          error: 'لا يمكن إعادة الجدولة إلى هذا الوقت لوجود موعد آخر متداخل للطبيب.',
          code: 'DOUBLE_BOOKING',
        });
        return;
      }
    }

    const [updated] = await db
      .update(appointments)
      .set({
        appointmentDate: nextDate,
        startTime: nextTime,
        durationMin: nextDuration,
        status: nextStatus,
        updatedByUserId: ctx.userId,
        updatedAt: new Date(),
      })
      .where(and(eq(appointments.id, appointmentId), eq(appointments.tenantId, tenantId)))
      .returning();

    if (nextStatus === 'CANCELLED') {
      await db.insert(notifications).values({
        tenantId,
        type: 'APPOINTMENT',
        title: 'إشعار إلغاء موعد',
        message: `تم إلغاء الموعد رقم #${existing.id} بتاريخ ${existing.appointmentDate}.`,
      });
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'APPOINTMENT_UPDATED',
      entityType: 'APPOINTMENT',
      entityId: updated.id,
      metadata: { status: nextStatus },
    });

    res.json({ appointment: updated });
  } catch (error) {
    console.error('Update appointment failed:', error);
    res.status(500).json({ error: 'تعذر تحديث حالة الموعد.' });
  }
});

clinicRouter.delete('/appointments/:id', requirePermission('appointments:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const appointmentId = parsePositiveInt(req.params.id);
    if (appointmentId === null) {
      res.status(400).json({ error: 'معرف الموعد غير صالح.' });
      return;
    }

    const [deleted] = await db
      .delete(appointments)
      .where(and(eq(appointments.id, appointmentId), eq(appointments.tenantId, tenantId)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'الموعد غير موجود في هذه العيادة.' });
      return;
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'APPOINTMENT_DELETED',
      entityType: 'APPOINTMENT',
      entityId: deleted.id,
    });

    res.json({ ok: true, deletedId: deleted.id });
  } catch (error) {
    console.error('Delete appointment failed:', error);
    res.status(500).json({ error: 'تعذر حذف الموعد.' });
  }
});

// ============================================================================
// 4. DOCTORS, SPECIALTIES, SERVICES, BRANCHES & STAFF RBAC
// ============================================================================
clinicRouter.get(
  '/directory',
  requireAnyPermission([
    'dashboard:read',
    'appointments:read',
    'patients:read',
    'staff:read',
    'pharmacy:read',
    'labs:read',
    'finance:read',
    'reports:read',
    'settings:read',
  ]),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const canSeeFinancialShare =
        hasPermission(ctx.role, 'staff:read', ctx.permissions) ||
        (hasPermission(ctx.role, 'finance:read', ctx.permissions) &&
          hasPermission(ctx.role, 'reports:read', ctx.permissions));

      const [docs, specs, srvs, brs, schedules] = await Promise.all([
        db
          .select()
          .from(doctors)
          .where(and(eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
          .orderBy(doctors.id),
        db.select().from(specialties).where(eq(specialties.tenantId, tenantId)).orderBy(specialties.id),
        db
          .select()
          .from(appointmentServices)
          .where(and(eq(appointmentServices.tenantId, tenantId), eq(appointmentServices.isCatalogItem, true))),
        db
          .select()
          .from(branches)
          .where(and(eq(branches.tenantId, tenantId), isNull(branches.deletedAt)))
          .orderBy(branches.id),
        db.select().from(doctorSchedules).where(eq(doctorSchedules.tenantId, tenantId)),
      ]);

      res.json({
        doctors: docs.map((d) => ({
          ...d,
          revenueSharePercent: canSeeFinancialShare ? d.revenueSharePercent : '0',
          schedules: schedules.filter((s) => s.doctorId === d.id),
        })),
        specialties: specs,
        services: srvs,
        branches: brs,
      });
    } catch (error) {
      console.error('Directory fetch failed:', error);
      res.status(500).json({ error: 'تعذر تحميل بيانات الأطباء والفروع.' });
    }
  },
);

clinicRouter.get(
  '/doctors',
  requireAnyPermission([
    'dashboard:read',
    'appointments:read',
    'patients:read',
    'emr:read',
    'staff:read',
  ]),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const canSeeFinancialShare =
        hasPermission(ctx.role, 'staff:read', ctx.permissions) ||
        (hasPermission(ctx.role, 'finance:read', ctx.permissions) &&
          hasPermission(ctx.role, 'reports:read', ctx.permissions));

      const docs = await db
        .select()
        .from(doctors)
        .where(and(eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
        .orderBy(doctors.id);

      res.json({
        doctors: docs.map((d) => ({
          ...d,
          revenueSharePercent: canSeeFinancialShare ? d.revenueSharePercent : '0',
        })),
      });
    } catch (error) {
      console.error('GET /api/doctors failed:', error);
      res.status(500).json({ error: 'تعذر تحميل قائمة الأطباء.' });
    }
  },
);

clinicRouter.get(
  '/doctors',
  requireAnyPermission([
    'dashboard:read',
    'appointments:read',
    'patients:read',
    'emr:read',
    'staff:read',
  ]),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const canSeeFinancialShare =
        hasPermission(ctx.role, 'staff:read', ctx.permissions) ||
        (hasPermission(ctx.role, 'finance:read', ctx.permissions) &&
          hasPermission(ctx.role, 'reports:read', ctx.permissions));

      const docs = await db
        .select()
        .from(doctors)
        .where(and(eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
        .orderBy(doctors.id);

      res.json({
        doctors: docs.map((d) => ({
          ...d,
          revenueSharePercent: canSeeFinancialShare ? d.revenueSharePercent : '0',
        })),
      });
    } catch (error) {
      console.error('GET /api/doctors failed:', error);
      res.status(500).json({ error: 'تعذر تحميل قائمة الأطباء.' });
    }
  },
);

const doctorSchema = z.object({
  fullName: z.string().min(3),
  qualification: z.string().min(2),
  specialtyId: z.number().int().positive().optional().nullable(),
  branchId: z.number().int().positive().optional().nullable(),
  experienceYears: z.number().int().min(0).default(5),
  phone: z.string().min(7),
  email: z.string().email().optional().or(z.literal('')),
  consultationFee: z.number().nonnegative().default(500),
  revenueSharePercent: z.number().min(0).max(100).default(40),
  workStartTime: z.string().default('09:00'),
  workEndTime: z.string().default('21:00'),
  leaveDay: z.number().int().min(0).max(6).default(5),
});

clinicRouter.post('/doctors', requirePermission('staff:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const parsed = doctorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الطبيب غير مكتملة.' });
      return;
    }

    const [branchOk, specialtyOk] = await Promise.all([
      verifyBranchInTenant(tenantId, parsed.data.branchId),
      verifySpecialtyInTenant(tenantId, parsed.data.specialtyId),
    ]);

    if (!branchOk || !specialtyOk) {
      res.status(404).json({ error: 'الفرع أو التخصص المحدد لا يتبع هذه العيادة.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(doctors)
        .values({
          tenantId,
          branchId: parsed.data.branchId ?? null,
          specialtyId: parsed.data.specialtyId ?? null,
          fullName: parsed.data.fullName.trim(),
          qualification: parsed.data.qualification.trim(),
          experienceYears: parsed.data.experienceYears,
          phone: parsed.data.phone.trim(),
          email: parsed.data.email || null,
          avatarUrl: '/src/assets/images/doctor_avatar_male_1798295928434.jpg',
          consultationFee: String(parsed.data.consultationFee),
          revenueSharePercent: String(parsed.data.revenueSharePercent),
          isDemo: ctx.isDemo,
        })
        .returning();

      const schedRows = [];
      for (let d = 0; d <= 6; d++) {
        schedRows.push({
          tenantId,
          doctorId: doc.id,
          branchId: doc.branchId,
          dayOfWeek: d,
          startTime: parsed.data.workStartTime,
          endTime: parsed.data.workEndTime,
          slotDurationMin: 20,
          isLeaveDay: d === parsed.data.leaveDay,
        });
      }
      await tx.insert(doctorSchedules).values(schedRows);
      return doc;
    });

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'DOCTOR_CREATED',
      entityType: 'DOCTOR',
      entityId: created.id,
    });

    res.status(201).json({ doctor: created });
  } catch (error) {
    console.error('Create doctor failed:', error);
    res.status(500).json({ error: 'تعذر إضافة الطبيب.' });
  }
});

clinicRouter.put('/doctors/:id', requirePermission('staff:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const doctorId = parsePositiveInt(req.params.id);
    const parsed = doctorSchema.partial().safeParse(req.body);
    if (!parsed.success || doctorId === null) {
      res.status(400).json({ error: 'بيانات تعديل الطبيب غير صالحة.' });
      return;
    }

    const [branchOk, specialtyOk] = await Promise.all([
      verifyBranchInTenant(tenantId, parsed.data.branchId),
      verifySpecialtyInTenant(tenantId, parsed.data.specialtyId),
    ]);
    if (!branchOk || !specialtyOk) {
      res.status(404).json({ error: 'الفرع أو التخصص المحدد لا يتبع هذه العيادة.' });
      return;
    }

    const [updated] = await db
      .update(doctors)
      .set({
        ...(parsed.data.fullName ? { fullName: parsed.data.fullName.trim() } : {}),
        ...(parsed.data.qualification ? { qualification: parsed.data.qualification.trim() } : {}),
        ...(parsed.data.branchId !== undefined ? { branchId: parsed.data.branchId } : {}),
        ...(parsed.data.specialtyId !== undefined ? { specialtyId: parsed.data.specialtyId } : {}),
        ...(parsed.data.experienceYears !== undefined ? { experienceYears: parsed.data.experienceYears } : {}),
        ...(parsed.data.phone ? { phone: parsed.data.phone.trim() } : {}),
        ...(parsed.data.email !== undefined ? { email: parsed.data.email || null } : {}),
        ...(parsed.data.consultationFee !== undefined ? { consultationFee: String(parsed.data.consultationFee) } : {}),
        ...(parsed.data.revenueSharePercent !== undefined
          ? { revenueSharePercent: String(parsed.data.revenueSharePercent) }
          : {}),
        ...(typeof req.body?.isActive === 'boolean' ? { isActive: req.body.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(doctors.id, doctorId), eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'ملف الطبيب غير موجود في هذه العيادة.' });
      return;
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'DOCTOR_UPDATED',
      entityType: 'DOCTOR',
      entityId: updated.id,
    });

    res.json({ doctor: updated });
  } catch (error) {
    console.error('Update doctor failed:', error);
    res.status(500).json({ error: 'تعذر تحديث بيانات الطبيب.' });
  }
});

clinicRouter.delete('/doctors/:id', requirePermission('staff:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const doctorId = parsePositiveInt(req.params.id);
    if (doctorId === null) {
      res.status(400).json({ error: 'معرف الطبيب غير صالح.' });
      return;
    }

    const [deleted] = await db
      .update(doctors)
      .set({ isActive: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(doctors.id, doctorId), eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'ملف الطبيب غير موجود في هذه العيادة.' });
      return;
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'DOCTOR_DELETED',
      entityType: 'DOCTOR',
      entityId: deleted.id,
    });

    res.json({ ok: true, deletedId: deleted.id });
  } catch (error) {
    console.error('Delete doctor failed:', error);
    res.status(500).json({ error: 'تعذر حذف ملف الطبيب.' });
  }
});

clinicRouter.post('/branches', requirePermission('settings:write'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const nameAr = String(req.body?.nameAr ?? '').trim();
    if (nameAr.length < 2) {
      res.status(400).json({ error: 'اسم الفرع مطلوب.' });
      return;
    }
    const [created] = await db
      .insert(branches)
      .values({
        tenantId,
        nameAr,
        nameEn: String(req.body?.nameEn || nameAr).trim(),
        phone: req.body?.phone ? String(req.body.phone) : null,
        address: req.body?.address ? String(req.body.address) : null,
        managerName: req.body?.managerName ? String(req.body.managerName) : null,
        isMain: false,
      })
      .returning();

    res.status(201).json({ branch: created });
  } catch (error) {
    console.error('Create branch failed:', error);
    res.status(500).json({ error: 'تعذر إضافة الفرع الجديد.' });
  }
});

clinicRouter.put('/branches/:id', requirePermission('settings:write'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const branchId = parsePositiveInt(req.params.id);
    if (branchId === null) {
      res.status(400).json({ error: 'معرف الفرع غير صالح.' });
      return;
    }

    const [updated] = await db
      .update(branches)
      .set({
        ...(req.body?.nameAr ? { nameAr: String(req.body.nameAr).trim() } : {}),
        ...(req.body?.nameEn ? { nameEn: String(req.body.nameEn).trim() } : {}),
        ...(req.body?.phone !== undefined ? { phone: req.body.phone ? String(req.body.phone) : null } : {}),
        ...(req.body?.address !== undefined ? { address: req.body.address ? String(req.body.address) : null } : {}),
        ...(req.body?.managerName !== undefined
          ? { managerName: req.body.managerName ? String(req.body.managerName) : null }
          : {}),
        ...(typeof req.body?.isActive === 'boolean' ? { isActive: req.body.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId), isNull(branches.deletedAt)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'الفرع غير موجود في هذه العيادة.' });
      return;
    }

    res.json({ branch: updated });
  } catch (error) {
    console.error('Update branch failed:', error);
    res.status(500).json({ error: 'تعذر تحديث بيانات الفرع.' });
  }
});

clinicRouter.delete('/branches/:id', requirePermission('settings:write'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const branchId = parsePositiveInt(req.params.id);
    if (branchId === null) {
      res.status(400).json({ error: 'معرف الفرع غير صالح.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId), isNull(branches.deletedAt)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'الفرع غير موجود في هذه العيادة.' });
      return;
    }
    if (existing.isMain) {
      res.status(400).json({ error: 'لا يمكن حذف الفرع الرئيسي للعيادة.' });
      return;
    }

    const [deleted] = await db
      .update(branches)
      .set({ isActive: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId)))
      .returning();

    res.json({ ok: true, deletedId: deleted.id });
  } catch (error) {
    console.error('Delete branch failed:', error);
    res.status(500).json({ error: 'تعذر حذف الفرع.' });
  }
});

clinicRouter.post('/services', requirePermission('settings:write'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const nameAr = String(req.body?.nameAr ?? '').trim();
    const price = Number(req.body?.price ?? 400);
    const durationMin = Number(req.body?.durationMin ?? 20);
    if (!nameAr || Number.isNaN(price) || price < 0 || Number.isNaN(durationMin) || durationMin <= 0) {
      res.status(400).json({ error: 'بيانات الخدمة الطبية غير صالحة.' });
      return;
    }

    let specialtyId: number | null = null;
    if (req.body?.specialtyId !== undefined && req.body.specialtyId !== null && req.body.specialtyId !== '') {
      specialtyId = parsePositiveInt(req.body.specialtyId);
      if (specialtyId === null || !(await verifySpecialtyInTenant(tenantId, specialtyId))) {
        res.status(404).json({ error: 'التخصص المحدد لا يتبع هذه العيادة.' });
        return;
      }
    }

    const [created] = await db
      .insert(appointmentServices)
      .values({
        tenantId,
        specialtyId,
        nameAr,
        nameEn: String(req.body?.nameEn || nameAr),
        price: String(price),
        durationMin,
        isCatalogItem: true,
      })
      .returning();

    res.status(201).json({ service: created });
  } catch (error) {
    console.error('Create service failed:', error);
    res.status(500).json({ error: 'تعذر إضافة الخدمة.' });
  }
});

clinicRouter.put('/services/:id', requirePermission('settings:write'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const serviceId = parsePositiveInt(req.params.id);
    if (serviceId === null) {
      res.status(400).json({ error: 'معرف الخدمة غير صالح.' });
      return;
    }

    let specialtyId: number | null | undefined = undefined;
    if (req.body?.specialtyId !== undefined) {
      if (req.body.specialtyId === null || req.body.specialtyId === '') {
        specialtyId = null;
      } else {
        const parsedSpec = parsePositiveInt(req.body.specialtyId);
        if (parsedSpec === null || !(await verifySpecialtyInTenant(tenantId, parsedSpec))) {
          res.status(404).json({ error: 'التخصص المحدد لا يتبع هذه العيادة.' });
          return;
        }
        specialtyId = parsedSpec;
      }
    }

    const [updated] = await db
      .update(appointmentServices)
      .set({
        ...(req.body?.nameAr ? { nameAr: String(req.body.nameAr).trim() } : {}),
        ...(req.body?.nameEn ? { nameEn: String(req.body.nameEn).trim() } : {}),
        ...(req.body?.price !== undefined ? { price: String(Math.max(0, Number(req.body.price) || 0)) } : {}),
        ...(req.body?.durationMin !== undefined
          ? { durationMin: Math.max(5, Number(req.body.durationMin) || 20) }
          : {}),
        ...(specialtyId !== undefined ? { specialtyId } : {}),
      })
      .where(and(eq(appointmentServices.id, serviceId), eq(appointmentServices.tenantId, tenantId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'الخدمة الطبية غير موجودة في هذه العيادة.' });
      return;
    }

    res.json({ service: updated });
  } catch (error) {
    console.error('Update service failed:', error);
    res.status(500).json({ error: 'تعذر تحديث الخدمة الطبية.' });
  }
});

clinicRouter.delete('/services/:id', requirePermission('settings:write'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const serviceId = parsePositiveInt(req.params.id);
    if (serviceId === null) {
      res.status(400).json({ error: 'معرف الخدمة غير صالح.' });
      return;
    }

    const [deleted] = await db
      .delete(appointmentServices)
      .where(and(eq(appointmentServices.id, serviceId), eq(appointmentServices.tenantId, tenantId)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'الخدمة الطبية غير موجودة في هذه العيادة.' });
      return;
    }

    res.json({ ok: true, deletedId: deleted.id });
  } catch (error) {
    console.error('Delete service failed:', error);
    res.status(500).json({ error: 'تعذر حذف الخدمة الطبية.' });
  }
});

clinicRouter.get('/staff', requirePermission('staff:read'), async (req: AuthRequest, res) => {
  try {
    const tenantId = req.authContext!.tenantId!;
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        phone: users.phone,
        primaryRole: users.primaryRole,
        branchId: users.branchId,
        customPermissionsJson: users.customPermissionsJson,
        isActive: users.isActive,
        isDemo: users.isDemo,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), isNull(users.deletedAt)))
      .orderBy(users.id);

    res.json({ staff: rows });
  } catch (error) {
    console.error('List staff failed:', error);
    res.status(500).json({ error: 'تعذر تحميل قائمة الموظفين.' });
  }
});

const createStaffSchema = z.object({
  fullName: z.string().min(3),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().optional(),
  primaryRole: z.enum([
    'CLINIC_MANAGER',
    'DOCTOR',
    'RECEPTIONIST',
    'ACCOUNTANT',
    'PHARMACIST',
    'NURSE',
    'LAB_TECH',
  ]),
  branchId: z.number().int().positive().optional().nullable(),
  customPermissions: z.array(z.string()).optional(),
});

clinicRouter.post('/staff', requirePermission('staff:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const parsed = createStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الموظف غير صحيحة.' });
      return;
    }

    if (!(await verifyBranchInTenant(tenantId, parsed.data.branchId))) {
      res.status(404).json({ error: 'الفرع المحدد لا يتبع هذه العيادة.' });
      return;
    }

    const permCheck = validateAssignableCustomPermissions(
      ctx.role,
      ctx.permissions,
      parsed.data.customPermissions,
    );
    if (!permCheck.valid) {
      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'PRIVILEGE_ESCALATION_BLOCKED',
        entityType: 'USER',
        metadata: { requestedPermissions: parsed.data.customPermissions },
      });
      res.status(403).json({ error: permCheck.reasonAr, code: 'PRIVILEGE_ESCALATION_FORBIDDEN' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (exists) {
      res.status(409).json({ error: 'هذا البريد الإلكتروني مستخدم بالفعل.' });
      return;
    }

    const [created] = await db
      .insert(users)
      .values({
        tenantId,
        branchId: parsed.data.branchId ?? null,
        uid: `hkm_staff_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        email,
        passwordHash: hashPassword(parsed.data.password),
        fullName: parsed.data.fullName.trim(),
        phone: parsed.data.phone ?? null,
        primaryRole: parsed.data.primaryRole,
        customPermissionsJson: permCheck.sanitized.length > 0 ? permCheck.sanitized : null,
        isDemo: ctx.isDemo,
      })
      .returning();

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'STAFF_USER_CREATED',
      entityType: 'USER',
      entityId: created.id,
      metadata: { assignedRole: created.primaryRole },
    });

    res.status(201).json({
      staffMember: {
        id: created.id,
        fullName: created.fullName,
        email: created.email,
        primaryRole: created.primaryRole,
        isActive: created.isActive,
      },
    });
  } catch (error) {
    console.error('Create staff failed:', error);
    res.status(500).json({ error: 'تعذر إنشاء حساب الموظف.' });
  }
});

const updateStaffSchema = z.object({
  fullName: z.string().min(3).optional(),
  phone: z.string().optional().nullable(),
  primaryRole: z
    .enum(['CLINIC_MANAGER', 'DOCTOR', 'RECEPTIONIST', 'ACCOUNTANT', 'PHARMACIST', 'NURSE', 'LAB_TECH'])
    .optional(),
  branchId: z.number().int().positive().optional().nullable(),
  customPermissions: z.array(z.string()).optional().nullable(),
  isActive: z.boolean().optional(),
});

clinicRouter.patch('/staff/:id', requirePermission('staff:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const staffId = parsePositiveInt(req.params.id);
    const parsed = updateStaffSchema.safeParse(req.body);
    if (!parsed.success || staffId === null) {
      res.status(400).json({ error: 'بيانات تحديث الموظف غير صالحة.' });
      return;
    }

    const [target] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, staffId), eq(users.tenantId, tenantId), isNull(users.deletedAt)))
      .limit(1);

    if (!target) {
      res.status(404).json({ error: 'حساب الموظف غير موجود في هذه العيادة.' });
      return;
    }

    if (target.primaryRole === 'CLINIC_OWNER' || target.primaryRole === 'SUPER_ADMIN') {
      res.status(403).json({ error: 'لا يمكن تعديل صلاحيات أو حالة مالك العيادة من هذه الواجهة.' });
      return;
    }

    if (target.id === ctx.userId && parsed.data.isActive === false) {
      res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الشخصي أثناء الجلسة الحالية.' });
      return;
    }

    if (parsed.data.branchId !== undefined && !(await verifyBranchInTenant(tenantId, parsed.data.branchId))) {
      res.status(404).json({ error: 'الفرع المحدد لا يتبع هذه العيادة.' });
      return;
    }

    let nextCustomPermissions: string[] | null | undefined = undefined;
    if (parsed.data.customPermissions !== undefined) {
      const permCheck = validateAssignableCustomPermissions(
        ctx.role,
        ctx.permissions,
        parsed.data.customPermissions,
      );
      if (!permCheck.valid) {
        res.status(403).json({ error: permCheck.reasonAr, code: 'PRIVILEGE_ESCALATION_FORBIDDEN' });
        return;
      }
      nextCustomPermissions = permCheck.sanitized.length > 0 ? permCheck.sanitized : null;
    }

    const [updated] = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(users)
        .set({
          ...(parsed.data.fullName ? { fullName: parsed.data.fullName.trim() } : {}),
          ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
          ...(parsed.data.primaryRole ? { primaryRole: parsed.data.primaryRole } : {}),
          ...(parsed.data.branchId !== undefined ? { branchId: parsed.data.branchId } : {}),
          ...(nextCustomPermissions !== undefined ? { customPermissionsJson: nextCustomPermissions } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, staffId), eq(users.tenantId, tenantId)))
        .returning();

      if (parsed.data.isActive === false) {
        await tx
          .update(authSessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(authSessions.userId, staffId), isNull(authSessions.revokedAt)));
      }

      return [row];
    });

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'STAFF_USER_UPDATED',
      entityType: 'USER',
      entityId: updated.id,
    });

    res.json({
      staffMember: {
        id: updated.id,
        fullName: updated.fullName,
        email: updated.email,
        primaryRole: updated.primaryRole,
        branchId: updated.branchId,
        isActive: updated.isActive,
      },
    });
  } catch (error) {
    console.error('Update staff failed:', error);
    res.status(500).json({ error: 'تعذر تحديث بيانات الموظف.' });
  }
});

clinicRouter.delete('/staff/:id', requirePermission('staff:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const staffId = parsePositiveInt(req.params.id);
    if (staffId === null) {
      res.status(400).json({ error: 'معرف الموظف غير صالح.' });
      return;
    }

    const [target] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, staffId), eq(users.tenantId, tenantId), isNull(users.deletedAt)))
      .limit(1);

    if (!target) {
      res.status(404).json({ error: 'حساب الموظف غير موجود في هذه العيادة.' });
      return;
    }

    if (target.id === ctx.userId || target.primaryRole === 'CLINIC_OWNER' || target.primaryRole === 'SUPER_ADMIN') {
      res.status(403).json({ error: 'لا يمكن حذف حساب مالك العيادة أو حسابك الحالي.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ isActive: false, deletedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(users.id, staffId), eq(users.tenantId, tenantId)));

      await tx
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.userId, staffId), isNull(authSessions.revokedAt)));
    });

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'STAFF_USER_DELETED',
      entityType: 'USER',
      entityId: staffId,
    });

    res.json({ ok: true, deletedId: staffId });
  } catch (error) {
    console.error('Delete staff failed:', error);
    res.status(500).json({ error: 'تعذر حذف حساب الموظف.' });
  }
});

// ============================================================================
// 5. ELECTRONIC MEDICAL RECORDS (EMR) — Structured Visit, Vitals, Prescriptions, Audit
// ============================================================================
const emrVisitSchema = z.object({
  patientId: z.number().int().positive(),
  doctorId: z.number().int().positive(),
  appointmentId: z.number().int().positive().optional().nullable(),
  medicalHistory: z.string().optional(),
  chiefComplaint: z.string().min(2, 'الشكوى الرئيسية للمريض مطلوبة.'),
  presentIllness: z.string().optional(),
  clinicalExamination: z.string().optional(),
  diagnosisText: z.string().min(2, 'التشخيص الطبي المبدئي أو النهائي مطلوب.'),
  icdCode: z.string().optional(),
  treatmentPlan: z.string().optional(),
  medicalNotes: z.string().optional(),
  followUpNotes: z.string().optional(),
  vitals: z
    .object({
      bloodPressure: z.string().optional(),
      heartRate: z.number().optional().nullable(),
      temperature: z.number().optional().nullable(),
      respiratoryRate: z.number().optional().nullable(),
      oxygenSaturation: z.number().optional().nullable(),
      weightKg: z.number().optional().nullable(),
      heightCm: z.number().optional().nullable(),
    })
    .optional(),
  prescriptionItems: z
    .array(
      z.object({
        medicationId: z.number().int().positive().optional().nullable(),
        medicationName: z.string().min(2),
        activeIngredient: z.string().optional(),
        concentration: z.string().optional(),
        dosage: z.string().min(1),
        frequency: z.string().min(1),
        duration: z.string().min(1),
        route: z.string().default('عن طريق الفم'),
        instructions: z.string().optional(),
        quantityToDispense: z.number().int().positive().default(1),
      }),
    )
    .optional(),
  prescriptionInstructions: z.string().optional(),
  labRequests: z
    .array(
      z.object({
        testName: z.string().min(2),
        category: z.string().default('تحاليل الدم'),
        priority: z.enum(['NORMAL', 'URGENT']).default('NORMAL'),
      }),
    )
    .optional(),
  radiologyRequests: z
    .array(
      z.object({
        modality: z.string().min(2),
        bodyRegion: z.string().min(2),
      }),
    )
    .optional(),
});

clinicRouter.post('/emr/visits', requirePermission('emr:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const parsed = emrVisitSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الزيارة الطبية غير مكتملة.' });
      return;
    }

    const [[pat], [doc], apptOk] = await Promise.all([
      db
        .select()
        .from(patients)
        .where(and(eq(patients.id, parsed.data.patientId), eq(patients.tenantId, tenantId), isNull(patients.deletedAt)))
        .limit(1),
      db
        .select()
        .from(doctors)
        .where(and(eq(doctors.id, parsed.data.doctorId), eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
        .limit(1),
      verifyAppointmentInTenant(tenantId, parsed.data.appointmentId, parsed.data.patientId),
    ]);

    if (!pat || !doc || !apptOk) {
      res.status(404).json({ error: 'المريض أو الطبيب أو الموعد المرتبط لا يتبع هذه العيادة.' });
      return;
    }

    if (parsed.data.prescriptionItems && parsed.data.prescriptionItems.length > 0) {
      for (const item of parsed.data.prescriptionItems) {
        if (item.medicationId && !(await verifyMedicationInTenant(tenantId, item.medicationId))) {
          res.status(404).json({ error: 'أحد الأصناف الدوائية المحددة في الوصفة لا يتبع صيدلية هذه العيادة.' });
          return;
        }
      }
    }

    const result = await db.transaction(async (tx) => {
      const [visit] = await tx
        .insert(medicalVisits)
        .values({
          tenantId,
          patientId: pat.id,
          doctorId: doc.id,
          appointmentId: parsed.data.appointmentId ?? null,
          chiefComplaint: parsed.data.chiefComplaint.trim(),
          status: 'COMPLETED',
          createdByUserId: ctx.userId,
        })
        .returning();

      const [record] = await tx
        .insert(medicalRecords)
        .values({
          tenantId,
          visitId: visit.id,
          patientId: pat.id,
          doctorId: doc.id,
          medicalHistory: parsed.data.medicalHistory ?? null,
          chiefComplaint: parsed.data.chiefComplaint.trim(),
          presentIllness: parsed.data.presentIllness ?? null,
          clinicalExamination: parsed.data.clinicalExamination ?? null,
          treatmentPlan: parsed.data.treatmentPlan ?? null,
          medicalNotes: parsed.data.medicalNotes ?? null,
          followUpNotes: parsed.data.followUpNotes ?? null,
          changeHistoryJson: [
            {
              editedBy: ctx.fullName,
              editedAt: new Date().toISOString(),
              summary: 'إنشاء السجل الطبي للزيارة السريرية',
            },
          ],
          lastEditedByUserId: ctx.userId,
        })
        .returning();

      await tx.insert(diagnoses).values({
        tenantId,
        visitId: visit.id,
        patientId: pat.id,
        icdCode: parsed.data.icdCode || null,
        diagnosisText: parsed.data.diagnosisText.trim(),
        diagnosisType: 'PRIMARY',
      });

      if (parsed.data.vitals) {
        const v = parsed.data.vitals;
        const bmi = calculateBmi(v.weightKg, v.heightCm);
        await tx.insert(vitalSigns).values({
          tenantId,
          visitId: visit.id,
          patientId: pat.id,
          bloodPressure: v.bloodPressure || null,
          heartRate: v.heartRate ?? null,
          temperature: v.temperature !== undefined && v.temperature !== null ? String(v.temperature) : null,
          respiratoryRate: v.respiratoryRate ?? null,
          oxygenSaturation: v.oxygenSaturation ?? null,
          weightKg: v.weightKg !== undefined && v.weightKg !== null ? String(v.weightKg) : null,
          heightCm: v.heightCm !== undefined && v.heightCm !== null ? String(v.heightCm) : null,
          bmi: bmi !== null ? String(bmi) : null,
        });
      }

      if (parsed.data.prescriptionItems && parsed.data.prescriptionItems.length > 0) {
        const [rx] = await tx
          .insert(prescriptions)
          .values({
            tenantId,
            visitId: visit.id,
            patientId: pat.id,
            doctorId: doc.id,
            status: 'ISSUED',
            generalInstructions: parsed.data.prescriptionInstructions ?? null,
          })
          .returning();

        await tx.insert(prescriptionItems).values(
          parsed.data.prescriptionItems.map((item) => ({
            tenantId,
            prescriptionId: rx.id,
            medicationId: item.medicationId ?? null,
            medicationName: item.medicationName,
            activeIngredient: item.activeIngredient ?? null,
            concentration: item.concentration ?? null,
            dosage: item.dosage,
            frequency: item.frequency,
            duration: item.duration,
            route: item.route,
            instructions: item.instructions ?? null,
            quantityToDispense: item.quantityToDispense,
          })),
        );
      }

      if (parsed.data.labRequests && parsed.data.labRequests.length > 0) {
        await tx.insert(laboratoryOrders).values(
          parsed.data.labRequests.map((l) => ({
            tenantId,
            visitId: visit.id,
            patientId: pat.id,
            doctorId: doc.id,
            testName: l.testName,
            category: l.category,
            priority: l.priority,
            status: 'REQUESTED',
          })),
        );
      }

      if (parsed.data.radiologyRequests && parsed.data.radiologyRequests.length > 0) {
        await tx.insert(radiologyOrders).values(
          parsed.data.radiologyRequests.map((r) => ({
            tenantId,
            visitId: visit.id,
            patientId: pat.id,
            doctorId: doc.id,
            modality: r.modality,
            bodyRegion: r.bodyRegion,
            status: 'REQUESTED',
          })),
        );
      }

      if (parsed.data.appointmentId) {
        await tx
          .update(appointments)
          .set({ status: 'COMPLETED', updatedByUserId: ctx.userId, updatedAt: new Date() })
          .where(and(eq(appointments.id, parsed.data.appointmentId), eq(appointments.tenantId, tenantId)));
      }

      return { visit, record };
    });

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'EMR_VISIT_CREATED',
      entityType: 'MEDICAL_VISIT',
      entityId: result.visit.id,
      metadata: { patientId: pat.id },
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('Create EMR visit failed:', error);
    res.status(500).json({ error: 'تعذر حفظ السجل الطبي للزيارة.' });
  }
});

clinicRouter.get('/emr/records/:id', requirePermission('emr:read'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const recordId = parsePositiveInt(req.params.id);
    if (recordId === null) {
      res.status(400).json({ error: 'معرف السجل الطبي غير صالح.' });
      return;
    }

    const [record] = await db
      .select()
      .from(medicalRecords)
      .where(and(eq(medicalRecords.id, recordId), eq(medicalRecords.tenantId, tenantId)))
      .limit(1);

    if (!record) {
      res.status(404).json({ error: 'السجل الطبي غير موجود في هذه العيادة.' });
      return;
    }

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'EMR_RECORD_VIEWED',
      entityType: 'MEDICAL_RECORD',
      entityId: record.id,
    });

    res.json({ record });
  } catch (error) {
    console.error('Fetch EMR record failed:', error);
    res.status(500).json({ error: 'تعذر قراءة السجل الطبي.' });
  }
});

clinicRouter.put('/emr/records/:id', requirePermission('emr:write'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;
    const recordId = parsePositiveInt(req.params.id);
    if (recordId === null) {
      res.status(400).json({ error: 'معرف السجل الطبي غير صالح.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(medicalRecords)
      .where(and(eq(medicalRecords.id, recordId), eq(medicalRecords.tenantId, tenantId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'السجل الطبي غير موجود.' });
      return;
    }

    const nextHistory = [
      ...(existing.changeHistoryJson ?? []),
      {
        editedBy: ctx.fullName,
        editedAt: new Date().toISOString(),
        summary: String(req.body?.editSummary || 'تحديث الملاحظات والخطة العلاجية'),
      },
    ];

    const [updated] = await db
      .update(medicalRecords)
      .set({
        treatmentPlan: req.body?.treatmentPlan ?? existing.treatmentPlan,
        medicalNotes: req.body?.medicalNotes ?? existing.medicalNotes,
        followUpNotes: req.body?.followUpNotes ?? existing.followUpNotes,
        clinicalExamination: req.body?.clinicalExamination ?? existing.clinicalExamination,
        changeHistoryJson: nextHistory,
        lastEditedByUserId: ctx.userId,
        updatedAt: new Date(),
      })
      .where(and(eq(medicalRecords.id, recordId), eq(medicalRecords.tenantId, tenantId)))
      .returning();

    await recordAuditLog({
      tenantId,
      userId: ctx.userId,
      actorEmail: ctx.email,
      action: 'EMR_RECORD_UPDATED',
      entityType: 'MEDICAL_RECORD',
      entityId: updated.id,
    });

    res.json({ record: updated });
  } catch (error) {
    console.error('Update EMR record failed:', error);
    res.status(500).json({ error: 'تعذر تحديث السجل الطبي.' });
  }
});
