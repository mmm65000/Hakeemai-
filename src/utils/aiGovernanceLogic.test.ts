import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MANDATORY_SIMULATION_WATERMARK,
  classifyConfidenceAndUncertainty,
  enforceSimulationWatermark,
  evaluateAiModelGovernanceGate,
  validateMedicalImageUpload,
} from './aiGovernanceLogic';

// Valid 96-byte dummy payload encoded as base64
const VALID_DUMMY_BASE64 = Buffer.alloc(128, 0xab).toString('base64');
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_DUMMY_BASE64}`;

test('validateMedicalImageUpload accepts valid PNG/JPEG clinical images and computes SHA-256 checksum', () => {
  const res = validateMedicalImageUpload({
    fileName: 'patient_smile_front.png',
    mimeType: 'image/png',
    contentDataUrl: VALID_PNG_DATA_URL,
    widthPx: 1200,
    heightPx: 900,
  });

  assert.equal(res.valid, true);
  assert.equal(res.normalizedMimeType, 'image/png');
  assert.equal(res.sha256Checksum.length, 64);
  assert.equal(res.qualityStatus, 'PASSED');
  assert.equal(res.qualityPassed, true);
});

test('validateMedicalImageUpload blocks SVG, HTML, and javascript: XSS payloads', () => {
  const svgAttempt = validateMedicalImageUpload({
    fileName: 'malicious.svg',
    mimeType: 'image/svg+xml',
    contentDataUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj48L3N2Zz4=',
    widthPx: 800,
    heightPx: 600,
  });
  assert.equal(svgAttempt.valid, false);
  assert.equal(svgAttempt.qualityStatus, 'REJECTED');

  const jsAttempt = validateMedicalImageUpload({
    fileName: 'exploit.png',
    mimeType: 'image/png',
    contentDataUrl: 'javascript:alert(document.cookie)',
    widthPx: 800,
    heightPx: 600,
  });
  assert.equal(jsAttempt.valid, false);
});

test('validateMedicalImageUpload flags low resolution images and rejects critically tiny dimensions', () => {
  const lowRes = validateMedicalImageUpload({
    fileName: 'low_res_intraoral.png',
    mimeType: 'image/png',
    contentDataUrl: VALID_PNG_DATA_URL,
    widthPx: 360,
    heightPx: 260,
  });
  assert.equal(lowRes.valid, true);
  assert.equal(lowRes.qualityStatus, 'LOW_QUALITY_WARNING');
  assert.equal(lowRes.qualityPassed, false);

  const tinyRejected = validateMedicalImageUpload({
    fileName: 'icon_tiny.png',
    mimeType: 'image/png',
    contentDataUrl: VALID_PNG_DATA_URL,
    widthPx: 64,
    heightPx: 64,
  });
  assert.equal(tinyRejected.valid, false);
  assert.equal(tinyRejected.qualityStatus, 'REJECTED');
});

test('evaluateAiModelGovernanceGate blocks UNVALIDATED_BLOCKED models and autonomous diagnostic claims', () => {
  const unvalidated = evaluateAiModelGovernanceGate({
    validationStatus: 'UNVALIDATED_BLOCKED',
    isProductionEnabled: false,
  });
  assert.equal(unvalidated.allowed, false);
  assert.equal(unvalidated.gateStatus, 'BLOCKED_UNVALIDATED');

  const autonomous = evaluateAiModelGovernanceGate({
    validationStatus: 'VALIDATED',
    isProductionEnabled: true,
    requiresAutonomousDiagnosis: true,
  });
  assert.equal(autonomous.allowed, false);
  assert.equal(autonomous.gateStatus, 'BLOCKED_AUTONOMOUS_CLAIM');

  const assistive = evaluateAiModelGovernanceGate({
    validationStatus: 'ASSISTIVE_ONLY',
    isProductionEnabled: true,
    requiresAutonomousDiagnosis: false,
  });
  assert.equal(assistive.allowed, true);
  assert.equal(assistive.gateStatus, 'ALLOWED_ASSISTIVE');
});

test('classifyConfidenceAndUncertainty and enforceSimulationWatermark enforce clinical safety invariants', () => {
  const high = classifyConfidenceAndUncertainty(0.88, 0.75);
  assert.equal(high.band, 'HIGH');
  assert.equal(high.meetsThreshold, true);

  const low = classifyConfidenceAndUncertainty(0.51, 0.75);
  assert.equal(low.band, 'LOW_REQUIRES_CAUTION');
  assert.equal(low.meetsThreshold, false);

  assert.equal(enforceSimulationWatermark(''), MANDATORY_SIMULATION_WATERMARK);
  assert.equal(enforceSimulationWatermark('custom watermark'), MANDATORY_SIMULATION_WATERMARK);
});
