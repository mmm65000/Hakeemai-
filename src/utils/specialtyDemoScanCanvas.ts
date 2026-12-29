import type { MedicalSpecialtyCode } from '../types/hakeem';

export interface GeneratedDemoScanAsset {
  dataUrl: string;
  fileName: string;
  mimeType: 'image/jpeg';
  widthPx: number;
  heightPx: number;
}

/**
 * Generates an 800x540 clinical diagram/phantom PNG tailored to each medical specialty
 * so doctors can immediately test multimodal Gemini scan reading in 1 click when no
 * external radiograph/ECG/ultrasound file is on disk.
 */
export function generateSpecialtyDemoScanDataUrl(
  specialtyCode: MedicalSpecialtyCode,
): GeneratedDemoScanAsset {
  const widthPx = 800;
  const heightPx = 540;
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('تعذر تهيئة لوحة الرسم لتوليد نموذج الأشعة التجريبي.');
  }

  if (specialtyCode === 'CARDIOLOGY') {
    drawEcg12LeadDemo(ctx, widthPx, heightPx);
  } else if (specialtyCode === 'OPHTHALMOLOGY') {
    drawRetinalFundusDemo(ctx, widthPx, heightPx);
  } else if (specialtyCode === 'OBGYN') {
    drawObstetricUltrasoundDemo(ctx, widthPx, heightPx);
  } else if (specialtyCode === 'DERMATOLOGY' || specialtyCode === 'COSMETIC_MEDICINE') {
    drawDermoscopyDemo(ctx, widthPx, heightPx, specialtyCode === 'COSMETIC_MEDICINE');
  } else if (specialtyCode === 'ORTHOPEDICS' || specialtyCode === 'PHYSIOTHERAPY') {
    drawMusculoskeletalXrayDemo(ctx, widthPx, heightPx);
  } else if (specialtyCode === 'ENT') {
    drawSinusCoronalCtDemo(ctx, widthPx, heightPx);
  } else {
    drawChestRadiographDemo(ctx, widthPx, heightPx, specialtyCode);
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return {
    dataUrl,
    fileName: `hakeem_${specialtyCode.toLowerCase()}_clinical_scan.jpg`,
    mimeType: 'image/jpeg',
    widthPx,
    heightPx,
  };
}

function drawEcg12LeadDemo(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#fff9f7';
  ctx.fillRect(0, 0, w, h);

  // Fine 1mm & 5mm ECG thermal paper grid
  ctx.strokeStyle = '#fbd5d5';
  ctx.lineWidth = 0.6;
  for (let x = 0; x < w; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#f5a3a3';
  ctx.lineWidth = 1.1;
  for (let x = 0; x < w; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('12-LEAD ECG · 25 mm/s · 10 mm/mV · HR 86 bpm · QTc 432 ms', 24, 28);

  const rows = [
    { y: 120, leads: ['I', 'aVR', 'V1', 'V4'], ampScale: [1.0, -0.8, -0.7, 1.45] },
    { y: 240, leads: ['II', 'aVL', 'V2', 'V5'], ampScale: [1.2, 0.75, 0.9, 1.65] },
    { y: 360, leads: ['III', 'aVF', 'V3', 'V6'], ampScale: [0.65, 0.9, 1.25, 1.35] },
  ];

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.8;

  for (const row of rows) {
    for (let col = 0; col < 4; col++) {
      const startX = 24 + col * 190;
      const endX = startX + 176;
      const scale = row.ampScale[col];

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(row.leads[col], startX + 4, row.y - 42);

      ctx.beginPath();
      for (let x = startX; x <= endX; x++) {
        const local = (x - startX) % 82;
        let dy = 0;
        if (local > 12 && local < 22) {
          dy = -5 * Math.sin(((local - 12) / 10) * Math.PI) * Math.sign(scale);
        } else if (local >= 28 && local < 31) {
          dy = 5 * scale;
        } else if (local >= 31 && local < 36) {
          dy = -42 * scale;
        } else if (local >= 36 && local < 40) {
          dy = 11 * scale;
        } else if (local >= 48 && local < 66) {
          dy = -11 * Math.sin(((local - 48) / 18) * Math.PI) * scale;
        }
        const yPos = row.y + dy;
        if (x === startX) ctx.moveTo(x, yPos);
        else ctx.lineTo(x, yPos);
      }
      ctx.stroke();
    }
  }

  // Long Lead II rhythm strip
  ctx.fillStyle = '#0f172a';
  ctx.fillText('RHYTHM STRIP: LEAD II (SINUS RHYTHM · LVH VOLTAGE CRITERIA)', 24, 438);
  ctx.beginPath();
  for (let x = 24; x <= w - 24; x++) {
    const local = (x - 24) % 84;
    let dy = 0;
    if (local > 12 && local < 22) dy = -6 * Math.sin(((local - 12) / 10) * Math.PI);
    else if (local >= 30 && local < 35) dy = -38;
    else if (local >= 35 && local < 39) dy = 9;
    else if (local >= 48 && local < 66) dy = -12 * Math.sin(((local - 48) / 18) * Math.PI);
    const yPos = 485 + dy;
    if (x === 24) ctx.moveTo(x, yPos);
    else ctx.lineTo(x, yPos);
  }
  ctx.stroke();
}

function drawRetinalFundusDemo(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#06090f';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const radius = 230;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  const grad = ctx.createRadialGradient(cx + 30, cy, 20, cx, cy, radius);
  grad.addColorStop(0, '#d95f2b');
  grad.addColorStop(0.65, '#b5381a');
  grad.addColorStop(1, '#5c160b');
  ctx.fillStyle = grad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  // Macula darkened avascular zone
  const maculaGrad = ctx.createRadialGradient(cx - 38, cy + 6, 4, cx - 38, cy + 6, 56);
  maculaGrad.addColorStop(0, 'rgba(70, 14, 8, 0.72)');
  maculaGrad.addColorStop(1, 'rgba(181, 56, 26, 0)');
  ctx.fillStyle = maculaGrad;
  ctx.beginPath();
  ctx.arc(cx - 38, cy + 6, 56, 0, Math.PI * 2);
  ctx.fill();

  // Optic Disc (nasal right side) & Enlarged Cup (C/D ~ 0.65)
  const discX = cx + 105;
  const discY = cy - 6;
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.ellipse(discX, discY, 38, 44, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fef9c3';
  ctx.beginPath();
  ctx.ellipse(discX + 2, discY, 24, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Retinal vascular arcades
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 4;
  const branches = [
    [discX, discY, cx + 25, cy - 115, cx - 125, cy - 95],
    [discX, discY, cx + 20, cy + 120, cx - 130, cy + 100],
    [discX, discY, discX + 65, cy - 85, discX + 115, cy - 125],
    [discX, discY, discX + 60, cy + 80, discX + 110, cy + 120],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of branches) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();
  }

  ctx.restore();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px monospace';
  ctx.fillText('DIGITAL RETINAL FUNDUS · OD (RIGHT EYE) · 45° FOV', 24, 30);
}

function drawObstetricUltrasoundDemo(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#05080d';
  ctx.fillRect(0, 0, w, h);

  // Ultrasound sector fan
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w / 2, 46);
  ctx.arc(w / 2, 46, 445, Math.PI * 0.23, Math.PI * 0.77);
  ctx.closePath();
  ctx.clip();

  const fanGrad = ctx.createRadialGradient(w / 2, 46, 40, w / 2, 280, 440);
  fanGrad.addColorStop(0, '#334155');
  fanGrad.addColorStop(0.5, '#1e293b');
  fanGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = fanGrad;
  ctx.fillRect(0, 0, w, h);

  // Placenta anterior wall
  ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.beginPath();
  ctx.ellipse(w / 2 - 20, 155, 165, 34, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Amniotic cavity (anechoic dark)
  ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
  ctx.beginPath();
  ctx.ellipse(w / 2, 285, 195, 115, 0, 0, Math.PI * 2);
  ctx.fill();

  // Fetal Cranium Biometry Ring (BPD / HC)
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(w / 2 - 24, 285, 86, 66, -0.15, 0, Math.PI * 2);
  ctx.stroke();

  // Falx cerebri midline echo
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 102, 297);
  ctx.lineTo(w / 2 + 54, 273);
  ctx.stroke();

  // Measurement calipers (+)
  ctx.strokeStyle = '#38bdf8';
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(w / 2 - 24, 219);
  ctx.lineTo(w / 2 - 24, 351);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '13px monospace';
  ctx.fillText('OBSTETRIC US · C5-2 CONVEX · MI 0.7 · GA ~24W · BPD / PLACENTA VIEW', 24, 28);
  ctx.fillText('DEPTH 16.0 cm · FHR 148 bpm', 24, h - 22);
}

function drawDermoscopyDemo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isAesthetic: boolean,
) {
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = 225;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = '#f3d2bd';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Pigmented or erythematous lesion zones
  ctx.fillStyle = isAesthetic ? 'rgba(154, 98, 64, 0.42)' : 'rgba(105, 58, 36, 0.74)';
  ctx.beginPath();
  ctx.ellipse(cx - 12, cy - 6, 98, 74, 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isAesthetic ? 'rgba(133, 77, 46, 0.35)' : 'rgba(66, 32, 18, 0.65)';
  ctx.beginPath();
  ctx.ellipse(cx + 22, cy + 14, 54, 42, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Polarized dermoscopy millimeter scale reticle
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 160, cy);
  ctx.lineTo(cx + 160, cy);
  ctx.moveTo(cx, cy - 160);
  ctx.lineTo(cx, cy + 160);
  ctx.stroke();
  for (let t = -150; t <= 150; t += 15) {
    ctx.beginPath();
    ctx.moveTo(cx + t, cy - 5);
    ctx.lineTo(cx + t, cy + 5);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '13px monospace';
  ctx.fillText(
    isAesthetic
      ? 'POLARIZED SKIN IMAGING · 10x · MALAR PIGMENTATION & TEXTURE MAP'
      : 'POLARIZED DERMOSCOPY · 10x · RETICULAR PIGMENT & BORDER METRIC (mm)',
    24,
    28,
  );
}

function drawMusculoskeletalXrayDemo(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#070a0f';
  ctx.fillRect(0, 0, w, h);

  // Distal Femur
  const boneGrad = ctx.createLinearGradient(w / 2 - 90, 60, w / 2 + 90, 260);
  boneGrad.addColorStop(0, '#cbd5e1');
  boneGrad.addColorStop(0.5, '#f8fafc');
  boneGrad.addColorStop(1, '#94a3b8');

  ctx.fillStyle = boneGrad;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 48, 45);
  ctx.lineTo(w / 2 + 48, 45);
  ctx.lineTo(w / 2 + 64, 185);
  ctx.quadraticCurveTo(w / 2 + 96, 245, w / 2 + 52, 262);
  ctx.quadraticCurveTo(w / 2, 242, w / 2 - 54, 266);
  ctx.quadraticCurveTo(w / 2 - 96, 248, w / 2 - 64, 185);
  ctx.closePath();
  ctx.fill();

  // Proximal Tibia (with subtle medial joint-space narrowing on left/medial side)
  ctx.beginPath();
  ctx.moveTo(w / 2 - 84, 276);
  ctx.lineTo(w / 2 + 84, 284);
  ctx.lineTo(w / 2 + 52, 495);
  ctx.lineTo(w / 2 - 50, 495);
  ctx.closePath();
  ctx.fill();

  // Fibular head
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(w / 2 + 76, 315);
  ctx.lineTo(w / 2 + 102, 325);
  ctx.lineTo(w / 2 + 88, 495);
  ctx.lineTo(w / 2 + 68, 495);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('R', 56, 72);
  ctx.font = '13px monospace';
  ctx.fillText('STANDING AP KNEE RADIOGRAPH · WEIGHT-BEARING JOINT SPACE VIEW', 24, 28);
}

function drawSinusCoronalCtDemo(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2 + 10;

  // Craniofacial outer bone contour
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 175, 205, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Orbits
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx - 78, cy - 58, 46, 0, Math.PI * 2);
  ctx.arc(cx + 78, cy - 58, 46, 0, Math.PI * 2);
  ctx.stroke();

  // Nasal septum (mild deviation)
  ctx.beginPath();
  ctx.moveTo(cx, cy - 88);
  ctx.quadraticCurveTo(cx + 12, cy - 10, cx, cy + 72);
  ctx.stroke();

  // Maxillary sinuses (air-filled dark cavities + mucosal thickening in right maxillary sinus)
  ctx.fillStyle = '#020617';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 135, cy - 2);
  ctx.lineTo(cx - 32, cy - 2);
  ctx.lineTo(cx - 42, cy + 95);
  ctx.lineTo(cx - 115, cy + 88);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Mucosal thickening shadow
  ctx.fillStyle = 'rgba(148, 163, 184, 0.48)';
  ctx.fillRect(cx - 115, cy + 56, 72, 34);

  ctx.fillStyle = '#020617';
  ctx.beginPath();
  ctx.moveTo(cx + 32, cy - 2);
  ctx.lineTo(cx + 135, cy - 2);
  ctx.lineTo(cx + 115, cy + 88);
  ctx.lineTo(cx + 42, cy + 95);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '13px monospace';
  ctx.fillText('CORONAL PARANASAL SINUS CT · BONE WINDOW · OMC & MAXILLARY VIEW', 24, 28);
}

function drawChestRadiographDemo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  specialtyCode: MedicalSpecialtyCode,
) {
  ctx.fillStyle = '#06090e';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;

  // Thoracic soft tissue envelope
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.ellipse(cx, 285, 240, 215, 0, 0, Math.PI * 2);
  ctx.fill();

  // Radiolucent Right & Left Lung Fields
  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.ellipse(cx - 102, 265, 86, 158, 0.08, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(cx + 102, 265, 86, 158, -0.08, 0, Math.PI * 2);
  ctx.fill();

  // Mediastinum & Cardiac Silhouette
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.ellipse(cx + 22, 315, 68, 82, -0.15, 0, Math.PI * 2);
  ctx.fill();

  // Subtle right lower-zone patchy opacity for realistic inspection
  const opacityGrad = ctx.createRadialGradient(cx - 95, 345, 8, cx - 95, 345, 52);
  opacityGrad.addColorStop(0, 'rgba(203, 213, 225, 0.45)');
  opacityGrad.addColorStop(1, 'rgba(203, 213, 225, 0)');
  ctx.fillStyle = opacityGrad;
  ctx.beginPath();
  ctx.arc(cx - 95, 345, 52, 0, Math.PI * 2);
  ctx.fill();

  // Spine & Rib arcs
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = 4;
  for (let r = 0; r < 7; r++) {
    const ry = 140 + r * 36;
    ctx.beginPath();
    ctx.arc(cx - 90, ry + 35, 95, Math.PI * 1.1, Math.PI * 1.88);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx + 90, ry + 35, 95, Math.PI * 1.12, Math.PI * 1.9);
    ctx.stroke();
  }

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('R', cx - 220, 92);
  ctx.font = '13px monospace';
  ctx.fillText(
    specialtyCode === 'PEDIATRICS'
      ? 'PEDIATRIC AP CHEST RADIOGRAPH · AIRWAY & LUNG FIELDS'
      : 'DIGITAL PA CHEST RADIOGRAPH · THORACIC PARENCHYMA & CTR VIEW',
    24,
    28,
  );
}
