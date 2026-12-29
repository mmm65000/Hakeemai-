import fs from 'node:fs';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function resolveFirebaseProjectId(): string | undefined {
  try {
    const configUrl = new URL('../../firebase-applet-config.json', import.meta.url);
    const parsed = JSON.parse(fs.readFileSync(configUrl, 'utf8')) as { projectId?: string };
    if (parsed.projectId) {
      return parsed.projectId;
    }
  } catch {
    // Fall back to standard GCP / Firebase environment variables in custom containers
  }
  return process.env['FIREBASE_PROJECT_ID'] ?? process.env['GOOGLE_CLOUD_PROJECT'];
}

const projectId = resolveFirebaseProjectId();

const adminApp = getApps().length
  ? getApp()
  : initializeApp(projectId ? { projectId } : undefined);

export const adminAuth = getAuth(adminApp);
