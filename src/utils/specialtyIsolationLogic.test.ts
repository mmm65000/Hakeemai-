import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAllowedWorkbenchModesForSpecialties,
  getWorkspaceSpecialtyNavLabel,
  inferFallbackSpecialtiesFromClinicName,
  isSpecialtyEnabledForClinic,
  resolveRegistrationSpecialtyCodes,
  VALID_MEDICAL_SPECIALTY_CODES,
} from './specialtyIsolationLogic';

test('resolveRegistrationSpecialtyCodes isolates single-specialty account strictly to chosen specialty', () => {
  const res = resolveRegistrationSpecialtyCodes({
    primarySpecialtyCode: 'OPHTHALMOLOGY',
    practiceMode: 'SINGLE_SPECIALTY',
    additionalSpecialtyCodes: ['DENTISTRY', 'CARDIOLOGY'],
  });

  assert.equal(res.primarySpecialtyCode, 'OPHTHALMOLOGY');
  assert.deepEqual(res.enabledSpecialtyCodes, ['OPHTHALMOLOGY']);
  assert.equal(res.practiceMode, 'SINGLE_SPECIALTY');
  assert.equal(isSpecialtyEnabledForClinic('OPHTHALMOLOGY', res.enabledSpecialtyCodes), true);
  assert.equal(isSpecialtyEnabledForClinic('DENTISTRY', res.enabledSpecialtyCodes), false);
});

test('resolveRegistrationSpecialtyCodes preserves primary specialty first and deduplicates in multi-specialty mode', () => {
  const res = resolveRegistrationSpecialtyCodes({
    primarySpecialtyCode: 'cardiology',
    practiceMode: 'MULTI_SPECIALTY',
    additionalSpecialtyCodes: ['INTERNAL_MEDICINE', 'CARDIOLOGY', 'PEDIATRICS'],
  });

  assert.equal(res.primarySpecialtyCode, 'CARDIOLOGY');
  assert.deepEqual(res.enabledSpecialtyCodes, [
    'CARDIOLOGY',
    'INTERNAL_MEDICINE',
    'PEDIATRICS',
  ]);
  assert.equal(res.practiceMode, 'MULTI_SPECIALTY');
});

test('inferFallbackSpecialtiesFromClinicName accurately maps legacy API registration payloads without leaking 4 random specialties', () => {
  assert.deepEqual(
    inferFallbackSpecialtiesFromClinicName(
      'مركز ألفا للتصوير وتصميم الابتسامة',
      'Alpha Dental & Imaging Center',
    ),
    ['DENTISTRY', 'RADIOLOGY'],
  );
  assert.deepEqual(
    inferFallbackSpecialtiesFromClinicName('مركز بيتا للأسنان والقلب', 'SpecBeta Medical Center'),
    ['DENTISTRY', 'CARDIOLOGY'],
  );
  assert.deepEqual(
    inferFallbackSpecialtiesFromClinicName('عيادة الشفاء الطبية', 'Al Shifa Clinic'),
    ['INTERNAL_MEDICINE'],
  );
});

test('getWorkspaceSpecialtyNavLabel displays dedicated single-clinic name vs count for polyclinics', () => {
  assert.equal(getWorkspaceSpecialtyNavLabel(['DENTISTRY'], 'ar'), 'عيادة طب الأسنان');
  assert.equal(getWorkspaceSpecialtyNavLabel(['OPHTHALMOLOGY'], 'ar'), 'عيادة طب وجراحة العيون');
  assert.equal(getWorkspaceSpecialtyNavLabel(['OPHTHALMOLOGY'], 'en'), 'Ophthalmology Clinic');
  assert.equal(
    getWorkspaceSpecialtyNavLabel(['CARDIOLOGY', 'INTERNAL_MEDICINE', 'PEDIATRICS'], 'ar'),
    'التخصصات الطبية (3)',
  );
});

test('getAllowedWorkbenchModesForSpecialties scopes quantitative AI workbenches to enabled clinic specialties', () => {
  const ophthalModes = getAllowedWorkbenchModesForSpecialties(['OPHTHALMOLOGY']);
  assert.equal(ophthalModes[0], 'OPHTHALMOLOGY_ORTHO_METRICS');
  assert.equal(ophthalModes.includes('CARDIOLOGY_ECG_ECHO'), false);
  assert.equal(ophthalModes.includes('DERMATOLOGY_ABCDE'), false);

  const cardioModes = getAllowedWorkbenchModesForSpecialties(['CARDIOLOGY']);
  assert.equal(cardioModes[0], 'CARDIOLOGY_ECG_ECHO');
  assert.equal(cardioModes.includes('DERMATOLOGY_ABCDE'), false);

  assert.equal(VALID_MEDICAL_SPECIALTY_CODES.length, 12);
});
