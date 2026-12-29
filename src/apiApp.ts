import express, { type Express } from 'express';
import { authRouter } from './routes/authRoutes.ts';
import { clinicRouter } from './routes/clinicRoutes.ts';
import { operationsRouter } from './routes/operationsRoutes.ts';
import { specialtyRouter } from './routes/specialtyRoutes.ts';
import {
  imagingAndAiRouter,
  signedMedicalImageStreamRouter,
} from './routes/imagingAndAiRoutes.ts';
import { advancedClinicalRouter } from './routes/advancedClinicalRoutes.ts';
import {
  publicBookingRouter,
  tenantBookingAndInstallmentsRouter,
} from './routes/publicBookingAndInstallmentsRoutes.ts';

const PRODUCTION_ALLOWED_ORIGINS = new Set<string>([
  'https://drhakeemai.com',
  'https://www.drhakeemai.com',
]);

function normalizeOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return null;
  }
}

function isTrustedRequestOrigin(req: express.Request, originHeader: string): boolean {
  const normalizedOrigin = normalizeOrigin(originHeader);
  if (!normalizedOrigin) return false;

  if (PRODUCTION_ALLOWED_ORIGINS.has(normalizedOrigin)) {
    return true;
  }

  const configuredAppOrigin = normalizeOrigin(process.env['APP_URL']);
  if (configuredAppOrigin && normalizedOrigin === configuredAppOrigin) {
    return true;
  }

  const forwardedHostRaw = req.headers['x-forwarded-host'] ?? req.headers.host;
  const hostValue = Array.isArray(forwardedHostRaw) ? forwardedHostRaw[0] : forwardedHostRaw;
  if (hostValue) {
    const cleanHost = hostValue.split(',')[0]?.trim().toLowerCase();
    try {
      const originHost = new URL(normalizedOrigin).host.toLowerCase();
      if (cleanHost && originHost === cleanHost) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export function createApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers compatible with AI Studio preview iframe, Cloud Run, and https://drhakeemai.com
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
    if (req.secure || proto?.split(',')[0]?.trim() === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict Origin allowlist for https://drhakeemai.com, APP_URL, and same-host Cloud Run origins (never wildcard *)
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.length > 0) {
      if (isTrustedRequestOrigin(req, origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-Tenant-Id,X-Requested-With');
      } else if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(403).json({ error: 'مصدر الطلب غير مصرح به.' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '12mb' }));

  // Health Check Endpoint (for Cloud Run / Load Balancer readiness probes — no eager DB probe on boot)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'HAKEEM AI Healthcare SaaS',
      canonicalDomain: process.env['APP_URL'] || 'https://drhakeemai.com',
      timestamp: new Date().toISOString(),
    });
  });

  // Mount REST API modules
  app.use('/api/public', publicBookingRouter);
  app.use('/api/auth', authRouter);
  app.use('/api', signedMedicalImageStreamRouter);
  app.use('/api', tenantBookingAndInstallmentsRouter);
  app.use('/api', clinicRouter);
  app.use('/api', operationsRouter);
  app.use('/api', specialtyRouter);
  app.use('/api', imagingAndAiRouter);
  app.use('/api', advancedClinicalRouter);

  // API 404 fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'نقطة النهاية المطلوبة غير موجودة.' });
  });

  return app;
}
