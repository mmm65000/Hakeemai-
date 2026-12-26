import type { Response, NextFunction } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appointments,
  branches,
  doctors,
  invoices,
  medicalVisits,
  medications,
  patients,
  specialties,
  suppliers,
} from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { recordAuditLog } from '../services/auditService.ts';

/**
 * Strictly parses a positive integer route/query/body ID.
 * Rejects NaN, floats, negative numbers, zero, scientific notation, and non-digit strings.
 */
export function parsePositiveInt(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 && raw <= 2_147_483_647 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647 ? parsed : null;
  }
  return null;
}

/**
 * Middleware that explicitly blocks any attempt by a tenant-scoped caller to
 * pass a mismatched `tenantId` / `tenant_id` in query parameters or JSON body.
 */
export const rejectCrossTenantPayload = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const ctx = req.authContext;
  if (!ctx || !ctx.tenantId) {
    next();
    return;
  }

  const candidates: Array<{ source: string; val: unknown }> = [
    { source: 'query.tenantId', val: req.query?.tenantId },
    { source: 'query.tenant_id', val: req.query?.tenant_id },
    { source: 'body.tenantId', val: req.body?.tenantId },
    { source: 'body.tenant_id', val: req.body?.tenant_id },
  ];

  for (const cand of candidates) {
    if (cand.val !== undefined && cand.val !== null && cand.val !== '') {
      const requestedTenant = Number(cand.val);
      if (Number.isNaN(requestedTenant) || requestedTenant !== ctx.tenantId) {
        await recordAuditLog({
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          actorEmail: ctx.email,
          action: 'CROSS_TENANT_TAMPER_BLOCKED',
          entityType: 'TENANT',
          entityId: String(cand.val),
          metadata: { source: cand.source, path: req.originalUrl, method: req.method },
          ipAddress: req.ip ?? null,
        });
        res.status(403).json({
          error: 'غير مصرح: لا يمكن تمرير معرف عيادة أخرى في الطلب.',
          code: 'CROSS_TENANT_FORBIDDEN',
        });
        return;
      }
    }
  }

  next();
};

export async function verifyBranchInTenant(tenantId: number, branchId?: number | null): Promise<boolean> {
  if (branchId === undefined || branchId === null) return true;
  const [row] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId), isNull(branches.deletedAt)))
    .limit(1);
  return Boolean(row);
}

export async function verifySpecialtyInTenant(tenantId: number, specialtyId?: number | null): Promise<boolean> {
  if (specialtyId === undefined || specialtyId === null) return true;
  const [row] = await db
    .select({ id: specialties.id })
    .from(specialties)
    .where(and(eq(specialties.id, specialtyId), eq(specialties.tenantId, tenantId)))
    .limit(1);
  return Boolean(row);
}

export async function verifyDoctorInTenant(tenantId: number, doctorId?: number | null): Promise<boolean> {
  if (doctorId === undefined || doctorId === null) return true;
  const [row] = await db
    .select({ id: doctors.id })
    .from(doctors)
    .where(and(eq(doctors.id, doctorId), eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt)))
    .limit(1);
  return Boolean(row);
}

export async function verifyPatientInTenant(tenantId: number, patientId?: number | null): Promise<boolean> {
  if (patientId === undefined || patientId === null) return true;
  const [row] = await db
    .select({ id: patients.id })
    .from(patients)
    .where(and(eq(patients.id, patientId), eq(patients.tenantId, tenantId), isNull(patients.deletedAt)))
    .limit(1);
  return Boolean(row);
}

export async function verifyAppointmentInTenant(
  tenantId: number,
  appointmentId?: number | null,
  expectedPatientId?: number,
): Promise<boolean> {
  if (appointmentId === undefined || appointmentId === null) return true;
  const conditions = [eq(appointments.id, appointmentId), eq(appointments.tenantId, tenantId)];
  if (expectedPatientId !== undefined) {
    conditions.push(eq(appointments.patientId, expectedPatientId));
  }
  const [row] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(...conditions))
    .limit(1);
  return Boolean(row);
}

export async function verifyVisitInTenant(
  tenantId: number,
  visitId?: number | null,
  expectedPatientId?: number,
): Promise<boolean> {
  if (visitId === undefined || visitId === null) return true;
  const conditions = [eq(medicalVisits.id, visitId), eq(medicalVisits.tenantId, tenantId)];
  if (expectedPatientId !== undefined) {
    conditions.push(eq(medicalVisits.patientId, expectedPatientId));
  }
  const [row] = await db
    .select({ id: medicalVisits.id })
    .from(medicalVisits)
    .where(and(...conditions))
    .limit(1);
  return Boolean(row);
}

export async function verifyMedicationInTenant(tenantId: number, medicationId?: number | null): Promise<boolean> {
  if (medicationId === undefined || medicationId === null) return true;
  const [row] = await db
    .select({ id: medications.id })
    .from(medications)
    .where(and(eq(medications.id, medicationId), eq(medications.tenantId, tenantId)))
    .limit(1);
  return Boolean(row);
}

export async function verifySupplierInTenant(tenantId: number, supplierId?: number | null): Promise<boolean> {
  if (supplierId === undefined || supplierId === null) return true;
  const [row] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.tenantId, tenantId)))
    .limit(1);
  return Boolean(row);
}

export async function verifyInvoiceInTenant(tenantId: number, invoiceId?: number | null): Promise<boolean> {
  if (invoiceId === undefined || invoiceId === null) return true;
  const [row] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, tenantId)))
    .limit(1);
  return Boolean(row);
}
