import { Router } from 'express';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appointmentServices,
  authSessions,
  branches,
  doctorSchedules,
  doctors,
  subscriptionPlans,
  subscriptions,
  tenants,
  users,
} from '../db/schema.ts';
import {
  checkRateLimit,
  generateSessionToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../lib/cryptoAuth.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { ensurePlatformAndDemoSeed } from '../db/seedDemo.ts';
import {
  ensureMultiSpecialtyCatalogSeed,
  getTenantEnabledSpecialtyCodes,
  provisionTenantSelectedSpecialties,
} from '../db/seedSpecialties.ts';
import { resolveUserPermissions } from '../utils/clinicalLogic.ts';
import {
  isValidMedicalSpecialtyCode,
  resolveRegistrationSpecialtyCodes,
  SPECIALTY_SHORT_LABELS,
} from '../utils/specialtyIsolationLogic.ts';
import { recordAuditLog } from '../services/auditService.ts';
import type { MedicalSpecialtyCode, RoleCode } from '../types/hakeem.ts';

export const authRouter = Router();

async function buildTenantPayload(tenantId: number | null) {
  if (!tenantId) return null;
  const rows = await db
    .select({
      tenant: tenants,
      subStatus: subscriptions.status,
      planNameAr: subscriptionPlans.nameAr,
      planCode: subscriptionPlans.code,
    })
    .from(tenants)
    .leftJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .leftJoin(subscriptionPlans, eq(subscriptions.planId, subscriptionPlans.id))
    .where(eq(tenants.id, tenantId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const enabledCodes = (await getTenantEnabledSpecialtyCodes(tenantId)) as MedicalSpecialtyCode[];

  return {
    ...row.tenant,
    planNameAr: row.planNameAr ?? 'الباقة الاحترافية',
    planCode: row.planCode ?? 'PROFESSIONAL',
    primarySpecialtyCode: enabledCodes[0] ?? null,
    enabledSpecialtyCodes: enabledCodes,
    isSingleSpecialty: enabledCodes.length === 1,
  };
}

// 1. Instant DEMO Role Login (clearly marked DEMO accounts in PostgreSQL)
const demoLoginSchema = z.object({
  role: z
    .enum(['CLINIC_OWNER', 'DOCTOR', 'RECEPTIONIST', 'ACCOUNTANT', 'PHARMACIST', 'SUPER_ADMIN'])
    .default('CLINIC_OWNER'),
  clinicSlug: z.enum(['hakeem-demo-center', 'nile-cardio-demo']).default('hakeem-demo-center'),
});

authRouter.post('/demo-login', async (req, res) => {
  try {
    await ensurePlatformAndDemoSeed();
    const parsed = demoLoginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الدخول التجريبي غير صالحة.' });
      return;
    }

    const emailMap: Record<string, string> = {
      CLINIC_OWNER:
        parsed.data.clinicSlug === 'nile-cardio-demo'
          ? 'nile.demo@hakeem.local'
          : 'owner.demo@hakeem.local',
      DOCTOR: 'doctor.demo@hakeem.local',
      RECEPTIONIST: 'reception.demo@hakeem.local',
      ACCOUNTANT: 'finance.demo@hakeem.local',
      PHARMACIST: 'pharmacy.demo@hakeem.local',
      SUPER_ADMIN: 'superadmin.demo@hakeem.local',
    };

    const targetEmail = emailMap[parsed.data.role] ?? 'owner.demo@hakeem.local';
    const [demoUser] = await db.select().from(users).where(eq(users.email, targetEmail)).limit(1);

    if (!demoUser) {
      res.status(404).json({ error: 'الحساب التجريبي غير موجود.' });
      return;
    }

    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);

    await db.insert(authSessions).values({
      userId: demoUser.id,
      tenantId: demoUser.tenantId,
      tokenHash,
      expiresAt,
      ipAddress: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });

    await recordAuditLog({
      tenantId: demoUser.tenantId,
      userId: demoUser.id,
      actorEmail: demoUser.email,
      action: 'DEMO_LOGIN',
      entityType: 'USER',
      entityId: demoUser.id,
      ipAddress: req.ip ?? null,
    });

    const role = demoUser.primaryRole as RoleCode;
    const tenant = await buildTenantPayload(demoUser.tenantId);

    res.json({
      sessionToken: rawToken,
      user: {
        id: demoUser.id,
        uid: demoUser.uid,
        email: demoUser.email,
        fullName: demoUser.fullName,
        phone: demoUser.phone,
        avatarUrl: demoUser.avatarUrl,
        primaryRole: role,
        permissions: resolveUserPermissions(role, demoUser.customPermissionsJson),
        tenantId: demoUser.tenantId,
        branchId: demoUser.branchId,
        isDemo: true,
        isSuperAdmin: role === 'SUPER_ADMIN',
      },
      tenant,
    });
  } catch (error) {
    console.error('Demo login failed:', error);
    res.status(500).json({ error: 'تعذر بدء الجلسة التجريبية حالياً.' });
  }
});

// 2. Staff Email & Password Login (Rate-limited + scrypt verification)
const passwordLoginSchema = z.object({
  email: z.string().email('يرجى إدخال بريد إلكتروني صحيح.'),
  password: z.string().min(6, 'كلمة المرور يجب أن تتكون من 6 أحرف على الأقل.'),
});

authRouter.post('/login', async (req, res) => {
  try {
    await ensurePlatformAndDemoSeed();
    const rateKey = `login:${req.ip ?? 'unknown'}`;
    if (!checkRateLimit(rateKey, 12, 60_000)) {
      res.status(429).json({ error: 'تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار دقيقة.' });
      return;
    }

    const parsed = passwordLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات الدخول غير صحيحة.' });
      return;
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const [foundUser] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);

    if (!foundUser || !foundUser.passwordHash || !verifyPassword(parsed.data.password, foundUser.passwordHash)) {
      await recordAuditLog({
        tenantId: foundUser?.tenantId ?? null,
        userId: foundUser?.id ?? null,
        actorEmail: normalizedEmail,
        action: 'LOGIN_FAILED',
        entityType: 'USER',
        ipAddress: req.ip ?? null,
      });
      res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
      return;
    }

    if (!foundUser.isActive || foundUser.deletedAt !== null) {
      res.status(403).json({ error: 'تم تعطيل هذا الحساب من قبل إدارة العيادة.' });
      return;
    }

    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await db.insert(authSessions).values({
      userId: foundUser.id,
      tenantId: foundUser.tenantId,
      tokenHash,
      expiresAt,
      ipAddress: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
    });

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, foundUser.id));

    await recordAuditLog({
      tenantId: foundUser.tenantId,
      userId: foundUser.id,
      actorEmail: foundUser.email,
      action: 'LOGIN_SUCCESS',
      entityType: 'USER',
      entityId: foundUser.id,
      ipAddress: req.ip ?? null,
    });

    const role = foundUser.primaryRole as RoleCode;
    const tenant = await buildTenantPayload(foundUser.tenantId);

    res.json({
      sessionToken: rawToken,
      user: {
        id: foundUser.id,
        uid: foundUser.uid,
        email: foundUser.email,
        fullName: foundUser.fullName,
        phone: foundUser.phone,
        avatarUrl: foundUser.avatarUrl,
        primaryRole: role,
        permissions: resolveUserPermissions(role, foundUser.customPermissionsJson),
        tenantId: foundUser.tenantId,
        branchId: foundUser.branchId,
        isDemo: foundUser.isDemo,
        isSuperAdmin: role === 'SUPER_ADMIN',
      },
      tenant,
    });
  } catch (error) {
    console.error('Staff login error:', error);
    res.status(500).json({ error: 'حدث خطأ أثناء تسجيل الدخول.' });
  }
});

// 3. Register a Brand-New SaaS Clinic (Multi-Tenant Onboarding with Explicit Specialty Separation)
const registerClinicSchema = z.object({
  clinicNameAr: z.string().min(3, 'اسم العيادة بالعربية مطلوب (3 أحرف على الأقل).'),
  clinicNameEn: z.string().min(2).optional(),
  ownerName: z.string().min(3, 'اسم الطبيب أو مالك العيادة مطلوب.'),
  email: z.string().email('البريد الإلكتروني غير صالح.'),
  password: z.string().min(8, 'كلمة المرور يجب ألا تقل عن 8 أحرف.'),
  phone: z.string().min(8, 'رقم الهاتف مطلوب.'),
  currency: z.string().default('EGP'),
  primarySpecialtyCode: z
    .string()
    .trim()
    .refine((v) => isValidMedicalSpecialtyCode(v), {
      message: 'يرجى اختيار تخصص طبي صالح من قائمة التخصصات المعتمدة.',
    })
    .optional(),
  practiceMode: z.enum(['SINGLE_SPECIALTY', 'MULTI_SPECIALTY']).optional(),
  additionalSpecialtyCodes: z
    .array(
      z.string().trim().refine((v) => isValidMedicalSpecialtyCode(v), {
        message: 'أحد التخصصات الإضافية المختارة غير صالح.',
      }),
    )
    .max(11)
    .optional(),
});

authRouter.post('/register-clinic', async (req, res) => {
  try {
    await ensurePlatformAndDemoSeed();
    await ensureMultiSpecialtyCatalogSeed();

    const rateKey = `reg:${req.ip ?? 'unknown'}`;
    if (!checkRateLimit(rateKey, 6, 60_000)) {
      res.status(429).json({ error: 'يرجى الانتظار قليلاً قبل إنشاء حساب جديد.' });
      return;
    }

    const parsed = registerClinicSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'بيانات التسجيل غير مكتملة.' });
      return;
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const [existingUser] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (existingUser) {
      res.status(409).json({ error: 'هذا البريد الإلكتروني مسجل بالفعل في النظام.' });
      return;
    }

    const resolvedSpecs = resolveRegistrationSpecialtyCodes({
      primarySpecialtyCode: parsed.data.primarySpecialtyCode,
      practiceMode: parsed.data.practiceMode,
      additionalSpecialtyCodes: parsed.data.additionalSpecialtyCodes,
      clinicNameAr: parsed.data.clinicNameAr,
      clinicNameEn: parsed.data.clinicNameEn,
    });

    const slugBase =
      (parsed.data.clinicNameEn || 'clinic')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'clinic';
    const uniqueSlug = `${slugBase}-${Date.now().toString(36)}`;

    const [trialPlan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.code, 'FREE_TRIAL'))
      .limit(1);

    const created = await db.transaction(async (tx) => {
      const [newTenant] = await tx
        .insert(tenants)
        .values({
          slug: uniqueSlug,
          nameAr: parsed.data.clinicNameAr.trim(),
          nameEn: (parsed.data.clinicNameEn || parsed.data.clinicNameAr).trim(),
          phone: parsed.data.phone.trim(),
          email: normalizedEmail,
          currency: parsed.data.currency || 'EGP',
          isDemo: false,
          isActive: true,
        })
        .returning();

      const trialEnd = new Date(Date.now() + 14 * 86400000);
      if (trialPlan) {
        await tx.insert(subscriptions).values({
          tenantId: newTenant.id,
          planId: trialPlan.id,
          status: 'TRIAL',
          endDate: trialEnd,
          amountPaid: '0',
        });
      }

      const [mainBranch] = await tx
        .insert(branches)
        .values({
          tenantId: newTenant.id,
          nameAr: 'الفرع الرئيسي',
          nameEn: 'Main Branch',
          phone: parsed.data.phone.trim(),
          managerName: parsed.data.ownerName.trim(),
          isMain: true,
        })
        .returning();

      // Strictly provision ONLY the doctor's selected specialty(ies)
      const { primaryLegacySpecialtyId, primaryMedSpec } =
        await provisionTenantSelectedSpecialties(tx, {
          tenantId: newTenant.id,
          selectedCodes: resolvedSpecs.enabledSpecialtyCodes,
        });

      const [ownerUser] = await tx
        .insert(users)
        .values({
          tenantId: newTenant.id,
          branchId: mainBranch.id,
          uid: `hkm_local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          email: normalizedEmail,
          passwordHash: hashPassword(parsed.data.password),
          fullName: parsed.data.ownerName.trim(),
          phone: parsed.data.phone.trim(),
          primaryRole: 'CLINIC_OWNER',
          isDemo: false,
          lastLoginAt: new Date(),
        })
        .returning();

      // When the doctor explicitly chose their specialty during onboarding, auto-create their initial
      // doctor profile, 7-day working schedule, and specialty service catalog so their clinic works immediately
      if (parsed.data.primarySpecialtyCode && primaryLegacySpecialtyId && primaryMedSpec) {
        const specMeta = SPECIALTY_SHORT_LABELS[resolvedSpecs.primarySpecialtyCode];
        const [ownerDoctor] = await tx
          .insert(doctors)
          .values({
            tenantId: newTenant.id,
            userId: ownerUser.id,
            branchId: mainBranch.id,
            specialtyId: primaryLegacySpecialtyId,
            fullName: parsed.data.ownerName.trim(),
            qualification: specMeta?.doctorQualificationAr ?? `استشاري ${primaryMedSpec.nameAr}`,
            experienceYears: 8,
            phone: parsed.data.phone.trim(),
            email: normalizedEmail,
            consultationFee: primaryMedSpec.defaultFee,
            revenueSharePercent: '50',
            isActive: true,
            isDemo: false,
          })
          .returning();

        const scheduleRows = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
          tenantId: newTenant.id,
          doctorId: ownerDoctor.id,
          branchId: mainBranch.id,
          dayOfWeek,
          startTime: '09:00',
          endTime: '17:00',
          slotDurationMin: primaryMedSpec.defaultDurationMin,
          isLeaveDay: dayOfWeek === 5, // Friday leave
        }));
        await tx.insert(doctorSchedules).values(scheduleRows);

        const followUpPrice = String(
          Math.max(100, Math.round(Number(primaryMedSpec.defaultFee) * 0.5)),
        );
        await tx.insert(appointmentServices).values([
          {
            tenantId: newTenant.id,
            specialtyId: primaryLegacySpecialtyId,
            nameAr: `كشف ${primaryMedSpec.nameAr}`,
            nameEn: `${primaryMedSpec.nameEn} Consultation`,
            price: primaryMedSpec.defaultFee,
            durationMin: primaryMedSpec.defaultDurationMin,
            isCatalogItem: true,
          },
          {
            tenantId: newTenant.id,
            specialtyId: primaryLegacySpecialtyId,
            nameAr: `متابعة ${primaryMedSpec.nameAr}`,
            nameEn: `${primaryMedSpec.nameEn} Follow-Up`,
            price: followUpPrice,
            durationMin: Math.max(15, Math.round(primaryMedSpec.defaultDurationMin * 0.7)),
            isCatalogItem: true,
          },
        ]);
      }

      const { rawToken, tokenHash } = generateSessionToken();
      await tx.insert(authSessions).values({
        userId: ownerUser.id,
        tenantId: newTenant.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        ipAddress: req.ip ?? null,
      });

      return { newTenant, ownerUser, rawToken };
    });

    await recordAuditLog({
      tenantId: created.newTenant.id,
      userId: created.ownerUser.id,
      actorEmail: created.ownerUser.email,
      action: 'CLINIC_REGISTERED',
      entityType: 'TENANT',
      entityId: created.newTenant.id,
      metadata: {
        primarySpecialtyCode: resolvedSpecs.primarySpecialtyCode,
        enabledSpecialtyCodes: resolvedSpecs.enabledSpecialtyCodes,
        practiceMode: resolvedSpecs.practiceMode,
      },
      ipAddress: req.ip ?? null,
    });

    const tenant = await buildTenantPayload(created.newTenant.id);
    res.status(201).json({
      sessionToken: created.rawToken,
      user: {
        id: created.ownerUser.id,
        uid: created.ownerUser.uid,
        email: created.ownerUser.email,
        fullName: created.ownerUser.fullName,
        phone: created.ownerUser.phone,
        primaryRole: 'CLINIC_OWNER',
        permissions: resolveUserPermissions('CLINIC_OWNER', null),
        tenantId: created.newTenant.id,
        branchId: created.ownerUser.branchId,
        isDemo: false,
        isSuperAdmin: false,
      },
      tenant,
    });
  } catch (error) {
    console.error('Clinic registration failed:', error);
    res.status(500).json({ error: 'تعذر إنشاء حساب العيادة الجديد. يرجى المحاولة مرة أخرى.' });
  }
});

// 4. Sync Firebase Google User & Provision Clinic if Needed
authRouter.post('/firebase-sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformAndDemoSeed();
    await ensureMultiSpecialtyCatalogSeed();
    const ctx = req.authContext!;
    let activeTenantId = ctx.tenantId;

    // If user signed in with Google for the first time and has no clinic yet, create a dedicated clinic workspace
    if (!activeTenantId) {
      const requestedClinicName =
        typeof req.body?.clinicNameAr === 'string' && req.body.clinicNameAr.trim().length >= 3
          ? req.body.clinicNameAr.trim()
          : `عيادة ${ctx.fullName}`;

      const resolvedSpecs = resolveRegistrationSpecialtyCodes({
        primarySpecialtyCode:
          typeof req.body?.primarySpecialtyCode === 'string'
            ? req.body.primarySpecialtyCode
            : undefined,
        practiceMode:
          req.body?.practiceMode === 'MULTI_SPECIALTY' ? 'MULTI_SPECIALTY' : 'SINGLE_SPECIALTY',
        additionalSpecialtyCodes: Array.isArray(req.body?.additionalSpecialtyCodes)
          ? req.body.additionalSpecialtyCodes
          : undefined,
        clinicNameAr: requestedClinicName,
      });

      const [trialPlan] = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.code, 'PROFESSIONAL'))
        .limit(1);

      const provisioned = await db.transaction(async (tx) => {
        const [newTenant] = await tx
          .insert(tenants)
          .values({
            slug: `clinic-${ctx.userId}-${Date.now().toString(36)}`,
            nameAr: requestedClinicName,
            nameEn: requestedClinicName,
            email: ctx.email,
            currency: 'EGP',
            isDemo: false,
            isActive: true,
          })
          .returning();

        if (trialPlan) {
          await tx.insert(subscriptions).values({
            tenantId: newTenant.id,
            planId: trialPlan.id,
            status: 'ACTIVE',
            endDate: new Date(Date.now() + 30 * 86400000),
            amountPaid: '0',
          });
        }

        const [mainBranch] = await tx
          .insert(branches)
          .values({
            tenantId: newTenant.id,
            nameAr: 'الفرع الرئيسي',
            nameEn: 'Main Branch',
            managerName: ctx.fullName,
            isMain: true,
          })
          .returning();

        const { primaryLegacySpecialtyId, primaryMedSpec } =
          await provisionTenantSelectedSpecialties(tx, {
            tenantId: newTenant.id,
            selectedCodes: resolvedSpecs.enabledSpecialtyCodes,
            activatedByUserId: ctx.userId,
          });

        if (primaryLegacySpecialtyId && primaryMedSpec) {
          const specMeta = SPECIALTY_SHORT_LABELS[resolvedSpecs.primarySpecialtyCode];
          const [ownerDoctor] = await tx
            .insert(doctors)
            .values({
              tenantId: newTenant.id,
              userId: ctx.userId,
              branchId: mainBranch.id,
              specialtyId: primaryLegacySpecialtyId,
              fullName: ctx.fullName,
              qualification: specMeta?.doctorQualificationAr ?? `استشاري ${primaryMedSpec.nameAr}`,
              experienceYears: 8,
              phone: '01000000000',
              email: ctx.email,
              consultationFee: primaryMedSpec.defaultFee,
              revenueSharePercent: '50',
              isActive: true,
              isDemo: false,
            })
            .returning();

          const scheduleRows = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
            tenantId: newTenant.id,
            doctorId: ownerDoctor.id,
            branchId: mainBranch.id,
            dayOfWeek,
            startTime: '09:00',
            endTime: '17:00',
            slotDurationMin: primaryMedSpec.defaultDurationMin,
            isLeaveDay: dayOfWeek === 5,
          }));
          await tx.insert(doctorSchedules).values(scheduleRows);
        }

        await tx
          .update(users)
          .set({ tenantId: newTenant.id, branchId: mainBranch.id })
          .where(eq(users.id, ctx.userId));

        return newTenant;
      });

      activeTenantId = provisioned.id;
    }

    const tenant = await buildTenantPayload(activeTenantId);
    res.json({
      user: {
        id: ctx.userId,
        uid: ctx.uid,
        email: ctx.email,
        fullName: ctx.fullName,
        primaryRole: ctx.role,
        permissions: ctx.permissions,
        tenantId: activeTenantId,
        branchId: ctx.branchId,
        isDemo: ctx.isDemo,
        isSuperAdmin: ctx.isSuperAdmin,
      },
      tenant,
    });
  } catch (error) {
    console.error('Firebase user sync failed:', error);
    res.status(500).json({ error: 'تعذر مزامنة حساب المستخدم.' });
  }
});

// 5. Current Session Info
authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authContext!;
    const tenant = await buildTenantPayload(ctx.tenantId);
    res.json({
      user: {
        id: ctx.userId,
        uid: ctx.uid,
        email: ctx.email,
        fullName: ctx.fullName,
        primaryRole: ctx.role,
        permissions: ctx.permissions,
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        isDemo: ctx.isDemo,
        isSuperAdmin: ctx.isSuperAdmin,
      },
      tenant,
    });
  } catch (error) {
    console.error('Fetch /me failed:', error);
    res.status(500).json({ error: 'تعذر قراءة بيانات الجلسة.' });
  }
});

// 6. Logout & Revoke Opaque Session
authRouter.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const authHeader = req.headers.authorization ?? '';
    const token = authHeader.slice('Bearer '.length).trim();
    if (token.startsWith('hkm_')) {
      const tokenHash = sha256Hex(token);
      await db
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.tokenHash, tokenHash)));
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ error: 'تعذر إنهاء الجلسة.' });
  }
});
