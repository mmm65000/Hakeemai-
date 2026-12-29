import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiInteractions,
  appointments,
  auditLogs,
  branches,
  doctorCommissions,
  doctors,
  expenses,
  inventory,
  inventoryMovements,
  invoiceItems,
  invoices,
  laboratoryOrders,
  laboratoryResults,
  medications,
  notifications,
  patients,
  payments,
  prescriptionItems,
  prescriptions,
  radiologyOrders,
  specialties,
  subscriptionPlans,
  subscriptions,
  suppliers,
  tenants,
  users,
} from '../db/schema.ts';
import {
  requireAuth,
  requirePermission,
  requireSuperAdmin,
  requireTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { computeInvoiceTotals, hasPermission } from '../utils/clinicalLogic.ts';
import {
  parsePositiveInt,
  rejectCrossTenantPayload,
  verifyAppointmentInTenant,
  verifyBranchInTenant,
  verifyDoctorInTenant,
  verifyMedicationInTenant,
  verifyPatientInTenant,
  verifySupplierInTenant,
  verifyVisitInTenant,
} from '../utils/tenantGuard.ts';
import { runHakeemAiAssistant } from '../services/aiService.ts';
import { recordAuditLog } from '../services/auditService.ts';

export const operationsRouter = Router();

const ALLOWED_LAB_STATUSES = new Set([
  'REQUESTED',
  'SAMPLE_COLLECTED',
  'IN_PROGRESS',
  'COMPLETED',
  'REVIEWED',
  'CANCELLED',
]);

// ============================================================================
// 1. PHARMACY, PRESCRIPTIONS, SUPPLIERS & INVENTORY
// ============================================================================
operationsRouter.get(
  '/pharmacy/overview',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const [medRows, batchRows, supRows, movRows, rxRows, rxItems, patRows, docRows] = await Promise.all([
        db
          .select()
          .from(medications)
          .where(and(eq(medications.tenantId, tenantId), eq(medications.isActive, true)))
          .orderBy(medications.name),
        db.select().from(inventory).where(eq(inventory.tenantId, tenantId)),
        db.select().from(suppliers).where(eq(suppliers.tenantId, tenantId)),
        db
          .select()
          .from(inventoryMovements)
          .where(eq(inventoryMovements.tenantId, tenantId))
          .orderBy(desc(inventoryMovements.createdAt))
          .limit(30),
        db
          .select()
          .from(prescriptions)
          .where(eq(prescriptions.tenantId, tenantId))
          .orderBy(desc(prescriptions.createdAt))
          .limit(30),
        db.select().from(prescriptionItems).where(eq(prescriptionItems.tenantId, tenantId)),
        db
          .select({ id: patients.id, fullName: patients.fullName, mrn: patients.mrn })
          .from(patients)
          .where(eq(patients.tenantId, tenantId)),
        db.select({ id: doctors.id, fullName: doctors.fullName }).from(doctors).where(eq(doctors.tenantId, tenantId)),
      ]);

      const patMap = new Map(patRows.map((p) => [p.id, p]));
      const docMap = new Map(docRows.map((d) => [d.id, d.fullName]));

      const medicationsCatalog = medRows.map((m) => {
        const batches = batchRows.filter((b) => b.medicationId === m.id);
        const totalQty = batches.reduce((s, b) => s + b.quantityAvailable, 0);
        const earliestExpiry = batches.map((b) => b.expiryDate).sort()[0] ?? null;
        return {
          ...m,
          quantityAvailable: totalQty,
          isLowStock: totalQty <= m.reorderLevel,
          earliestExpiry,
          batches,
        };
      });

      res.json({
        medications: medicationsCatalog,
        suppliers: supRows,
        movements: movRows.map((mv) => ({
          ...mv,
          medicationName: medRows.find((m) => m.id === mv.medicationId)?.name ?? 'دواء',
        })),
        prescriptions: rxRows.map((rx) => ({
          ...rx,
          patientName: patMap.get(rx.patientId)?.fullName ?? 'مريض',
          patientMrn: patMap.get(rx.patientId)?.mrn ?? '',
          doctorName: docMap.get(rx.doctorId) ?? 'طبيب',
          items: rxItems.filter((it) => it.prescriptionId === rx.id),
        })),
      });
    } catch (error) {
      console.error('Pharmacy overview failed:', error);
      res.status(500).json({ error: 'تعذر تحميل بيانات الصيدلية والمخزون.' });
    }
  },
);

const supplierSchema = z.object({
  name: z.string().min(2, 'اسم المورد مطلوب.'),
  contactPerson: z.string().optional(),
  phone: z.string().min(7, 'هاتف المورد مطلوب.'),
  email: z.string().email().optional().or(z.literal('')),
  balanceDue: z.number().nonnegative().default(0),
});

operationsRouter.post(
  '/pharmacy/suppliers',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const parsed = supplierSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات المورد غير صالحة.' });
        return;
      }

      const [created] = await db
        .insert(suppliers)
        .values({
          tenantId,
          name: parsed.data.name.trim(),
          contactPerson: parsed.data.contactPerson?.trim() || null,
          phone: parsed.data.phone.trim(),
          email: parsed.data.email || null,
          balanceDue: String(parsed.data.balanceDue),
        })
        .returning();

      res.status(201).json({ supplier: created });
    } catch (error) {
      console.error('Create supplier failed:', error);
      res.status(500).json({ error: 'تعذر إضافة المورد.' });
    }
  },
);

operationsRouter.put(
  '/pharmacy/suppliers/:id',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const supplierId = parsePositiveInt(req.params.id);
      const parsed = supplierSchema.partial().safeParse(req.body);
      if (!parsed.success || supplierId === null) {
        res.status(400).json({ error: 'بيانات المورد غير صالحة.' });
        return;
      }

      const [updated] = await db
        .update(suppliers)
        .set({
          ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
          ...(parsed.data.contactPerson !== undefined
            ? { contactPerson: parsed.data.contactPerson?.trim() || null }
            : {}),
          ...(parsed.data.phone ? { phone: parsed.data.phone.trim() } : {}),
          ...(parsed.data.email !== undefined ? { email: parsed.data.email || null } : {}),
          ...(parsed.data.balanceDue !== undefined ? { balanceDue: String(parsed.data.balanceDue) } : {}),
        })
        .where(and(eq(suppliers.id, supplierId), eq(suppliers.tenantId, tenantId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'المورد غير موجود في هذه العيادة.' });
        return;
      }

      res.json({ supplier: updated });
    } catch (error) {
      console.error('Update supplier failed:', error);
      res.status(500).json({ error: 'تعذر تحديث بيانات المورد.' });
    }
  },
);

const medicationCreateSchema = z.object({
  name: z.string().min(2),
  activeIngredient: z.string().min(2),
  concentration: z.string().optional(),
  category: z.string().min(2),
  manufacturer: z.string().optional(),
  supplierId: z.number().int().positive().optional().nullable(),
  purchasePrice: z.number().nonnegative(),
  sellingPrice: z.number().nonnegative(),
  reorderLevel: z.number().int().nonnegative().default(15),
  initialQuantity: z.number().int().nonnegative().default(0),
  batchNumber: z.string().default('BATCH-01'),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2028-12-31'),
});

operationsRouter.post(
  '/pharmacy/medications',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const parsed = medicationCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الدواء غير صالحة.' });
        return;
      }

      if (!(await verifySupplierInTenant(tenantId, parsed.data.supplierId))) {
        res.status(404).json({ error: 'المورد المحدد لا يتبع هذه العيادة.' });
        return;
      }

      const safeBranchId = (await verifyBranchInTenant(tenantId, ctx.branchId)) ? ctx.branchId : null;

      const created = await db.transaction(async (tx) => {
        const [med] = await tx
          .insert(medications)
          .values({
            tenantId,
            supplierId: parsed.data.supplierId ?? null,
            name: parsed.data.name.trim(),
            activeIngredient: parsed.data.activeIngredient.trim(),
            concentration: parsed.data.concentration ?? null,
            category: parsed.data.category.trim(),
            manufacturer: parsed.data.manufacturer ?? null,
            purchasePrice: String(parsed.data.purchasePrice),
            sellingPrice: String(parsed.data.sellingPrice),
            reorderLevel: parsed.data.reorderLevel,
          })
          .returning();

        await tx.insert(inventory).values({
          tenantId,
          branchId: safeBranchId,
          medicationId: med.id,
          batchNumber: parsed.data.batchNumber,
          quantityAvailable: parsed.data.initialQuantity,
          expiryDate: parsed.data.expiryDate,
        });

        if (parsed.data.initialQuantity > 0) {
          await tx.insert(inventoryMovements).values({
            tenantId,
            medicationId: med.id,
            movementType: 'IN',
            quantity: parsed.data.initialQuantity,
            reason: 'إضافة صنف جديد للمخزون',
            performedByUserId: ctx.userId,
          });
        }

        return med;
      });

      res.status(201).json({ medication: created });
    } catch (error) {
      console.error('Create medication failed:', error);
      res.status(500).json({ error: 'تعذر حفظ الصنف الدوائي.' });
    }
  },
);

operationsRouter.put(
  '/pharmacy/medications/:id',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const medicationId = parsePositiveInt(req.params.id);
      const parsed = medicationCreateSchema.partial().safeParse(req.body);
      if (!parsed.success || medicationId === null) {
        res.status(400).json({ error: 'بيانات تعديل الدواء غير صالحة.' });
        return;
      }

      if (parsed.data.supplierId !== undefined && !(await verifySupplierInTenant(tenantId, parsed.data.supplierId))) {
        res.status(404).json({ error: 'المورد المحدد لا يتبع هذه العيادة.' });
        return;
      }

      const [updated] = await db
        .update(medications)
        .set({
          ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
          ...(parsed.data.activeIngredient ? { activeIngredient: parsed.data.activeIngredient.trim() } : {}),
          ...(parsed.data.concentration !== undefined ? { concentration: parsed.data.concentration ?? null } : {}),
          ...(parsed.data.category ? { category: parsed.data.category.trim() } : {}),
          ...(parsed.data.manufacturer !== undefined ? { manufacturer: parsed.data.manufacturer ?? null } : {}),
          ...(parsed.data.supplierId !== undefined ? { supplierId: parsed.data.supplierId } : {}),
          ...(parsed.data.purchasePrice !== undefined ? { purchasePrice: String(parsed.data.purchasePrice) } : {}),
          ...(parsed.data.sellingPrice !== undefined ? { sellingPrice: String(parsed.data.sellingPrice) } : {}),
          ...(parsed.data.reorderLevel !== undefined ? { reorderLevel: parsed.data.reorderLevel } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(medications.id, medicationId), eq(medications.tenantId, tenantId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'الصنف الدوائي غير موجود في صيدلية هذه العيادة.' });
        return;
      }

      res.json({ medication: updated });
    } catch (error) {
      console.error('Update medication failed:', error);
      res.status(500).json({ error: 'تعذر تحديث بيانات الصنف الدوائي.' });
    }
  },
);

operationsRouter.delete(
  '/pharmacy/medications/:id',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const medicationId = parsePositiveInt(req.params.id);
      if (medicationId === null) {
        res.status(400).json({ error: 'معرف الدواء غير صالح.' });
        return;
      }

      const [deleted] = await db
        .update(medications)
        .set({ isActive: false, updatedAt: new Date() })
        .where(and(eq(medications.id, medicationId), eq(medications.tenantId, tenantId)))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: 'الصنف الدوائي غير موجود في صيدلية هذه العيادة.' });
        return;
      }

      res.json({ ok: true, deletedId: deleted.id });
    } catch (error) {
      console.error('Delete medication failed:', error);
      res.status(500).json({ error: 'تعذر حذف الصنف الدوائي.' });
    }
  },
);

operationsRouter.post(
  '/pharmacy/stock-adjust',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const medicationId = parsePositiveInt(req.body?.medicationId);
      const movementType = String(req.body?.movementType ?? 'IN'); // IN or OUT
      const quantity = Math.abs(Math.trunc(Number(req.body?.quantity ?? 0)));
      const reason = String(req.body?.reason ?? 'تحديث مخزون').trim();

      if (medicationId === null || quantity <= 0 || !['IN', 'OUT'].includes(movementType)) {
        res.status(400).json({ error: 'بيانات حركة المخزون غير صالحة.' });
        return;
      }

      // CRITICAL: Verify medication belongs to THIS clinic before allowing stock creation or adjustment
      if (!(await verifyMedicationInTenant(tenantId, medicationId))) {
        res.status(404).json({ error: 'الصنف الدوائي غير موجود في صيدلية هذه العيادة.' });
        return;
      }

      await db.transaction(async (tx) => {
        const [batch] = await tx
          .select()
          .from(inventory)
          .where(and(eq(inventory.medicationId, medicationId), eq(inventory.tenantId, tenantId)))
          .limit(1);

        if (!batch) {
          if (movementType === 'OUT') {
            throw new Error('لا يوجد رصيد متاح للصرف من هذا الصنف.');
          }
          await tx.insert(inventory).values({
            tenantId,
            medicationId,
            batchNumber: 'BATCH-NEW',
            quantityAvailable: quantity,
            expiryDate: '2028-12-31',
          });
        } else {
          const nextQty =
            movementType === 'IN' ? batch.quantityAvailable + quantity : batch.quantityAvailable - quantity;
          if (nextQty < 0) {
            throw new Error('الكمية المطلوبة للصرف أكبر من الرصيد المتاح في المخزون.');
          }
          await tx
            .update(inventory)
            .set({ quantityAvailable: nextQty, updatedAt: new Date() })
            .where(and(eq(inventory.id, batch.id), eq(inventory.tenantId, tenantId)));
        }

        await tx.insert(inventoryMovements).values({
          tenantId,
          medicationId,
          movementType,
          quantity,
          reason,
          performedByUserId: ctx.userId,
        });
      });

      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'تعذر تحديث المخزون.';
      res.status(400).json({ error: msg });
    }
  },
);

operationsRouter.post(
  '/pharmacy/prescriptions/:id/dispense',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('pharmacy:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const prescriptionId = parsePositiveInt(req.params.id);
      if (prescriptionId === null) {
        res.status(400).json({ error: 'معرف الوصفة الطبية غير صالح.' });
        return;
      }

      const [existingRx] = await db
        .select()
        .from(prescriptions)
        .where(and(eq(prescriptions.id, prescriptionId), eq(prescriptions.tenantId, tenantId)))
        .limit(1);

      if (!existingRx) {
        res.status(404).json({ error: 'الوصفة الطبية غير موجودة في هذه العيادة.' });
        return;
      }
      if (existingRx.status === 'DISPENSED') {
        res.status(400).json({ error: 'تم صرف هذه الوصفة مسبقاً.' });
        return;
      }

      await db.transaction(async (tx) => {
        const items = await tx
          .select()
          .from(prescriptionItems)
          .where(
            and(eq(prescriptionItems.prescriptionId, existingRx.id), eq(prescriptionItems.tenantId, tenantId)),
          );

        for (const item of items) {
          if (item.medicationId) {
            const [batch] = await tx
              .select()
              .from(inventory)
              .where(and(eq(inventory.medicationId, item.medicationId), eq(inventory.tenantId, tenantId)))
              .limit(1);

            if (batch && batch.quantityAvailable >= item.quantityToDispense) {
              await tx
                .update(inventory)
                .set({
                  quantityAvailable: batch.quantityAvailable - item.quantityToDispense,
                  updatedAt: new Date(),
                })
                .where(and(eq(inventory.id, batch.id), eq(inventory.tenantId, tenantId)));

              await tx.insert(inventoryMovements).values({
                tenantId,
                medicationId: item.medicationId,
                movementType: 'DISPENSE',
                quantity: item.quantityToDispense,
                reason: `صرف وصفة طبية #${existingRx.id}`,
                performedByUserId: ctx.userId,
              });
            }
          }
        }

        await tx
          .update(prescriptions)
          .set({
            status: 'DISPENSED',
            dispensedAt: new Date(),
            dispensedByUserId: ctx.userId,
          })
          .where(and(eq(prescriptions.id, existingRx.id), eq(prescriptions.tenantId, tenantId)));
      });

      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'تعذر صرف الوصفة الطبية.';
      res.status(400).json({ error: msg });
    }
  },
);

// ============================================================================
// 2. LABORATORY & RADIOLOGY ORDERS
// ============================================================================
operationsRouter.get(
  '/labs',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('labs:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const [labs, results, rads, pats, docs] = await Promise.all([
        db
          .select()
          .from(laboratoryOrders)
          .where(eq(laboratoryOrders.tenantId, tenantId))
          .orderBy(desc(laboratoryOrders.createdAt)),
        db.select().from(laboratoryResults).where(eq(laboratoryResults.tenantId, tenantId)),
        db
          .select()
          .from(radiologyOrders)
          .where(eq(radiologyOrders.tenantId, tenantId))
          .orderBy(desc(radiologyOrders.createdAt)),
        db
          .select({ id: patients.id, fullName: patients.fullName, mrn: patients.mrn })
          .from(patients)
          .where(eq(patients.tenantId, tenantId)),
        db.select({ id: doctors.id, fullName: doctors.fullName }).from(doctors).where(eq(doctors.tenantId, tenantId)),
      ]);

      const patMap = new Map(pats.map((p) => [p.id, p]));
      const docMap = new Map(docs.map((d) => [d.id, d.fullName]));

      res.json({
        labOrders: labs.map((l) => ({
          ...l,
          patientName: patMap.get(l.patientId)?.fullName ?? 'مريض',
          patientMrn: patMap.get(l.patientId)?.mrn ?? '',
          doctorName: docMap.get(l.doctorId) ?? 'طبيب',
          results: results.filter((r) => r.labOrderId === l.id),
        })),
        radiologyOrders: rads.map((r) => ({
          ...r,
          patientName: patMap.get(r.patientId)?.fullName ?? 'مريض',
          patientMrn: patMap.get(r.patientId)?.mrn ?? '',
          doctorName: docMap.get(r.doctorId) ?? 'طبيب',
        })),
      });
    } catch (error) {
      console.error('Fetch labs failed:', error);
      res.status(500).json({ error: 'تعذر تحميل طلبات التحاليل والأشعة.' });
    }
  },
);

operationsRouter.post(
  '/labs/orders',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('labs:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const orderType = String(req.body?.orderType ?? 'LAB'); // LAB or RADIOLOGY
      const patientId = parsePositiveInt(req.body?.patientId);
      const doctorId = parsePositiveInt(req.body?.doctorId);

      if (patientId === null || doctorId === null) {
        res.status(400).json({ error: 'معرف المريض والطبيب مطلوبان.' });
        return;
      }

      let visitId: number | null = null;
      if (req.body?.visitId !== undefined && req.body.visitId !== null && req.body.visitId !== '') {
        visitId = parsePositiveInt(req.body.visitId);
        if (visitId === null || !(await verifyVisitInTenant(tenantId, visitId, patientId))) {
          res.status(404).json({ error: 'الزيارة الطبية المحددة غير موجودة لهذا المريض.' });
          return;
        }
      }

      const [patOk, docOk] = await Promise.all([
        verifyPatientInTenant(tenantId, patientId),
        verifyDoctorInTenant(tenantId, doctorId),
      ]);

      if (!patOk || !docOk) {
        res.status(404).json({ error: 'المريض أو الطبيب غير موجود في هذه العيادة.' });
        return;
      }

      if (orderType === 'RADIOLOGY') {
        const modality = String(req.body?.modality ?? '').trim();
        const bodyRegion = String(req.body?.bodyRegion ?? '').trim();
        if (!modality || !bodyRegion) {
          res.status(400).json({ error: 'نوع الأشعة والمنطقة التشريحية مطلوبان.' });
          return;
        }
        const [rad] = await db
          .insert(radiologyOrders)
          .values({
            tenantId,
            visitId,
            patientId,
            doctorId,
            modality,
            bodyRegion,
            status: 'REQUESTED',
          })
          .returning();
        res.status(201).json({ radiologyOrder: rad });
        return;
      }

      const testName = String(req.body?.testName ?? '').trim();
      if (!testName) {
        res.status(400).json({ error: 'اسم التحليل الطبي مطلوب.' });
        return;
      }

      const [lab] = await db
        .insert(laboratoryOrders)
        .values({
          tenantId,
          visitId,
          patientId,
          doctorId,
          testName,
          category: String(req.body?.category || 'تحاليل الدم'),
          priority: req.body?.priority === 'URGENT' ? 'URGENT' : 'NORMAL',
          clinicalNotes: req.body?.clinicalNotes ? String(req.body.clinicalNotes) : null,
          status: 'REQUESTED',
        })
        .returning();

      res.status(201).json({ labOrder: lab });
    } catch (error) {
      console.error('Create lab/rad order failed:', error);
      res.status(500).json({ error: 'تعذر تسجيل طلب الفحص الطبي.' });
    }
  },
);

operationsRouter.patch(
  '/labs/orders/:id/result',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('labs:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const orderId = parsePositiveInt(req.params.id);
      if (orderId === null) {
        res.status(400).json({ error: 'معرف الطلب غير صالح.' });
        return;
      }
      const orderType = String(req.body?.orderType ?? 'LAB');
      const status = String(req.body?.status ?? 'COMPLETED');
      const resultText = String(req.body?.resultText ?? '').trim();

      if (!ALLOWED_LAB_STATUSES.has(status)) {
        res.status(400).json({ error: 'حالة الفحص الطبي غير صالحة.' });
        return;
      }

      if (orderType === 'RADIOLOGY') {
        const [updated] = await db
          .update(radiologyOrders)
          .set({
            status,
            ...(resultText ? { reportText: resultText } : {}),
            ...(req.body?.attachmentName ? { attachmentName: String(req.body.attachmentName) } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(radiologyOrders.id, orderId), eq(radiologyOrders.tenantId, tenantId)))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'طلب الأشعة غير موجود.' });
          return;
        }
        res.json({ radiologyOrder: updated });
        return;
      }

      const [existing] = await db
        .select()
        .from(laboratoryOrders)
        .where(and(eq(laboratoryOrders.id, orderId), eq(laboratoryOrders.tenantId, tenantId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'طلب التحليل غير موجود.' });
        return;
      }

      await db.transaction(async (tx) => {
        await tx
          .update(laboratoryOrders)
          .set({ status, updatedAt: new Date() })
          .where(and(eq(laboratoryOrders.id, orderId), eq(laboratoryOrders.tenantId, tenantId)));

        if (resultText) {
          await tx.insert(laboratoryResults).values({
            tenantId,
            labOrderId: orderId,
            resultSummary: resultText,
            referenceRange: req.body?.referenceRange ? String(req.body.referenceRange) : null,
            isAbnormal: Boolean(req.body?.isAbnormal),
            attachmentName: req.body?.attachmentName ? String(req.body.attachmentName) : null,
            uploadedByUserId: ctx.userId,
          });
        }
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Update lab result failed:', error);
      res.status(500).json({ error: 'تعذر حفظ نتيجة الفحص.' });
    }
  },
);

operationsRouter.delete(
  '/labs/orders/:id',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('labs:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const orderId = parsePositiveInt(req.params.id);
      if (orderId === null) {
        res.status(400).json({ error: 'معرف الطلب غير صالح.' });
        return;
      }
      const orderType = String(req.query.orderType ?? req.body?.orderType ?? 'LAB').toUpperCase();

      if (orderType === 'RADIOLOGY') {
        const [deleted] = await db
          .delete(radiologyOrders)
          .where(and(eq(radiologyOrders.id, orderId), eq(radiologyOrders.tenantId, tenantId)))
          .returning();
        if (!deleted) {
          res.status(404).json({ error: 'طلب الأشعة غير موجود في هذه العيادة.' });
          return;
        }
        res.json({ ok: true, deletedId: deleted.id });
        return;
      }

      const [deleted] = await db
        .delete(laboratoryOrders)
        .where(and(eq(laboratoryOrders.id, orderId), eq(laboratoryOrders.tenantId, tenantId)))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: 'طلب التحليل غير موجود في هذه العيادة.' });
        return;
      }

      res.json({ ok: true, deletedId: deleted.id });
    } catch (error) {
      console.error('Delete lab/rad order failed:', error);
      res.status(500).json({ error: 'تعذر حذف طلب الفحص.' });
    }
  },
);

// ============================================================================
// 3. ACCOUNTING, INVOICES, ATOMIC PAYMENTS & EXPENSES
// ============================================================================
operationsRouter.get(
  '/finance/overview',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const [invRows, itemRows, payRows, expRows, commRows, patRows, docRows, tenantRows] = await Promise.all([
        db.select().from(invoices).where(eq(invoices.tenantId, tenantId)).orderBy(desc(invoices.issuedAt)),
        db.select().from(invoiceItems).where(eq(invoiceItems.tenantId, tenantId)),
        db.select().from(payments).where(eq(payments.tenantId, tenantId)).orderBy(desc(payments.paidAt)),
        db.select().from(expenses).where(eq(expenses.tenantId, tenantId)).orderBy(desc(expenses.expenseDate)),
        db.select().from(doctorCommissions).where(eq(doctorCommissions.tenantId, tenantId)),
        db
          .select({
            id: patients.id,
            fullName: patients.fullName,
            mrn: patients.mrn,
            phone: patients.phone,
          })
          .from(patients)
          .where(eq(patients.tenantId, tenantId)),
        db.select({ id: doctors.id, fullName: doctors.fullName }).from(doctors).where(eq(doctors.tenantId, tenantId)),
        db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
      ]);

      const patMap = new Map(patRows.map((p) => [p.id, p]));
      const docMap = new Map(docRows.map((d) => [d.id, d.fullName]));
      const currency = tenantRows[0]?.currency ?? 'EGP';
      const clinicNameAr = tenantRows[0]?.nameAr ?? 'مركز حكيم الطبي';

      const activeInvoices = invRows.filter((i) => i.status !== 'CANCELLED');
      const totalBilled = activeInvoices.reduce((s, i) => s + Number(i.totalAmount), 0);
      const totalCollected = activeInvoices.reduce((s, i) => s + Number(i.paidAmount), 0);
      const totalReceivables = activeInvoices.reduce((s, i) => s + Number(i.remainingAmount), 0);
      const totalExpenses = expRows.reduce((s, e) => s + Number(e.amount), 0);
      const totalCommissions = commRows.reduce((s, c) => s + Number(c.commissionAmount), 0);

      res.json({
        currency,
        clinicNameAr,
        summary: {
          totalBilled,
          totalCollected,
          totalReceivables,
          totalExpenses,
          totalCommissions,
          netProfit: totalCollected - totalExpenses - totalCommissions,
        },
        invoices: invRows.map((inv) => ({
          ...inv,
          patientName: patMap.get(inv.patientId)?.fullName ?? 'مريض',
          patientMrn: patMap.get(inv.patientId)?.mrn ?? '',
          patientPhone: patMap.get(inv.patientId)?.phone ?? '',
          doctorName: inv.doctorId ? docMap.get(inv.doctorId) ?? 'طبيب' : '-',
          items: itemRows.filter((it) => it.invoiceId === inv.id),
          payments: payRows.filter((p) => p.invoiceId === inv.id),
        })),
        expenses: expRows,
        commissions: commRows.map((c) => ({
          ...c,
          doctorName: docMap.get(c.doctorId) ?? 'طبيب',
        })),
      });
    } catch (error) {
      console.error('Finance overview failed:', error);
      res.status(500).json({ error: 'تعذر تحميل البيانات المالية.' });
    }
  },
);

const invoiceCreateSchema = z.object({
  patientId: z.number().int().positive(),
  doctorId: z.number().int().positive().optional().nullable(),
  branchId: z.number().int().positive().optional().nullable(),
  appointmentId: z.number().int().positive().optional().nullable(),
  discountAmount: z.number().nonnegative().default(0),
  initialPaidAmount: z.number().nonnegative().default(0),
  paymentMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'INSTAPAY', 'WALLET']).default('CASH'),
  items: z
    .array(
      z.object({
        description: z.string().min(2),
        quantity: z.number().int().positive().default(1),
        unitPrice: z.number().nonnegative(),
      }),
    )
    .min(1, 'يجب إضافة بند خدمة واحد على الأقل للفاتورة.'),
});

operationsRouter.post(
  '/finance/invoices',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const parsed = invoiceCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الفاتورة غير مكتملة.' });
        return;
      }

      const [[tenantRow], patOk, docOk, branchOk, apptOk] = await Promise.all([
        db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
        verifyPatientInTenant(tenantId, parsed.data.patientId),
        verifyDoctorInTenant(tenantId, parsed.data.doctorId),
        verifyBranchInTenant(tenantId, parsed.data.branchId),
        verifyAppointmentInTenant(tenantId, parsed.data.appointmentId, parsed.data.patientId),
      ]);

      if (!patOk || !docOk || !branchOk || !apptOk) {
        res.status(404).json({
          error: 'أحد العناصر المرتبطة بالفاتورة (المريض أو الطبيب أو الفرع أو الموعد) لا يتبع هذه العيادة.',
        });
        return;
      }

      const safeFallbackBranchId =
        parsed.data.branchId ??
        ((await verifyBranchInTenant(tenantId, ctx.branchId)) ? ctx.branchId : null);

      const taxRate = Number(tenantRow?.taxRatePercent ?? 0);
      const totals = computeInvoiceTotals(parsed.data.items, parsed.data.discountAmount, taxRate);
      const paid = Math.min(parsed.data.initialPaidAmount, totals.totalAmount);
      const remaining = Math.round((totals.totalAmount - paid) * 100) / 100;
      const status = remaining <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

      const createdInvoice = await db.transaction(async (tx) => {
        const [{ count }] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(invoices)
          .where(eq(invoices.tenantId, tenantId));

        const invoiceNumber = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}-${Math.random()
          .toString(36)
          .slice(2, 5)
          .toUpperCase()}`;

        const [inv] = await tx
          .insert(invoices)
          .values({
            tenantId,
            branchId: safeFallbackBranchId,
            invoiceNumber,
            patientId: parsed.data.patientId,
            doctorId: parsed.data.doctorId ?? null,
            appointmentId: parsed.data.appointmentId ?? null,
            subtotal: String(totals.subtotal),
            discountAmount: String(totals.discountAmount),
            taxAmount: String(totals.taxAmount),
            totalAmount: String(totals.totalAmount),
            paidAmount: String(paid),
            remainingAmount: String(remaining),
            currency: tenantRow?.currency ?? 'EGP',
            status,
            createdByUserId: ctx.userId,
          })
          .returning();

        await tx.insert(invoiceItems).values(
          parsed.data.items.map((it) => ({
            tenantId,
            invoiceId: inv.id,
            description: it.description.trim(),
            quantity: it.quantity,
            unitPrice: String(it.unitPrice),
            lineTotal: String(Math.round(it.quantity * it.unitPrice * 100) / 100),
          })),
        );

        if (paid > 0) {
          await tx.insert(payments).values({
            tenantId,
            invoiceId: inv.id,
            amount: String(paid),
            paymentMethod: parsed.data.paymentMethod,
            idempotencyKey: `init-${inv.id}-${Date.now()}`,
            receivedByUserId: ctx.userId,
          });
        }

        if (parsed.data.doctorId) {
          const [doc] = await tx
            .select()
            .from(doctors)
            .where(and(eq(doctors.id, parsed.data.doctorId), eq(doctors.tenantId, tenantId)))
            .limit(1);
          if (doc) {
            const sharePercent = Number(doc.revenueSharePercent ?? 0);
            if (sharePercent > 0) {
              const comm = Math.round(totals.totalAmount * (sharePercent / 100) * 100) / 100;
              await tx.insert(doctorCommissions).values({
                tenantId,
                doctorId: doc.id,
                invoiceId: inv.id,
                commissionAmount: String(comm),
                status: 'ACCRUED',
              });
            }
          }
        }

        return inv;
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'INVOICE_CREATED',
        entityType: 'INVOICE',
        entityId: createdInvoice.id,
        metadata: { invoiceNumber: createdInvoice.invoiceNumber, total: totals.totalAmount },
      });

      res.status(201).json({ invoice: createdInvoice });
    } catch (error) {
      console.error('Create invoice failed:', error);
      res.status(500).json({ error: 'تعذر إصدار الفاتورة.' });
    }
  },
);

operationsRouter.get(
  '/finance/invoices/:id',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const invoiceId = parsePositiveInt(req.params.id);
      if (invoiceId === null) {
        res.status(400).json({ error: 'معرف الفاتورة غير صالح.' });
        return;
      }

      const [inv] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, tenantId)))
        .limit(1);

      if (!inv) {
        res.status(404).json({ error: 'الفاتورة غير موجودة في هذه العيادة.' });
        return;
      }

      const [items, pays] = await Promise.all([
        db
          .select()
          .from(invoiceItems)
          .where(and(eq(invoiceItems.invoiceId, inv.id), eq(invoiceItems.tenantId, tenantId))),
        db
          .select()
          .from(payments)
          .where(and(eq(payments.invoiceId, inv.id), eq(payments.tenantId, tenantId)))
          .orderBy(desc(payments.paidAt)),
      ]);

      res.json({ invoice: { ...inv, items, payments: pays } });
    } catch (error) {
      console.error('Fetch invoice failed:', error);
      res.status(500).json({ error: 'تعذر قراءة بيانات الفاتورة.' });
    }
  },
);

operationsRouter.patch(
  '/finance/invoices/:id',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const invoiceId = parsePositiveInt(req.params.id);
      if (invoiceId === null) {
        res.status(400).json({ error: 'معرف الفاتورة غير صالح.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, tenantId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'الفاتورة غير موجودة في هذه العيادة.' });
        return;
      }

      const requestedStatus = String(req.body?.status ?? 'CANCELLED');
      if (requestedStatus !== 'CANCELLED') {
        res.status(400).json({ error: 'يمكن فقط إلغاء الفواتير غير المسددة عبر هذا الإجراء.' });
        return;
      }
      if (Number(existing.paidAmount) > 0) {
        res.status(400).json({ error: 'لا يمكن إلغاء فاتورة تم تحصيل دفعات مالية عليها.' });
        return;
      }

      const [updated] = await db
        .update(invoices)
        .set({ status: 'CANCELLED', remainingAmount: '0', updatedAt: new Date() })
        .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, tenantId)))
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'INVOICE_CANCELLED',
        entityType: 'INVOICE',
        entityId: updated.id,
      });

      res.json({ invoice: updated });
    } catch (error) {
      console.error('Cancel invoice failed:', error);
      res.status(500).json({ error: 'تعذر تحديث حالة الفاتورة.' });
    }
  },
);

const paymentRecordSchema = z.object({
  invoiceId: z.number().int().positive(),
  amount: z.number().positive('قيمة الدفعة يجب أن تكون أكبر من صفر.'),
  paymentMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'INSTAPAY', 'WALLET']).default('CASH'),
  idempotencyKey: z.string().min(4),
  referenceNumber: z.string().optional(),
});

operationsRouter.post(
  '/finance/payments',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const parsed = paymentRecordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الدفعة غير صحيحة.' });
        return;
      }

      const [targetInvoice] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, parsed.data.invoiceId), eq(invoices.tenantId, tenantId)))
        .limit(1);

      if (!targetInvoice) {
        res.status(404).json({ error: 'الفاتورة غير موجودة في هذه العيادة.' });
        return;
      }
      if (targetInvoice.status === 'CANCELLED') {
        res.status(400).json({ error: 'لا يمكن تسجيل دفعة على فاتورة ملغاة.' });
        return;
      }

      const updatedInvoice = await db.transaction(async (tx) => {
        // Prevent duplicate payment submission using idempotency key
        const [dup] = await tx
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.tenantId, tenantId),
              eq(payments.idempotencyKey, parsed.data.idempotencyKey),
            ),
          )
          .limit(1);

        if (dup) {
          throw new Error('تم تسجيل هذه الدفعة بالفعل (منع التكرار الآمن).');
        }

        const [inv] = await tx
          .select()
          .from(invoices)
          .where(and(eq(invoices.id, parsed.data.invoiceId), eq(invoices.tenantId, tenantId)))
          .limit(1);

        if (!inv) throw new Error('الفاتورة غير موجودة.');
        const currentRemaining = Number(inv.remainingAmount);
        if (currentRemaining <= 0) throw new Error('هذه الفاتورة مسددة بالكامل.');
        if (parsed.data.amount > currentRemaining + 0.01) {
          throw new Error(`المبلغ المدخل يتجاوز الرصيد المتبقي (${currentRemaining}).`);
        }

        const appliedAmount = Math.min(parsed.data.amount, currentRemaining);
        const nextPaid = Math.round((Number(inv.paidAmount) + appliedAmount) * 100) / 100;
        const nextRemaining = Math.max(0, Math.round((Number(inv.totalAmount) - nextPaid) * 100) / 100);
        const nextStatus = nextRemaining <= 0 ? 'PAID' : 'PARTIAL';

        await tx.insert(payments).values({
          tenantId,
          invoiceId: inv.id,
          amount: String(appliedAmount),
          paymentMethod: parsed.data.paymentMethod,
          idempotencyKey: parsed.data.idempotencyKey,
          referenceNumber: parsed.data.referenceNumber ?? null,
          receivedByUserId: ctx.userId,
        });

        const [updated] = await tx
          .update(invoices)
          .set({
            paidAmount: String(nextPaid),
            remainingAmount: String(nextRemaining),
            status: nextStatus,
            updatedAt: new Date(),
          })
          .where(and(eq(invoices.id, inv.id), eq(invoices.tenantId, tenantId)))
          .returning();

        return updated;
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'PAYMENT_RECORDED',
        entityType: 'INVOICE',
        entityId: updatedInvoice.id,
        metadata: { amount: parsed.data.amount, method: parsed.data.paymentMethod },
      });

      res.status(201).json({ invoice: updatedInvoice });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'تعذر تسجيل الدفعة المالية.';
      res.status(400).json({ error: msg });
    }
  },
);

operationsRouter.post(
  '/finance/expenses',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const title = String(req.body?.title ?? '').trim();
      const category = String(req.body?.category ?? 'SUPPLIES').trim();
      const amount = Number(req.body?.amount ?? 0);
      const expenseDate = String(req.body?.expenseDate || new Date().toISOString().slice(0, 10));

      if (!title || Number.isNaN(amount) || amount <= 0) {
        res.status(400).json({ error: 'بيان المصروف والقيمة مطلوبان.' });
        return;
      }

      let branchId: number | null = (await verifyBranchInTenant(tenantId, ctx.branchId)) ? ctx.branchId : null;
      if (req.body?.branchId !== undefined && req.body.branchId !== null && req.body.branchId !== '') {
        const parsedBranch = parsePositiveInt(req.body.branchId);
        if (parsedBranch === null || !(await verifyBranchInTenant(tenantId, parsedBranch))) {
          res.status(404).json({ error: 'الفرع المحدد لا يتبع هذه العيادة.' });
          return;
        }
        branchId = parsedBranch;
      }

      const [saved] = await db
        .insert(expenses)
        .values({
          tenantId,
          branchId,
          category,
          title,
          amount: String(amount),
          expenseDate,
          paymentMethod: String(req.body?.paymentMethod || 'CASH'),
          notes: req.body?.notes ? String(req.body.notes) : null,
          createdByUserId: ctx.userId,
        })
        .returning();

      res.status(201).json({ expense: saved });
    } catch (error) {
      console.error('Create expense failed:', error);
      res.status(500).json({ error: 'تعذر تسجيل المصروف.' });
    }
  },
);

operationsRouter.delete(
  '/finance/expenses/:id',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:write'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const expenseId = parsePositiveInt(req.params.id);
      if (expenseId === null) {
        res.status(400).json({ error: 'معرف المصروف غير صالح.' });
        return;
      }

      const [deleted] = await db
        .delete(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, tenantId)))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: 'سجل المصروف غير موجود في هذه العيادة.' });
        return;
      }

      res.json({ ok: true, deletedId: deleted.id });
    } catch (error) {
      console.error('Delete expense failed:', error);
      res.status(500).json({ error: 'تعذر حذف سجل المصروف.' });
    }
  },
);

// ============================================================================
// 4. COMPREHENSIVE REPORTS, NOTIFICATIONS & SETTINGS
// ============================================================================
operationsRouter.get(
  '/reports/summary',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('reports:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const fromDate = typeof req.query.from === 'string' ? req.query.from : '2000-01-01';
      const toDate = typeof req.query.to === 'string' ? req.query.to : '2099-12-31';
      const branchFilter = req.query.branchId ? parsePositiveInt(req.query.branchId) : null;
      const doctorFilter = req.query.doctorId ? parsePositiveInt(req.query.doctorId) : null;

      const [allAppts, allInvs, allExps, allLabs, allRads, allDocs, allSpecs] = await Promise.all([
        db.select().from(appointments).where(eq(appointments.tenantId, tenantId)),
        db.select().from(invoices).where(eq(invoices.tenantId, tenantId)),
        db.select().from(expenses).where(eq(expenses.tenantId, tenantId)),
        db.select().from(laboratoryOrders).where(eq(laboratoryOrders.tenantId, tenantId)),
        db.select().from(radiologyOrders).where(eq(radiologyOrders.tenantId, tenantId)),
        db
          .select()
          .from(doctors)
          .where(and(eq(doctors.tenantId, tenantId), isNull(doctors.deletedAt))),
        db.select().from(specialties).where(eq(specialties.tenantId, tenantId)),
      ]);

      const filteredAppts = allAppts.filter((a) => {
        if (a.appointmentDate < fromDate || a.appointmentDate > toDate) return false;
        if (branchFilter && a.branchId !== branchFilter) return false;
        if (doctorFilter && a.doctorId !== doctorFilter) return false;
        return true;
      });

      const filteredInvs = allInvs.filter((i) => {
        if (i.status === 'CANCELLED') return false;
        const d = i.issuedAt.toISOString().slice(0, 10);
        if (d < fromDate || d > toDate) return false;
        if (branchFilter && i.branchId !== branchFilter) return false;
        if (doctorFilter && i.doctorId !== doctorFilter) return false;
        return true;
      });

      const filteredExps = allExps.filter((e) => {
        if (e.expenseDate < fromDate || e.expenseDate > toDate) return false;
        if (branchFilter && e.branchId !== branchFilter) return false;
        return true;
      });

      const completedCount = filteredAppts.filter((a) => a.status === 'COMPLETED').length;
      const noShowCount = filteredAppts.filter((a) => a.status === 'NO_SHOW' || a.status === 'CANCELLED').length;
      const attendanceRate =
        filteredAppts.length > 0
          ? Math.round(((filteredAppts.length - noShowCount) / filteredAppts.length) * 100)
          : 100;

      const specMap = new Map(allSpecs.map((s) => [s.id, s.nameAr]));
      const byDoctor = allDocs.map((doc) => {
        const docAppts = filteredAppts.filter((a) => a.doctorId === doc.id);
        const docInvs = filteredInvs.filter((i) => i.doctorId === doc.id);
        return {
          doctorId: doc.id,
          doctorName: doc.fullName,
          specialty: (doc.specialtyId && specMap.get(doc.specialtyId)) || 'عام',
          appointments: docAppts.length,
          completed: docAppts.filter((a) => a.status === 'COMPLETED').length,
          billed: docInvs.reduce((s, i) => s + Number(i.totalAmount), 0),
          collected: docInvs.reduce((s, i) => s + Number(i.paidAmount), 0),
        };
      });

      res.json({
        medical: {
          totalVisits: completedCount,
          totalAppointments: filteredAppts.length,
          totalLabOrders: allLabs.length,
          totalRadiologyOrders: allRads.length,
        },
        financial: {
          totalRevenue: filteredInvs.reduce((s, i) => s + Number(i.paidAmount), 0),
          totalBilled: filteredInvs.reduce((s, i) => s + Number(i.totalAmount), 0),
          outstandingDebt: filteredInvs.reduce((s, i) => s + Number(i.remainingAmount), 0),
          totalExpenses: filteredExps.reduce((s, e) => s + Number(e.amount), 0),
        },
        operational: {
          attendanceRatePercent: attendanceRate,
          cancelledOrNoShow: noShowCount,
          byDoctor,
        },
      });
    } catch (error) {
      console.error('Reports summary failed:', error);
      res.status(500).json({ error: 'تعذر إنشاء التقرير التحليلي.' });
    }
  },
);

operationsRouter.get(
  '/notifications',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const rows = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.tenantId, tenantId),
            or(isNull(notifications.userId), eq(notifications.userId, ctx.userId)),
          ),
        )
        .orderBy(desc(notifications.createdAt))
        .limit(40);
      res.json({ notifications: rows });
    } catch (error) {
      console.error('Notifications fetch failed:', error);
      res.status(500).json({ error: 'تعذر تحميل الإشعارات.' });
    }
  },
);

operationsRouter.post(
  '/notifications/read-all',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(
          and(
            eq(notifications.tenantId, tenantId),
            or(isNull(notifications.userId), eq(notifications.userId, ctx.userId)),
          ),
        );
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: 'تعذر تحديث حالة الإشعارات.' });
    }
  },
);

operationsRouter.get(
  '/settings',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('settings:read'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const [[tenantRow], brs] = await Promise.all([
        db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
        db
          .select()
          .from(branches)
          .where(and(eq(branches.tenantId, tenantId), isNull(branches.deletedAt))),
      ]);
      res.json({ tenant: tenantRow, branches: brs });
    } catch (error) {
      res.status(500).json({ error: 'تعذر تحميل إعدادات العيادة.' });
    }
  },
);

operationsRouter.put(
  '/settings',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('settings:write'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;

      const [updated] = await db
        .update(tenants)
        .set({
          ...(req.body?.nameAr ? { nameAr: String(req.body.nameAr).trim() } : {}),
          ...(req.body?.nameEn ? { nameEn: String(req.body.nameEn).trim() } : {}),
          ...(req.body?.phone !== undefined ? { phone: String(req.body.phone) || null } : {}),
          ...(req.body?.email !== undefined ? { email: String(req.body.email) || null } : {}),
          ...(req.body?.address !== undefined ? { address: String(req.body.address) || null } : {}),
          ...(req.body?.currency ? { currency: String(req.body.currency) } : {}),
          ...(req.body?.timezone ? { timezone: String(req.body.timezone) } : {}),
          ...(req.body?.taxRatePercent !== undefined ? { taxRatePercent: String(Number(req.body.taxRatePercent) || 0) } : {}),
          ...(req.body?.prescriptionHeader !== undefined ? { prescriptionHeader: String(req.body.prescriptionHeader) } : {}),
          ...(req.body?.reportFooter !== undefined ? { reportFooter: String(req.body.reportFooter) } : {}),
          ...(typeof req.body?.aiEnabled === 'boolean' ? { aiEnabled: req.body.aiEnabled } : {}),
          ...(req.body?.workingHoursJson ? { workingHoursJson: req.body.workingHoursJson } : {}),
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId))
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'CLINIC_SETTINGS_UPDATED',
        entityType: 'TENANT',
        entityId: tenantId,
      });

      res.json({ tenant: updated });
    } catch (error) {
      console.error('Update settings failed:', error);
      res.status(500).json({ error: 'تعذر حفظ الإعدادات.' });
    }
  },
);

// ============================================================================
// 5. HAKEEM AI ASSISTANT (Server-side Gemini Interactions API)
// ============================================================================
const aiChatSchema = z.object({
  prompt: z.string().min(2, 'يرجى كتابة سؤالك لمساعد حكيم الذكي.').max(2000),
  contextType: z.enum(['ADMIN_ANALYTICS', 'CLINICAL_SUMMARY', 'OPERATIONAL']).default('ADMIN_ANALYTICS'),
  patientId: z.number().int().positive().optional().nullable(),
  language: z.enum(['ar', 'en']).default('ar'),
});

operationsRouter.post(
  '/ai/chat',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authContext!;
      const tenantId = ctx.tenantId!;
      const parsed = aiChatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'طلب غير صالح.' });
        return;
      }

      if (parsed.data.patientId) {
        if (!hasPermission(ctx.role, 'emr:read', ctx.permissions)) {
          res.status(403).json({ error: 'عفواً، دورك الحالي لا يملك صلاحية الوصول إلى السجلات الطبية للمرضى.' });
          return;
        }
        if (!(await verifyPatientInTenant(tenantId, parsed.data.patientId))) {
          res.status(404).json({ error: 'ملف المريض المحدد غير موجود في هذه العيادة.' });
          return;
        }
      }

      const [tenantRow] = await db
        .select({ aiEnabled: tenants.aiEnabled })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      if (tenantRow && !tenantRow.aiEnabled) {
        res.status(403).json({ error: 'تم إيقاف المساعد الذكي من إعدادات هذه العيادة.' });
        return;
      }

      const response = await runHakeemAiAssistant({
        tenantId,
        ctx,
        prompt: parsed.data.prompt,
        contextType: parsed.data.contextType,
        patientId: parsed.data.patientId ?? null,
        language: parsed.data.language,
      });

      res.json(response);
    } catch (error) {
      console.error('HAKEEM AI Assistant error:', error);
      const message =
        error instanceof Error
          ? error.message
          : 'حدث خطأ أثناء الاتصال بخدمة الذكاء الاصطناعي. يرجى التحقق من مفتاح الخدمة في Settings > Secrets.';
      res.status(500).json({ error: message });
    }
  },
);

operationsRouter.get(
  '/ai/logs',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('ai:use'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const logs = await db
        .select()
        .from(aiInteractions)
        .where(eq(aiInteractions.tenantId, tenantId))
        .orderBy(desc(aiInteractions.createdAt))
        .limit(20);
      res.json({ logs });
    } catch (error) {
      res.status(500).json({ error: 'تعذر تحميل سجل العمليات الذكية.' });
    }
  },
);

// ============================================================================
// 6. SUPER ADMIN SAAS PLATFORM CONSOLE
// ============================================================================
operationsRouter.get('/super-admin/overview', requireAuth, requireSuperAdmin, async (_req, res) => {
  try {
    const [allTenants, allPlans, allSubs, userCounts, patientCounts, recentAudits] = await Promise.all([
      db.select().from(tenants).orderBy(desc(tenants.createdAt)),
      db.select().from(subscriptionPlans).orderBy(subscriptionPlans.id),
      db.select().from(subscriptions),
      db
        .select({ tenantId: users.tenantId, count: sql<number>`count(*)::int` })
        .from(users)
        .where(isNull(users.deletedAt))
        .groupBy(users.tenantId),
      db
        .select({ tenantId: patients.tenantId, count: sql<number>`count(*)::int` })
        .from(patients)
        .where(isNull(patients.deletedAt))
        .groupBy(patients.tenantId),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(40),
    ]);

    const planMap = new Map(allPlans.map((p) => [p.id, p]));
    const uCountMap = new Map(userCounts.map((u) => [u.tenantId, u.count]));
    const pCountMap = new Map(patientCounts.map((p) => [p.tenantId, p.count]));

    const clinics = allTenants.map((t) => {
      const sub = allSubs.find((s) => s.tenantId === t.id);
      const plan = sub ? planMap.get(sub.planId) : undefined;
      return {
        ...t,
        subscriptionStatus: sub?.status ?? 'TRIAL',
        subscriptionEndDate: sub?.endDate ?? null,
        amountPaid: Number(sub?.amountPaid ?? 0),
        planId: plan?.id ?? null,
        planNameAr: plan?.nameAr ?? 'تجريبي',
        usersCount: uCountMap.get(t.id) ?? 0,
        patientsCount: pCountMap.get(t.id) ?? 0,
      };
    });

    const platformRevenue = allSubs.reduce((s, sub) => s + Number(sub.amountPaid), 0);

    res.json({
      stats: {
        totalClinics: allTenants.length,
        activeClinics: allTenants.filter((t) => t.isActive).length,
        demoClinics: allTenants.filter((t) => t.isDemo).length,
        platformRevenue,
      },
      clinics,
      plans: allPlans,
      auditLogs: recentAudits,
    });
  } catch (error) {
    console.error('Super Admin overview failed:', error);
    res.status(500).json({ error: 'تعذر تحميل لوحة إدارة المنصة.' });
  }
});

operationsRouter.patch('/super-admin/tenants/:id', requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const tenantId = parsePositiveInt(req.params.id);
    if (tenantId === null) {
      res.status(400).json({ error: 'معرف العيادة غير صالح.' });
      return;
    }

    const [existing] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'العيادة غير موجودة.' });
      return;
    }

    const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
    const planId = req.body?.planId ? parsePositiveInt(req.body.planId) : undefined;

    if (isActive !== undefined) {
      await db.update(tenants).set({ isActive, updatedAt: new Date() }).where(eq(tenants.id, tenantId));
    }

    if (planId) {
      const [plan] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, planId)).limit(1);
      if (plan) {
        const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)).limit(1);
        if (sub) {
          await db
            .update(subscriptions)
            .set({ planId: plan.id, status: 'ACTIVE', amountPaid: plan.priceMonthly, updatedAt: new Date() })
            .where(eq(subscriptions.id, sub.id));
        } else {
          await db.insert(subscriptions).values({
            tenantId,
            planId: plan.id,
            status: 'ACTIVE',
            endDate: new Date(Date.now() + 365 * 86400000),
            amountPaid: plan.priceMonthly,
          });
        }
      }
    }

    await recordAuditLog({
      tenantId,
      userId: req.authContext!.userId,
      actorEmail: req.authContext!.email,
      action: 'SUPER_ADMIN_TENANT_UPDATED',
      entityType: 'TENANT',
      entityId: tenantId,
      metadata: { isActive, planId },
    });

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'تعذر تحديث حساب العيادة.' });
  }
});

operationsRouter.put('/super-admin/plans/:id', requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const planId = parsePositiveInt(req.params.id);
    if (planId === null) {
      res.status(400).json({ error: 'معرف الباقة غير صالح.' });
      return;
    }

    const [updated] = await db
      .update(subscriptionPlans)
      .set({
        ...(req.body?.nameAr ? { nameAr: String(req.body.nameAr) } : {}),
        ...(req.body?.priceMonthly !== undefined ? { priceMonthly: String(Number(req.body.priceMonthly) || 0) } : {}),
        ...(req.body?.maxUsers !== undefined ? { maxUsers: Number(req.body.maxUsers) } : {}),
        ...(req.body?.maxBranches !== undefined ? { maxBranches: Number(req.body.maxBranches) } : {}),
        ...(req.body?.maxPatients !== undefined ? { maxPatients: Number(req.body.maxPatients) } : {}),
        ...(req.body?.aiMonthlyQuota !== undefined ? { aiMonthlyQuota: Number(req.body.aiMonthlyQuota) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(subscriptionPlans.id, planId))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'باقة الاشتراك غير موجودة.' });
      return;
    }

    res.json({ plan: updated });
  } catch (error) {
    res.status(500).json({ error: 'تعذر تحديث باقة الاشتراك.' });
  }
});
