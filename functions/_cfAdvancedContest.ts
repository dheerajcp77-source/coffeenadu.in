/**
 * Standalone Cloudflare Pages Functions handler for the independent
 * Advanced Contest Management System:
 *   - GET    /api/public/managed-contests
 *   - GET    /api/public/managed-contests/:id
 *   - GET    /api/admin2/managed-contests
 *   - POST   /api/admin2/managed-contests
 *   - PUT    /api/admin2/managed-contests/:id
 *   - POST   /api/admin2/managed-contests/:id/start
 *   - POST   /api/admin2/managed-contests/:id/end
 *   - DELETE /api/admin2/managed-contests/:id
 *   - PUT    /api/admin2/managed-contests/:id/winners
 *   - PUT    /api/admin2/managed-contests/:id/announcement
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
import type { ContestMonthRecord, ContestPrizeTier } from '../src/types/contest';
import {
  CONTEST_NOT_STARTED_MESSAGE_KN,
  DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
  LEGACY_MONTHLY_CONTEST_ID,
  applyAutoFinalizeContestTransition,
  applyEndContestTransition,
  applyStartContestTransition,
  buildManagedContestRecord,
  createSeedCurrentContestFromMonth,
  decodeManagedContestFromFirestoreDoc,
  groupContestsByStatus,
  normalizeContestStatus,
  sanitizeAdvancedWinnersList,
  sanitizeManagedContestForFirestore,
  selectPublicDisplayContests,
  shouldAutoFinalizeContest,
  toFinalLeaderboardRowsFromUserLeaderboard,
  validateAdvancedContestInput,
} from '../src/utils/advancedContestHelpers';
import { buildUserViewsLeaderboard } from '../src/utils/contestHelpers';
import {
  firestoreDeleteDocument,
  firestoreQueryCollection,
  firestoreUpsertDocument,
} from '../src/utils/firestoreRestClient';
import {
  loadSharedCommunityContestState,
  persistSharedCommunityContestDelta,
  type PagesEnvLike,
} from './_cfCommunityContestStore';

const FIRESTORE_COLLECTION = 'contests';

// Ephemeral isolate caches (safe fallback if Firestore credentials are unavailable in tests)
let cfManagedContestsCache: AdvancedContestRecord[] = [];
const cfDeletedContestIds = new Set<string>();

export function __resetCfManagedContestsCacheForTest(): void {
  cfManagedContestsCache = [];
  cfDeletedContestIds.clear();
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
    if (!cfDeletedContestIds.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  for (const doc of docs) {
    if (cfDeletedContestIds.has(doc.id)) continue;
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

  if (
    !cfDeletedContestIds.has(LEGACY_MONTHLY_CONTEST_ID) &&
    !cfManagedContestsCache.some((c) => c.id === LEGACY_MONTHLY_CONTEST_ID)
  ) {
    const seed = await buildLegacySeedOnCf(opts.env, opts.waitUntil);
    mergeIntoCache([seed]);
  }

  return cfManagedContestsCache;
}

async function computeLeaderboardOnCf(
  monthKey: string,
  env: PagesEnvLike,
  waitUntil?: (p: Promise<unknown>) => void
) {
  const shared = await loadSharedCommunityContestState(env, { waitUntil });
  const cleanKey = (monthKey || '').trim();
  const month = shared.months.find((m) => m.monthKey === cleanKey);
  if (
    month &&
    (month.status === 'closed' || month.status === 'finalized') &&
    Array.isArray(month.frozenUserLeaderboard) &&
    month.frozenUserLeaderboard.length > 0
  ) {
    return { leaderboard: month.frozenUserLeaderboard, isFrozen: true };
  }

  const publishedPostIds = new Set(
    shared.posts.filter((p) => p.status === 'published').map((p) => p.id)
  );
  const userDirectory = new Map<
    string,
    { fullName: string; status: 'active' | 'suspended'; lastActiveAt?: string }
  >();
  for (const u of shared.users) {
    userDirectory.set(u.id, {
      fullName: u.fullName,
      status: u.status,
      lastActiveAt: u.lastActiveAt,
    });
  }
  const effectiveMonth = month || {
    monthKey: cleanKey,
    displayLabelEn: cleanKey,
    displayLabelKn: cleanKey,
    startsAtIso: '',
    endsAtIso: '',
    status: 'open' as const,
    excludedUserIds: [],
  };
  const monthEntries = shared.entries.filter(
    (e) =>
      e.competitionMonth === cleanKey ||
      Boolean(cleanKey && (e as { competitionPeriodId?: string }).competitionPeriodId === cleanKey)
  );
  const leaderboard = buildUserViewsLeaderboard({
    month: effectiveMonth,
    entries: monthEntries,
    isPostPublished: (postId) => publishedPostIds.has(postId),
    userDirectory,
  });
  return { leaderboard, isFrozen: false };
}

async function checkAndAutoFinalizeExpiredContestsOnCf(opts: {
  env: PagesEnvLike;
  idToken?: string | null;
  waitUntil?: (p: Promise<unknown>) => void;
}): Promise<void> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expired = cfManagedContestsCache.filter((c) => shouldAutoFinalizeContest(c, nowMs));
  if (expired.length === 0) return;

  for (const contest of expired) {
    try {
      const { leaderboard } = await computeLeaderboardOnCf(
        contest.linkedMonthKey,
        opts.env,
        opts.waitUntil
      );
      const finalized = applyAutoFinalizeContestTransition(contest, leaderboard, nowIso);
      mergeIntoCache([finalized]);
      if (finalized.linkedMonthKey) {
        await syncLinkedMonthOnCf(finalized.linkedMonthKey, true, 'system:auto-finalize', opts.env, opts.waitUntil);
      }
      await firestoreUpsertDocument(
        FIRESTORE_COLLECTION,
        finalized.id,
        sanitizeManagedContestForFirestore(finalized),
        { env: opts.env, idToken: opts.idToken || undefined, timeoutMs: 6_000 }
      );
    } catch {
      // Non-fatal
    }
  }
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

async function activateLinkedMonthOnStartCf(
  contest: AdvancedContestRecord,
  actorEmail: string,
  env: PagesEnvLike,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<void> {
  try {
    const shared = await loadSharedCommunityContestState(env, { waitUntil });
    const nowIso = new Date().toISOString();
    const targetKey = (contest.linkedMonthKey || contest.id).trim();

    for (const m of shared.months) {
      if (m.monthKey !== targetKey && m.status === 'open') {
        m.status = 'closed';
        m.participationEnabled = false;
        m.updatedAt = nowIso;
      }
    }

    const prizes: ContestPrizeTier[] = [
      {
        rank: 1,
        amountInr: Math.max(0, Math.round(contest.firstPrizeAmountInr || 0)),
        type: 'views',
        labelEn: '1st Prize',
        labelKn: 'ಪ್ರಥಮ ಬಹುಮಾನ',
      },
      {
        rank: 2,
        amountInr: Math.max(0, Math.round(contest.secondPrizeAmountInr || 0)),
        type: 'views',
        labelEn: '2nd Prize',
        labelKn: 'ದ್ವಿತೀಯ ಬಹುಮಾನ',
      },
      {
        rank: 3,
        amountInr: Math.max(0, Math.round(contest.thirdPrizeAmountInr || 0)),
        type: 'views',
        labelEn: '3rd Prize',
        labelKn: 'ತೃತೀಯ ಬಹುಮಾನ',
      },
    ];
    if (contest.additionalPrizes?.[0]?.amountInr > 0) {
      prizes.push({
        rank: 4,
        amountInr: Math.max(0, Math.round(contest.additionalPrizes[0].amountInr)),
        type: 'quality',
        labelEn: '4th Prize',
        labelKn: contest.additionalPrizes[0].title || 'ವಿಶೇಷ ಬಹುಮಾನ',
      });
    }

    const existingMonth = shared.months.find((m) => m.monthKey === targetKey);
    const startMs = Date.parse(contest.startsAtIso);
    const endMs = Date.parse(contest.endsAtIso);
    const durationDays =
      Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
        ? Math.max(1, Math.ceil((endMs - startMs) / (24 * 60 * 60 * 1000)))
        : 30;

    let month: ContestMonthRecord;
    if (!existingMonth) {
      month = {
        monthKey: targetKey,
        periodId: targetKey,
        displayLabelEn: contest.contestName.slice(0, 120),
        displayLabelKn: contest.contestName.slice(0, 120),
        competitionName: contest.contestName.slice(0, 160),
        startsAtIso: contest.startsAtIso,
        endsAtIso: contest.endsAtIso,
        durationDays,
        manuallyConfigured: true,
        status: 'open',
        participationEnabled: true,
        prizes,
        winners: [],
        winnersPublished: false,
        allowCarryOver: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      shared.months.unshift(month);
    } else {
      month = existingMonth;
      month.displayLabelEn = contest.contestName.slice(0, 120) || month.displayLabelEn;
      month.displayLabelKn = contest.contestName.slice(0, 120) || month.displayLabelKn;
      month.startsAtIso = contest.startsAtIso;
      month.endsAtIso = contest.endsAtIso;
      month.durationDays = durationDays;
      month.prizes = prizes;
      month.status = 'open';
      month.participationEnabled = true;
      month.manuallyConfigured = true;
      month.frozenUserLeaderboard = undefined;
      month.frozenAt = undefined;
      month.updatedAt = nowIso;
    }

    shared.activeMonthKey = month.monthKey;
    await persistSharedCommunityContestDelta(
      env,
      shared,
      {
        contestMonth: month,
        activeMonthKey: shared.activeMonthKey,
        bumpContestVersion: true,
      },
      { adminEmail: actorEmail, waitUntil }
    );
  } catch {
    // Non-fatal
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
  // PUBLIC ROUTES:
  //   GET /api/public/managed-contests
  //   GET /api/public/managed-contests/:id
  // ---------------------------------------------------------------------------
  if (pathname === '/api/public/managed-contests' && method === 'GET') {
    await loadManagedContestsOnCf({ env, publicOnly: true, waitUntil });
    await checkAndAutoFinalizeExpiredContestsOnCf({ env, waitUntil });
    const selection = selectPublicDisplayContests(cfManagedContestsCache);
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

  if (pathname.startsWith('/api/public/managed-contests/') && method === 'GET') {
    const contestId = decodeURIComponent(
      pathname.slice('/api/public/managed-contests/'.length).replace(/\/+$/, '')
    ).trim();
    if (!contestId) return null;

    await loadManagedContestsOnCf({ env, publicOnly: true, waitUntil });
    await checkAndAutoFinalizeExpiredContestsOnCf({ env, waitUntil });

    const contest = cfManagedContestsCache.find(
      (c) => c.id === contestId && !c.archived && c.status !== 'draft'
    );
    if (!contest) {
      return jsonResp({ ok: false, error: 'Contest not found.' }, 404);
    }

    if (contest.status === 'ended') {
      const frozenRows =
        Array.isArray(contest.finalLeaderboardSnapshot) &&
        contest.finalLeaderboardSnapshot.length > 0
          ? contest.finalLeaderboardSnapshot
          : toFinalLeaderboardRowsFromUserLeaderboard(
              (await computeLeaderboardOnCf(contest.linkedMonthKey, env, waitUntil)).leaderboard
            );
      return jsonResp({
        ok: true,
        contest,
        rankings: frozenRows,
        isFrozenSnapshot: true,
        participationAllowed: false,
      });
    }

    if (contest.status === 'upcoming') {
      return jsonResp({
        ok: true,
        contest,
        rankings: [],
        isFrozenSnapshot: false,
        participationAllowed: false,
        notStartedMessageKn: CONTEST_NOT_STARTED_MESSAGE_KN,
      });
    }

    const { leaderboard, isFrozen } = await computeLeaderboardOnCf(
      contest.linkedMonthKey,
      env,
      waitUntil
    );
    return jsonResp({
      ok: true,
      contest,
      rankings: toFinalLeaderboardRowsFromUserLeaderboard(leaderboard),
      isFrozenSnapshot: isFrozen,
      participationAllowed: true,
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
    await loadManagedContestsOnCf({ env, publicOnly: false, idToken, waitUntil });
    await checkAndAutoFinalizeExpiredContestsOnCf({ env, idToken, waitUntil });
    const grouped = groupContestsByStatus(cfManagedContestsCache);
    return jsonResp({
      ok: true,
      contests: cfManagedContestsCache,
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

    cfDeletedContestIds.delete(created.id);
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

    if (updated.status === 'active' && !updated.archived) {
      await activateLinkedMonthOnStartCf(updated, actor, env, waitUntil);
    } else if (existing.status === 'active' && (updated.status !== 'active' || updated.archived)) {
      await syncLinkedMonthOnCf(updated.linkedMonthKey || updated.id, true, actor, env, waitUntil);
    } else if (updated.id === LEGACY_MONTHLY_CONTEST_ID && existing.status !== updated.status) {
      if (updated.status === 'ended') {
        await syncLinkedMonthOnCf(updated.linkedMonthKey || '', true, actor, env, waitUntil);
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

  // POST /api/admin2/managed-contests/:id/start
  if (action === 'start' && method === 'POST') {
    const transition = applyStartContestTransition(existing, actor);
    if (!transition.ok) {
      return jsonResp({ ok: false, error: transition.error }, 400);
    }

    const updated = transition.updated;
    mergeIntoCache([updated]);
    await activateLinkedMonthOnStartCf(updated, actor, env, waitUntil);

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
    if (!updated.finalLeaderboardSnapshot || updated.finalLeaderboardSnapshot.length === 0) {
      try {
        const { leaderboard } = await computeLeaderboardOnCf(
          updated.linkedMonthKey,
          env,
          waitUntil
        );
        const frozenRows = toFinalLeaderboardRowsFromUserLeaderboard(leaderboard);
        if (frozenRows.length > 0) {
          updated.finalLeaderboardSnapshot = frozenRows;
        }
      } catch {
        // Non-fatal
      }
    }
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

  // DELETE /api/admin2/managed-contests/:id
  if (!action && method === 'DELETE') {
    cfDeletedContestIds.add(contestId);
    cfManagedContestsCache = cfManagedContestsCache.filter((c) => c.id !== contestId);

    if (existing.status === 'active' && existing.linkedMonthKey) {
      await syncLinkedMonthOnCf(existing.linkedMonthKey, true, actor, env, waitUntil);
    }

    const delRes = await firestoreDeleteDocument(FIRESTORE_COLLECTION, contestId, {
      env,
      idToken: idToken || undefined,
      timeoutMs: 8_000,
    });

    return jsonResp({
      ok: true,
      deletedId: contestId,
      deletedName: existing.contestName,
      firestoreSynced: delRes.ok || delRes.status === 404,
      ...(delRes.ok || delRes.status === 404 ? {} : { firestoreError: delRes.error }),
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
