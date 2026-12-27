import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpecialtyStructuredReportLines,
  FDI_PERMANENT_TEETH,
  getSpecialtyDescriptor,
  MEDICAL_SPECIALTY_REGISTRY,
  SPECIALTY_CODES,
  validateAndSanitizeSpecialtyData,
} from './registry';

test('1. Registry defines all 12 required medical specialties with complete schemas, templates, and modules', () => {
  const expectedCodes = [
    'DENTISTRY',
    'INTERNAL_MEDICINE',
    'DERMATOLOGY',
    'CARDIOLOGY',
    'OPHTHALMOLOGY',
    'ORTHOPEDICS',
    'PEDIATRICS',
    'OBGYN',
    'RADIOLOGY',
    'ENT',
    'PHYSIOTHERAPY',
    'COSMETIC_MEDICINE',
  ];

  assert.equal(MEDICAL_SPECIALTY_REGISTRY.length, 12);
  assert.deepEqual([...SPECIALTY_CODES], expectedCodes);
  assert.equal(FDI_PERMANENT_TEETH.length, 32);

  for (const code of expectedCodes) {
    const spec = getSpecialtyDescriptor(code);
    assert.ok(spec, `Missing specialty descriptor for ${code}`);
    assert.equal(spec.formSchema.length >= 5, true, `${code} must have >= 5 structured clinical fields`);
    assert.equal(spec.defaultTemplates.length >= 2, true, `${code} must have >= 2 clinical templates`);
    assert.equal(spec.modules.length >= 5, true, `${code} must define >= 5 modular capability descriptors`);

    // Every default template's structuredDefaults must pass its own specialty validator!
    for (const tpl of spec.defaultTemplates) {
      const check = validateAndSanitizeSpecialtyData(code, tpl.structuredDefaults);
      assert.equal(
        check.ok,
        true,
        `Template ${tpl.code} in ${code} failed validation: ${check.errors.join('; ')}`,
      );
    }
  }
});

test('2. Dentistry FDI tooth selector validation & unknown field stripping', () => {
  // Missing required FDI teeth
  const emptyTeeth = validateAndSanitizeSpecialtyData('DENTISTRY', {
    targetTeeth: [],
    procedureCategory: 'RESTORATIVE',
  });
  assert.equal(emptyTeeth.ok, false);

  // Out-of-range DMFT (> 32) rejected
  const invalidDmft = validateAndSanitizeSpecialtyData('DENTISTRY', {
    targetTeeth: ['11', '21'],
    procedureCategory: 'RESTORATIVE',
    dmftScore: 45,
  });
  assert.equal(invalidDmft.ok, false);

  // Valid FDI teeth + duplicate/invalid tooth codes filtered + unknown keys stripped
  const validDental = validateAndSanitizeSpecialtyData('DENTISTRY', {
    targetTeeth: ['11', '21', '11', '99', 'INVALID'],
    procedureCategory: 'SMILE_DESIGN_VENEERS',
    periodontalStatus: 'HEALTHY',
    dmftScore: '4',
    currentShade: 'A3',
    targetShade: 'BL2',
    injectedUntrustedField: '<script>alert(1)</script>',
  });
  assert.equal(validDental.ok, true);
  assert.deepEqual(validDental.sanitized.targetTeeth, ['11', '21']);
  assert.equal(validDental.sanitized.dmftScore, 4);
  assert.equal('injectedUntrustedField' in validDental.sanitized, false);
});

test('3. Cardiology, Pediatrics & Cosmetic Medicine clinical bounds and consent rules', () => {
  // Cardiology LVEF cannot exceed 85%
  const badCardio = validateAndSanitizeSpecialtyData('CARDIOLOGY', {
    nyhaClass: 'NYHA_II',
    ecgRhythm: 'NORMAL_SINUS',
    lvefPercent: 98,
  });
  assert.equal(badCardio.ok, false);

  const okCardio = validateAndSanitizeSpecialtyData('CARDIOLOGY', {
    nyhaClass: 'NYHA_II',
    ecgRhythm: 'ATRIAL_FIB',
    heartRateBpm: 112,
    lvefPercent: 52,
  });
  assert.equal(okCardio.ok, true);
  assert.equal(okCardio.sanitized.lvefPercent, 52);

  // Cosmetic Medicine requires explicit informedConsentSigned === true
  const missingConsent = validateAndSanitizeSpecialtyData('COSMETIC_MEDICINE', {
    procedureType: 'BOTULINUM_TOXIN',
    targetZone: 'الجبهة وحول العينين',
    informedConsentSigned: false,
  });
  assert.equal(missingConsent.ok, false);

  const signedConsent = validateAndSanitizeSpecialtyData('COSMETIC_MEDICINE', {
    procedureType: 'BOTULINUM_TOXIN',
    targetZone: 'الجبهة وحول العينين',
    productLotAndDose: '45 وحدة — LOT-2026',
    informedConsentSigned: true,
  });
  assert.equal(signedConsent.ok, true);
  assert.equal(signedConsent.sanitized.informedConsentSigned, true);
});

test('4. Bilingual structured clinical report line generation (Arabic & English)', () => {
  const arLines = buildSpecialtyStructuredReportLines(
    'DENTISTRY',
    {
      targetTeeth: ['13', '12', '11', '21', '22', '23'],
      procedureCategory: 'SMILE_DESIGN_VENEERS',
      dmftScore: 2,
    },
    'ar',
  );
  assert.equal(arLines.length, 3);
  assert.equal(arLines[0].includes('13, 12, 11, 21, 22, 23'), true);
  assert.equal(arLines[1].includes('تجميل الابتسامة وفينير'), true);

  const enLines = buildSpecialtyStructuredReportLines(
    'DENTISTRY',
    {
      targetTeeth: ['16'],
      procedureCategory: 'ENDODONTICS',
    },
    'en',
  );
  assert.equal(enLines.length, 2);
  assert.equal(enLines[0], 'Target Teeth (FDI Chart 11–48): 16');
  assert.equal(enLines[1], 'Dental Procedure Category: Endodontics / Root Canal');
});
