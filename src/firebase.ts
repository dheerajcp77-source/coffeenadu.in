import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  inMemoryPersistence,
  initializeAuth,
  signInWithPopup,
  type Auth,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  getCachedValue,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
  setCachedValue,
} from './services/firestoreOptimizer';

export const ADMIN_OWNER_EMAILS = [
  'shwethashwethak85@gmail.com',
  'dheerajcp77@gmail.com',
] as const;

export const PRIMARY_ADMIN_EMAIL = ADMIN_OWNER_EMAILS[0];

export function isAdminOwnerEmail(email: string | null | undefined): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return ADMIN_OWNER_EMAILS.some((ownerEmail) => ownerEmail === normalized);
}

const app = initializeApp(firebaseConfig);

function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function createOptimizedFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: memoryLocalCache(),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

function createResilientAuth(): Auth {
  const persistences = (
    isEmbeddedIframe()
      ? [browserSessionPersistence, browserLocalPersistence, inMemoryPersistence]
      : [browserLocalPersistence, browserSessionPersistence, inMemoryPersistence]
  ).filter((p): p is NonNullable<typeof p> => Boolean(p));

  try {
    return initializeAuth(app, {
      persistence: persistences.length > 0 ? persistences : inMemoryPersistence,
      ...(browserPopupRedirectResolver
        ? { popupRedirectResolver: browserPopupRedirectResolver }
        : {}),
    });
  } catch {
    return getAuth(app);
  }
}

export const db = createOptimizedFirestore();
export const auth = createResilientAuth();

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const probe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  try {
    await probe();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        await probe();
      } catch (retryError) {
        if (
          retryError instanceof Error &&
          retryError.message.includes('the client is offline')
        ) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}
void testConnection();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGooglePopup(
  provider: GoogleAuthProvider = googleProvider
): Promise<UserCredential> {
  return browserPopupRedirectResolver
    ? signInWithPopup(auth, provider, browserPopupRedirectResolver)
    : signInWithPopup(auth, provider);
}

export function formatReadableFirebaseAuthError(error: unknown): string {
  const code =
    typeof (error as { code?: unknown })?.code === 'string'
      ? String((error as { code: string }).code)
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error || '');

  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    rawMessage.includes('auth/popup-closed-by-user') ||
    rawMessage.includes('auth/cancelled-popup-request')
  ) {
    return 'Sign-in popup was closed before completing login. Please try again.';
  }
  if (code === 'auth/popup-blocked' || rawMessage.includes('auth/popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized in Firebase Auth yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, or sign in with your Admin 2.0 password below.`;
  }
  if (
    code === 'auth/network-request-failed' ||
    rawMessage.includes('auth/network-request-failed')
  ) {
    return 'Network error while reaching Google/Firebase Authentication. Check your connection or ad-blocker and try again.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid email or password.';
  }
  if (code === 'auth/too-many-requests' || rawMessage.includes('auth/too-many-requests')) {
    return 'Too many sign-in attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/argument-error' || rawMessage.includes('auth/argument-error')) {
    return 'Google Sign-In popup could not initialize in this browser context. Please refresh the page or use your Admin 2.0 email and password.';
  }
  return rawMessage || 'Unable to complete sign-in.';
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaExceeded(error);
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatReadableFirestoreError(error: unknown): string {
  if (isFirestoreQuotaError(error)) {
    return 'Daily Firebase free read limit has been reached. Previously loaded news and events are shown from cache. Quota resets daily.';
  }
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed.error) {
      if (isFirestoreQuotaError(parsed.error)) {
        return 'Daily Firebase free read limit has been reached. Previously loaded news and events are shown from cache. Quota resets daily.';
      }
      if (parsed.error.toLowerCase().includes('permission')) {
        const currentUser = auth.currentUser;
        if (!currentUser) {
          return 'Permission denied. Your session signed out—please sign in again.';
        }
        if (!currentUser.emailVerified) {
          return `Permission denied because ${currentUser.email || 'your account'} is not verified yet. Please verify your email and refresh.`;
        }
        return `Permission denied for ${currentUser.email || 'current account'}. Please click Refresh Session or sign out and sign back in with an authorized admin account (${ADMIN_OWNER_EMAILS.join(' or ')}).`;
      }
      return parsed.error;
    }
  } catch {
    // Plain error string
  }
  return raw || 'Unable to complete database request.';
}

export async function ensureFreshVerifiedToken(user: User | null): Promise<boolean> {
  if (!user) return false;
  try {
    if (!user.emailVerified) {
      await user.reload();
    }
    if (!user.emailVerified) {
      return false;
    }
    const tokenResult = await user.getIdTokenResult();
    if (tokenResult.claims.email_verified !== true) {
      await user.getIdToken(true);
    }
    return true;
  } catch {
    return Boolean(user.emailVerified);
  }
}

export async function checkIsAuthorizedAdmin(user: User | null): Promise<boolean> {
  const verified = await ensureFreshVerifiedToken(user);
  if (!user || !verified) return false;
  if (isAdminOwnerEmail(user.email)) {
    return true;
  }
  const cacheKey = `admin_role:${user.uid}`;
  const cached = getCachedValue<boolean>(cacheKey);
  if (cached) {
    return cached.data;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    const allowed = snap.exists();
    setCachedValue(cacheKey, allowed, 10 * 60 * 1000);
    return allowed;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaExceeded(err);
      const stale = getCachedValue<boolean>(cacheKey, { allowStale: true });
      if (stale) return stale.data;
    }
    return false;
  }
}
