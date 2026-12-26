import test from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as dotenv from 'dotenv';
import { eq, inArray } from 'drizzle-orm';
import { createApiApp } from '../apiApp.ts';
import { db, pool } from '../db/index.ts';
import {
  branches,
  notifications,
  patients,
  tenants,
  users,
} from '../db/schema.ts';

dotenv.config();

let server: Server;
let baseUrl = '';
const createdTenantIds: number[] = [];
const createdUserEmails: string[] = [];

async function apiCall<T = Record<string, any>>(
  method: string,
  path: string,
  options: {
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: response.status, data };
}

test.before(async () => {
  const app = createApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  try {
    if (createdUserEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdUserEmails));
    }
    if (createdTenantIds.length > 0) {
      await db.delete(tenants).where(inArray(tenants.id, createdTenantIds));
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end();
  }
});

test('1. Database Architecture & Relational Integrity: all 39 tables, foreign keys, unique constraints & cascade delete', async () => {
  const expectedTables = [
    'ai_interactions',
    'appointment_services',
    'appointments',
    'attachments',
    'audit_logs',
    'auth_sessions',
    'branches',
    'diagnoses',
    'doctor_commissions',
    'doctor_schedules',
    'doctors',
    'expenses',
    'inventory',
    'inventory_movements',
    'invoice_items',
    'invoices',
    'laboratory_orders',
    'laboratory_results',
    'medical_records',
    'medical_visits',
    'medications',
    'notifications',
    'patient_allergies',
    'patient_contacts',
    'patients',
    'payments',
    'permissions',
    'prescription_items',
    'prescriptions',
    'radiology_orders',
    'roles',
    'specialties',
    'subscription_plans',
    'subscriptions',
    'suppliers',
    'tenants',
    'user_roles',
    'users',
    'vital_signs',
  ];

  const tablesRes = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
  );
  const actualTables = tablesRes.rows.map((r) => r.table_name);
  for (const tbl of expectedTables) {
    assert.equal(actualTables.includes(tbl), true, `Missing PostgreSQL table: ${tbl}`);
  }

  // Verify foreign key constraint count in PostgreSQL catalog
  const fkRes = await pool.query<{ fk_count: number }>(
    `SELECT count(*)::int AS fk_count FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'`,
  );
  assert.equal(fkRes.rows[0].fk_count >= 50, true, `Expected >= 50 foreign keys, found ${fkRes.rows[0].fk_count}`);

  // Test FK violation (23503) inside a rolled-back transaction
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await assert.rejects(
      async () => {
        await client.query(
          `INSERT INTO patients (tenant_id, mrn, full_name, gender, date_of_birth, phone) VALUES (99999999, 'MRN-ORPHAN', 'Orphan Patient', 'male', '1990-01-01', '01000000000')`,
        );
      },
      (err: any) => err?.code === '23503',
    );
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }

  // Test ON DELETE CASCADE and per-tenant unique MRN isolation
  const [dispA] = await db
    .insert(tenants)
    .values({
      slug: `cascade-test-a-${Date.now()}`,
      nameAr: 'عيادة اختبار الحذف أ',
      nameEn: 'Cascade Test A',
      isDemo: false,
    })
    .returning();
  const [dispB] = await db
    .insert(tenants)
    .values({
      slug: `cascade-test-b-${Date.now()}`,
      nameAr: 'عيادة اختبار الحذف ب',
      nameEn: 'Cascade Test B',
      isDemo: false,
    })
    .returning();

  try {
    await db.insert(branches).values({
      tenantId: dispA.id,
      nameAr: 'فرع تجريبي',
      nameEn: 'Test Branch',
      isMain: true,
    });

    // Both Tenant A and Tenant B CAN insert the exact same MRN ('MRN-SHARED-001')
    await db.insert(patients).values({
      tenantId: dispA.id,
      mrn: 'MRN-SHARED-001',
      fullName: 'مريض أ',
      gender: 'male',
      dateOfBirth: '1988-04-10',
      phone: '01011111111',
    });
    await db.insert(patients).values({
      tenantId: dispB.id,
      mrn: 'MRN-SHARED-001',
      fullName: 'مريض ب',
      gender: 'female',
      dateOfBirth: '1992-07-15',
      phone: '01022222222',
    });

    // Inserting duplicate MRN inside the SAME tenant (dispA) must fail with unique violation (23505)
    await assert.rejects(
      async () => {
        await db.insert(patients).values({
          tenantId: dispA.id,
          mrn: 'MRN-SHARED-001',
          fullName: 'مريض مكرر',
          gender: 'male',
          dateOfBirth: '1995-01-01',
          phone: '01033333333',
        });
      },
      (err: any) => err?.code === '23505' || err?.cause?.code === '23505',
    );

    // Deleting Tenant A cascades to branches and patients of Tenant A while leaving Tenant B untouched
    await db.delete(tenants).where(eq(tenants.id, dispA.id));
    const remBranchesA = await db.select().from(branches).where(eq(branches.tenantId, dispA.id));
    const remPatientsA = await db.select().from(patients).where(eq(patients.tenantId, dispA.id));
    const remPatientsB = await db.select().from(patients).where(eq(patients.tenantId, dispB.id));
    assert.equal(remBranchesA.length, 0);
    assert.equal(remPatientsA.length, 0);
    assert.equal(remPatientsB.length, 1);
  } finally {
    await db.delete(tenants).where(inArray(tenants.id, [dispA.id, dispB.id]));
  }
});

test('2. Full Multi-Tenant Isolation, Anti-IDOR Attack Matrix, RBAC & Complete CRUD Lifecycle', async () => {
  const ts = Date.now();
  const alphaOwnerEmail = `alpha.owner.${ts}@hakeem-test.local`;
  const betaOwnerEmail = `beta.owner.${ts}@hakeem-test.local`;
  createdUserEmails.push(alphaOwnerEmail, betaOwnerEmail);

  // Register Clinic Alpha
  const regAlpha = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز ألفا الطبي التخصصي',
      clinicNameEn: 'Alpha Medical Center',
      ownerName: 'د. طارق ألفا',
      email: alphaOwnerEmail,
      password: 'AlphaStrongPassword#2026',
      phone: '01090001111',
      currency: 'EGP',
    },
  });
  assert.equal(regAlpha.status, 201, `Register Alpha failed: ${JSON.stringify(regAlpha.data)}`);
  const alphaToken = regAlpha.data.sessionToken as string;
  const alphaTenantId = regAlpha.data.tenant.id as number;
  createdTenantIds.push(alphaTenantId);

  // Register Clinic Beta
  const regBeta = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز بيتا للرعاية الطبية',
      clinicNameEn: 'Beta Care Clinic',
      ownerName: 'د. سلمى بيتا',
      email: betaOwnerEmail,
      password: 'BetaStrongPassword#2026',
      phone: '01090002222',
      currency: 'SAR',
    },
  });
  assert.equal(regBeta.status, 201, `Register Beta failed: ${JSON.stringify(regBeta.data)}`);
  const betaToken = regBeta.data.sessionToken as string;
  const betaTenantId = regBeta.data.tenant.id as number;
  const betaOwnerId = regBeta.data.user.id as number;
  createdTenantIds.push(betaTenantId);
  assert.notEqual(alphaTenantId, betaTenantId);

  // Fetch initial directories for Alpha and Beta
  const dirAlpha = await apiCall('GET', '/api/directory', { token: alphaToken });
  const dirBeta = await apiCall('GET', '/api/directory', { token: betaToken });
  assert.equal(dirAlpha.status, 200);
  assert.equal(dirBeta.status, 200);
  const alphaMainBranchId = dirAlpha.data.branches[0].id as number;
  const alphaSpecialtyId = dirAlpha.data.specialties[0].id as number;
  const betaMainBranchId = dirBeta.data.branches[0].id as number;
  const betaSpecialtyId = dirBeta.data.specialties[0].id as number;

  // -------------------------------------------------------------------------
  // Seed full operational dataset in Clinic Beta (to serve as IDOR targets!)
  // -------------------------------------------------------------------------
  const betaSecBranchRes = await apiCall('POST', '/api/branches', {
    token: betaToken,
    body: { nameAr: 'فرع بيتا الثاني', nameEn: 'Beta Branch 2', phone: '01099998888' },
  });
  assert.equal(betaSecBranchRes.status, 201);
  const betaBranchId = betaSecBranchRes.data.branch.id as number;

  const betaServiceRes = await apiCall('POST', '/api/services', {
    token: betaToken,
    body: { nameAr: 'فحص قلب بيتا', price: 850, durationMin: 30, specialtyId: betaSpecialtyId },
  });
  assert.equal(betaServiceRes.status, 201);
  const betaServiceId = betaServiceRes.data.service.id as number;

  const betaDocRes = await apiCall('POST', '/api/doctors', {
    token: betaToken,
    body: {
      fullName: 'د. وليد بيتا',
      qualification: 'استشاري باطنة',
      specialtyId: betaSpecialtyId,
      branchId: betaBranchId,
      phone: '01077776666',
      consultationFee: 600,
      revenueSharePercent: 45,
      leaveDay: 5, // Friday
    },
  });
  assert.equal(betaDocRes.status, 201);
  const betaDoctorId = betaDocRes.data.doctor.id as number;

  const betaPatRes = await apiCall('POST', '/api/patients', {
    token: betaToken,
    body: {
      fullName: 'سعيد مريض بيتا السري',
      gender: 'male',
      dateOfBirth: '1982-06-12',
      phone: '01122334455',
      bloodType: 'A+',
      chronicDiseases: 'Diabetes Type 2',
      initialAllergy: 'Sulfa',
    },
  });
  assert.equal(betaPatRes.status, 201);
  const betaPatientId = betaPatRes.data.patient.id as number;

  // Pick a non-Friday date (2026-12-28 is Monday)
  const betaApptRes = await apiCall('POST', '/api/appointments', {
    token: betaToken,
    body: {
      patientId: betaPatientId,
      doctorId: betaDoctorId,
      branchId: betaBranchId,
      specialtyId: betaSpecialtyId,
      serviceName: 'كشف باطنة بيتا',
      servicePrice: 600,
      appointmentDate: '2026-12-28',
      startTime: '11:00',
      durationMin: 20,
    },
  });
  assert.equal(betaApptRes.status, 201);
  const betaApptId = betaApptRes.data.appointment.id as number;

  const betaSupplierRes = await apiCall('POST', '/api/pharmacy/suppliers', {
    token: betaToken,
    body: { name: 'شركة بيتا للأدوية', phone: '01288889999', contactPerson: 'أ. سامي' },
  });
  assert.equal(betaSupplierRes.status, 201);
  const betaSupplierId = betaSupplierRes.data.supplier.id as number;

  const betaMedRes = await apiCall('POST', '/api/pharmacy/medications', {
    token: betaToken,
    body: {
      name: 'BetaMed 500mg',
      activeIngredient: 'Metformin',
      category: 'أدوية السكري',
      supplierId: betaSupplierId,
      purchasePrice: 50,
      sellingPrice: 80,
      reorderLevel: 10,
      initialQuantity: 40,
    },
  });
  assert.equal(betaMedRes.status, 201);
  const betaMedId = betaMedRes.data.medication.id as number;

  const betaVisitRes = await apiCall('POST', '/api/emr/visits', {
    token: betaToken,
    body: {
      patientId: betaPatientId,
      doctorId: betaDoctorId,
      appointmentId: betaApptId,
      chiefComplaint: 'متابعة سكر الدم',
      diagnosisText: 'Type 2 Diabetes Mellitus',
      treatmentPlan: 'استمرار الميتفورمين',
      vitals: { bloodPressure: '125/80', heartRate: 74, weightKg: 82, heightCm: 176 },
      prescriptionItems: [
        {
          medicationId: betaMedId,
          medicationName: 'BetaMed 500mg',
          dosage: '500mg',
          frequency: 'مرتين يومياً',
          duration: '30 يوماً',
          quantityToDispense: 2,
        },
      ],
      labRequests: [{ testName: 'HbA1c Beta', category: 'تحاليل الدم', priority: 'NORMAL' }],
      radiologyRequests: [{ modality: 'Ultrasound', bodyRegion: 'Abdomen' }],
    },
  });
  assert.equal(betaVisitRes.status, 201);
  const betaVisitId = betaVisitRes.data.visit.id as number;
  const betaRecordId = betaVisitRes.data.record.id as number;

  const betaPharmOverview = await apiCall('GET', '/api/pharmacy/overview', { token: betaToken });
  const betaRxId = betaPharmOverview.data.prescriptions[0].id as number;

  const betaLabsOverview = await apiCall('GET', '/api/labs', { token: betaToken });
  const betaLabOrderId = betaLabsOverview.data.labOrders[0].id as number;
  const betaRadOrderId = betaLabsOverview.data.radiologyOrders[0].id as number;

  const betaInvoiceRes = await apiCall('POST', '/api/finance/invoices', {
    token: betaToken,
    body: {
      patientId: betaPatientId,
      doctorId: betaDoctorId,
      branchId: betaBranchId,
      discountAmount: 0,
      initialPaidAmount: 0,
      items: [{ description: 'كشف استشاري بيتا', quantity: 1, unitPrice: 600 }],
    },
  });
  assert.equal(betaInvoiceRes.status, 201);
  const betaInvoiceId = betaInvoiceRes.data.invoice.id as number;

  const betaExpenseRes = await apiCall('POST', '/api/finance/expenses', {
    token: betaToken,
    body: { title: 'مستلزمات بيتا', category: 'SUPPLIES', amount: 1200, expenseDate: '2026-12-26' },
  });
  assert.equal(betaExpenseRes.status, 201);
  const betaExpenseId = betaExpenseRes.data.expense.id as number;

  const betaStaffEmail = `beta.nurse.${ts}@hakeem-test.local`;
  createdUserEmails.push(betaStaffEmail);
  const betaStaffRes = await apiCall('POST', '/api/staff', {
    token: betaToken,
    body: {
      fullName: 'ممرضة بيتا',
      email: betaStaffEmail,
      password: 'NurseBetaPassword#2026',
      primaryRole: 'NURSE',
      branchId: betaBranchId,
    },
  });
  assert.equal(betaStaffRes.status, 201);
  const betaStaffId = betaStaffRes.data.staffMember.id as number;

  // -------------------------------------------------------------------------
  // Seed Clinic Alpha entities & test COMPLETE CRUD lifecycles inside Alpha
  // -------------------------------------------------------------------------
  const alphaBranchRes = await apiCall('POST', '/api/branches', {
    token: alphaToken,
    body: { nameAr: 'فرع ألفا التجمع', nameEn: 'Alpha New Cairo', phone: '01011112222' },
  });
  assert.equal(alphaBranchRes.status, 201);
  const alphaSecBranchId = alphaBranchRes.data.branch.id as number;

  const alphaBranchUpd = await apiCall('PUT', `/api/branches/${alphaSecBranchId}`, {
    token: alphaToken,
    body: { managerName: 'د. طارق المدير' },
  });
  assert.equal(alphaBranchUpd.status, 200);
  assert.equal(alphaBranchUpd.data.branch.managerName, 'د. طارق المدير');

  // Cannot delete Main branch
  const delMainBranch = await apiCall('DELETE', `/api/branches/${alphaMainBranchId}`, { token: alphaToken });
  assert.equal(delMainBranch.status, 400);

  const alphaDocRes = await apiCall('POST', '/api/doctors', {
    token: alphaToken,
    body: {
      fullName: 'د. كريم ألفا',
      qualification: 'استشاري باطنة وأوعية',
      specialtyId: alphaSpecialtyId,
      branchId: alphaMainBranchId,
      phone: '01055554444',
      consultationFee: 500,
      revenueSharePercent: 40,
      leaveDay: 5,
    },
  });
  assert.equal(alphaDocRes.status, 201);
  const alphaDoctorId = alphaDocRes.data.doctor.id as number;

  const alphaDocUpd = await apiCall('PUT', `/api/doctors/${alphaDoctorId}`, {
    token: alphaToken,
    body: { consultationFee: 550 },
  });
  assert.equal(alphaDocUpd.status, 200);
  assert.equal(Number(alphaDocUpd.data.doctor.consultationFee), 550);

  const alphaPatRes = await apiCall('POST', '/api/patients', {
    token: alphaToken,
    body: {
      fullName: 'محمود مريض ألفا',
      gender: 'male',
      dateOfBirth: '1991-03-20',
      phone: '01033334444',
      bloodType: 'O+',
      chronicDiseases: 'Asthma',
      initialAllergy: 'Penicillin',
      emergencyContactName: 'أحمد أخو المريض',
      emergencyContactPhone: '01033335555',
    },
  });
  assert.equal(alphaPatRes.status, 201);
  const alphaPatientId = alphaPatRes.data.patient.id as number;

  const alphaPatUpd = await apiCall('PUT', `/api/patients/${alphaPatientId}`, {
    token: alphaToken,
    body: { address: 'القاهرة الجديدة - التجمع الخامس' },
  });
  assert.equal(alphaPatUpd.status, 200);
  assert.equal(alphaPatUpd.data.patient.address, 'القاهرة الجديدة - التجمع الخامس');

  // Verify attachment security: block HTML/SVG XSS attachments, allow safe PDF
  const badHtmlAttachment = await apiCall('POST', `/api/patients/${alphaPatientId}/attachments`, {
    token: alphaToken,
    body: {
      fileName: 'exploit.html',
      mimeType: 'text/html',
      contentDataUrl: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    },
  });
  assert.equal(badHtmlAttachment.status, 400);

  const safePdfAttachment = await apiCall('POST', `/api/patients/${alphaPatientId}/attachments`, {
    token: alphaToken,
    body: {
      fileName: 'cbc-report.pdf',
      mimeType: 'application/pdf',
      contentDataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
      fileSizeBytes: 1024,
    },
  });
  assert.equal(safePdfAttachment.status, 201);

  // -------------------------------------------------------------------------
  // EXHAUSTIVE ANTI-IDOR ATTACK MATRIX:
  // Clinic Alpha user attempts to access/mutate Clinic Beta data by changing
  // EVERY URL :id, EVERY JSON body FK ID, query tenantId, body tenantId & header!
  // -------------------------------------------------------------------------

  // A. Tenant Tampering in Header, Query & Body -> 403 CROSS_TENANT_FORBIDDEN
  const tamperHeader = await apiCall('GET', '/api/patients', {
    token: alphaToken,
    headers: { 'X-Tenant-Id': String(betaTenantId) },
  });
  assert.equal(tamperHeader.status, 403);
  assert.equal(tamperHeader.data.code, 'CROSS_TENANT_FORBIDDEN');

  const tamperQuery = await apiCall('GET', `/api/patients?tenantId=${betaTenantId}`, {
    token: alphaToken,
  });
  assert.equal(tamperQuery.status, 403);
  assert.equal(tamperQuery.data.code, 'CROSS_TENANT_FORBIDDEN');

  const tamperBody = await apiCall('POST', '/api/patients', {
    token: alphaToken,
    body: {
      tenantId: betaTenantId,
      fullName: 'محاولة حقن عيادة',
      gender: 'male',
      dateOfBirth: '1990-01-01',
      phone: '01000001111',
    },
  });
  assert.equal(tamperBody.status, 403);
  assert.equal(tamperBody.data.code, 'CROSS_TENANT_FORBIDDEN');

  // B. Malformed non-numeric :id params -> 400 Bad Request (never 500!)
  assert.equal((await apiCall('GET', '/api/patients/not-a-number/full', { token: alphaToken })).status, 400);
  assert.equal((await apiCall('PUT', '/api/emr/records/-42', { token: alphaToken, body: {} })).status, 400);

  // C. URL Path :id IDOR Attacks (Alpha token -> Beta record IDs) -> ALL MUST RETURN 404!
  const urlIdorChecks: Array<{ label: string; method: string; path: string; body?: unknown }> = [
    { label: 'GET Beta patient full profile', method: 'GET', path: `/api/patients/${betaPatientId}/full` },
    { label: 'PUT Beta patient', method: 'PUT', path: `/api/patients/${betaPatientId}`, body: { fullName: 'Hacked' } },
    { label: 'PATCH archive Beta patient', method: 'PATCH', path: `/api/patients/${betaPatientId}/archive`, body: { isArchived: true } },
    { label: 'DELETE Beta patient', method: 'DELETE', path: `/api/patients/${betaPatientId}` },
    { label: 'POST attachment to Beta patient', method: 'POST', path: `/api/patients/${betaPatientId}/attachments`, body: { fileName: 'a.pdf', mimeType: 'application/pdf' } },
    { label: 'PATCH Beta appointment', method: 'PATCH', path: `/api/appointments/${betaApptId}`, body: { status: 'CANCELLED' } },
    { label: 'DELETE Beta appointment', method: 'DELETE', path: `/api/appointments/${betaApptId}` },
    { label: 'PUT Beta doctor', method: 'PUT', path: `/api/doctors/${betaDoctorId}`, body: { fullName: 'Hacked Doc' } },
    { label: 'DELETE Beta doctor', method: 'DELETE', path: `/api/doctors/${betaDoctorId}` },
    { label: 'PUT Beta branch', method: 'PUT', path: `/api/branches/${betaBranchId}`, body: { nameAr: 'فرع مخترق' } },
    { label: 'DELETE Beta branch', method: 'DELETE', path: `/api/branches/${betaBranchId}` },
    { label: 'PUT Beta service', method: 'PUT', path: `/api/services/${betaServiceId}`, body: { price: 1 } },
    { label: 'DELETE Beta service', method: 'DELETE', path: `/api/services/${betaServiceId}` },
    { label: 'PATCH Beta staff', method: 'PATCH', path: `/api/staff/${betaStaffId}`, body: { isActive: false } },
    { label: 'DELETE Beta staff', method: 'DELETE', path: `/api/staff/${betaStaffId}` },
    { label: 'PATCH Beta owner', method: 'PATCH', path: `/api/staff/${betaOwnerId}`, body: { isActive: false } },
    { label: 'GET Beta EMR record', method: 'GET', path: `/api/emr/records/${betaRecordId}` },
    { label: 'PUT Beta EMR record', method: 'PUT', path: `/api/emr/records/${betaRecordId}`, body: { medicalNotes: 'Tampered' } },
    { label: 'PUT Beta supplier', method: 'PUT', path: `/api/pharmacy/suppliers/${betaSupplierId}`, body: { name: 'Tampered' } },
    { label: 'PUT Beta medication', method: 'PUT', path: `/api/pharmacy/medications/${betaMedId}`, body: { sellingPrice: 1 } },
    { label: 'DELETE Beta medication', method: 'DELETE', path: `/api/pharmacy/medications/${betaMedId}` },
    { label: 'POST dispense Beta prescription', method: 'POST', path: `/api/pharmacy/prescriptions/${betaRxId}/dispense` },
    { label: 'PATCH Beta lab result', method: 'PATCH', path: `/api/labs/orders/${betaLabOrderId}/result`, body: { orderType: 'LAB', status: 'COMPLETED', resultText: 'Fake' } },
    { label: 'PATCH Beta radiology result', method: 'PATCH', path: `/api/labs/orders/${betaRadOrderId}/result`, body: { orderType: 'RADIOLOGY', status: 'COMPLETED', resultText: 'Fake' } },
    { label: 'DELETE Beta lab order', method: 'DELETE', path: `/api/labs/orders/${betaLabOrderId}` },
    { label: 'DELETE Beta radiology order', method: 'DELETE', path: `/api/labs/orders/${betaRadOrderId}?orderType=RADIOLOGY` },
    { label: 'GET Beta invoice', method: 'GET', path: `/api/finance/invoices/${betaInvoiceId}` },
    { label: 'PATCH cancel Beta invoice', method: 'PATCH', path: `/api/finance/invoices/${betaInvoiceId}`, body: { status: 'CANCELLED' } },
    { label: 'DELETE Beta expense', method: 'DELETE', path: `/api/finance/expenses/${betaExpenseId}` },
  ];

  for (const check of urlIdorChecks) {
    const res = await apiCall(check.method, check.path, { token: alphaToken, body: check.body });
    assert.equal(
      res.status,
      404,
      `IDOR URL check failed [${check.label}]: expected 404, got ${res.status} (${JSON.stringify(res.data)})`,
    );
  }

  // D. Foreign-Key Body Injection Attacks (Alpha user injecting Beta's FK IDs into POST/PUT payloads) -> ALL MUST RETURN 404!
  const fkIdorChecks: Array<{ label: string; method: string; path: string; body: unknown }> = [
    {
      label: 'Book appointment with Beta patientId',
      method: 'POST',
      path: '/api/appointments',
      body: { patientId: betaPatientId, doctorId: alphaDoctorId, appointmentDate: '2026-12-29', startTime: '10:00' },
    },
    {
      label: 'Book appointment with Beta doctorId',
      method: 'POST',
      path: '/api/appointments',
      body: { patientId: alphaPatientId, doctorId: betaDoctorId, appointmentDate: '2026-12-29', startTime: '10:00' },
    },
    {
      label: 'Book appointment with Beta branchId',
      method: 'POST',
      path: '/api/appointments',
      body: {
        patientId: alphaPatientId,
        doctorId: alphaDoctorId,
        branchId: betaBranchId,
        appointmentDate: '2026-12-29',
        startTime: '10:00',
      },
    },
    {
      label: 'Book appointment with Beta specialtyId',
      method: 'POST',
      path: '/api/appointments',
      body: {
        patientId: alphaPatientId,
        doctorId: alphaDoctorId,
        specialtyId: betaSpecialtyId,
        appointmentDate: '2026-12-29',
        startTime: '10:00',
      },
    },
    {
      label: 'Create doctor with Beta branchId',
      method: 'POST',
      path: '/api/doctors',
      body: { fullName: 'د. تجربة', qualification: 'أخصائي', phone: '01012345678', branchId: betaBranchId },
    },
    {
      label: 'Create doctor with Beta specialtyId',
      method: 'POST',
      path: '/api/doctors',
      body: { fullName: 'د. تجربة', qualification: 'أخصائي', phone: '01012345678', specialtyId: betaSpecialtyId },
    },
    {
      label: 'Create service with Beta specialtyId',
      method: 'POST',
      path: '/api/services',
      body: { nameAr: 'خدمة اختبار', price: 300, durationMin: 20, specialtyId: betaSpecialtyId },
    },
    {
      label: 'Create staff with Beta branchId',
      method: 'POST',
      path: '/api/staff',
      body: {
        fullName: 'موظف فرع خارجي',
        email: `cross.branch.${ts}@hakeem-test.local`,
        password: 'Password1234!',
        primaryRole: 'RECEPTIONIST',
        branchId: betaBranchId,
      },
    },
    {
      label: 'Attach file to Alpha patient referencing Beta visitId',
      method: 'POST',
      path: `/api/patients/${alphaPatientId}/attachments`,
      body: { fileName: 'doc.pdf', mimeType: 'application/pdf', visitId: betaVisitId },
    },
    {
      label: 'Create EMR visit with Beta patientId',
      method: 'POST',
      path: '/api/emr/visits',
      body: { patientId: betaPatientId, doctorId: alphaDoctorId, chiefComplaint: 'سعال', diagnosisText: 'Bronchitis' },
    },
    {
      label: 'Create EMR visit with Beta appointmentId',
      method: 'POST',
      path: '/api/emr/visits',
      body: {
        patientId: alphaPatientId,
        doctorId: alphaDoctorId,
        appointmentId: betaApptId,
        chiefComplaint: 'سعال',
        diagnosisText: 'Bronchitis',
      },
    },
    {
      label: 'Create EMR visit with Beta medicationId in prescription',
      method: 'POST',
      path: '/api/emr/visits',
      body: {
        patientId: alphaPatientId,
        doctorId: alphaDoctorId,
        chiefComplaint: 'سعال',
        diagnosisText: 'Bronchitis',
        prescriptionItems: [
          {
            medicationId: betaMedId,
            medicationName: 'Injected Med',
            dosage: '1x',
            frequency: 'daily',
            duration: '5d',
          },
        ],
      },
    },
    {
      label: 'Create medication with Beta supplierId',
      method: 'POST',
      path: '/api/pharmacy/medications',
      body: {
        name: 'AlphaMed',
        activeIngredient: 'Paracetamol',
        category: 'مسكنات',
        supplierId: betaSupplierId,
        purchasePrice: 10,
        sellingPrice: 20,
      },
    },
    {
      label: 'Adjust stock on Beta medicationId (Cross-tenant stock injection test)',
      method: 'POST',
      path: '/api/pharmacy/stock-adjust',
      body: { medicationId: betaMedId, movementType: 'IN', quantity: 9999, reason: 'Stock Poisoning Attempt' },
    },
    {
      label: 'Create lab order with Beta patientId',
      method: 'POST',
      path: '/api/labs/orders',
      body: { orderType: 'LAB', patientId: betaPatientId, doctorId: alphaDoctorId, testName: 'CBC' },
    },
    {
      label: 'Create lab order with Beta visitId',
      method: 'POST',
      path: '/api/labs/orders',
      body: { orderType: 'LAB', patientId: alphaPatientId, doctorId: alphaDoctorId, visitId: betaVisitId, testName: 'CBC' },
    },
    {
      label: 'Create invoice with Beta patientId',
      method: 'POST',
      path: '/api/finance/invoices',
      body: {
        patientId: betaPatientId,
        items: [{ description: 'كشف', quantity: 1, unitPrice: 500 }],
      },
    },
    {
      label: 'Create invoice with Beta doctorId',
      method: 'POST',
      path: '/api/finance/invoices',
      body: {
        patientId: alphaPatientId,
        doctorId: betaDoctorId,
        items: [{ description: 'كشف', quantity: 1, unitPrice: 500 }],
      },
    },
    {
      label: 'Create invoice with Beta branchId',
      method: 'POST',
      path: '/api/finance/invoices',
      body: {
        patientId: alphaPatientId,
        branchId: betaBranchId,
        items: [{ description: 'كشف', quantity: 1, unitPrice: 500 }],
      },
    },
    {
      label: 'Record payment on Beta invoiceId',
      method: 'POST',
      path: '/api/finance/payments',
      body: { invoiceId: betaInvoiceId, amount: 100, paymentMethod: 'CASH', idempotencyKey: `idem-attack-${ts}` },
    },
    {
      label: 'Create expense with Beta branchId',
      method: 'POST',
      path: '/api/finance/expenses',
      body: { title: 'مصروف', category: 'RENT', amount: 500, branchId: betaBranchId },
    },
    {
      label: 'AI Assistant chat referencing Beta patientId',
      method: 'POST',
      path: '/api/ai/chat',
      body: { prompt: 'لخص حالة هذا المريض', contextType: 'CLINICAL_SUMMARY', patientId: betaPatientId },
    },
  ];

  for (const check of fkIdorChecks) {
    const res = await apiCall(check.method, check.path, { token: alphaToken, body: check.body });
    assert.equal(
      res.status,
      404,
      `IDOR FK check failed [${check.label}]: expected 404, got ${res.status} (${JSON.stringify(res.data)})`,
    );
  }

  // Verify Clinic Beta's records & stock were 100% UNCHANGED by Alpha's 50+ tampering requests!
  const betaCheckPat = await apiCall('GET', `/api/patients/${betaPatientId}/full`, { token: betaToken });
  assert.equal(betaCheckPat.status, 200);
  assert.equal(betaCheckPat.data.patient.fullName, 'سعيد مريض بيتا السري');
  assert.equal(betaCheckPat.data.patient.isArchived, false);

  const betaCheckPharm = await apiCall('GET', '/api/pharmacy/overview', { token: betaToken });
  const betaMedAfter = betaCheckPharm.data.medications.find((m: any) => m.id === betaMedId);
  assert.equal(betaMedAfter.quantityAvailable, 40, 'Beta medication stock must remain untouched at 40');
  assert.equal(betaCheckPharm.data.prescriptions[0].status, 'ISSUED', 'Beta prescription must still be ISSUED');

  const betaCheckInv = await apiCall('GET', `/api/finance/invoices/${betaInvoiceId}`, { token: betaToken });
  assert.equal(betaCheckInv.status, 200);
  assert.equal(betaCheckInv.data.invoice.status, 'UNPAID');

  // Verify list isolation: Alpha GET /api/patients never includes Beta patients
  const alphaPatientsList = await apiCall('GET', '/api/patients', { token: alphaToken });
  assert.equal(alphaPatientsList.data.patients.every((p: any) => p.tenantId === alphaTenantId), true);
  assert.equal(alphaPatientsList.data.patients.some((p: any) => p.id === betaPatientId), false);

  // -------------------------------------------------------------------------
  // Complete Remaining CRUD Flows Inside Clinic Alpha (Appointments, EMR, Pharmacy, Labs, Finance)
  // -------------------------------------------------------------------------
  const alphaAppt1 = await apiCall('POST', '/api/appointments', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      branchId: alphaMainBranchId,
      specialtyId: alphaSpecialtyId,
      appointmentDate: '2026-12-28',
      startTime: '12:00',
      durationMin: 30,
    },
  });
  assert.equal(alphaAppt1.status, 201);
  const alphaApptId = alphaAppt1.data.appointment.id as number;

  // Double-booking overlap at 12:15 must return 409 DOUBLE_BOOKING
  const alphaOverlap = await apiCall('POST', '/api/appointments', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      appointmentDate: '2026-12-28',
      startTime: '12:15',
      durationMin: 20,
    },
  });
  assert.equal(alphaOverlap.status, 409);
  assert.equal(alphaOverlap.data.code, 'DOUBLE_BOOKING');

  // Create Medication + Stock Adjust + EMR Visit + Dispense Prescription
  const alphaMed = await apiCall('POST', '/api/pharmacy/medications', {
    token: alphaToken,
    body: {
      name: 'AlphaVent Inhaler',
      activeIngredient: 'Salbutamol',
      category: 'الجهاز التنفسي',
      purchasePrice: 90,
      sellingPrice: 140,
      reorderLevel: 10,
      initialQuantity: 25,
    },
  });
  assert.equal(alphaMed.status, 201);
  const alphaMedId = alphaMed.data.medication.id as number;

  const alphaStockAdj = await apiCall('POST', '/api/pharmacy/stock-adjust', {
    token: alphaToken,
    body: { medicationId: alphaMedId, movementType: 'IN', quantity: 5, reason: 'توريد إضافي' },
  });
  assert.equal(alphaStockAdj.status, 200); // Total now 30

  const alphaVisit = await apiCall('POST', '/api/emr/visits', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      appointmentId: alphaApptId,
      chiefComplaint: 'ضيق تنفس موسمي',
      diagnosisText: 'Mild Bronchial Asthma',
      treatmentPlan: 'بخاخ موسع للشعب عند اللزوم',
      vitals: { bloodPressure: '118/76', heartRate: 72, weightKg: 75, heightCm: 175 },
      prescriptionItems: [
        {
          medicationId: alphaMedId,
          medicationName: 'AlphaVent Inhaler',
          dosage: 'بختان',
          frequency: 'عند اللزوم',
          duration: '14 يوماً',
          quantityToDispense: 3,
        },
      ],
    },
  });
  assert.equal(alphaVisit.status, 201);
  const alphaRecordId = alphaVisit.data.record.id as number;

  // Update EMR record and confirm changeHistoryJson audit entry
  const alphaRecUpd = await apiCall('PUT', `/api/emr/records/${alphaRecordId}`, {
    token: alphaToken,
    body: { followUpNotes: 'مراجعة بعد أسبوعين', editSummary: 'إضافة توصية المتابعة' },
  });
  assert.equal(alphaRecUpd.status, 200);
  assert.equal(alphaRecUpd.data.record.changeHistoryJson.length, 2);

  // Dispense Alpha prescription and verify inventory decremented 30 -> 27
  const alphaPharm1 = await apiCall('GET', '/api/pharmacy/overview', { token: alphaToken });
  const alphaRxId = alphaPharm1.data.prescriptions[0].id as number;
  const dispenseRes = await apiCall('POST', `/api/pharmacy/prescriptions/${alphaRxId}/dispense`, {
    token: alphaToken,
  });
  assert.equal(dispenseRes.status, 200);
  // Second dispense attempt fails with 400
  assert.equal(
    (await apiCall('POST', `/api/pharmacy/prescriptions/${alphaRxId}/dispense`, { token: alphaToken })).status,
    400,
  );
  const alphaPharm2 = await apiCall('GET', '/api/pharmacy/overview', { token: alphaToken });
  assert.equal(alphaPharm2.data.medications.find((m: any) => m.id === alphaMedId).quantityAvailable, 27);

  // Finance Invoice + Atomic Idempotent Payment + Commission Accrual
  const alphaInv = await apiCall('POST', '/api/finance/invoices', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      branchId: alphaMainBranchId,
      discountAmount: 50,
      initialPaidAmount: 200,
      items: [{ description: 'كشف استشاري + جلسة استنشاق', quantity: 1, unitPrice: 550 }],
    },
  });
  assert.equal(alphaInv.status, 201);
  const alphaInvId = alphaInv.data.invoice.id as number;
  assert.equal(alphaInv.data.invoice.status, 'PARTIAL');
  assert.equal(Number(alphaInv.data.invoice.remainingAmount), 300);

  const idemKey = `alpha-pay-${ts}`;
  const pay1 = await apiCall('POST', '/api/finance/payments', {
    token: alphaToken,
    body: { invoiceId: alphaInvId, amount: 300, paymentMethod: 'CARD', idempotencyKey: idemKey },
  });
  assert.equal(pay1.status, 201);
  assert.equal(pay1.data.invoice.status, 'PAID');
  assert.equal(Number(pay1.data.invoice.remainingAmount), 0);

  // Duplicate idempotencyKey submission is rejected with 400
  const payDup = await apiCall('POST', '/api/finance/payments', {
    token: alphaToken,
    body: { invoiceId: alphaInvId, amount: 300, paymentMethod: 'CARD', idempotencyKey: idemKey },
  });
  assert.equal(payDup.status, 400);

  // -------------------------------------------------------------------------
  // 3. RBAC LEAST-PRIVILEGE, ANTI-ESCALATION & SESSION REVOCATION MATRIX
  // -------------------------------------------------------------------------
  const managerEmail = `alpha.manager.${ts}@hakeem-test.local`;
  const accountantEmail = `alpha.accountant.${ts}@hakeem-test.local`;
  const receptionEmail = `alpha.reception.${ts}@hakeem-test.local`;
  const doctorStaffEmail = `alpha.doctor.${ts}@hakeem-test.local`;
  createdUserEmails.push(managerEmail, accountantEmail, receptionEmail, doctorStaffEmail);

  for (const s of [
    { fullName: 'مدير ألفا', email: managerEmail, primaryRole: 'CLINIC_MANAGER' },
    { fullName: 'محاسب ألفا', email: accountantEmail, primaryRole: 'ACCOUNTANT' },
    { fullName: 'استقبال ألفا', email: receptionEmail, primaryRole: 'RECEPTIONIST' },
    { fullName: 'طبيب ألفا', email: doctorStaffEmail, primaryRole: 'DOCTOR' },
  ]) {
    const r = await apiCall('POST', '/api/staff', {
      token: alphaToken,
      body: { ...s, password: 'StaffPassword#2026', branchId: alphaMainBranchId },
    });
    assert.equal(r.status, 201);
  }

  const loginStaff = async (email: string) => {
    const r = await apiCall('POST', '/api/auth/login', {
      body: { email, password: 'StaffPassword#2026' },
    });
    assert.equal(r.status, 200);
    return { token: r.data.sessionToken as string, userId: r.data.user.id as number };
  };

  const managerAuth = await loginStaff(managerEmail);
  const accountantAuth = await loginStaff(accountantEmail);
  const receptionAuth = await loginStaff(receptionEmail);
  const doctorAuth = await loginStaff(doctorStaffEmail);

  // Anti-Escalation 1: CLINIC_OWNER & CLINIC_MANAGER cannot assign 'super_admin:manage'
  const escSuper = await apiCall('POST', '/api/staff', {
    token: alphaToken,
    body: {
      fullName: 'محاولة تصعيد',
      email: `esc1.${ts}@hakeem-test.local`,
      password: 'StaffPassword#2026',
      primaryRole: 'CLINIC_MANAGER',
      customPermissions: ['super_admin:manage'],
    },
  });
  assert.equal(escSuper.status, 403);
  assert.equal(escSuper.data.code, 'PRIVILEGE_ESCALATION_FORBIDDEN');

  // Anti-Escalation 2: CLINIC_MANAGER (who lacks emr:read) cannot grant emr:read to another staff account
  const escEmr = await apiCall('POST', '/api/staff', {
    token: managerAuth.token,
    body: {
      fullName: 'محاولة تصعيد طبي',
      email: `esc2.${ts}@hakeem-test.local`,
      password: 'StaffPassword#2026',
      primaryRole: 'RECEPTIONIST',
      customPermissions: ['emr:read'],
    },
  });
  assert.equal(escEmr.status, 403);
  assert.equal(escEmr.data.code, 'PRIVILEGE_ESCALATION_FORBIDDEN');

  // Clinical Confidentiality: ACCOUNTANT viewing patient full profile gets billing data ONLY — zero clinical EMR/Rx/Labs/Allergies/Attachments!
  const accPatFull = await apiCall('GET', `/api/patients/${alphaPatientId}/full`, {
    token: accountantAuth.token,
  });
  assert.equal(accPatFull.status, 200);
  assert.equal(accPatFull.data.emrRestricted, true);
  assert.equal(accPatFull.data.visits.length, 0);
  assert.equal(accPatFull.data.records.length, 0);
  assert.equal(accPatFull.data.prescriptions.length, 0);
  assert.equal(accPatFull.data.labOrders.length, 0);
  assert.equal(accPatFull.data.allergies.length, 0);
  assert.equal(accPatFull.data.attachments.length, 0);
  assert.equal(accPatFull.data.patient.chronicDiseases, null);
  assert.equal(accPatFull.data.invoices.length, 1); // Accountant CAN see billing invoices

  // ACCOUNTANT & RECEPTIONIST blocked from direct EMR endpoints & clinical AI context
  assert.equal((await apiCall('GET', `/api/emr/records/${alphaRecordId}`, { token: accountantAuth.token })).status, 403);
  assert.equal((await apiCall('PUT', `/api/emr/records/${alphaRecordId}`, { token: receptionAuth.token, body: {} })).status, 403);
  assert.equal(
    (
      await apiCall('POST', '/api/ai/chat', {
        token: accountantAuth.token,
        body: { prompt: 'اعرض التشخيص', contextType: 'CLINICAL_SUMMARY', patientId: alphaPatientId },
      })
    ).status,
    403,
  );

  // DOCTOR can read EMR & full clinical data, but is blocked from Finance endpoints (403)
  const docPatFull = await apiCall('GET', `/api/patients/${alphaPatientId}/full`, { token: doctorAuth.token });
  assert.equal(docPatFull.status, 200);
  assert.equal(docPatFull.data.emrRestricted, false);
  assert.equal(docPatFull.data.records.length, 1);
  assert.equal(docPatFull.data.allergies.length, 1);
  assert.equal(docPatFull.data.invoices.length, 0); // Finance restricted for Doctor
  assert.equal((await apiCall('GET', '/api/finance/overview', { token: doctorAuth.token })).status, 403);

  // RECEPTIONIST reading /api/directory sees redacted revenueSharePercent ('0')
  const recDir = await apiCall('GET', '/api/directory', { token: receptionAuth.token });
  assert.equal(recDir.status, 200);
  assert.equal(recDir.data.doctors[0].revenueSharePercent, '0');

  // User-scoped notifications: private notification for Doctor does not leak to Accountant
  await db.insert(notifications).values({
    tenantId: alphaTenantId,
    userId: doctorAuth.userId,
    type: 'LAB_READY',
    title: 'نتيجة تحليل خاصة بالطبيب',
    message: 'سرية للطبيب المعالج فقط',
  });
  const accNotifs = await apiCall('GET', '/api/notifications', { token: accountantAuth.token });
  const docNotifs = await apiCall('GET', '/api/notifications', { token: doctorAuth.token });
  assert.equal(accNotifs.data.notifications.some((n: any) => n.title === 'نتيجة تحليل خاصة بالطبيب'), false);
  assert.equal(docNotifs.data.notifications.some((n: any) => n.title === 'نتيجة تحليل خاصة بالطبيب'), true);

  // Super Admin boundary check
  assert.equal((await apiCall('GET', '/api/super-admin/overview', { token: alphaToken })).status, 403);
  const superDemo = await apiCall('POST', '/api/auth/demo-login', { body: { role: 'SUPER_ADMIN' } });
  assert.equal(superDemo.status, 200);
  const superOverview = await apiCall('GET', '/api/super-admin/overview', {
    token: superDemo.data.sessionToken,
  });
  assert.equal(superOverview.status, 200);
  // Super Admin CAN inspect Clinic Beta via X-Tenant-Id
  const superInspectBeta = await apiCall('GET', '/api/patients', {
    token: superDemo.data.sessionToken,
    headers: { 'X-Tenant-Id': String(betaTenantId) },
  });
  assert.equal(superInspectBeta.status, 200);
  assert.equal(superInspectBeta.data.patients[0].id, betaPatientId);

  // Immediate Session Revocation upon Staff Deletion
  const delAccountant = await apiCall('DELETE', `/api/staff/${accountantAuth.userId}`, { token: alphaToken });
  assert.equal(delAccountant.status, 200);
  // Existing Bearer token is immediately rejected with 401
  assert.equal((await apiCall('GET', '/api/dashboard', { token: accountantAuth.token })).status, 401);
  // Re-login with password is rejected with 403
  assert.equal(
    (await apiCall('POST', '/api/auth/login', { body: { email: accountantEmail, password: 'StaffPassword#2026' } }))
      .status,
    403,
  );

  // Delete remaining CRUD test entities in Clinic Alpha (branch, appointment, patient)
  assert.equal((await apiCall('DELETE', `/api/branches/${alphaSecBranchId}`, { token: alphaToken })).status, 200);
  assert.equal((await apiCall('DELETE', `/api/appointments/${alphaApptId}`, { token: alphaToken })).status, 200);
  assert.equal((await apiCall('DELETE', `/api/patients/${alphaPatientId}`, { token: alphaToken })).status, 200);
  assert.equal((await apiCall('GET', `/api/patients/${alphaPatientId}/full`, { token: alphaToken })).status, 404);
});
