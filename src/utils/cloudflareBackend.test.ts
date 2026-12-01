import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { ROLE_DEFAULT_PERMISSIONS } from '../types/admin2';
import {
  handleApiDirectOnCloudflare,
  signCfToken,
  type PagesEnv,
} from '../../functions/_cfBackend';

const TEST_ENV: PagesEnv = {
  ADMIN2_SESSION_SECRET: 'unit-test-cf-secret-material-123456',
  PUBLIC_SITE_URL: 'https://coffeenadu.in',
  APPS_SCRIPT_WEBAPP_URL: 'https://script.google.com/macros/s/AKfycbTestMockId123/exec',
  APPS_SCRIPT_API_SECRET: 'unit-test-apps-script-secret-1234',
};

const originalFetch = globalThis.fetch;
let mockNewsList = [
  {
    newsId: 'art-initial-1',
    title: '<b>ಕೊಪ್ಪದಲ್ಲಿ ಕಾಫಿ ಬೆಲೆ ಏರಿಕೆ</b>',
    description: 'ಕೊಪ್ಪ ತಾಲೂಕಿನಲ್ಲಿ ಅರೇಬಿಕಾ ಮತ್ತು ರೋಬಸ್ಟಾ ಕಾಫಿ ಧಾರಣೆ ಸ್ಥಿರವಾಗಿದೆ.',
    fullContent: ['ಪ್ಯಾರಾ 1'],
    category: 'Business',
    location: 'ಕೊಪ್ಪ',
    language: 'kn',
    imageUrl: 'https://example.com/coffee.jpg',
    imageThumbUrl: 'https://example.com/coffee-thumb.jpg',
    imageKey: 'coffee',
    watermarkApplied: true,
    author: 'Coffeenadu Desk',
    publishedDate: '29 Nov 2026',
    publishedTime: '09:00 AM',
    publishedTimestamp: 1795923000000,
    readTimeMinutes: 2,
    status: 'published',
    views: 42,
    featured: false,
    tags: '',
  },
];

async function callCf(
  pathname: string,
  options?: {
    method?: string;
    token?: string;
    body?: unknown;
    cookie?: string;
  }
): Promise<{ status: number; json: Record<string, unknown>; headers: Headers }> {
  const headers: Record<string, string> = {};
  if (options?.token) headers.authorization = `Bearer ${options.token}`;
  if (options?.cookie) headers.cookie = options.cookie;
  if (options?.body !== undefined) headers['content-type'] = 'application/json';

  const req = new Request(`https://coffeenadu.in${pathname}`, {
    method: options?.method || 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const resp = await handleApiDirectOnCloudflare({ request: req, env: TEST_ENV });
  const text = await resp.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: resp.status, json: parsed, headers: resp.headers };
}

before(() => {
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    // Mock Firestore REST & Google Auth calls so tests never hit live Firebase
    if (
      urlStr.includes('firestore.googleapis.com') ||
      urlStr.includes('identitytoolkit.googleapis.com') ||
      urlStr.includes('oauth2.googleapis.com')
    ) {
      if (urlStr.includes(':runQuery')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.includes('firestore.googleapis.com')) {
        const method = (init?.method || 'GET').toUpperCase();
        if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
          return new Response(JSON.stringify({ writeResults: [], name: 'mock-doc' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: { code: 404, message: 'NOT_FOUND' } }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    // Mock Google Apps Script Web App calls cleanly
    if (urlStr.startsWith('https://script.google.com/macros/s/')) {
      const parsedUrl = new URL(urlStr);
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'GET') {
        const action = parsedUrl.searchParams.get('action');
        if (action === 'getPublishedNews') {
          return new Response(
            JSON.stringify({
              ok: true,
              items: mockNewsList,
              total: mockNewsList.length,
              page: 1,
              limit: 50,
              hasMore: false,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (action === 'getEvents') {
          return new Response(
            JSON.stringify({ ok: true, items: [], total: 0, page: 1, limit: 100, hasMore: false }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (action === 'getNewsById') {
          const nid = parsedUrl.searchParams.get('newsId');
          const found = mockNewsList.find((n) => n.newsId === nid);
          return new Response(JSON.stringify({ ok: Boolean(found), item: found || null }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
      } else {
        const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const action = String(rawBody.action || '');
        if (action === 'getAdminStats') {
          return new Response(
            JSON.stringify({ ok: true, status: 'connected', availableBackups: 2, recentLogs: [] }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (action === 'createNews') {
          const data = (rawBody.data || {}) as Record<string, unknown>;
          const newsId = String(data.newsId || `news-${Date.now()}`);
          const createdItem = {
            ...mockNewsList[0],
            newsId,
            title: String(data.title || 'Untitled'),
            description: String(data.description || ''),
          };
          mockNewsList = [createdItem, ...mockNewsList.filter((n) => n.newsId !== newsId)];
          return new Response(
            JSON.stringify({ ok: true, newsId, item: createdItem }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (action === 'deleteNews') {
          const newsId = String(rawBody.newsId || '');
          mockNewsList = mockNewsList.filter((n) => n.newsId !== newsId);
          return new Response(JSON.stringify({ ok: true, newsId }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (action === 'createBackup') {
          return new Response(
            JSON.stringify({ ok: true, fileName: 'coffeenadu-backup-2026-11-29.json' }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    return originalFetch(input, init);
  };
});

after(() => {
  globalThis.fetch = originalFetch;
});

async function makeSuperAdminToken(): Promise<string> {
  return signCfToken(
    {
      id: 'adm-owner-1',
      email: 'shwethashwethak85@gmail.com',
      fullName: 'Shwetha K',
      role: 'super_admin',
      permissions: [...ROLE_DEFAULT_PERMISSIONS.super_admin],
      protectedSuperAdmin: true,
      authProvider: 'firebase',
      sid: `cf-test-${crypto.randomUUID()}`,
      exp: Date.now() + 3600_000,
    },
    TEST_ENV
  );
}

test('Cloudflare router never emits legacy standalone mode error on unknown routes', async () => {
  const token = await makeSuperAdminToken();
  const res = await callCf('/api/nonexistent-endpoint', { token });
  assert.equal(res.status, 404);
  assert.equal(res.json.ok, false);
  assert.doesNotMatch(String(res.json.error), /standalone Cloudflare mode|BACKEND_ORIGIN/i);
  assert.match(String(res.json.error), /Unknown API endpoint/);
});

test('CMS drafts create, edit, schedule, publish, archive, restore, meta, and delete work end to end', async () => {
  const token = await makeSuperAdminToken();

  // Create draft
  const createRes = await callCf('/api/admin2/cms/drafts', {
    method: 'POST',
    token,
    body: {
      titleKannada: 'ಕೊಪ್ಪ ಶಾಲಾ ಕಟ್ಟಡ ಉದ್ಘಾಟನೆ',
      summaryKannada: 'ನೂತನ ಶಾಲಾ ಕೊಠಡಿ ಲೋಕಾರ್ಪಣೆ.',
      bodyKannada: ['ಪ್ಯಾರಾ 1', 'ಪ್ಯಾರಾ 2'],
      category: 'Local',
      location: 'ಕೊಪ್ಪ',
      status: 'draft',
    },
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.json.ok, true);
  const draftId = String((createRes.json.draft as { id: string }).id);

  // Verify state reflects created draft
  const stateRes = await callCf('/api/admin2/cms/state', { token });
  assert.equal(stateRes.status, 200);
  assert.ok(Array.isArray(stateRes.json.drafts));
  assert.ok((stateRes.json.drafts as Array<{ id: string }>).some((d) => d.id === draftId));

  // Edit draft
  const updateRes = await callCf(`/api/admin2/cms/drafts/${encodeURIComponent(draftId)}`, {
    method: 'PUT',
    token,
    body: {
      titleKannada: 'ಕೊಪ್ಪ ಶಾಲಾ ಕಟ್ಟಡ ಭವ್ಯ ಉದ್ಘಾಟನೆ',
      status: 'scheduled',
      scheduledFor: new Date(Date.now() + 3600_000).toISOString(),
    },
  });
  assert.equal(updateRes.status, 200);
  assert.equal((updateRes.json.draft as { status: string }).status, 'scheduled');

  // Publish draft to Apps Script
  const pubRes = await callCf(`/api/admin2/cms/drafts/${encodeURIComponent(draftId)}/publish`, {
    method: 'POST',
    token,
  });
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.json.ok, true);
  const publishedNewsId = String(pubRes.json.newsId);

  // Archive & Restore article
  const archRes = await callCf(
    `/api/admin2/cms/articles/${encodeURIComponent(publishedNewsId)}/archive`,
    {
      method: 'POST',
      token,
      body: {
        articleSnapshot: {
          titleKannada: 'ಕೊಪ್ಪ ಶಾಲಾ ಕಟ್ಟಡ ಭವ್ಯ ಉದ್ಘಾಟನೆ',
          summaryKannada: 'ನೂತನ ಶಾಲಾ ಕೊಠಡಿ ಲೋಕಾರ್ಪಣೆ.',
          bodyKannada: ['ಪ್ಯಾರಾ 1'],
          category: 'Local',
          location: 'ಕೊಪ್ಪ',
        },
      },
    }
  );
  assert.equal(archRes.status, 200);
  assert.equal(archRes.json.ok, true);

  const restoreRes = await callCf(
    `/api/admin2/cms/articles/${encodeURIComponent(publishedNewsId)}/restore`,
    { method: 'POST', token }
  );
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.json.ok, true);

  // Update article language/SEO overlay meta
  const metaRes = await callCf(
    `/api/admin2/cms/articles/${encodeURIComponent(publishedNewsId)}/meta`,
    {
      method: 'PUT',
      token,
      body: { language: 'Bilingual', seo: { focusKeyword: 'Koppa School' } },
    }
  );
  assert.equal(metaRes.status, 200);
  assert.equal((metaRes.json.overlay as { language: string }).language, 'Bilingual');

  // Create and delete another draft
  const tempDraftRes = await callCf('/api/admin2/cms/drafts', {
    method: 'POST',
    token,
    body: { titleKannada: 'ತಾತ್ಕಾಲಿಕ ಸುದ್ದಿ' },
  });
  const tempId = String((tempDraftRes.json.draft as { id: string }).id);
  const delRes = await callCf(`/api/admin2/cms/drafts/${encodeURIComponent(tempId)}`, {
    method: 'DELETE',
    token,
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.json.ok, true);
});

test('SEO article metadata overrides persist and reflect in SEO audit', async () => {
  const token = await makeSuperAdminToken();

  const putRes = await callCf('/api/admin2/seo/article/art-initial-1', {
    method: 'PUT',
    token,
    body: {
      seoTitle: 'Custom Koppa Coffee Rates SEO Title',
      metaDescription: 'Updated meta description detailing daily coffee rates in Koppa Taluk.',
      focusKeyword: 'Koppa Coffee Rates',
    },
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.json.ok, true);

  const auditRes = await callCf('/api/admin2/seo/audit', { token });
  assert.equal(auditRes.status, 200);
  const item = (auditRes.json.items as Array<Record<string, unknown>>).find(
    (i) => i.articleId === 'art-initial-1'
  );
  assert.ok(item);
  assert.equal(item.seoTitle, 'Custom Koppa Coffee Rates SEO Title');
  assert.equal(item.focusKeyword, 'Koppa Coffee Rates');
});

test('Media Centre folders, asset registration, duplicate SHA detection, and move work', async () => {
  const token = await makeSuperAdminToken();

  const folderRes = await callCf('/api/admin2/media/folders', {
    method: 'POST',
    token,
    body: { name: 'Coffee Estate' },
  });
  assert.equal(folderRes.status, 201);
  assert.ok((folderRes.json.folders as string[]).includes('Coffee Estate'));

  const reg1 = await callCf('/api/admin2/media/register', {
    method: 'POST',
    token,
    body: {
      imageUrl: 'https://example.com/estate-1.jpg',
      fileName: 'estate-1.jpg',
      folder: 'Coffee Estate',
      sha256: 'deadbeef123456',
      watermarkApplied: true,
    },
  });
  assert.equal(reg1.status, 201);
  assert.equal(reg1.json.duplicateOf, null);

  const reg2 = await callCf('/api/admin2/media/register', {
    method: 'POST',
    token,
    body: {
      imageUrl: 'https://example.com/estate-copy.jpg',
      fileName: 'estate-copy.jpg',
      folder: 'General News',
      sha256: 'deadbeef123456',
    },
  });
  assert.equal(reg2.status, 201);
  assert.equal(reg2.json.duplicateOf, 'estate-1.jpg');

  const moveRes = await callCf('/api/admin2/media/folder', {
    method: 'PATCH',
    token,
    body: { imageUrl: 'https://example.com/estate-copy.jpg', folder: 'Coffee Estate' },
  });
  assert.equal(moveRes.status, 200);

  const listRes = await callCf('/api/admin2/media', { token });
  assert.equal(listRes.status, 200);
  assert.ok((listRes.json.duplicateHashes as string[]).includes('deadbeef123456'));
});

test('Automations list 9 defaults, preserve AI safety lock, and run actions', async () => {
  const token = await makeSuperAdminToken();

  const listRes = await callCf('/api/admin2/automations', { token });
  assert.equal(listRes.status, 200);
  const automations = listRes.json.automations as Array<Record<string, unknown>>;
  assert.equal(automations.length, 9);

  // AI draft safety lock must stay true even if false is sent
  const patchRes = await callCf('/api/admin2/automations/auto-scheduled-publisher', {
    method: 'PATCH',
    token,
    body: { enabled: true, config: { blockUnapprovedAiDrafts: false, intervalSeconds: 90 } },
  });
  assert.equal(patchRes.status, 200);
  const autoCfg = (patchRes.json.automation as { config: Record<string, unknown> }).config;
  assert.equal(autoCfg.blockUnapprovedAiDrafts, true);
  assert.equal(autoCfg.intervalSeconds, 90);

  // Manual runs: cache invalidation, daily digest report (creates notification), daily backup
  const runCache = await callCf('/api/admin2/automations/auto-cache-invalidation/run', {
    method: 'POST',
    token,
  });
  assert.equal(runCache.status, 200);
  assert.equal(runCache.json.ok, true);

  const runDigest = await callCf('/api/admin2/automations/auto-daily-report/run', {
    method: 'POST',
    token,
  });
  assert.equal(runDigest.status, 200);
  assert.match(String(runDigest.json.summary), /Daily Digest/);

  const notifList = await callCf('/api/admin2/notifications', { token });
  assert.equal(notifList.status, 200);
  assert.ok((notifList.json.unreadCount as number) >= 1);

  const markAllRead = await callCf('/api/admin2/notifications/read', {
    method: 'POST',
    token,
    body: { all: true },
  });
  assert.equal(markAllRead.status, 200);
  assert.equal(markAllRead.json.unreadCount, 0);

  const prefsRes = await callCf('/api/admin2/notifications/preferences', {
    method: 'PUT',
    token,
    body: { backupAlerts: false },
  });
  assert.equal(prefsRes.status, 200);
  assert.equal((prefsRes.json.preferences as { backupAlerts: boolean }).backupAlerts, false);
});

test('Multi-admin invitation, activation, PBKDF2 login, RBAC enforcement, password reset & session revocation work', async () => {
  const superToken = await makeSuperAdminToken();

  // Create delegated reporter (cannot manage admins or publish)
  const createRes = await callCf('/api/admin2/admins', {
    method: 'POST',
    token: superToken,
    body: {
      fullName: 'Koppa Reporter One',
      email: 'reporter1@coffeenadu.in',
      role: 'reporter',
    },
  });
  assert.equal(createRes.status, 201);
  const activationToken = String(createRes.json.activationToken);
  const accountId = String((createRes.json.account as { id: string }).id);
  assert.ok(activationToken.length >= 24);

  // Activate account with strong password
  const actRes = await callCf('/api/admin2/auth/activate', {
    method: 'POST',
    body: { token: activationToken, password: 'StrongReporterPassword#2026' },
  });
  assert.equal(actRes.status, 200);
  assert.equal(actRes.json.email, 'reporter1@coffeenadu.in');

  // Login with email + password
  const loginRes = await callCf('/api/admin2/auth/login', {
    method: 'POST',
    body: { email: 'reporter1@coffeenadu.in', password: 'StrongReporterPassword#2026' },
  });
  assert.equal(loginRes.status, 200);
  const reporterToken = String(loginRes.json.token);
  assert.ok(reporterToken.startsWith('cn2cf.'));

  // RBAC check: reporter CANNOT access /api/admin2/admins, CAN create a draft (cannot auto-schedule)
  const deniedAdmins = await callCf('/api/admin2/admins', { token: reporterToken });
  assert.equal(deniedAdmins.status, 403);

  const reporterDraft = await callCf('/api/admin2/cms/drafts', {
    method: 'POST',
    token: reporterToken,
    body: {
      titleKannada: 'ರಿಪೋರ್ಟರ್ ಕರಡು ಸುದ್ದಿ',
      status: 'scheduled',
      aiGenerated: true,
    },
  });
  assert.equal(reporterDraft.status, 201);
  // Safeguard downgrades unprivileged schedule attempt to 'draft'
  assert.equal((reporterDraft.json.draft as { status: string }).status, 'draft');

  // Reporter updates own password
  const setOwnRes = await callCf('/api/admin2/auth/set-own-password', {
    method: 'POST',
    token: reporterToken,
    body: { password: 'UpdatedReporterPassword#2026' },
  });
  assert.equal(setOwnRes.status, 200);

  // Revoke sessions immediately rejects reporterToken
  const revokeRes = await callCf(`/api/admin2/admins/${encodeURIComponent(accountId)}/revoke-sessions`, {
    method: 'POST',
    token: superToken,
  });
  assert.equal(revokeRes.status, 200);

  const staleAttempt = await callCf('/api/admin2/auth/me', { token: reporterToken });
  assert.equal(staleAttempt.status, 401);

  // Issue reset link & reset password
  const resetLinkRes = await callCf(`/api/admin2/admins/${encodeURIComponent(accountId)}/reset-link`, {
    method: 'POST',
    token: superToken,
  });
  assert.equal(resetLinkRes.status, 200);
  assert.equal(resetLinkRes.json.kind, 'reset');

  const resetDone = await callCf('/api/admin2/auth/reset-password', {
    method: 'POST',
    body: { token: String(resetLinkRes.json.token), password: 'BrandNewPassword#2026' },
  });
  assert.equal(resetDone.status, 200);

  const reloginRes = await callCf('/api/admin2/auth/login', {
    method: 'POST',
    body: { email: 'reporter1@coffeenadu.in', password: 'BrandNewPassword#2026' },
  });
  assert.equal(reloginRes.status, 200);

  // Security overview & delete delegated account
  const secRes = await callCf('/api/admin2/security/overview', { token: superToken });
  assert.equal(secRes.status, 200);
  assert.ok(Array.isArray(secRes.json.sessions));
  assert.ok(Array.isArray(secRes.json.auditLogs));
  assert.ok((secRes.json.loginHistory as unknown[]).length >= 1);

  const delAccRes = await callCf(`/api/admin2/admins/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
    token: superToken,
  });
  assert.equal(delAccRes.status, 200);
});

test('Ads upload-image accepts base64Data, ad mutations return stats, platform export works, and lead validates ID', async () => {
  const token = await makeSuperAdminToken();

  const imgRes = await callCf('/api/admin2/ads/upload-image', {
    method: 'POST',
    token,
    body: {
      base64Data: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      thumbBase64: 'data:image/jpeg;base64,/9j/4AAQ',
    },
  });
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.json.ok, true);
  assert.equal(imgRes.json.imageUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal(imgRes.json.imageThumbUrl, 'data:image/jpeg;base64,/9j/4AAQ');

  const createAdRes = await callCf('/api/admin2/ads', {
    method: 'POST',
    token,
    body: { title: 'Test Koppa Estate Ad', advertiserName: 'Estate Co' },
  });
  assert.equal(createAdRes.status, 200);
  assert.ok(createAdRes.json.stats);
  assert.ok(createAdRes.json.nextAdNumber);
  const adId = String((createAdRes.json.ad as { id: string }).id);

  const statusRes = await callCf(`/api/admin2/ads/${encodeURIComponent(adId)}/status`, {
    method: 'PATCH',
    token,
    body: { status: 'inactive' },
  });
  assert.equal(statusRes.status, 200);
  assert.ok(statusRes.json.stats);

  const exportRes = await callCf('/api/admin2/platform/export', { token });
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.json.ok, true);
  assert.ok(exportRes.json.data && typeof exportRes.json.data === 'object');

  const badLeadRes = await callCf('/api/storage/admin/news/bad$news!id/lead', {
    method: 'PATCH',
    token,
    body: { featured: true },
  });
  assert.equal(badLeadRes.status, 400);
});

test('Cloudflare contest timer update marks manuallyConfigured and immediately reflects in public overview', async () => {
  const token = await makeSuperAdminToken();

  // First load public overview to discover active month key & simulate warm edge cache
  const initialRes = await callCf('/api/public/contest/overview');
  assert.equal(initialRes.status, 200);
  const activeMonth = initialRes.json.activeMonth as {
    monthKey: string;
    startsAtIso: string;
    prizes: unknown[];
  };
  assert.ok(activeMonth?.monthKey);

  // Admin sets timer strictly after activeMonth.startsAtIso
  const baseStartMs = Date.parse(activeMonth.startsAtIso);
  const futureMs = (Number.isFinite(baseStartMs) ? baseStartMs : Date.now()) + 25 * 24 * 60 * 60 * 1000;
  const tomorrowEndIso = new Date(futureMs).toISOString().replace(/\.\d{3}Z$/, '+05:30');
  const cfgRes = await callCf(
    `/api/admin2/contest/months/${encodeURIComponent(activeMonth.monthKey)}/config`,
    {
      method: 'PUT',
      token,
      body: {
        startsAtIso: activeMonth.startsAtIso,
        endsAtIso: tomorrowEndIso,
        prizes: activeMonth.prizes,
        status: 'open',
        participationEnabled: true,
      },
    }
  );
  assert.equal(cfgRes.status, 200);
  assert.equal(cfgRes.json.ok, true);
  assert.equal((cfgRes.json.month as { endsAtIso: string }).endsAtIso, tomorrowEndIso);
  assert.equal((cfgRes.json.month as { manuallyConfigured?: boolean }).manuallyConfigured, true);

  // Subsequent public overview immediately serves updated endsAtIso
  const refreshedRes = await callCf('/api/public/contest/overview');
  assert.equal(refreshedRes.status, 200);
  const refreshedMonth = refreshedRes.json.activeMonth as { endsAtIso: string };
  assert.equal(refreshedMonth.endsAtIso, tomorrowEndIso);
});

test('Concurrent contest and news requests keep promises request-local and attach background tasks to waitUntil', async () => {
  const token = await makeSuperAdminToken();

  const runWithWaitUntil = async (pathname: string, authToken?: string) => {
    const bgTasks: Array<Promise<unknown>> = [];
    const headers: Record<string, string> = {};
    if (authToken) headers.authorization = `Bearer ${authToken}`;
    const req = new Request(`https://coffeenadu.in${pathname}`, { method: 'GET', headers });
    const resp = await handleApiDirectOnCloudflare({
      request: req,
      env: TEST_ENV,
      waitUntil: (p) => {
        bgTasks.push(p);
      },
    });
    const text = await resp.text();
    const settled = await Promise.allSettled(bgTasks);
    assert.ok(settled.every((r) => r.status === 'fulfilled'));
    return { status: resp.status, json: JSON.parse(text) as Record<string, unknown> };
  };

  const [pubContest1, pubContest2, adminContest, news1, news2] = await Promise.all([
    runWithWaitUntil('/api/public/contest/overview'),
    runWithWaitUntil('/api/public/contest/overview'),
    runWithWaitUntil('/api/admin2/contest/overview', token),
    runWithWaitUntil('/api/storage/news?page=1&limit=10'),
    runWithWaitUntil('/api/storage/news?page=1&limit=10'),
  ]);

  assert.equal(pubContest1.status, 200);
  assert.equal(pubContest2.status, 200);
  assert.equal(adminContest.status, 200);
  assert.equal(news1.status, 200);
  assert.equal(news2.status, 200);
  assert.equal(pubContest1.json.ok, true);
  assert.equal(adminContest.json.ok, true);
  assert.equal(news1.json.ok, true);
});

test('Re-submitting contest news under a corrected name (Savithri -> Sandeep) with the same mobile number updates website feed, public leaderboard, and admin views', async () => {
  const adminToken = await makeSuperAdminToken();
  const sharedMobile = '9845077665';

  // 1. User first submits under mistaken name "Savithri"
  const sub1 = await callCf('/api/public/contest/submit', {
    method: 'POST',
    body: {
      contributorName: 'Savithri',
      mobileNumber: sharedMobile,
      title: 'ಮೊದಲ ಸುದ್ದಿ ಶೀರ್ಷಿಕೆ ಕೊಪ್ಪ ವರದಿ',
      description:
        'ಇದು ಮೊದಲ ಬಾರಿಗೆ ತಪ್ಪಾದ ಹೆಸರಿನಲ್ಲಿ ಸಲ್ಲಿಸಲಾದ ಸ್ಥಳೀಯ ಸುದ್ದಿ ವಿವರಣೆಯಾಗಿದೆ. ಕೊಪ್ಪ ತಾಲೂಕಿನ ಗ್ರಾಮೀಣ ಮಾಹಿತಿ.',
      location: 'ಕೊಪ್ಪ',
      confirmOriginalNews: true,
    },
  });
  assert.equal(sub1.status, 201);
  const entry1Id = (sub1.json.entry as { id: string }).id;
  const post1Id = (sub1.json.post as { id: string }).id;

  // 2. Admin disqualifies/excludes and removes the mistaken first submission
  const disqRes = await callCf(
    `/api/admin2/contest/entries/${encodeURIComponent(entry1Id)}/eligibility`,
    {
      method: 'PATCH',
      token: adminToken,
      body: {
        eligibility: 'disqualified',
        reason: 'Mistaken contributor name submission',
        hidePost: true,
      },
    }
  );
  assert.equal(disqRes.status, 200);

  const delRes = await callCf(
    `/api/admin2/community/posts/${encodeURIComponent(post1Id)}`,
    {
      method: 'DELETE',
      token: adminToken,
    }
  );
  assert.equal(delRes.status, 200);

  // 3. Same user publishes another news using the same mobile number under name "Sandeep"
  const sub2 = await callCf('/api/public/contest/submit', {
    method: 'POST',
    body: {
      contributorName: 'Sandeep',
      mobileNumber: sharedMobile,
      title: 'ಎರಡನೇ ಸುದ್ದಿ ಶೀರ್ಷಿಕೆ ಶೃಂಗೇರಿ ವರದಿ',
      description:
        'ಇದು ಸಂದೀಪ್ ಹೆಸರಿನಲ್ಲಿ ಅದೇ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಂದ ಪ್ರಕಟಿಸಿದ ಹೊಸ ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿ ವಿವರಣೆಯಾಗಿದೆ.',
      location: 'ಶೃಂಗೇರಿ',
      confirmOriginalNews: true,
    },
  });
  assert.equal(sub2.status, 201);
  assert.equal((sub2.json.post as { authorName: string }).authorName, 'Sandeep');
  assert.equal((sub2.json.entry as { contributorName: string }).contributorName, 'Sandeep');

  // 4. Verify Website Community Feed displays "Sandeep"
  const feedRes = await callCf('/api/community/posts');
  assert.equal(feedRes.status, 200);
  const feedPosts = feedRes.json.posts as Array<{ id: string; authorName: string }>;
  const publishedPost = feedPosts.find(
    (p) => p.id === (sub2.json.post as { id: string }).id
  );
  assert.ok(publishedPost);
  assert.equal(publishedPost.authorName, 'Sandeep');

  // 5. Verify Public Contest Leaderboard displays "Sandeep" (never "Savithri")
  const pubOverview = await callCf('/api/public/contest/overview');
  assert.equal(pubOverview.status, 200);
  const leaderboard = pubOverview.json.userLeaderboard as Array<{
    displayName: string;
    topArticles: Array<{ id: string }>;
  }>;
  const sandeepLb = leaderboard.find((row) =>
    row.topArticles.some((a) => a.id === (sub2.json.entry as { id: string }).id)
  );
  assert.ok(sandeepLb, 'Expected Sandeep entry on public leaderboard');
  assert.equal(sandeepLb.displayName, 'Sandeep');
  assert.equal(
    leaderboard.some((row) => row.displayName === 'Savithri'),
    false
  );

  // 6. Verify Admin Contest Participants & Entries and Admin Community Users display "Sandeep"
  const adminOverview = await callCf('/api/admin2/contest/overview', {
    token: adminToken,
  });
  assert.equal(adminOverview.status, 200);
  const adminParticipants = adminOverview.json.participants as Array<{
    displayName: string;
    mobileNumber: string;
  }>;
  const matchedParticipant = adminParticipants.find(
    (p) => p.mobileNumber === sharedMobile
  );
  assert.ok(matchedParticipant);
  assert.equal(matchedParticipant.displayName, 'Sandeep');

  const adminUsersRes = await callCf('/api/admin2/community/users', {
    token: adminToken,
  });
  assert.equal(adminUsersRes.status, 200);
  const adminUsers = adminUsersRes.json.users as Array<{
    fullName: string;
    mobileNumber: string;
  }>;
  const matchedUser = adminUsers.find((u) => u.mobileNumber === sharedMobile);
  assert.ok(matchedUser);
  assert.equal(matchedUser.fullName, 'Sandeep');
});

test('Independent Advanced Contest Management System supports create, draft hiding, end current contest with duplicate protection, winners publishing, and non-destructive archiving', async () => {
  const adminToken = await makeSuperAdminToken();

  // 1. Unauthorized user cannot access admin managed contests
  const unauthRes = await callCf('/api/admin2/managed-contests');
  assert.equal(unauthRes.status, 401);

  // 2. Admin list returns seeded legacy ₹1,500 contest automatically
  const listRes = await callCf('/api/admin2/managed-contests', { token: adminToken });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.json.ok, true);
  const initialContests = listRes.json.contests as Array<{ id: string; totalPrizeAmountInr: number; status: string }>;
  const legacy = initialContests.find((c) => c.id === 'contest_monthly_1500_primary');
  assert.ok(legacy, 'Seeded legacy ₹1,500 contest must exist');
  assert.equal(legacy.totalPrizeAmountInr, 1500);

  // 3. Create a Draft contest and an Upcoming non-monthly Weekly contest
  const draftCreate = await callCf('/api/admin2/managed-contests', {
    method: 'POST',
    token: adminToken,
    body: {
      contestName: 'ಆಂತರಿಕ ಕರಡು ಸ್ಪರ್ಧೆ',
      description: 'Draft only',
      category: 'ವಿಶೇಷ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Special Contest)',
      startsAtIso: '2026-12-01T00:00:00+05:30',
      endsAtIso: '2026-12-07T23:59:59+05:30',
      totalPrizeAmountInr: 1000,
      firstPrizeAmountInr: 500,
      secondPrizeAmountInr: 300,
      thirdPrizeAmountInr: 200,
      status: 'draft',
    },
  });
  assert.equal(draftCreate.status, 201);
  const draftId = String((draftCreate.json.contest as { id: string }).id);

  const upcomingCreate = await callCf('/api/admin2/managed-contests', {
    method: 'POST',
    token: adminToken,
    body: {
      contestName: 'ಮಲೆನಾಡು ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
      description: '7-day rural reporting challenge',
      category: 'ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Weekly Contest)',
      startsAtIso: '2026-12-10T00:00:00+05:30',
      endsAtIso: '2026-12-17T23:59:59+05:30',
      totalPrizeAmountInr: 2000,
      firstPrizeAmountInr: 1000,
      secondPrizeAmountInr: 600,
      thirdPrizeAmountInr: 400,
      status: 'upcoming',
    },
  });
  assert.equal(upcomingCreate.status, 201);
  const upcomingId = String((upcomingCreate.json.contest as { id: string }).id);

  // 4. Public endpoint exposes upcoming contest and strictly hides draft contest
  const pubBeforeEnd = await callCf('/api/public/managed-contests');
  assert.equal(pubBeforeEnd.status, 200);
  const pubContests1 = pubBeforeEnd.json.contests as Array<{ id: string }>;
  assert.ok(pubContests1.some((c) => c.id === upcomingId));
  assert.equal(
    pubContests1.some((c) => c.id === draftId),
    false,
    'Draft contests must never be exposed publicly'
  );

  // 5. End the current ₹1,500 contest with official Kannada announcement & winners
  const endRes = await callCf('/api/admin2/managed-contests/contest_monthly_1500_primary/end', {
    method: 'POST',
    token: adminToken,
    body: {
      announcementKn:
        'ಪ್ರಸ್ತುತ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ. ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಭಾಗವಹಿಸಿದ ಎಲ್ಲಾ ಸ್ಪರ್ಧಿಗಳಿಗೆ ಧನ್ಯವಾದಗಳು. ವಿಜೇತರ ಪಟ್ಟಿಯನ್ನು ಕೆಳಗೆ ಪ್ರಕಟಿಸಲಾಗಿದೆ. ಮುಂದಿನ ಸ್ಪರ್ಧೆಯ ವಿವರಗಳಿಗಾಗಿ ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಜೊತೆ ಸಂಪರ್ಕದಲ್ಲಿರಿ!',
      publishWinners: true,
      winners: [
        { place: 'first', winnerName: 'Sandeep', prizeAmountInr: 800, description: 'ಶೃಂಗೇರಿ ವರದಿ' },
        { place: 'second', winnerName: 'Kavya', prizeAmountInr: 400 },
        { place: 'third', winnerName: 'Ramesh', prizeAmountInr: 200 },
      ],
    },
  });
  assert.equal(endRes.status, 200);
  assert.equal(endRes.json.ok, true);
  assert.equal((endRes.json.contest as { status: string }).status, 'ended');
  assert.equal((endRes.json.contest as { winnersPublished: boolean }).winnersPublished, true);

  // 6. Duplicate end attempt must be blocked (409)
  const dupEndRes = await callCf('/api/admin2/managed-contests/contest_monthly_1500_primary/end', {
    method: 'POST',
    token: adminToken,
    body: { announcementKn: 'Duplicate attempt' },
  });
  assert.equal(dupEndRes.status, 409);
  assert.equal(dupEndRes.json.alreadyEnded, true);

  // 7. Public endpoint immediately reflects ENDED status, announcement, winners, and isLegacyMonthlyEnded=true
  const pubAfterEnd = await callCf('/api/public/managed-contests');
  assert.equal(pubAfterEnd.status, 200);
  assert.equal(pubAfterEnd.json.isLegacyMonthlyEnded, true);
  const endedPrimary = pubAfterEnd.json.primaryEndedWithAnnouncement as {
    status: string;
    endAnnouncementKn: string;
    winners: Array<{ winnerName: string }>;
  };
  assert.equal(endedPrimary.status, 'ended');
  assert.ok(endedPrimary.endAnnouncementKn.includes('ಮುಂದಿನ ಸ್ಪರ್ಧೆ'));
  assert.equal(endedPrimary.winners.length, 3);

  // 8. Existing legacy leaderboard & prior submissions are 100% preserved, while new submissions are blocked
  const pubLegacyOverview = await callCf('/api/public/contest/overview');
  assert.equal(pubLegacyOverview.status, 200);
  const preservedLb = pubLegacyOverview.json.userLeaderboard as Array<{ displayName: string }>;
  assert.ok(
    preservedLb.some((r) => r.displayName === 'Sandeep'),
    'Existing submissions and leaderboard scores must remain 100% preserved after ending contest'
  );
  const blockedSub = await callCf('/api/public/contest/submit', {
    method: 'POST',
    body: {
      contributorName: 'Late Reporter',
      mobileNumber: '9845011223',
      title: 'ಮುಕ್ತಾಯದ ನಂತರದ ಸುದ್ದಿ ಪ್ರಯತ್ನ',
      description: 'ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡ ನಂತರ ಸಲ್ಲಿಸಲು ಪ್ರಯತ್ನಿಸಲಾದ ಸುದ್ದಿ ವಿವರಣೆ ಇದಾಗಿದೆ.',
      location: 'ಕೊಪ್ಪ',
      confirmOriginalNews: true,
    },
  });
  assert.equal(blockedSub.status, 403, 'New submissions must be prevented once contest is ended');

  // 9. Archive upcoming contest (non-destructive) and verify it disappears from public while remaining in admin list
  const archiveRes = await callCf(`/api/admin2/managed-contests/${encodeURIComponent(upcomingId)}`, {
    method: 'PUT',
    token: adminToken,
    body: { archived: true },
  });
  assert.equal(archiveRes.status, 200);
  assert.equal((archiveRes.json.contest as { archived: boolean }).archived, true);

  const pubAfterArchive = await callCf('/api/public/managed-contests');
  const pubIds = (pubAfterArchive.json.contests as Array<{ id: string }>).map((c) => c.id);
  assert.equal(pubIds.includes(upcomingId), false);
});


