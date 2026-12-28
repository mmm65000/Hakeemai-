import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCardiologyHemodynamicsAndEcg,
  evaluateDermatologyAbcdeLesion,
  evaluateInternalMedicineLabsAndRxSafety,
  evaluateLongitudinalStudyComparison,
  evaluateOphthalmologyAndOrthopedicsMetrics,
  issueSignedMedicalImageToken,
  verifySignedMedicalImageToken,
} from './specialtyClinicalCalculators';

test('HMAC signed temporary medical image token issues, verifies, and blocks tampering or expiry', () => {
  const secret = 'test-signing-secret-key-for-medical-images-2026';
  const nowMs = 1_760_000_000_000;

  const issued = issueSignedMedicalImageToken({
    tenantId: 12,
    imageId: 44,
    patientId: 109,
    ttlSeconds: 300,
    nowMs,
    secretOverride: secret,
  });

  assert.equal(issued.ttlSeconds, 300);

  // Valid within TTL
  const verified = verifySignedMedicalImageToken(issued.token, {
    nowMs: nowMs + 120_000,
    secretOverride: secret,
  });
  assert.equal(verified.valid, true);
  if (verified.valid) {
    assert.equal(verified.payload.tenantId, 12);
    assert.equal(verified.payload.imageId, 44);
    assert.equal(verified.payload.patientId, 109);
  }

  // Expired after TTL
  const expired = verifySignedMedicalImageToken(issued.token, {
    nowMs: nowMs + 301_000,
    secretOverride: secret,
  });
  assert.equal(expired.valid, false);
  if (!expired.valid) {
    assert.equal(expired.reason, 'EXPIRED');
  }

  // Tampered payload (attempting IDOR to imageId 45)
  const [, sigPart] = issued.token.split('.');
  const forgedPayloadB64 = Buffer.from(
    JSON.stringify({ t: 12, i: 45, p: 109, exp: nowMs + 300_000 }),
    'utf8',
  ).toString('base64url');
  const tampered = verifySignedMedicalImageToken(`${forgedPayloadB64}.${sigPart}`, {
    nowMs: nowMs + 10_000,
    secretOverride: secret,
  });
  assert.equal(tampered.valid, false);
  if (!tampered.valid) {
    assert.equal(tampered.reason, 'INVALID_SIGNATURE');
  }
});

test('longitudinal study comparison blocks cross-tenant and cross-patient study mixing', () => {
  const baseStudy = {
    id: 1,
    tenantId: 7,
    patientId: 101,
    modality: 'DERMOSCOPY',
    studyTitle: 'Baseline Shoulder Nevus',
    studyDate: '2026-01-10T10:00:00.000Z',
    qualityStatus: 'CLINICAL_GRADE',
    annotationsCount: 1,
    primaryMeasurementMm: 4.0,
  };

  // Cross-tenant blocked
  const crossTenant = evaluateLongitudinalStudyComparison(baseStudy, {
    ...baseStudy,
    id: 2,
    tenantId: 8,
  });
  assert.equal(crossTenant.allowed, false);
  assert.equal(crossTenant.errorCode, 'CROSS_TENANT_BLOCKED');

  // Cross-patient blocked (anti-patient-mixing safety invariant)
  const crossPatient = evaluateLongitudinalStudyComparison(baseStudy, {
    ...baseStudy,
    id: 3,
    patientId: 202,
  });
  assert.equal(crossPatient.allowed, false);
  assert.equal(crossPatient.errorCode, 'CROSS_PATIENT_BLOCKED');

  // Valid same-patient follow-up calculates elapsed days and measurement delta
  const followUp = evaluateLongitudinalStudyComparison(baseStudy, {
    ...baseStudy,
    id: 4,
    studyDate: '2026-04-10T10:00:00.000Z',
    annotationsCount: 2,
    primaryMeasurementMm: 5.4,
  });
  assert.equal(followUp.allowed, true);
  assert.equal(followUp.daysBetween, 90);
  assert.equal(followUp.measurementDeltaMm, 1.4);
  assert.equal(followUp.chronologicalOrder, 'A_OLDER_THAN_B');
});

test('Dermatology ABCDE lesion calculator tracks diameter delta and documentation tier', () => {
  const benign = evaluateDermatologyAbcdeLesion({
    asymmetry: false,
    borderIrregular: false,
    colorVariation: false,
    diameterMm: 3.8,
    previousDiameterMm: 3.7,
    evolvingSymptoms: false,
  });
  assert.equal(benign.criteriaCount, 0);
  assert.equal(benign.documentationTier, 'ROUTINE_DOCUMENTATION');

  const highPriority = evaluateDermatologyAbcdeLesion({
    asymmetry: true,
    borderIrregular: true,
    colorVariation: false,
    diameterMm: 6.4,
    previousDiameterMm: 4.8,
    evolvingSymptoms: false,
  });
  assert.equal(highPriority.diameterExceeds6Mm, true);
  assert.equal(highPriority.diameterDeltaMm, 1.6);
  assert.equal(highPriority.criteriaCount, 4); // A, B, D (>=6mm), E (delta >= 1.0mm)
  assert.equal(highPriority.documentationTier, 'URGENT_SPECIALIST_BIOPSY_REVIEW');
});

test('Cardiology ECG QTc Bazett & Echo LVEF delta flags prolonged QTc and LVEF drop', () => {
  const cardio = evaluateCardiologyHemodynamicsAndEcg({
    heartRateBpm: 75,
    qtIntervalMs: 460,
    qrsDurationMs: 128,
    patientGender: 'male',
    systolicBp: 152,
    diastolicBp: 94,
    lvefPercent: 44,
    previousLvefPercent: 52,
  });

  assert.equal(cardio.qtcBazettMs >= 500, true);
  assert.equal(cardio.qtcStatus, 'HIGH_RISK_PROLONGED');
  assert.equal(cardio.bpStage, 'STAGE_2_UNCONTROLLED');
  assert.equal(cardio.lvefCategory, 'MILDLY_REDUCED');
  assert.equal(cardio.lvefDeltaPercent, -8);
  assert.equal(cardio.clinicalAlertsAr.length >= 4, true);
});

test('Internal Medicine lab & prescription safety guardrail catches Penicillin allergy and NSAID renal conflict', () => {
  const safety = evaluateInternalMedicineLabsAndRxSafety({
    labs: {
      hba1cPercent: 8.2,
      creatinineMgDl: 1.8,
      potassiumMeqL: 5.4,
      hemoglobinGDl: 13.4,
    },
    proposedMedications: ['Augmentin 1g', 'Diclofenac 50mg', 'Ramipril 5mg'],
    knownAllergies: ['حساسية بنسلين (Penicillin)'],
    chronicConditions: ['ارتفاع ضغط الدم، قصور كلوي مزمن'],
  });

  assert.equal(safety.abnormalLabsCount, 3);
  assert.equal(safety.isClearOfKnownConflicts, false);
  assert.equal(
    safety.safetyConflicts.some((c) => c.severity === 'CONTRAINDICATED_ALLERGY'),
    true,
  );
  assert.equal(
    safety.safetyConflicts.some((c) => c.medicationMatched.includes('Diclofenac')),
    true,
  );
  assert.equal(
    safety.safetyConflicts.some((c) => c.medicationMatched.includes('Ramipril')),
    true,
  );
});

test('Ophthalmology IOP asymmetry and Orthopedics ROM recovery calculate accurately', () => {
  const metrics = evaluateOphthalmologyAndOrthopedicsMetrics({
    iopRightMmHg: 24,
    iopLeftMmHg: 17,
    cupToDiscRight: 0.65,
    cupToDiscLeft: 0.4,
    activeRomDeg: 108,
    normalTargetRomDeg: 135,
    previousRomDeg: 85,
  });

  assert.equal(metrics.iopStatus, 'OCULAR_HYPERTENSION_ALERT');
  assert.equal(metrics.iopAsymmetryMmHg, 7);
  assert.equal(metrics.iopAsymmetryFlag, true);
  assert.equal(metrics.cupToDiscAlert, true);
  assert.equal(metrics.romRecoveryPercent, 80);
  assert.equal(metrics.romGainDeg, 23);
});
