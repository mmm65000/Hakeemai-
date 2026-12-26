import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertTenantOwnership,
  calculateAge,
  calculateBmi,
  classifyBmi,
  computeInvoiceTotals,
  formatAllergySeverityAr,
  formatCommissionStatusAr,
  formatExpenseCategoryAr,
  formatInvoiceStatusAr,
  formatLabStatusAr,
  hasAppointmentOverlap,
  hasPermission,
  resolveUserPermissions,
  sanitizePatientContextForAi,
  validateAssignableCustomPermissions,
  validateDoctorScheduleWindow,
} from './clinicalLogic';

test('calculateAge computes accurate patient age before and after birthday', () => {
  const ref = new Date('2026-12-26T00:00:00Z');
  assert.equal(calculateAge('1990-05-15', ref), 36);
  assert.equal(calculateAge('1990-12-30', ref), 35);
});

test('calculateBmi and classifyBmi compute clinical BMI accurately', () => {
  const bmi = calculateBmi(78, 175);
  assert.equal(bmi, 25.5);
  assert.equal(classifyBmi(bmi).code, 'OVERWEIGHT');
  assert.equal(classifyBmi(calculateBmi(65, 175)).code, 'NORMAL');
  assert.equal(calculateBmi(0, 175), null);
});

test('hasAppointmentOverlap prevents double-booking and ignores cancelled/waitlist slots', () => {
  const existing = [
    { id: 1, startTime: '10:00', durationMin: 30, status: 'CONFIRMED' },
    { id: 2, startTime: '11:00', durationMin: 20, status: 'CANCELLED' },
    { id: 3, startTime: '12:00', durationMin: 20, status: 'PENDING', isWaitlist: true },
  ];

  assert.equal(hasAppointmentOverlap(existing, '10:15', 20), true);
  assert.equal(hasAppointmentOverlap(existing, '09:45', 20), true);
  assert.equal(hasAppointmentOverlap(existing, '10:30', 20), false);
  assert.equal(hasAppointmentOverlap(existing, '11:00', 20), false);
  assert.equal(hasAppointmentOverlap(existing, '12:00', 20), false);
  assert.equal(hasAppointmentOverlap(existing, '10:05', 25, 1), false);
});

test('validateDoctorScheduleWindow enforces working hours and leave days', () => {
  assert.equal(
    validateDoctorScheduleWindow({ startTime: '09:00', endTime: '17:00', isLeaveDay: true }, '10:00', 20).allowed,
    false,
  );
  assert.equal(
    validateDoctorScheduleWindow({ startTime: '09:00', endTime: '17:00', isLeaveDay: false }, '16:50', 20).allowed,
    false,
  );
  assert.equal(
    validateDoctorScheduleWindow({ startTime: '09:00', endTime: '17:00', isLeaveDay: false }, '16:30', 30).allowed,
    true,
  );
});

test('computeInvoiceTotals calculates subtotal, discount, and tax accurately', () => {
  const totals = computeInvoiceTotals(
    [
      { quantity: 1, unitPrice: 500 },
      { quantity: 2, unitPrice: 150 },
    ],
    100,
    14,
  );
  assert.equal(totals.subtotal, 800);
  assert.equal(totals.discountAmount, 100);
  assert.equal(totals.taxAmount, 98);
  assert.equal(totals.totalAmount, 798);
});

test('RBAC permission enforcement isolates clinical EMR from accountant and receptionist', () => {
  assert.equal(hasPermission('DOCTOR', 'emr:read'), true);
  assert.equal(hasPermission('DOCTOR', 'emr:write'), true);
  assert.equal(hasPermission('ACCOUNTANT', 'finance:write'), true);
  assert.equal(hasPermission('ACCOUNTANT', 'emr:read'), false);
  assert.equal(hasPermission('RECEPTIONIST', 'appointments:write'), true);
  assert.equal(hasPermission('RECEPTIONIST', 'emr:read'), false);
  assert.equal(hasPermission('SUPER_ADMIN', 'super_admin:manage'), true);
});

test('Anti-escalation guards block super_admin:manage and out-of-scope custom permissions', () => {
  // Non-super-admin cannot resolve super_admin:manage even if injected in customPermissionsJson
  const resolved = resolveUserPermissions('CLINIC_MANAGER', ['super_admin:manage', 'unknown:perm']);
  assert.equal(resolved.includes('super_admin:manage'), false);
  assert.equal(hasPermission('CLINIC_OWNER', 'super_admin:manage', ['super_admin:manage']), false);

  // CLINIC_MANAGER cannot grant emr:read or super_admin:manage
  assert.equal(
    validateAssignableCustomPermissions('CLINIC_MANAGER', null, ['super_admin:manage']).valid,
    false,
  );
  assert.equal(
    validateAssignableCustomPermissions('CLINIC_MANAGER', null, ['emr:read']).valid,
    false,
  );
  // CLINIC_OWNER can grant emr:read (since owner possesses emr:read), but never super_admin:manage
  assert.equal(
    validateAssignableCustomPermissions('CLINIC_OWNER', null, ['emr:read', 'reports:read']).valid,
    true,
  );
  assert.equal(
    validateAssignableCustomPermissions('CLINIC_OWNER', null, ['super_admin:manage']).valid,
    false,
  );
});

test('Tenant isolation check rejects cross-clinic access', () => {
  assert.equal(assertTenantOwnership(101, 101), true);
  assert.equal(assertTenantOwnership(102, 101), false);
  assert.equal(assertTenantOwnership(null, 101), false);
});

test('sanitizePatientContextForAi strips PII and preserves clinical data', () => {
  const payload = sanitizePatientContextForAi({
    mrn: 'MRN-2026-001',
    gender: 'male',
    age: 45,
    bloodType: 'O+',
    chronicDiseases: 'Hypertension',
    currentMedications: 'Amlodipine 5mg',
    allergies: ['Penicillin'],
    recentVisits: [{ date: '2026-12-20', chiefComplaint: 'Headache', diagnosis: 'Essential Hypertension' }],
    recentLabs: [{ testName: 'HbA1c', status: 'COMPLETED', resultSummary: '5.6%' }],
  });
  assert.equal(payload.includes('MRN-2026-001'), true);
  assert.equal(payload.includes('Hypertension'), true);
  assert.equal(payload.includes('phone'), false);
  assert.equal(payload.includes('nationalId'), false);
});

test('Arabic clinical and financial status formatters map database codes cleanly', () => {
  assert.equal(formatInvoiceStatusAr('PAID'), 'مسددة بالكامل');
  assert.equal(formatInvoiceStatusAr('PARTIAL'), 'مسددة جزئياً');
  assert.equal(formatInvoiceStatusAr('UNPAID'), 'غير مسددة');
  assert.equal(formatLabStatusAr('COMPLETED'), 'مكتمل');
  assert.equal(formatLabStatusAr('REVIEWED'), 'تمت مراجعة الطبيب');
  assert.equal(formatExpenseCategoryAr('SALARIES'), 'رواتب وأجور');
  assert.equal(formatCommissionStatusAr('ACCRUED'), 'مستحقة للصرف');
  assert.equal(formatAllergySeverityAr('HIGH'), 'عالية الخطورة');
});
