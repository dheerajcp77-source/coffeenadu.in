/**
 * Standalone Cloudflare Pages Functions handler for the independent
 * Advanced Contest Management System:
 *   - GET  /api/public/managed-contests
 *   - GET  /api/admin2/managed-contests
 *   - POST /api/admin2/managed-contests
 *   - PUT  /api/admin2/managed-contests/:id
 *   - POST /api/admin2/managed-contests/:id/end
 *   - PUT  /api/admin2/managed-contests/:id/winners
 *   - PUT  /api/admin2/managed-contests/:id/announcement
 *
 * Uses Edge-compatible Firestore REST client (`firestoreRestClient.ts`) directly against
 * the separate `/contests/{contestId}` collection, with zero cross-request promises.
 */

import type {
  AdvancedContestRecord,
  CreateOrUpdateAdvancedContestInput,
  EndCurrentContestInput,
  SaveAdvancedWinnersInput,
} from '../src/types/advancedContest';
import {
  DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
  LEGACY_MONTHLY_CONTEST_ID,
  applyEndContestTransition,
  buildManagedContestRecord,
  createSeedCurrentContestFromMonth,
  decodeManagedContestFromFirestoreDoc,
  groupContestsByStatus,
  normalizeContestStatus,
  sanitizeAdvancedWinnersList,
  sanitizeManagedContestForFirestore,
  selectPublicDisplayContests,
  validateAdvancedContestInput,
} from '../src/utils/advancedContestHelpers';
import {
  firestoreQueryCollection,
  firestoreUpsertDocument,
} from '../src/utils/firestoreRestClient';
import {
  loadSharedCommunityContestState,
  persistSharedCommunityContestDelta,
  type PagesEnvLike,
} from './_cfCommunityContestStore';

const FIRESTORE_COLLECTION = 'contests';

// Ephemeral isolate cache (safe fallback if Firestore credentials are unavailable in tests)
let cfManagedContestsCache: AdvancedContestRecord[] = [];

export function __resetCfManagedContestsCacheForTest(): void {
  cfManagedContestsCache = [];
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJsonBodySafe(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function buildLegacySeedOnCf(
  env: PagesEnvLike,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<AdvancedContestRecord> {
  try {
    const shared = await loadSharedCommunityContestState(env, { waitUntil });
    const activeMonth =
      shared.months.find((m) => m.monthKey === shared.activeMonthKey) ||
      shared.months[0] ||
      null;
    return createSeedCurrentContestFromMonth(activeMonth, shared.contentConfig);
  } catch {
    return createSeedCurrentContestFromMonth(null, null);
  }
}

function mergeIntoCache(docs: AdvancedContestRecord[]): AdvancedContestRecord[] {
  const byId = new Map<string, AdvancedContestRecord>();
  for (const item of cfManagedContestsCache) {
    byId.set(item.id, item);
  }
  for (const doc of docs) {
    const existing = byId.get(doc.id);
    if (!existing) {
      byId.set(doc.id, doc);
    } else {
      const nextMs = Date.parse(doc.updatedAt || '') || 0;
      const prevMs = Date.parse(existing.updatedAt || '') || 0;
      if (nextMs >= prevMs) {
        byId.set(doc.id, doc);
      }
    }
  }
  cfManagedContestsCache = Array.from(byId.values());
  return cfManagedContestsCache;
}

async function loadManagedContestsOnCf(opts: {
  env: PagesEnvLike;
  publicOnly: boolean;
  idToken?: string | null;
  waitUntil?: (p: Promise<unknown>) => void;
}): Promise<AdvancedContestRecord[]> {
  try {
    const queryOpts = opts.publicOnly
      ? {
          filters: [
            {
              field: 'status',
              op: 'IN' as const,
              value: ['active', 'upcoming', 'ended'],
            },
          ],
          limit: 100,
        }
      : { limit: 200 };

    const res = await firestoreQueryCollection<Record<string, unknown>>(
      FIRESTORE_COLLECTION,
      queryOpts,
      {
        env: opts.env,
        publicOnly: opts.publicOnly,
        idToken: opts.idToken || undefined,
        timeoutMs: 6_000,
      }
    );

    if (res.ok && Array.isArray(res.items) && res.items.length > 0) {
      const decoded = res.items
        .map((r) => decodeManagedContestFromFirestoreDoc(r))
        .filter((c): c is AdvancedContestRecord => Boolean(c));
      mergeIntoCache(decoded);
    }
  } catch {
    // Graceful fallback to isolate cache + legacy seed
  }

  if (!cfManagedContestsCache.some((c) => c.id === LEGACY_MONTHLY_CONTEST_ID)) {
    const seed = await buildLegacySeedOnCf(opts.env, opts.waitUntil);
    mergeIntoCache([seed]);
  }

  return cfManagedContestsCache;
}

async function syncLinkedMonthOnCf(
  monthKey: string,
  ended: boolean,
  actorEmail: string,
  env: PagesEnvLike,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<void> {
  try {
    const shared = await loadSharedCommunityContestState(env, { waitUntil });
    const targetKey = (monthKey || shared.activeMonthKey || '').trim();
    const month =
      shared.months.find((m) => m.monthKey === targetKey) ||
      shared.months.find((m) => m.monthKey === shared.activeMonthKey);
    if (!month) return;

    const nowIso = new Date().toISOString();
    if (ended) {
      if (month.status === 'open') {
        month.status = 'closed';
      }
      month.participationEnabled = false;
    } else {
      if (month.status === 'closed') {
        month.status = 'open';
      }
      month.participationEnabled = true;
    }
    month.manuallyConfigured = true;
    month.updatedAt = nowIso;

    await persistSharedCommunityContestDelta(
      env,
      shared,
      {
        contestMonth: month,
        bumpContestVersion: true,
      },
      { adminEmail: actorEmail, waitUntil }
    );
  } catch {
    // Non-fatal: never block managed contest persistence
  }
}

export async function handleCfAdvancedContestApi(
  request: Request,
  url: URL,
  requireAdmin: () => Promise<{ ok: boolean; email?: string }>,
  rawEnv?: PagesEnvLike,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<Response | null> {
  const env: PagesEnvLike = rawEnv || {};
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  // ---------------------------------------------------------------------------
  // PUBLIC ROUTE: GET /api/public/managed-contests
  // ---------------------------------------------------------------------------
  if (pathname === '/api/public/managed-contests' && method === 'GET') {
    const all = await loadManagedContestsOnCf({ env, publicOnly: true, waitUntil });
    const selection = selectPublicDisplayContests(all);
    const publicContests = [
      ...selection.activeContests,
      ...selection.upcomingContests,
      ...selection.endedContests,
    ];
    return jsonResp({
      ok: true,
      contests: publicContests,
      ...selection,
      updatedAt: new Date().toISOString(),
    });
  }

  // ---------------------------------------------------------------------------
  // ADMIN ROUTES: /api/admin2/managed-contests*
  // ---------------------------------------------------------------------------
  if (!pathname.startsWith('/api/admin2/managed-contests')) {
    return null;
  }

  const adminCheck = await requireAdmin();
  if (!adminCheck.ok) {
    return jsonResp({ ok: false, error: 'Unauthorized admin request.' }, 401);
  }
  const actor = adminCheck.email || 'admin@coffeenadu.in';
  const idToken = (request.headers.get('x-firebase-id-token') || '').trim() || null;

  // GET /api/admin2/managed-contests
  if (pathname === '/api/admin2/managed-contests' && method === 'GET') {
    const all = await loadManagedContestsOnCf({ env, publicOnly: false, idToken, waitUntil });
    const grouped = groupContestsByStatus(all);
    return jsonResp({
      ok: true,
      contests: all,
      grouped,
      defaultEndAnnouncementKn: DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
      updatedAt: new Date().toISOString(),
    });
  }

  // POST /api/admin2/managed-contests
  if (pathname === '/api/admin2/managed-contests' && method === 'POST') {
    const body = (await readJsonBodySafe(request)) as unknown as CreateOrUpdateAdvancedContestInput;
    const validation = validateAdvancedContestInput(body);
    if (!validation.ok) {
      return jsonResp({ ok: false, error: validation.error }, 400);
    }

    const all = await loadManagedContestsOnCf({ env, publicOnly: false, idToken, waitUntil });
    const created = buildManagedContestRecord(body, null, actor);
    if (all.some((c) => c.id === created.id)) {
      created.id = `${created.id}_${Date.now().toString(36)}`.slice(0, 100);
    }

    mergeIntoCache([created]);
    const writeRes = await firestoreUpsertDocument(
      FIRESTORE_COLLECTION,
      created.id,
      sanitizeManagedContestForFirestore(created),
      { env, idToken: idToken || undefined, timeoutMs: 8_000 }
    );

    return jsonResp(
      {
        ok: true,
        contest: created,
        firestoreSynced: writeRes.ok,
        ...(writeRes.ok ? {} : { firestoreError: writeRes.error }),
      },
      201
    );
  }

  // Match /api/admin2/managed-contests/:id[/action]
  const rest = pathname.slice('/api/admin2/managed-contests/'.length);
  const parts = rest.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  const contestId = decodeURIComponent(parts[0]);
  const action = parts[1] || '';

  const all = await loadManagedContestsOnCf({ env, publicOnly: false, idToken, waitUntil });
  const existing = all.find((c) => c.id === contestId);
  if (!existing) {
    return jsonResp({ ok: false, error: 'Contest not found.' }, 404);
  }

  // PUT /api/admin2/managed-contests/:id
  if (!action && method === 'PUT') {
    const body = (await readJsonBodySafe(request)) as Partial<CreateOrUpdateAdvancedContestInput> & {
      endAnnouncementPublished?: boolean;
      winnersPublished?: boolean;
    };
    const mergedInput: CreateOrUpdateAdvancedContestInput = {
      ...existing,
      ...body,
      contestName: body.contestName !== undefined ? body.contestName : existing.contestName,
      startsAtIso: body.startsAtIso !== undefined ? body.startsAtIso : existing.startsAtIso,
      endsAtIso: body.endsAtIso !== undefined ? body.endsAtIso : existing.endsAtIso,
      totalPrizeAmountInr:
        body.totalPrizeAmountInr !== undefined
          ? body.totalPrizeAmountInr
          : existing.totalPrizeAmountInr,
      status: body.status !== undefined ? normalizeContestStatus(body.status) : existing.status,
    };

    const validation = validateAdvancedContestInput(mergedInput);
    if (!validation.ok) {
      return jsonResp({ ok: false, error: validation.error }, 400);
    }

    const updated = buildManagedContestRecord(mergedInput, existing, actor);
    if (typeof body.endAnnouncementPublished === 'boolean') {
      updated.endAnnouncementPublished = body.endAnnouncementPublished;
      if (body.endAnnouncementPublished && !updated.endAnnouncementPublishedAt) {
        updated.endAnnouncementPublishedAt = updated.updatedAt;
      }
    }
    if (typeof body.winnersPublished === 'boolean') {
      updated.winnersPublished = body.winnersPublished;
      if (body.winnersPublished && !updated.winnersPublishedAt) {
        updated.winnersPublishedAt = updated.updatedAt;
      }
    }

    mergeIntoCache([updated]);

    if (updated.id === LEGACY_MONTHLY_CONTEST_ID && existing.status !== updated.status) {
      if (updated.status === 'ended') {
        await syncLinkedMonthOnCf(updated.linkedMonthKey || '', true, actor, env, waitUntil);
      } else if (updated.status === 'active') {
        await syncLinkedMonthOnCf(updated.linkedMonthKey || '', false, actor, env, waitUntil);
      }
    }

    const writeRes = await firestoreUpsertDocument(
      FIRESTORE_COLLECTION,
      updated.id,
      sanitizeManagedContestForFirestore(updated),
      { env, idToken: idToken || undefined, timeoutMs: 8_000 }
    );

    return jsonResp({
      ok: true,
      contest: updated,
      firestoreSynced: writeRes.ok,
      ...(writeRes.ok ? {} : { firestoreError: writeRes.error }),
    });
  }

  // POST /api/admin2/managed-contests/:id/end
  if (action === 'end' && method === 'POST') {
    const body = (await readJsonBodySafe(request)) as unknown as EndCurrentContestInput;
    const transition = applyEndContestTransition(existing, body, actor);
    if (!transition.ok) {
      return jsonResp(
        {
          ok: false,
          error: transition.error,
          alreadyEnded: Boolean(transition.alreadyEnded),
        },
        transition.alreadyEnded ? 409 : 400
      );
    }

    const updated = transition.updated;
    mergeIntoCache([updated]);

    if (updated.id === LEGACY_MONTHLY_CONTEST_ID || updated.linkedMonthKey) {
      await syncLinkedMonthOnCf(updated.linkedMonthKey || '', true, actor, env, waitUntil);
    }

    const writeRes = await firestoreUpsertDocument(
      FIRESTORE_COLLECTION,
      updated.id,
      sanitizeManagedContestForFirestore(updated),
      { env, idToken: idToken || undefined, timeoutMs: 8_000 }
    );

    return jsonResp({
      ok: true,
      contest: updated,
      firestoreSynced: writeRes.ok,
      ...(writeRes.ok ? {} : { firestoreError: writeRes.error }),
    });
  }

  // PUT /api/admin2/managed-contests/:id/winners
  if (action === 'winners' && method === 'PUT') {
    const body = (await readJsonBodySafe(request)) as unknown as SaveAdvancedWinnersInput;
    const nowIso = new Date().toISOString();
    const cleanedWinners = sanitizeAdvancedWinnersList(body.winners || []);
    const publish = Boolean(body.publish ?? body.publishWinners) && cleanedWinners.length > 0;

    const updated: AdvancedContestRecord = {
      ...existing,
      winners: cleanedWinners,
      winnersPublished: publish,
      winnersPublishedAt: publish ? existing.winnersPublishedAt || nowIso : existing.winnersPublishedAt,
      updatedAt: nowIso,
      updatedBy: actor,
    };

    mergeIntoCache([updated]);
    const writeRes = await firestoreUpsertDocument(
      FIRESTORE_COLLECTION,
      updated.id,
      sanitizeManagedContestForFirestore(updated),
      { env, idToken: idToken || undefined, timeoutMs: 8_000 }
    );

    return jsonResp({
      ok: true,
      contest: updated,
      firestoreSynced: writeRes.ok,
      ...(writeRes.ok ? {} : { firestoreError: writeRes.error }),
    });
  }

  // PUT /api/admin2/managed-contests/:id/announcement
  if (action === 'announcement' && method === 'PUT') {
    const body = await readJsonBodySafe(request);
    const nowIso = new Date().toISOString();
    const customAnnouncement =
      body.customAnnouncement !== undefined
        ? String(body.customAnnouncement || '').trim().slice(0, 2000)
        : existing.customAnnouncement;
    const endAnnouncementKn =
      body.endAnnouncementKn !== undefined
        ? String(body.endAnnouncementKn || '').trim().slice(0, 2500) ||
          DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
        : existing.endAnnouncementKn;
    const endAnnouncementPublished =
      typeof body.endAnnouncementPublished === 'boolean'
        ? body.endAnnouncementPublished
        : existing.endAnnouncementPublished;

    const updated: AdvancedContestRecord = {
      ...existing,
      customAnnouncement,
      endAnnouncementKn,
      endAnnouncementPublished,
      endAnnouncementPublishedAt: endAnnouncementPublished
        ? existing.endAnnouncementPublishedAt || nowIso
        : existing.endAnnouncementPublishedAt,
      updatedAt: nowIso,
      updatedBy: actor,
    };

    mergeIntoCache([updated]);
    const writeRes = await firestoreUpsertDocument(
      FIRESTORE_COLLECTION,
      updated.id,
      sanitizeManagedContestForFirestore(updated),
      { env, idToken: idToken || undefined, timeoutMs: 8_000 }
    );

    return jsonResp({
      ok: true,
      contest: updated,
      firestoreSynced: writeRes.ok,
      ...(writeRes.ok ? {} : { firestoreError: writeRes.error }),
    });
  }

  return null;
}
