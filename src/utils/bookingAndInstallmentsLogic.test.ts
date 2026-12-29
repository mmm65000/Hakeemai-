import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceWhatsAppMessage,
  buildPrescriptionWhatsAppMessage,
  buildQueueConfirmationWhatsAppMessage,
  buildWhatsAppUrl,
  computeAvailablePublicSlots,
  computeSmartQueueEstimate,
  formatQueueTicketCode,
  generateInstallmentSchedule,
  matchesTrackingPhone,
  normalizeWhatsAppPhone,
  resolveInstallmentDisplayStatus,
} from './bookingAndInstallmentsLogic';

test('formatQueueTicketCode pads queue numbers cleanly', () => {
  assert.equal(formatQueueTicketCode(1), 'Q-001');
  assert.equal(formatQueueTicketCode(14), 'Q-014');
  assert.equal(formatQueueTicketCode(125), 'Q-125');
});

test('computeSmartQueueEstimate calculates patientsAhead and wait minutes accurately', () => {
  const est = computeSmartQueueEstimate({
    queueNumber: 5,
    completedOrCancelledBeforeCount: 2,
    avgSlotDurationMin: 20,
  });
  assert.equal(est.queueCode, 'Q-005');
  assert.equal(est.patientsAhead, 2);
  assert.equal(est.estimatedWaitMinutes, 40);
});

test('computeAvailablePublicSlots excludes overlapping occupied slots and respects leave days', () => {
  const leaveSlots = computeAvailablePublicSlots({
    schedule: {
      startTime: '10:00',
      endTime: '12:00',
      slotDurationMin: 30,
      isLeaveDay: true,
    },
    occupied: [],
  });
  assert.deepEqual(leaveSlots, []);

  const slots = computeAvailablePublicSlots({
    schedule: {
      startTime: '10:00',
      endTime: '12:00',
      slotDurationMin: 30,
      isLeaveDay: false,
    },
    occupied: [{ startTime: '10:30', durationMin: 30 }],
  });
  assert.deepEqual(slots, ['10:00', '11:00', '11:30']);
});

test('generateInstallmentSchedule distributes remaining balance with exact cent accuracy', () => {
  const plan = generateInstallmentSchedule({
    remainingAmount: 1000,
    count: 3,
    firstDueDate: '2026-05-01',
    intervalDays: 30,
    titlePrefix: 'تقويم الأسنان',
  });
  assert.equal(plan.length, 3);
  assert.equal(plan[0].amount, 333.33);
  assert.equal(plan[1].amount, 333.33);
  assert.equal(plan[2].amount, 333.34);
  assert.equal(
    Number(plan.reduce((acc, r) => acc + r.amount, 0).toFixed(2)),
    1000,
  );
  assert.equal(plan[0].dueDate, '2026-05-01');
  assert.equal(plan[1].dueDate, '2026-05-31');
  assert.equal(plan[2].dueDate, '2026-06-30');
});

test('resolveInstallmentDisplayStatus flags unpaid past-due installments as OVERDUE', () => {
  assert.equal(resolveInstallmentDisplayStatus('UPCOMING', '2026-03-10', '2026-04-01'), 'OVERDUE');
  assert.equal(resolveInstallmentDisplayStatus('PAID', '2026-03-10', '2026-04-01'), 'PAID');
  assert.equal(resolveInstallmentDisplayStatus('UPCOMING', '2026-05-10', '2026-04-01'), 'UPCOMING');
});

test('normalizeWhatsAppPhone and matchesTrackingPhone handle Egyptian, Gulf, and international formats', () => {
  assert.equal(normalizeWhatsAppPhone('01090001101', 'EGP'), '201090001101');
  assert.equal(normalizeWhatsAppPhone('0551234567', 'SAR'), '966551234567');
  assert.equal(normalizeWhatsAppPhone('0501234567', 'AED'), '971501234567');
  assert.equal(normalizeWhatsAppPhone('+20 109 000 1101', 'EGP'), '201090001101');

  assert.equal(matchesTrackingPhone('01090001101', '1101'), true);
  assert.equal(matchesTrackingPhone('01090001101', '01090001101'), true);
  assert.equal(matchesTrackingPhone('01090001101', '9999'), false);
});

test('WhatsApp message and URL builders produce structured clinical summaries', () => {
  const invMsg = buildInvoiceWhatsAppMessage({
    clinicName: 'مركز حكيم',
    patientName: 'هدى النجار',
    invoiceNumber: 'INV-2026-0002',
    totalAmountFormatted: '850 ج.م',
    paidAmountFormatted: '350 ج.م',
    remainingAmountFormatted: '500 ج.م',
    statusLabelAr: 'مدفوعة جزئياً',
    upcomingInstallments: [
      { title: 'القسط 1', dueDate: '2026-06-01', amountFormatted: '250 ج.م' },
    ],
  });
  assert.ok(invMsg.includes('INV-2026-0002'));
  assert.ok(invMsg.includes('القسط 1'));

  const rxMsg = buildPrescriptionWhatsAppMessage({
    clinicName: 'مركز حكيم',
    patientName: 'محمود الكيلاني',
    doctorName: 'د. طارق المنصوري',
    prescriptionId: 12,
    items: [
      {
        medicationName: 'Concor',
        concentration: '5 mg',
        dosage: 'قرص واحد',
        frequency: 'يومياً صباحاً',
        duration: '30 يوماً',
      },
    ],
    generalInstructions: 'قياس الضغط يومياً',
  });
  assert.ok(rxMsg.includes('Concor (5 mg)'));

  const qMsg = buildQueueConfirmationWhatsAppMessage({
    clinicName: 'مركز حكيم',
    patientName: 'سليم فؤاد',
    doctorName: 'د. ليلى الفايد',
    appointmentDate: '2026-12-29',
    startTime: '11:00',
    queueCode: 'Q-003',
    trackingCode: 'HKM-2612-ABCD',
  });
  const waUrl = buildWhatsAppUrl('01090001101', qMsg, 'EGP');
  assert.ok(waUrl.startsWith('https://wa.me/201090001101?text='));
});
