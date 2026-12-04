/**
 * Edge + Node.js compatible API handler for `/api/public/managed-contests/*`
 * and `/api/admin2/managed-contests/*`.
 *
 * Strictly additive and independent from existing `/api/public/contest/*`
 * and `/api/admin2/contest/*` routes so all legacy ₹1,500 records & endpoints
 * continue operating identically.
 *
 * Combines Cloud Firestore synchronization with an in-memory store so Admin 2.0
 * password sessions work seamlessly even without a client-side Firebase Auth popup token.
 */

import type {
  ManagedContestCreateInput,
  ManagedContestEntry,
  ManagedContestParticipantContact,
  ManagedContestRecord,
  ManagedContestWinner,
} from '../types/managedContest';
import {
  DEFAULT_KANNADA_END_ANNOUNCEMENT,
  DEFAULT_LEGACY_MONTHLY_CONTEST_ID,
} from '../types/managedContest';
import {
  type FirebaseServerEnv,
  firestoreBatchCommit,
  firestoreGetDocument,
  firestoreQueryCollection,
  firestoreUpsertDocument,
} from '../utils/firestoreRestClient';
import {
  buildLegacyMonthlyContestSeed,
  buildManagedContestFromCreateInput,
  decodeManagedContestRecord,
  isManagedContestOpenForSubmissions,
  sanitizeManagedAnnouncements,
  sanitizeManagedContestContactForFirestore,
  sanitizeManagedContestEntryForFirestore,
  sanitizeManagedContestForFirestore,
  sanitizeManagedWinners,
  toSafeContestId,
} from '../utils/managedContestSanitizer';

export interface ManagedContestApiResult {
  status: number;
  body: Record<string, unknown>;
}

const serverContestStore = new Map<string, ManagedContestRecord>();
const serverEntryStore = new Map<string, ManagedContestEntry[]>();
const serverContactStore = new Map<string, ManagedContestParticipantContact[]>();

function ensureDefaultServerSeed(): void {
  if (!serverContestStore.has(DEFAULT_LEGACY_MONTHLY_CONTEST_ID)) {
    const seed = buildLegacyMonthlyContestSeed({ actorEmail: 'system' });
    serverContestStore.set(seed.id, seed);
  }
}

function mergeContestsIntoStore(items: ManagedContestRecord[]): ManagedContestRecord[] {
  ensureDefaultServerSeed();
  for (const item of items) {
    const existing = serverContestStore.get(item.id);
    if (!existing) {
      serverContestStore.set(item.id, item);
    } else {
      const existingMs = Date.parse(existing.updatedAt) || 0;
      const incomingMs = Date.parse(item.updatedAt) || 0;
      if (incomingMs >= existingMs) {
        serverContestStore.set(item.id, item);
      }
    }
  }
  return Array.from(serverContestStore.values());
}

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 180) : 'admin@coffeenadu.in';
}

export async function handlePublicManagedContestRequest(opts: {
  pathname: string;
  method: string;
  body?: Record<string, unknown>;
  env?: FirebaseServerEnv;
}): Promise<ManagedContestApiResult | null> {
  const { pathname, method, body = {}, env } = opts;

  if (pathname === '/api/public/managed-contests' && method === 'GET') {
    ensureDefaultServerSeed();
    const res = await firestoreQueryCollection<Record<string, unknown>>(
      'contests',
      {
        filters: [
          {
            field: 'status',
            op: 'IN',
            value: ['active', 'upcoming', 'ended'],
          },
        ],
        limit: 100,
      },
      { env, publicOnly: true }
    );
    const remoteItems = res.ok ? res.items.map(decodeManagedContestRecord) : [];
    const allContests = mergeContestsIntoStore(remoteItems).filter(
      (c) => c.status === 'active' || c.status === 'upcoming' || c.status === 'ended'
    );
    return {
      status: 200,
      body: { ok: true, contests: allContests, serverNowIso: new Date().toISOString() },
    };
  }

  const submitMatch = pathname.match(/^\/api\/public\/managed-contests\/([a-zA-Z0-9_-]+)\/submit$/);
  if (submitMatch && method === 'POST') {
    ensureDefaultServerSeed();
    const contestId = toSafeContestId(submitMatch[1], 'contest');
    const existingRes = await firestoreGetDocument<Record<string, unknown>>('contests', contestId, {
      env,
      publicOnly: true,
    });
    const contest =
      existingRes.ok && existingRes.data
        ? decodeManagedContestRecord(existingRes.data)
        : serverContestStore.get(contestId) || null;

    if (!contest) {
      return {
        status: 404,
        body: { ok: false, error: 'Contest not found.' },
      };
    }
    if (!isManagedContestOpenForSubmissions(contest)) {
      return {
        status: 409,
        body: {
          ok: false,
          error:
            contest.status === 'ended' || contest.status === 'archived'
              ? 'ಈ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ. ಹೊಸ ಪ್ರವೇಶಗಳನ್ನು ಸ್ವೀಕರಿಸಲಾಗುವುದಿಲ್ಲ.'
              : 'ಈ ಸ್ಪರ್ಧೆಗೆ ಪ್ರಸ್ತುತ ಸಲ್ಲಿಕೆಗಳು ತೆರೆದಿಲ್ಲ.',
        },
      };
    }
    if (contest.isLegacyMonthlyContest) {
      return {
        status: 400,
        body: {
          ok: false,
          error: 'Legacy monthly contest uses the existing monthly news submission form.',
        },
      };
    }

    const contributorName = String(body.contributorName || '').trim().slice(0, 120);
    const title = String(body.title || '').trim().slice(0, 240);
    const summary = String(body.summary || '').trim().slice(0, 2000);
    const location = String(body.location || '').trim().slice(0, 120);
    const articleUrl = String(body.articleUrl || '').trim().slice(0, 500);
    const imageUrl = String(body.imageUrl || '').trim().slice(0, 350_000);
    const contactPhone = String(body.contactPhone || '').trim().slice(0, 30);
    const contactEmail = String(body.contactEmail || '').trim().slice(0, 180);
    const contributorUserId = String(body.contributorUserId || '').trim().slice(0, 128);

    if (!contributorName || !title || !location) {
      return {
        status: 400,
        body: {
          ok: false,
          error: 'Contributor name, news title, and location are required.',
        },
      };
    }

    const nowIso = new Date().toISOString();
    const entryId = toSafeContestId(
      `mentry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      'mentry'
    );
    const contactId = toSafeContestId(`mcontact-${entryId}`, 'mcontact');

    const entryRecord: ManagedContestEntry = {
      id: entryId,
      contestId,
      contributorUserId: contributorUserId || undefined,
      contributorName,
      title,
      summary: summary || title,
      location,
      articleUrl: articleUrl || undefined,
      imageUrl: imageUrl || undefined,
      viewsCount: 0,
      points: 0,
      status: 'approved',
      submittedAt: nowIso,
      updatedAt: nowIso,
    };

    const contactRecord: ManagedContestParticipantContact = {
      id: contactId,
      contestId,
      entryId,
      contributorName,
      contactPhone: contactPhone || undefined,
      contactEmail: contactEmail || undefined,
      submittedAt: nowIso,
    };

    const updatedContest: ManagedContestRecord = {
      ...contest,
      submissionCount: (contest.submissionCount || 0) + 1,
      participantCount: (contest.participantCount || 0) + 1,
      updatedAt: nowIso,
      updatedBy: 'public-submission',
    };

    // Always persist in server memory immediately
    serverContestStore.set(contestId, updatedContest);
    const prevEntries = serverEntryStore.get(contestId) || [];
    serverEntryStore.set(contestId, [entryRecord, ...prevEntries]);
    const prevContacts = serverContactStore.get(contestId) || [];
    serverContactStore.set(contestId, [contactRecord, ...prevContacts]);

    // Also attempt Firestore sync if server credentials are available
    await firestoreBatchCommit(
      [
        {
          type: 'upsert',
          collection: `contests/${contestId}/entries`,
          docId: entryId,
          data: sanitizeManagedContestEntryForFirestore(entryRecord),
        },
        {
          type: 'upsert',
          collection: 'contestContacts',
          docId: contactId,
          data: sanitizeManagedContestContactForFirestore(contactRecord),
        },
        {
          type: 'upsert',
          collection: 'contests',
          docId: contestId,
          data: sanitizeManagedContestForFirestore(updatedContest),
        },
      ],
      { env }
    ).catch(() => null);

    return {
      status: 201,
      body: { ok: true, entry: entryRecord },
    };
  }

  return null;
}

export async function handleAdminManagedContestRequest(opts: {
  pathname: string;
  method: string;
  actorEmail: string;
  firebaseIdToken?: string | null;
  body?: Record<string, unknown>;
  env?: FirebaseServerEnv;
}): Promise<ManagedContestApiResult | null> {
  const { pathname, method, actorEmail, firebaseIdToken, body = {}, env } = opts;
  const reqOpts = { env, idToken: firebaseIdToken || null };
  const actor = normalizeEmail(actorEmail);
  const nowIso = new Date().toISOString();

  if (pathname === '/api/admin2/managed-contests' && method === 'GET') {
    ensureDefaultServerSeed();
    // Query with public-compatible status filter if no Firebase ID token is present
    const res = firebaseIdToken
      ? await firestoreQueryCollection<Record<string, unknown>>(
          'contests',
          { limit: 200 },
          reqOpts
        )
      : await firestoreQueryCollection<Record<string, unknown>>(
          'contests',
          {
            filters: [
              {
                field: 'status',
                op: 'IN',
                value: ['active', 'upcoming', 'ended'],
              },
            ],
            limit: 200,
          },
          { env, publicOnly: true }
        );

    const remoteItems = res.ok ? res.items.map(decodeManagedContestRecord) : [];
    const merged = mergeContestsIntoStore(remoteItems);
    return {
      status: 200,
      body: { ok: true, contests: merged },
    };
  }

  if (pathname === '/api/admin2/managed-contests' && method === 'POST') {
    ensureDefaultServerSeed();
    const input = body as unknown as ManagedContestCreateInput;
    if (!input || !String(input.name || '').trim()) {
      return { status: 400, body: { ok: false, error: 'Contest name is required.' } };
    }
    const created = buildManagedContestFromCreateInput(input, actor);
    serverContestStore.set(created.id, created);

    await firestoreUpsertDocument(
      'contests',
      created.id,
      sanitizeManagedContestForFirestore(created),
      reqOpts
    ).catch(() => null);

    return { status: 201, body: { ok: true, contest: created } };
  }

  const upsertMatch = pathname.match(/^\/api\/admin2\/managed-contests\/([a-zA-Z0-9_-]+)$/);
  if (upsertMatch && method === 'PUT') {
    ensureDefaultServerSeed();
    const contestId = toSafeContestId(upsertMatch[1], 'contest');
    const incoming = body.contest
      ? (body.contest as Record<string, unknown>)
      : (body as Record<string, unknown>);
    const decoded = decodeManagedContestRecord({
      ...incoming,
      id: contestId,
      updatedAt: nowIso,
      updatedBy: actor,
    });
    serverContestStore.set(contestId, decoded);

    await firestoreUpsertDocument(
      'contests',
      contestId,
      sanitizeManagedContestForFirestore(decoded),
      reqOpts
    ).catch(() => null);

    return { status: 200, body: { ok: true, contest: decoded } };
  }

  const endMatch = pathname.match(/^\/api\/admin2\/managed-contests\/([a-zA-Z0-9_-]+)\/end$/);
  if (endMatch && method === 'POST') {
    ensureDefaultServerSeed();
    const contestId = toSafeContestId(endMatch[1], 'contest');
    const existingRes = await firestoreGetDocument<Record<string, unknown>>(
      'contests',
      contestId,
      reqOpts
    );
    const current =
      existingRes.ok && existingRes.data
        ? decodeManagedContestRecord(existingRes.data)
        : serverContestStore.get(contestId) || null;

    if (!current) {
      return { status: 404, body: { ok: false, error: 'Contest not found.' } };
    }
    if (current.status === 'ended' || current.status === 'archived') {
      return {
        status: 409,
        body: {
          ok: false,
          error: 'This contest has already ended. Duplicate ending is prevented.',
          contest: current,
        },
      };
    }

    const announcement =
      String(body.announcement || '').trim() || DEFAULT_KANNADA_END_ANNOUNCEMENT;
    const winnersInput = Array.isArray(body.winners)
      ? sanitizeManagedWinners(body.winners as ManagedContestWinner[])
      : current.winners;
    const publishWinners =
      typeof body.publishWinners === 'boolean' ? body.publishWinners : current.winnersPublished;

    const updatedAnnouncements = sanitizeManagedAnnouncements([
      {
        id: `end-ann-${Date.now().toString(36)}`,
        title: 'ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯ ಪ್ರಕಟಣೆ',
        message: announcement,
        kind: 'end',
        publishedAt: nowIso,
        publishedBy: actor,
        active: true,
      },
      ...current.announcements,
    ]);

    const updated: ManagedContestRecord = {
      ...current,
      status: 'ended',
      endAnnouncement: announcement,
      showEndAnnouncement: true,
      announcements: updatedAnnouncements,
      winners: winnersInput,
      winnersPublished: publishWinners && winnersInput.length > 0,
      winnersPublishedAt:
        publishWinners && winnersInput.length > 0
          ? current.winnersPublishedAt || nowIso
          : current.winnersPublishedAt,
      endedAt: nowIso,
      endedBy: actor,
      updatedAt: nowIso,
      updatedBy: actor,
    };

    serverContestStore.set(contestId, updated);

    await firestoreUpsertDocument(
      'contests',
      contestId,
      sanitizeManagedContestForFirestore(updated),
      reqOpts
    ).catch(() => null);

    return { status: 200, body: { ok: true, contest: updated } };
  }

  return null;
}
