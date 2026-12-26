import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { sha256Hex } from '../lib/cryptoAuth.ts';
import { db } from '../db/index.ts';
import { authSessions, tenants, users } from '../db/schema.ts';
import { hasPermission, resolveUserPermissions } from '../utils/clinicalLogic.ts';
import { recordAuditLog } from '../services/auditService.ts';
import type { PermissionCode, RoleCode } from '../types/hakeem.ts';

export interface AuthContext {
  userId: number;
  uid: string;
  email: string;
  fullName: string;
  role: RoleCode;
  permissions: PermissionCode[];
  tenantId: number | null;
  branchId: number | null;
  isDemo: boolean;
  isSuperAdmin: boolean;
}

export interface AuthRequest extends Request {
  authContext?: AuthContext;
}

const DEFAULT_OWNER_EMAIL = 'titanforsoft@gmail.com';

async function resolveAndValidateTenantAccess(params: {
  req: AuthRequest;
  res: Response;
  userId: number;
  userEmail: string;
  role: RoleCode;
  baseTenantId: number | null;
}): Promise<{ ok: boolean; tenantId: number | null }> {
  const { req, res, userId, userEmail, role, baseTenantId } = params;
  const headerTenantRaw = req.headers['x-tenant-id'];
  let activeTenantId = baseTenantId;

  if (headerTenantRaw !== undefined && headerTenantRaw !== '') {
    const headerVal = Array.isArray(headerTenantRaw) ? headerTenantRaw[0] : headerTenantRaw;
    if (typeof headerVal !== 'string' || !/^\d+$/.test(headerVal.trim())) {
      res.status(400).json({ error: 'معرف العيادة المحدد في الترويسة غير صالح.' });
      return { ok: false, tenantId: null };
    }
    const requestedTenantId = parseInt(headerVal.trim(), 10);

    if (role !== 'SUPER_ADMIN') {
      if (requestedTenantId !== baseTenantId) {
        await recordAuditLog({
          tenantId: baseTenantId,
          userId,
          actorEmail: userEmail,
          action: 'CROSS_TENANT_HEADER_BLOCKED',
          entityType: 'TENANT',
          entityId: requestedTenantId,
          metadata: { path: req.originalUrl, method: req.method },
          ipAddress: req.ip ?? null,
        });
        res.status(403).json({
          error: 'غير مصرح: لا يمكنك الوصول إلى بيانات عيادة أخرى.',
          code: 'CROSS_TENANT_FORBIDDEN',
        });
        return { ok: false, tenantId: null };
      }
    } else {
      activeTenantId = requestedTenantId;
    }
  }

  if (activeTenantId !== null) {
    const [tenantRow] = await db
      .select({ id: tenants.id, isActive: tenants.isActive, deletedAt: tenants.deletedAt })
      .from(tenants)
      .where(eq(tenants.id, activeTenantId))
      .limit(1);

    if (!tenantRow || tenantRow.deletedAt !== null) {
      res.status(404).json({ error: 'العيادة المحددة غير موجودة في النظام.' });
      return { ok: false, tenantId: null };
    }

    if (!tenantRow.isActive && role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'حساب العيادة معطل مؤقتاً. يرجى التواصل مع إدارة المنصة.' });
      return { ok: false, tenantId: null };
    }
  }

  return { ok: true, tenantId: activeTenantId };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'غير مصرح: يرجى تسجيل الدخول للوصول إلى النظام.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'غير مصرح: رمز الجلسة فارغ.' });
    return;
  }

  try {
    // Path 1: Opaque Server Session Token (Staff Email/Password & Demo Clinic Isolation)
    if (token.startsWith('hkm_')) {
      const tokenHash = sha256Hex(token);
      const rows = await db
        .select({
          session: authSessions,
          user: users,
        })
        .from(authSessions)
        .innerJoin(users, eq(authSessions.userId, users.id))
        .where(
          and(
            eq(authSessions.tokenHash, tokenHash),
            isNull(authSessions.revokedAt),
            gt(authSessions.expiresAt, new Date()),
          ),
        )
        .limit(1);

      const match = rows[0];
      if (!match || !match.user.isActive || match.user.deletedAt !== null) {
        res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.' });
        return;
      }

      const role = match.user.primaryRole as RoleCode;
      const baseTenantId = match.session.tenantId ?? match.user.tenantId ?? null;
      const tenantCheck = await resolveAndValidateTenantAccess({
        req,
        res,
        userId: match.user.id,
        userEmail: match.user.email,
        role,
        baseTenantId,
      });
      if (!tenantCheck.ok) return;

      req.authContext = {
        userId: match.user.id,
        uid: match.user.uid,
        email: match.user.email,
        fullName: match.user.fullName,
        role,
        permissions: resolveUserPermissions(role, match.user.customPermissionsJson),
        tenantId: tenantCheck.tenantId,
        branchId: match.user.branchId,
        isDemo: match.user.isDemo,
        isSuperAdmin: role === 'SUPER_ADMIN',
      };
      next();
      return;
    }

    // Path 2: Firebase ID Token Cryptographic Verification
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email ?? '').toLowerCase();
    const configuredSuperAdmin = (process.env['SUPER_ADMIN_EMAIL'] ?? DEFAULT_OWNER_EMAIL).toLowerCase();
    const shouldBeSuperAdmin = email !== '' && email === configuredSuperAdmin;

    // Atomic user upsert via Firebase UID
    const upserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email: email || `${decoded.uid}@firebase.local`,
        fullName: decoded.name || (email ? email.split('@')[0] : 'مستخدم حكيم'),
        avatarUrl: decoded.picture ?? null,
        primaryRole: shouldBeSuperAdmin ? 'SUPER_ADMIN' : 'CLINIC_OWNER',
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          lastLoginAt: new Date(),
          ...(shouldBeSuperAdmin ? { primaryRole: 'SUPER_ADMIN' } : {}),
        },
      })
      .returning();

    const dbUser = upserted[0];
    if (!dbUser || !dbUser.isActive || dbUser.deletedAt !== null) {
      res.status(403).json({ error: 'حساب المستخدم غير مفعل.' });
      return;
    }

    const role = dbUser.primaryRole as RoleCode;
    const tenantCheck = await resolveAndValidateTenantAccess({
      req,
      res,
      userId: dbUser.id,
      userEmail: dbUser.email,
      role,
      baseTenantId: dbUser.tenantId,
    });
    if (!tenantCheck.ok) return;

    req.authContext = {
      userId: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      role,
      permissions: resolveUserPermissions(role, dbUser.customPermissionsJson),
      tenantId: tenantCheck.tenantId,
      branchId: dbUser.branchId,
      isDemo: dbUser.isDemo,
      isSuperAdmin: role === 'SUPER_ADMIN',
    };
    next();
  } catch (error) {
    console.error('Authentication verification failed:', error);
    res.status(401).json({ error: 'غير مصرح: رمز المصادقة غير صالح.' });
  }
};

export const requireTenant = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.authContext || !req.authContext.tenantId) {
    res.status(400).json({
      error: 'لم يتم ربط الحساب بعيادة بعد. يرجى إنشاء عيادتك أو اختيار عيادة للمتابعة.',
      code: 'NO_TENANT',
    });
    return;
  }
  next();
};

export const requirePermission = (permission: PermissionCode) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({ error: 'غير مصرح.' });
      return;
    }
    if (!hasPermission(ctx.role, permission, ctx.permissions)) {
      res.status(403).json({
        error: `عفواً، صلاحيات دورك الحالي لا تسمح بتنفيذ هذا الإجراء (${permission}).`,
      });
      return;
    }
    next();
  };
};

export const requireAnyPermission = (allowedPermissions: PermissionCode[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({ error: 'غير مصرح.' });
      return;
    }
    const granted = allowedPermissions.some((perm) => hasPermission(ctx.role, perm, ctx.permissions));
    if (!granted) {
      res.status(403).json({
        error: 'عفواً، صلاحيات دورك الحالي لا تسمح بالوصول إلى هذا المورد.',
      });
      return;
    }
    next();
  };
};

export const requireSuperAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.authContext || !req.authContext.isSuperAdmin) {
    res.status(403).json({ error: 'هذه الوحدة مخصصة لإدارة منصة HAKEEM AI (Super Admin) فقط.' });
    return;
  }
  next();
};
