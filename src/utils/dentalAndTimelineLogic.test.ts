import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_FDI_PERMANENT_TEETH,
  ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR,
  ORTHODONTIC_SCREENSHOT_DISCLAIMER_AR,
  buildDentalPlanInvoiceLineItems,
  buildIllustrativeOrthodonticRoadmap,
  calculateDentalPlanMetrics,
  computeDmftAndChartSummary,
  computeOrthodonticSimulationSnapshot,
  extractDentalPlanIdFromInvoiceItemDescription,
  getToothAnatomicalLabel,
  isValidFdiTooth,
  mergeAndSortHealthTimeline,
} from './dentalAndTimelineLogic';

test('FDI permanent dentition catalog has exactly 32 valid teeth', () => {
  assert.equal(ALL_FDI_PERMANENT_TEETH.length, 32);
  assert.equal(isValidFdiTooth('11'), true);
  assert.equal(isValidFdiTooth('28'), true);
  assert.equal(isValidFdiTooth('38'), true);
  assert.equal(isValidFdiTooth('48'), true);
  assert.equal(isValidFdiTooth('19'), false);
  assert.equal(isValidFdiTooth('00'), false);
  assert.equal(isValidFdiTooth('55'), false);
  assert.match(getToothAnatomicalLabel('11', 'ar'), /قاطع مركزي/);
  assert.match(getToothAnatomicalLabel('26', 'en'), /First Molar/);
});

test('computeDmftAndChartSummary accurately calculates DMFT and orthodontic targets', () => {
  const summary = computeDmftAndChartSummary([
    { toothNumber: '16', conditionCode: 'FILLED' },
    { toothNumber: '26', conditionCode: 'CARIES' },
    { toothNumber: '38', conditionCode: 'MISSING' },
    { toothNumber: '11', conditionCode: 'ORTHODONTIC_TARGET' },
    { toothNumber: '21', conditionCode: 'ORTHODONTIC_TARGET' },
    { toothNumber: '12', conditionCode: 'CROWN_VENEER' },
  ]);

  assert.equal(summary.totalPermanentTeeth, 32);
  assert.equal(summary.decayedCount, 1);
  assert.equal(summary.missingCount, 1);
  assert.equal(summary.filledOrRestoredCount, 2);
  assert.equal(summary.orthodonticTargetCount, 2);
  assert.equal(summary.dmftIndex, 4); // 1 decayed + 1 missing + 2 restored
  assert.equal(summary.soundCount, 26);
});

test('calculateDentalPlanMetrics computes total, completed, remaining cost and completion percentage', () => {
  const metrics = calculateDentalPlanMetrics([
    { estimatedFee: 1200, status: 'COMPLETED' },
    { estimatedFee: 4500, status: 'IN_PROGRESS' },
    { estimatedFee: 4500, status: 'PLANNED' },
  ]);

  assert.equal(metrics.totalEstimatedCost, 10200);
  assert.equal(metrics.completedCost, 1200);
  assert.equal(metrics.remainingCost, 9000);
  assert.equal(metrics.totalPhasesCount, 3);
  assert.equal(metrics.completedPhasesCount, 1);
  assert.equal(metrics.completionPercent, 33);
});

test('buildDentalPlanInvoiceLineItems builds positive-fee itemized lines with deterministic idempotency marker', () => {
  const items = buildDentalPlanInvoiceLineItems(42, 'تجميل الأسنان الأمامية بقشور إيماكس', [
    {
      phaseOrder: 1,
      toothNumber: '11',
      procedureCode: 'D2962',
      procedureName: 'قشرة خزفية سن 11',
      estimatedFee: 4500,
    },
    {
      phaseOrder: 2,
      toothNumber: '21',
      procedureCode: 'D2962',
      procedureName: 'قشرة خزفية سن 21',
      estimatedFee: 4500,
    },
    {
      phaseOrder: 3,
      toothNumber: '12',
      procedureCode: 'D0120',
      procedureName: 'متابعة مجانية',
      estimatedFee: 0,
    },
  ]);

  assert.equal(items.length, 2);
  assert.equal(items[0].unitPrice, 4500);
  assert.equal(items[1].lineTotal, 4500);
  assert.equal(extractDentalPlanIdFromInvoiceItemDescription(items[0].description), 42);
  assert.equal(extractDentalPlanIdFromInvoiceItemDescription('كشف عام بدون علامة خطة أسنان'), null);
});

test('buildIllustrativeOrthodonticRoadmap produces 4 stages and includes mandatory non-clinical disclaimer', () => {
  const roadmap = buildIllustrativeOrthodonticRoadmap(['12', '11', '21', '22'], 1.2);
  assert.equal(roadmap.stages.length, 4);
  assert.ok(roadmap.totalWeeks >= 28);
  assert.equal(roadmap.disclaimerAr, ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR);
});

test('computeOrthodonticSimulationSnapshot interpolates poses from stage 0 to 5 with IPR diamond markers and verbatim clinical disclaimer', () => {
  const stage0 = computeOrthodonticSimulationSnapshot({
    preset: 'ANTERIOR_CROWDING',
    discrepancyMm: 1.6,
    totalStages: 5,
    currentStage: 0,
  });

  assert.equal(stage0.progressRatio, 0);
  assert.equal(stage0.alignmentImprovementPercent, 0);
  assert.equal(stage0.remainingGapMm, 1.6);
  assert.equal(stage0.stages.length, 5);
  assert.equal(stage0.beforePoses.length, 16);
  assert.deepEqual(
    stage0.diamonds.map((d) => d.displayLabel),
    ['.5', '.2', '.2', '.2', '.2', '.3'],
  );
  assert.equal(
    stage0.disclaimerAr,
    'التخطيط الحقيقي لحركة الأسنان يحتاج إلى بيانات وقياسات سريرية ونماذج متخصصة؛ لا ينبغي استخدام صورة مولدة وحدها لتحديد حركة الأسنان أو اعتماد العلاج.',
  );
  assert.equal(stage0.disclaimerAr, ORTHODONTIC_SCREENSHOT_DISCLAIMER_AR);

  const stageMid = computeOrthodonticSimulationSnapshot({
    preset: 'EXCESS_OVERJET',
    discrepancyMm: 2.4,
    totalStages: 5,
    currentStage: 3,
  });
  assert.ok(stageMid.progressRatio > 0.5 && stageMid.progressRatio < 1);
  assert.ok(stageMid.currentOverjetMm < stageMid.initialOverjetMm);
  assert.ok(stageMid.currentOverjetMm > stageMid.targetOverjetMm);

  const stageFinal = computeOrthodonticSimulationSnapshot({
    preset: 'MIDLINE_DIASTEMA',
    discrepancyMm: 2.0,
    totalStages: 5,
    currentStage: 5,
  });
  assert.equal(stageFinal.progressRatio, 1);
  assert.equal(stageFinal.alignmentImprovementPercent, 100);
  assert.equal(stageFinal.remainingGapMm, 0);
  assert.equal(stageFinal.currentOverjetMm, 2.0);
  for (const pose of stageFinal.currentPoses) {
    assert.equal(pose.dxMm, 0);
    assert.equal(pose.dyMm, 0);
    assert.equal(pose.rotationDeg, 0);
  }
});

test('mergeAndSortHealthTimeline deduplicates by uid and sorts descending chronologically', () => {
  const merged = mergeAndSortHealthTimeline([
    {
      uid: 'visit-1',
      category: 'VISIT_EMR',
      occurredAt: '2026-04-01T09:00:00.000Z',
      titleAr: 'زيارة سابقة',
      titleEn: 'Earlier Visit',
      subtitle: 'Dr. A',
      summary: 'Follow up',
    },
    {
      uid: 'exam-5',
      category: 'SPECIALTY_EXAM',
      occurredAt: '2026-05-10T14:30:00.000Z',
      titleAr: 'فحص تخصصي أحدث',
      titleEn: 'Newer Specialty Exam',
      subtitle: 'Dr. B',
      summary: 'Approved dental exam',
    },
    {
      uid: 'visit-1',
      category: 'VISIT_EMR',
      occurredAt: '2026-04-01T09:00:00.000Z',
      titleAr: 'زيارة مكررة',
      titleEn: 'Duplicate Visit',
      subtitle: 'Dr. A',
      summary: 'Duplicate',
    },
  ]);

  assert.equal(merged.timeline.length, 2);
  assert.equal(merged.timeline[0].uid, 'exam-5');
  assert.equal(merged.timeline[1].uid, 'visit-1');
  assert.equal(merged.countsByCategory.SPECIALTY_EXAM, 1);
  assert.equal(merged.countsByCategory.VISIT_EMR, 1);
});
