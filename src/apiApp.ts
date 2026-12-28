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

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with AI Studio preview iframe and Cloud Run production
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '12mb' }));

  // Health Check Endpoint (for Cloud Run / VPS load balancers — no eager DB connection probe on boot)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'HAKEEM AI Healthcare SaaS',
      timestamp: new Date().toISOString(),
    });
  });

  // Mount REST API modules
  app.use('/api/auth', authRouter);
  app.use('/api', signedMedicalImageStreamRouter);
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
