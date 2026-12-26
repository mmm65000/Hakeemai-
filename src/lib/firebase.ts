import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

// Held exclusively in JavaScript memory (never stored in localStorage)
let memorySessionToken: string | null = null;
let selectedSuperAdminTenantId: number | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export function setSuperAdminInspectedTenant(tenantId: number | null): void {
  selectedSuperAdminTenantId = tenantId;
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export async function signOutAll(): Promise<void> {
  if (memorySessionToken) {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${memorySessionToken}` },
      });
    } catch {
      // Ignore network teardown error
    }
    memorySessionToken = null;
  }
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (memorySessionToken) {
    return memorySessionToken;
  }
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function apiFetch<T>(input: string, init: RequestInit = {}): Promise<T> {
  const token = await getActiveBearerToken();
  const headers = new Headers(init.headers);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (selectedSuperAdminTenantId) {
    headers.set('X-Tenant-Id', String(selectedSuperAdminTenantId));
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(input, { ...init, headers });
  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const errorMessage =
      (payload && typeof payload.error === 'string' && payload.error) ||
      `فشل الطلب برمز (${response.status})`;
    throw new Error(errorMessage);
  }

  return payload as T;
}
