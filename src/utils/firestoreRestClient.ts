/**
 * Edge-compatible Firebase Firestore REST client (Cloudflare Workers V8 + Node.js Express).
 *
 * Uses pure Web Fetch + WebCrypto (`crypto.subtle`) with zero Node-only dependencies:
 * - Supports verified Admin Firebase ID Tokens (enforced natively by `firestore.rules` `isAdmin()`).
 * - Supports server-side Google OAuth2 via `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`
 *   (for Cloudflare Pages / external hosts) or GCP Metadata ADC (when IAM `roles/datastore.user`
 *   is granted on Cloud Run / AI Studio).
 * - Supports public non-PII reads via `GET /documents/<col>/<id>` and `POST /documents:runQuery`
 *   with the public Firebase Web API key (strictly governed by `firestore.rules`).
 */

import firebaseConfig from '../../firebase-applet-config.json';

export interface FirebaseServerEnv {
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_DATABASE_ID?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
}

export type FirestoreAuthMode = 'firebase_id_token' | 'service_account' | 'gcp_adc' | 'public_api_key';

export interface FirestoreQueryFilter {
  field: string;
  op: 'EQUAL' | 'NOT_EQUAL' | 'GREATER_THAN' | 'GREATER_THAN_OR_EQUAL' | 'LESS_THAN' | 'LESS_THAN_OR_EQUAL' | 'IN';
  value: unknown;
}

export interface FirestoreRequestOptions {
  env?: FirebaseServerEnv;
  /** Optional verified Firebase Auth ID token from an authenticated Admin caller. */
  idToken?: string | null;
  /** Force public API-key read mode (for public non-PII endpoints). */
  publicOnly?: boolean;
  /** Allow validated initial public creation (`currentDocument.exists = false`) for allowlisted collections. */
  allowPublicCreate?: boolean;
  /** Request timeout in ms (default 10s). */
  timeoutMs?: number;
}

export interface FirestoreBatchWriteOp {
  type: 'upsert' | 'delete';
  collection: string;
  docId: string;
  data?: Record<string, unknown>;
  /** When true, enforces `currentDocument: { exists: false }` (create-only). */
  createOnly?: boolean;
}

const PUBLIC_CREATABLE_COLLECTIONS = new Set<string>([
  'communityPosts',
  'contestEntries',
  'communityPendingUsers',
]);

export interface FirestoreBackendHealth {
  projectId: string;
  databaseId: string;
  authMode: FirestoreAuthMode;
  serverWriteConfigured: boolean;
  publicReadOk: boolean;
  serverWriteOk: boolean;
  error?: string;
}

interface FirestoreValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreRawDoc {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const OAUTH_SCOPE = 'https://www.googleapis.com/auth/datastore';
const OAUTH_TOKEN_URI = 'https://oauth2.googleapis.com/token';

let cachedServiceAccountToken: { token: string; expiresAtMs: number; cacheKey: string } | null = null;
let cachedAdcToken: { token: string; expiresAtMs: number } | null = null;
let adcUnavailableUntilMs = 0;

export function getFirebaseProjectMeta(env?: FirebaseServerEnv): {
  projectId: string;
  databaseId: string;
  apiKey: string;
  documentsBaseUrl: string;
  documentPathPrefix: string;
} {
  const projectId = (env?.FIREBASE_PROJECT_ID || firebaseConfig.projectId || '').trim();
  const databaseId = (env?.FIREBASE_DATABASE_ID || firebaseConfig.firestoreDatabaseId || '(default)').trim();
  const apiKey = (env?.FIREBASE_API_KEY || firebaseConfig.apiKey || '').trim();
  const documentPathPrefix = `projects/${projectId}/databases/${databaseId}/documents`;
  const documentsBaseUrl = `https://firestore.googleapis.com/v1/${documentPathPrefix}`;
  return { projectId, databaseId, apiKey, documentsBaseUrl, documentPathPrefix };
}

export function resolveRuntimeFirebaseEnv(explicitEnv?: FirebaseServerEnv): FirebaseServerEnv {
  if (explicitEnv) return explicitEnv;
  if (typeof process !== 'undefined' && process.env) {
    return {
      FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
      FIREBASE_DATABASE_ID: process.env.FIREBASE_DATABASE_ID,
      FIREBASE_API_KEY: process.env.FIREBASE_API_KEY,
      FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
      FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
      FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    };
  }
  return {};
}

// =============================================================================
// FIRESTORE VALUE CODEC (JSON <-> Firestore REST Wire Format)
// =============================================================================

export function toFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { integerValue: '0' };
    if (Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    const values: FirestoreValue[] = [];
    for (const item of value) {
      if (item === undefined) continue;
      values.push(toFirestoreValue(item));
    }
    return { arrayValue: { values } };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('timestampValue' in val) return String(val.timestampValue ?? '');
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values;
    return Array.isArray(arr) ? arr.map((item) => fromFirestoreValue(item)) : [];
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function encodeFirestoreFields(data: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

export function decodeFirestoreDoc<T = Record<string, unknown>>(doc: FirestoreRawDoc | null | undefined): T | null {
  if (!doc || !doc.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

export function extractDocIdFromName(name: string | undefined): string {
  if (!name) return '';
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

// =============================================================================
// WEBCRYPTO SERVICE ACCOUNT OAUTH2 & GCP ADC TOKEN ACQUISITION
// =============================================================================

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeJson(obj: Record<string, unknown>): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN [A-Z ]+-----/g, '')
    .replace(/-----END [A-Z ]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function parseServiceAccountCredentials(env?: FirebaseServerEnv): {
  clientEmail: string;
  privateKey: string;
} | null {
  const resolved = resolveRuntimeFirebaseEnv(env);
  if (resolved.FIREBASE_SERVICE_ACCOUNT_JSON && resolved.FIREBASE_SERVICE_ACCOUNT_JSON.trim()) {
    try {
      const parsed = JSON.parse(resolved.FIREBASE_SERVICE_ACCOUNT_JSON) as {
        client_email?: string;
        private_key?: string;
      };
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: parsed.client_email.trim(),
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      // Fall through to individual env vars
    }
  }
  const email = (resolved.FIREBASE_CLIENT_EMAIL || '').trim();
  const key = (resolved.FIREBASE_PRIVATE_KEY || '').trim();
  if (email && key && key.includes('PRIVATE KEY')) {
    return {
      clientEmail: email,
      privateKey: key.replace(/\\n/g, '\n'),
    };
  }
  return null;
}

async function mintServiceAccountAccessToken(
  clientEmail: string,
  privateKeyPem: string
): Promise<string | null> {
  const nowMs = Date.now();
  const cacheKey = `${clientEmail}:${privateKeyPem.length}`;
  if (
    cachedServiceAccountToken &&
    cachedServiceAccountToken.cacheKey === cacheKey &&
    cachedServiceAccountToken.expiresAtMs > nowMs + 60_000
  ) {
    return cachedServiceAccountToken.token;
  }

  try {
    const nowSec = Math.floor(nowMs / 1000);
    const header = base64UrlEncodeJson({ alg: 'RS256', typ: 'JWT' });
    const claimSet = base64UrlEncodeJson({
      iss: clientEmail,
      scope: OAUTH_SCOPE,
      aud: OAUTH_TOKEN_URI,
      iat: nowSec,
      exp: nowSec + 3600,
    });
    const signingInput = `${header}.${claimSet}`;
    const cryptoKey = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(privateKeyPem),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigBuf = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      new TextEncoder().encode(signingInput)
    );
    const assertion = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(sigBuf))}`;

    const resp = await fetch(OAUTH_TOKEN_URI, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8_000) : undefined,
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    const ttlMs = Math.max(300, (Number(json.expires_in) || 3600) - 300) * 1000;
    cachedServiceAccountToken = {
      token: json.access_token,
      expiresAtMs: nowMs + ttlMs,
      cacheKey,
    };
    return json.access_token;
  } catch {
    return null;
  }
}

async function fetchGcpAdcToken(): Promise<string | null> {
  // Only attempt metadata server inside Node.js GCP/Cloud Run runtimes (never Cloudflare Workers)
  if (typeof process === 'undefined' || !process.versions?.node) return null;
  const nowMs = Date.now();
  if (adcUnavailableUntilMs > nowMs) return null;
  if (cachedAdcToken && cachedAdcToken.expiresAtMs > nowMs + 60_000) {
    return cachedAdcToken.token;
  }
  try {
    const resp = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(1_200) : undefined,
      }
    );
    if (!resp.ok) {
      adcUnavailableUntilMs = nowMs + 5 * 60_000;
      return null;
    }
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      adcUnavailableUntilMs = nowMs + 5 * 60_000;
      return null;
    }
    cachedAdcToken = {
      token: json.access_token,
      expiresAtMs: nowMs + Math.max(300, (Number(json.expires_in) || 3600) - 300) * 1000,
    };
    return json.access_token;
  } catch {
    adcUnavailableUntilMs = nowMs + 5 * 60_000;
    return null;
  }
}

export async function resolveFirestoreAuth(opts?: FirestoreRequestOptions): Promise<{
  mode: FirestoreAuthMode;
  bearerToken: string | null;
  apiKey: string;
}> {
  const env = resolveRuntimeFirebaseEnv(opts?.env);
  const { apiKey } = getFirebaseProjectMeta(env);

  if (opts?.publicOnly) {
    return { mode: 'public_api_key', bearerToken: null, apiKey };
  }

  // 1. Explicit verified Admin Firebase ID Token (works immediately on both Cloudflare & Express via firestore.rules)
  const explicitIdToken = (opts?.idToken || '').trim();
  if (explicitIdToken && !explicitIdToken.startsWith('cn2.') && !explicitIdToken.startsWith('cn2cf.')) {
    return { mode: 'firebase_id_token', bearerToken: explicitIdToken, apiKey };
  }

  // 2. Service Account OAuth2 (Cloudflare Pages / external Node hosts)
  const sa = parseServiceAccountCredentials(env);
  if (sa) {
    const token = await mintServiceAccountAccessToken(sa.clientEmail, sa.privateKey);
    if (token) {
      return { mode: 'service_account', bearerToken: token, apiKey };
    }
  }

  // 3. GCP Metadata ADC (Cloud Run / AI Studio preview when roles/datastore.user is granted)
  const adcToken = await fetchGcpAdcToken();
  if (adcToken) {
    return { mode: 'gcp_adc', bearerToken: adcToken, apiKey };
  }

  return { mode: 'public_api_key', bearerToken: null, apiKey };
}

function makeAbortSignal(timeoutMs = DEFAULT_TIMEOUT_MS): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

function buildAuthHeaders(bearerToken: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  return headers;
}

function appendApiKey(url: string, apiKey: string, bearerToken: string | null): string {
  // Always include ?key= when using public API key or Firebase ID token
  if (!apiKey) return url;
  if (bearerToken && bearerToken.startsWith('ya29.')) {
    // OAuth2 access token does not require ?key=
    return url;
  }
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}key=${encodeURIComponent(apiKey)}`;
}

// =============================================================================
// CRUD & STRUCTURED QUERY PRIMITIVES
// =============================================================================

export async function firestoreGetDocument<T = Record<string, unknown>>(
  collectionId: string,
  docId: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; data: T | null; status: number; error?: string }> {
  const env = resolveRuntimeFirebaseEnv(opts?.env);
  const { documentsBaseUrl } = getFirebaseProjectMeta(env);
  const auth = await resolveFirestoreAuth(opts);
  const targetUrl = appendApiKey(
    `${documentsBaseUrl}/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`,
    auth.apiKey,
    auth.bearerToken
  );

  try {
    const resp = await fetch(targetUrl, {
      method: 'GET',
      headers: buildAuthHeaders(auth.bearerToken),
      signal: makeAbortSignal(opts?.timeoutMs),
    });
    if (resp.status === 404) {
      return { ok: true, data: null, status: 404 };
    }
    if (!resp.ok) {
      // If ADC token lacked IAM permission on a public doc, retry once with public API key
      if (resp.status === 403 && auth.mode === 'gcp_adc' && !opts?.publicOnly) {
        adcUnavailableUntilMs = Date.now() + 5 * 60_000;
        return firestoreGetDocument<T>(collectionId, docId, { ...opts, publicOnly: true });
      }
      const errText = await resp.text().catch(() => '');
      return { ok: false, data: null, status: resp.status, error: errText.slice(0, 300) };
    }
    const raw = (await resp.json()) as FirestoreRawDoc;
    return { ok: true, data: decodeFirestoreDoc<T>(raw), status: 200 };
  } catch (err) {
    return {
      ok: false,
      data: null,
      status: 0,
      error: err instanceof Error ? err.message : 'Firestore GET failed.',
    };
  }
}

export function buildStructuredQueryPayload(
  collectionId: string,
  options?: {
    filters?: FirestoreQueryFilter[];
    limit?: number;
  }
): Record<string, unknown> {
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId }],
  };

  const filters = options?.filters || [];
  if (filters.length === 1) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: filters[0].field },
        op: filters[0].op,
        value: toFirestoreValue(filters[0].value),
      },
    };
  } else if (filters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: 'AND',
        filters: filters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.field },
            op: f.op,
            value: toFirestoreValue(f.value),
          },
        })),
      },
    };
  }

  if (options?.limit && options.limit > 0) {
    structuredQuery.limit = Math.min(Math.floor(options.limit), 1000);
  }

  return { structuredQuery };
}

export async function firestoreQueryCollection<T = Record<string, unknown>>(
  collectionId: string,
  queryOpts?: {
    filters?: FirestoreQueryFilter[];
    limit?: number;
  },
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; items: T[]; status: number; error?: string }> {
  const env = resolveRuntimeFirebaseEnv(opts?.env);
  const { documentsBaseUrl } = getFirebaseProjectMeta(env);
  const auth = await resolveFirestoreAuth(opts);
  const targetUrl = appendApiKey(`${documentsBaseUrl}:runQuery`, auth.apiKey, auth.bearerToken);
  const payload = buildStructuredQueryPayload(collectionId, queryOpts);

  try {
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: buildAuthHeaders(auth.bearerToken),
      body: JSON.stringify(payload),
      signal: makeAbortSignal(opts?.timeoutMs),
    });
    if (!resp.ok) {
      if (resp.status === 403 && auth.mode === 'gcp_adc' && !opts?.publicOnly) {
        adcUnavailableUntilMs = Date.now() + 5 * 60_000;
        return firestoreQueryCollection<T>(collectionId, queryOpts, { ...opts, publicOnly: true });
      }
      const errText = await resp.text().catch(() => '');
      return { ok: false, items: [], status: resp.status, error: errText.slice(0, 300) };
    }

    const rows = (await resp.json()) as Array<{ document?: FirestoreRawDoc }>;
    const items: T[] = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row?.document?.fields) continue;
        const decoded = decodeFirestoreDoc<T>(row.document);
        if (decoded) items.push(decoded);
      }
    }
    return { ok: true, items, status: 200 };
  } catch (err) {
    return {
      ok: false,
      items: [],
      status: 0,
      error: err instanceof Error ? err.message : 'Firestore query failed.',
    };
  }
}

export async function firestoreUpsertDocument(
  collectionId: string,
  docId: string,
  data: Record<string, unknown>,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; status: number; error?: string }> {
  const env = resolveRuntimeFirebaseEnv(opts?.env);
  const { documentsBaseUrl } = getFirebaseProjectMeta(env);
  const auth = await resolveFirestoreAuth(opts);
  if (auth.mode === 'public_api_key') {
    if (opts?.allowPublicCreate && PUBLIC_CREATABLE_COLLECTIONS.has(collectionId)) {
      const commitRes = await firestoreBatchCommit(
        [{ type: 'upsert', collection: collectionId, docId, data, createOnly: true }],
        opts
      );
      return { ok: commitRes.ok, status: commitRes.status, error: commitRes.error };
    }
    return {
      ok: false,
      status: 403,
      error: 'Authenticated Admin token or Firebase server credentials required for writes.',
    };
  }

  const targetUrl = appendApiKey(
    `${documentsBaseUrl}/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`,
    auth.apiKey,
    auth.bearerToken
  );

  try {
    const resp = await fetch(targetUrl, {
      method: 'PATCH',
      headers: buildAuthHeaders(auth.bearerToken),
      body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
      signal: makeAbortSignal(opts?.timeoutMs),
    });
    if (!resp.ok) {
      if (resp.status === 403 && auth.mode === 'gcp_adc') {
        adcUnavailableUntilMs = Date.now() + 5 * 60_000;
      }
      const errText = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, error: errText.slice(0, 300) };
    }
    return { ok: true, status: 200 };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Firestore upsert failed.',
    };
  }
}

export async function firestoreDeleteDocument(
  collectionId: string,
  docId: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; status: number; error?: string }> {
  const env = resolveRuntimeFirebaseEnv(opts?.env);
  const { documentsBaseUrl } = getFirebaseProjectMeta(env);
  const auth = await resolveFirestoreAuth(opts);
  if (auth.mode === 'public_api_key') {
    return {
      ok: false,
      status: 403,
      error: 'Authenticated Admin token or Firebase server credentials required for deletes.',
    };
  }

  const targetUrl = appendApiKey(
    `${documentsBaseUrl}/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`,
    auth.apiKey,
    auth.bearerToken
  );

  try {
    const resp = await fetch(targetUrl, {
      method: 'DELETE',
      headers: buildAuthHeaders(auth.bearerToken),
      signal: makeAbortSignal(opts?.timeoutMs),
    });
    if (resp.status === 404) return { ok: true, status: 404 };
    if (!resp.ok) {
      if (resp.status === 403 && auth.mode === 'gcp_adc') {
        adcUnavailableUntilMs = Date.now() + 5 * 60_000;
      }
      const errText = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, error: errText.slice(0, 300) };
    }
    return { ok: true, status: 200 };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Firestore delete failed.',
    };
  }
}

export function buildCommitWritesPayload(
  ops: FirestoreBatchWriteOp[],
  documentPathPrefix: string
): Array<Record<string, unknown>> {
  return ops.map((op) => {
    const name = `${documentPathPrefix}/${op.collection}/${op.docId}`;
    if (op.type === 'delete') {
      return { delete: name };
    }
    const write: Record<string, unknown> = {
      update: {
        name,
        fields: encodeFirestoreFields(op.data || {}),
      },
    };
    if (op.createOnly) {
      write.currentDocument = { exists: false };
    }
    return write;
  });
}

export async function firestoreBatchCommit(
  ops: FirestoreBatchWriteOp[],
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; committed: number; failed: number; status: number; error?: string }> {
  if (ops.length === 0) {
    return { ok: true, committed: 0, failed: 0, status: 200 };
  }

  const env = resolveRuntimeFirebaseEnv(opts?.env);
  const { documentsBaseUrl, documentPathPrefix } = getFirebaseProjectMeta(env);
  const auth = await resolveFirestoreAuth(opts);

  let effectiveOps = ops;
  if (auth.mode === 'public_api_key') {
    effectiveOps = ops.filter(
      (op) =>
        op.type === 'upsert' &&
        op.createOnly === true &&
        PUBLIC_CREATABLE_COLLECTIONS.has(op.collection)
    );
    if (effectiveOps.length === 0) {
      return {
        ok: false,
        committed: 0,
        failed: ops.length,
        status: 403,
        error: 'Authenticated Admin token or Firebase server credentials required for batch writes.',
      };
    }
  }

  const targetUrl = appendApiKey(`${documentsBaseUrl}:commit`, auth.apiKey, auth.bearerToken);
  const CHUNK_SIZE = 250;
  let committed = 0;

  for (let i = 0; i < effectiveOps.length; i += CHUNK_SIZE) {
    const chunk = effectiveOps.slice(i, i + CHUNK_SIZE);
    const writes = buildCommitWritesPayload(chunk, documentPathPrefix);
    try {
      const resp = await fetch(targetUrl, {
        method: 'POST',
        headers: buildAuthHeaders(auth.bearerToken),
        body: JSON.stringify({ writes }),
        signal: makeAbortSignal(opts?.timeoutMs || 15_000),
      });
      if (!resp.ok) {
        if (resp.status === 403 && auth.mode === 'gcp_adc') {
          adcUnavailableUntilMs = Date.now() + 5 * 60_000;
        }
        const errText = await resp.text().catch(() => '');
        return {
          ok: false,
          committed,
          failed: effectiveOps.length - committed,
          status: resp.status,
          error: errText.slice(0, 350),
        };
      }
      committed += chunk.length;
    } catch (err) {
      return {
        ok: false,
        committed,
        failed: effectiveOps.length - committed,
        status: 0,
        error: err instanceof Error ? err.message : 'Firestore batch commit failed.',
      };
    }
  }

  return { ok: true, committed, failed: 0, status: 200 };
}

export async function probeFirebaseBackendHealth(
  opts?: FirestoreRequestOptions
): Promise<FirestoreBackendHealth> {
  const env = resolveRuntimeFirebaseEnv(opts?.env);
  const meta = getFirebaseProjectMeta(env);
  const auth = await resolveFirestoreAuth(opts);

  const pubCheck = await firestoreQueryCollection('contestMonths', { limit: 1 }, {
    ...opts,
    publicOnly: true,
    timeoutMs: 6_000,
  });

  let serverWriteOk = false;
  let writeError: string | undefined;
  if (auth.mode !== 'public_api_key') {
    const adminRead = await firestoreQueryCollection('adminSettings', { limit: 1 }, {
      ...opts,
      timeoutMs: 6_000,
    });
    serverWriteOk = adminRead.ok;
    if (!adminRead.ok) {
      writeError = adminRead.error || `HTTP ${adminRead.status}`;
    }
  }

  return {
    projectId: meta.projectId,
    databaseId: meta.databaseId,
    authMode: auth.mode,
    serverWriteConfigured: auth.mode !== 'public_api_key',
    publicReadOk: pubCheck.ok,
    serverWriteOk,
    error: writeError || (pubCheck.ok ? undefined : pubCheck.error),
  };
}
