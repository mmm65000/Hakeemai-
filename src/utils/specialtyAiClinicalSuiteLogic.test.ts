import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPECIALTY_AI_SUITE_PROFILES,
  classifyInvestigationOrderType,
  evaluateDermLaserAndIsotretinoin,
  evaluateEntCentorAndAudiometry,
  evaluateObgynAntenatalMetrics,
  evaluatePediatricDosingAndGrowth,
  evaluatePhysioRehabRecovery,
  evaluateRadiologyContrastSafety,
  evaluateSpecialtyMedicationSafety,
  getSpecialtyAiSuiteProfile,
} from './specialtyAiClinicalSuiteLogic';
import { VALID_MEDICAL_SPECIALTY_CODES } from './specialtyIsolationLogic';

test('every one of the 12 medical specialties has a complete AI clinical studio profile and presets', () => {
  for (const code of VALID_MEDICAL_SPECIALTY_CODES) {
    const profile = getSpecialtyAiSuiteProfile(code);
    assert.equal(profile.code, code);
    assert.ok(profile.studioTitleAr.length > 5);
    assert.ok(profile.supportedModalities.length >= 1);
    assert.ok(profile.imagingFocusPointsAr.length >= 3);
    assert.ok(profile.clinicalPresets.length >= 1);
  }
  assert.equal(Object.keys(SPECIALTY_AI_SUITE_PROFILES).length, 12);
});

test('evaluateSpecialtyMedicationSafety blocks teratogenic drugs in OBGYN / pregnant patients and matches clinic stock', () => {
  const result = evaluateSpecialtyMedicationSafety({
    specialtyCode: 'OBGYN',
    isPregnant: true,
    knownAllergies: [],
    chronicConditions: ['حمل بالأسبوع 20'],
    medications: [
      {
        drugName: 'Isotretinoin 20mg',
        genericName: 'Isotretinoin',
        dosage: '20 mg',
        frequency: 'مرة يومياً',
        duration: '30 يوماً',
        route: 'عن طريق الفم',
        indication: 'حب شباب',
      },
      {
        drugName: 'Ferrous Sulfate + Folic Acid',
        genericName: 'Ferrous Sulfate',
        dosage: 'قرص واحد',
        frequency: 'مرة يومياً',
        duration: '30 يوماً',
        route: 'عن طريق الفم',
        indication: 'أنيميا الحمل',
      },
    ],
    clinicCatalog: [
      {
        id: 77,
        name: 'Ferrous Sulfate 60mg',
        activeIngredient: 'Ferrous Sulfate',
        concentration: '60mg',
        quantityAvailable: 42,
      },
    ],
  });

  assert.equal(result.hasCriticalContraindication, true);
  assert.equal(result.enrichedMedications[0].safetyStatus, 'CRITICAL_BLOCKED');
  assert.equal(result.enrichedMedications[0].safetyAlerts[0].severity, 'CONTRAINDICATED_PREGNANCY');
  assert.equal(result.enrichedMedications[1].safetyStatus, 'SAFE_CLEARED');
  assert.equal(result.enrichedMedications[1].matchedClinicMedication?.medicationId, 77);
});

test('evaluateSpecialtyMedicationSafety blocks Aspirin & Fluoroquinolones in Pediatrics and calculates mg/kg references', () => {
  const result = evaluateSpecialtyMedicationSafety({
    specialtyCode: 'PEDIATRICS',
    patientAgeYears: 5,
    pediatricWeightKg: 18,
    knownAllergies: [],
    chronicConditions: [],
    medications: [
      {
        drugName: 'Aspirin 100mg',
        genericName: 'Acetylsalicylic Acid',
        dosage: '100 mg',
        frequency: 'مرتين يومياً',
        duration: '3 أيام',
        route: 'عن طريق الفم',
        indication: 'حمى',
      },
      {
        drugName: 'Paracetamol Syrup',
        genericName: 'Paracetamol',
        dosage: '270 mg',
        frequency: 'كل 6 ساعات',
        duration: '3 أيام',
        route: 'شراب فموي',
        indication: 'خافض حرارة',
      },
    ],
  });

  assert.equal(result.hasCriticalContraindication, true);
  assert.equal(result.enrichedMedications[0].safetyStatus, 'CRITICAL_BLOCKED');
  assert.equal(result.enrichedMedications[0].safetyAlerts[0].severity, 'PEDIATRIC_CONTRAINDICATION');
  assert.equal(result.enrichedMedications[1].safetyStatus, 'SAFE_CLEARED');
  assert.ok(result.enrichedMedications[1].pediatricWeightCheckAr?.includes('270 مجم'));
});

test('evaluateSpecialtyMedicationSafety flags Glaucoma steroid caution in Ophthalmology and QTc caution in Cardiology', () => {
  const ophRes = evaluateSpecialtyMedicationSafety({
    specialtyCode: 'OPHTHALMOLOGY',
    iopMaxMmHg: 26,
    knownAllergies: [],
    chronicConditions: ['جلوكوما مفتوحة الزاوية'],
    medications: [
      {
        drugName: 'Dexamethasone 0.1% Eye Drops',
        genericName: 'Dexamethasone',
        dosage: 'قطرة واحدة',
        frequency: '4 مرات يومياً',
        duration: '10 أيام',
        route: 'قطرة عين',
        indication: 'التهاب',
      },
    ],
  });
  assert.equal(ophRes.enrichedMedications[0].safetyStatus, 'CAUTION_REVIEW');

  const cardRes = evaluateSpecialtyMedicationSafety({
    specialtyCode: 'CARDIOLOGY',
    qtcMs: 495,
    knownAllergies: [],
    chronicConditions: [],
    medications: [
      {
        drugName: 'Azithromycin 500mg',
        genericName: 'Azithromycin',
        dosage: '500 mg',
        frequency: 'مرة يومياً',
        duration: '3 أيام',
        route: 'عن طريق الفم',
        indication: 'عدوى تنفسية',
      },
    ],
  });
  assert.equal(cardRes.enrichedMedications[0].safetyStatus, 'CAUTION_REVIEW');
});

test('extended pediatric, OBGYN, and radiology contrast calculators return accurate clinical metrics', () => {
  const peds = evaluatePediatricDosingAndGrowth({
    weightKg: 16,
    heightCm: 100,
    ageYears: 4,
    temperatureC: 39.0,
  });
  assert.equal(peds.paracetamolSingleDoseMg, 240);
  assert.equal(peds.ibuprofenSingleDoseMg, 160);
  assert.equal(peds.maintenanceFluidMlPerDay, 1300);
  assert.ok(peds.alertsAr.length >= 1);

  const ob = evaluateObgynAntenatalMetrics({
    gestationalWeeks: 32,
    fetalHeartRateBpm: 146,
    systolicBp: 148,
    diastolicBp: 94,
    hemoglobinGDl: 10.2,
  });
  assert.equal(ob.preeclampsiaBpAlert, true);
  assert.equal(ob.maternalAnemiaAlert, true);
  assert.equal(ob.fhrStatus, 'NORMAL');

  const rad = evaluateRadiologyContrastSafety({
    creatinineMgDl: 2.6,
    ageYears: 68,
    isFemale: false,
    onMetformin: true,
    hasContrastAllergyHistory: false,
  });
  assert.ok(rad.estimatedEgfr < 35);
  assert.equal(rad.contrastSafetyTier, 'CONTRAINDICATED_OR_NEPHROLOGY');
});

test('ENT Centor & Audiometry, Derm Laser & Isotretinoin, Physio Rehab, and Investigation Order Classifier work accurately', () => {
  const ent = evaluateEntCentorAndAudiometry({
    ageYears: 9,
    hasTonsillarExudate: true,
    hasTenderAnteriorCervicalNodes: true,
    hasFeverOver38: true,
    absenceOfCough: true,
    pta500HzDb: 40,
    pta1000HzDb: 45,
    pta2000HzDb: 50,
    pta4000HzDb: 55,
  });
  assert.equal(ent.modifiedCentorScore, 5);
  assert.equal(ent.ptaAverageDbHl, 47.5);
  assert.equal(ent.hearingGradeCode, 'MODERATE');

  const derm = evaluateDermLaserAndIsotretinoin({
    fitzpatrickType: 5,
    isTannedOrRecentSun: false,
    weightKg: 60,
    dailyDoseMg: 40,
    completedDays: 90,
  });
  assert.equal(derm.pihRiskLevel, 'HIGH');
  assert.ok(derm.recommendedLaserWavelengthAr.includes('1064nm'));
  assert.equal(derm.targetCumulativeMinMg, 7200);
  assert.equal(derm.achievedCumulativeMg, 3600);
  assert.equal(derm.remainingDaysTo120MgKg, 90);

  const physio = evaluatePhysioRehabRecovery({
    activeRomDeg: 120,
    normalTargetRomDeg: 135,
    vasPainInitial: 8,
    vasPainCurrent: 2,
    mmtStrengthGrade: 4,
    patientAgeYears: 40,
    restingHrBpm: 70,
  });
  assert.equal(physio.romRecoveryPercent, 89);
  assert.equal(physio.romDeficitDeg, 15);
  assert.equal(physio.vasImprovementDelta, 6);
  assert.equal(physio.aerobicTargetHrMinBpm, 125);
  assert.equal(physio.aerobicTargetHrMaxBpm, 147);

  const radInv = classifyInvestigationOrderType('أشعة رنين مغناطيسي MRI على الركبة اليمنى');
  assert.equal(radInv.orderType, 'RADIOLOGY');
  if (radInv.orderType === 'RADIOLOGY') {
    assert.ok(radInv.modality.includes('MRI'));
  }

  const labInv = classifyInvestigationOrderType('صورة دم كاملة CBC + CRP وسرعة ترسيب');
  assert.equal(labInv.orderType, 'LAB');
  if (labInv.orderType === 'LAB') {
    assert.ok(labInv.testName.includes('CBC'));
  }
});

