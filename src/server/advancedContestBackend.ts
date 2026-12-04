import fs from 'fs';
import path from 'path';
import type { Express, Request, RequestHandler, Response } from 'express';
import type { AdminPermission } from '../types/admin2';
import type {
  AdvancedContestRecord,
  AdvancedContestSystemState,
  CreateOrUpdateAdvancedContestInput,
  EndCurrentContestInput,
  SaveAdvancedWinnersInput,
} from '../types/advancedContest';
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
} from '../utils/advancedContestHelpers';
import {
  firestoreDeleteDocument,
  firestoreQueryCollection,
  firestoreUpsertDocument,
} from '../utils/firestoreRestClient';
import type { ContestUserLeaderboardEntry } from '../types/contest';
import type { ContestBackend } from './contestBackend';

type ContestBackendWithManagedHooks = ContestBackend & {
  setActiveManagedContestProvider: (provider: () => unknown) => void;
  getUserLeaderboardForPeriod: (monthKey?: string) => {
    leaderboard: ContestUserLeaderboardEntry[];
    isFrozen: boolean;
  };
  setLinkedMonthParticipationState: (
    monthKey: string,
    ended: boolean,
    actorEmail: string
  ) => Promise<void>;
  activateLinkedContestPeriod: (opts: Record<string, unknown>) => Promise<void>;
};

const FIRESTORE_COLLECTION = 'contests';

function extractAdminActorEmail(req: Request): string {
  const anyReq = req as Request & {
    admin2User?: { email?: string };
    adminUser?: { email?: string };
  };
  return anyReq.admin2User?.email || anyReq.adminUser?.email || 'admin@coffeenadu.in';
}

function extractFirebaseIdToken(req: Request): string | null {
  const hdr = req.headers['x-firebase-id-token'];
  if (typeof hdr === 'string' && hdr.trim()) return hdr.trim();
  return null;
}

/**
 * Completely separate & independent Express backend for the Advanced Contest Management System.
 *
 * - Primary persistence: Firebase Firestore `/contests/{contestId}` (via `firestoreRestClient.ts`).
 * - Local fallback cache: `data/managed-contests.json` (never mutates existing `contest-store.json`).
 * - Seeds the existing ₹1,500 monthly contest automatically if not yet tracked, without touching
 *   existing leaderboard entries, submissions, user records, or points.
 */
export class AdvancedContestBackend {
  private readonly storePath: string;
  private state: AdvancedContestSystemState;
  private lastRemotePullAtMs = 0;

  constructor(
    dataDir: string,
    private readonly contestBackend: ContestBackendWithManagedHooks,
    private readonly authFactory: (permission?: AdminPermission) => RequestHandler
  ) {
    this.storePath = path.join(dataDir, 'managed-contests.json');
    this.state = this.loadLocalState();
    this.ensureLegacySeedPresent();

    // Wire active contest provider into ContestBackend so submissions strictly require
    // an explicitly started active contest and respect maxSubmissionsPerUser (0 = unlimited).
    this.contestBackend.setActiveManagedContestProvider?.(() => {
      const sel = selectPublicDisplayContests(this.state.contests);
      const primary = sel.primaryActiveContest;
      return {
        hasActiveContest: sel.activeContests.length > 0,
        hasUpcomingContest: sel.upcomingContests.length > 0,
        primaryActive: primary
          ? {
              id: primary.id,
              linkedMonthKey: primary.linkedMonthKey,
              maxSubmissionsPerUser: primary.maxSubmissionsPerUser,
            }
          : null,
      };
    });
  }

  private loadLocalState(): AdvancedContestSystemState {
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf-8')) as Partial<AdvancedContestSystemState>;
        const contests = Array.isArray(raw.contests)
          ? raw.contests
              .map((item) => decodeManagedContestFromFirestoreDoc(item as unknown as Record<string, unknown>))
              .filter((c): c is AdvancedContestRecord => Boolean(c))
          : [];
        const deletedContestIds = Array.isArray(raw.deletedContestIds)
          ? raw.deletedContestIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          : [];
        return {
          version: 1,
          currentContestId:
            typeof raw.currentContestId === 'string' && raw.currentContestId
              ? raw.currentContestId
              : LEGACY_MONTHLY_CONTEST_ID,
          globalAnnouncementKn:
            typeof raw.globalAnnouncementKn === 'string' ? raw.globalAnnouncementKn : '',
          globalAnnouncementActive: Boolean(raw.globalAnnouncementActive),
          contests,
          deletedContestIds,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
          updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'system',
        };
      }
    } catch (err) {
      console.warn('[AdvancedContestBackend] Failed to read local managed-contests.json:', err);
    }
    return {
      version: 1,
      currentContestId: LEGACY_MONTHLY_CONTEST_ID,
      globalAnnouncementKn: '',
      globalAnnouncementActive: false,
      contests: [],
      deletedContestIds: [],
      updatedAt: new Date().toISOString(),
      updatedBy: 'system',
    };
  }

  private persistLocalState(): void {
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      this.state.updatedAt = new Date().toISOString();
      const tmp = `${this.storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
      fs.renameSync(tmp, this.storePath);
    } catch (err) {
      console.warn('[AdvancedContestBackend] Failed to write local managed-contests.json:', err);
    }
  }

  private buildLegacySeed(): AdvancedContestRecord {
    const legacyState = this.contestBackend.getStoreState();
    const activeMonth =
      legacyState.months.find((m) => m.monthKey === legacyState.activeMonthKey) ||
      legacyState.months[0] ||
      null;
    return createSeedCurrentContestFromMonth(activeMonth, legacyState.contentConfig);
  }

  private isDeletedId(id: string): boolean {
    return Array.isArray(this.state.deletedContestIds) && this.state.deletedContestIds.includes(id);
  }

  private ensureLegacySeedPresent(): boolean {
    if (this.isDeletedId(LEGACY_MONTHLY_CONTEST_ID)) {
      return false;
    }
    const existingLegacy = this.state.contests.find((c) => c.id === LEGACY_MONTHLY_CONTEST_ID);
    if (!existingLegacy) {
      const seed = this.buildLegacySeed();
      this.state.contests.unshift(seed);
      this.persistLocalState();
      return true;
    }

    // Non-destructive backfill: populate missing `views` on winners linked to legacy entries
    if (existingLegacy.winners.some((w) => w.views === undefined && (w.entryId || w.winnerName))) {
      const legacyState = this.contestBackend.getStoreState();
      const viewsByEntryId = new Map<string, number>();
      for (const m of legacyState.months) {
        for (const w of m.winners || []) {
          if (w.entryId && typeof w.eligibleViews === 'number') {
            viewsByEntryId.set(w.entryId, w.eligibleViews);
          }
        }
      }
      for (const e of legacyState.entries) {
        if (!viewsByEntryId.has(e.id)) {
          viewsByEntryId.set(e.id, e.competitionDisplayScore ?? e.eligibleViews ?? 0);
        }
      }
      let changed = false;
      existingLegacy.winners = existingLegacy.winners.map((w) => {
        if (w.views === undefined && w.entryId && viewsByEntryId.has(w.entryId)) {
          changed = true;
          return { ...w, views: viewsByEntryId.get(w.entryId) };
        }
        return w;
      });
      if (changed) {
        this.persistLocalState();
      }
    }
    return false;
  }

  /**
   * Automatically finalizes any active contest whose end time has passed,
   * computing winners from combined participant total views and saving a permanent
   * frozen snapshot so completed results never recalculate from future article views.
   */
  public async checkAndAutoFinalizeExpiredContests(idToken?: string | null): Promise<boolean> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let anyFinalized = false;

    for (let i = 0; i < this.state.contests.length; i += 1) {
      const contest = this.state.contests[i];
      if (!shouldAutoFinalizeContest(contest, nowMs)) continue;

      const { leaderboard } = this.contestBackend.getUserLeaderboardForPeriod(
        contest.linkedMonthKey
      );
      const finalized = applyAutoFinalizeContestTransition(contest, leaderboard, nowIso);
      this.state.contests[i] = finalized;
      anyFinalized = true;

      try {
        await this.contestBackend.setLinkedMonthParticipationState(
          finalized.linkedMonthKey || '',
          true,
          'system:auto-finalize'
        );
      } catch (syncErr) {
        console.warn('[AdvancedContestBackend] Auto-finalize linked month sync warning:', syncErr);
      }
      void this.saveToFirestore(finalized, idToken).catch(() => {});
    }

    if (anyFinalized) {
      this.persistLocalState();
    }
    return anyFinalized;
  }

  private mergeRemoteDocs(remoteDocs: Record<string, unknown>[]): void {
    const byId = new Map<string, AdvancedContestRecord>();
    for (const local of this.state.contests) {
      if (!this.isDeletedId(local.id)) {
        byId.set(local.id, local);
      }
    }
    for (const raw of remoteDocs) {
      const decoded = decodeManagedContestFromFirestoreDoc(raw);
      if (!decoded || this.isDeletedId(decoded.id)) continue;
      const existing = byId.get(decoded.id);
      if (!existing) {
        byId.set(decoded.id, decoded);
      } else {
        const remoteMs = Date.parse(decoded.updatedAt || '') || 0;
        const localMs = Date.parse(existing.updatedAt || '') || 0;
        if (remoteMs >= localMs) {
          byId.set(decoded.id, decoded);
        }
      }
    }
    this.state.contests = Array.from(byId.values());
    this.ensureLegacySeedPresent();
    this.persistLocalState();
  }

  private async pullFromFirestore(opts: {
    publicOnly: boolean;
    idToken?: string | null;
    force?: boolean;
  }): Promise<void> {
    const now = Date.now();
    if (!opts.force && now - this.lastRemotePullAtMs < 4_000) return;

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
          publicOnly: opts.publicOnly,
          idToken: opts.idToken || undefined,
          timeoutMs: 6_000,
        }
      );

      if (res.ok && Array.isArray(res.items)) {
        this.lastRemotePullAtMs = now;
        if (res.items.length > 0) {
          this.mergeRemoteDocs(res.items);
        }
      }
    } catch (err) {
      console.warn('[AdvancedContestBackend] Firestore pull skipped (using local cache):', err);
    }
  }

  private async saveToFirestore(
    contest: AdvancedContestRecord,
    idToken?: string | null
  ): Promise<{ firestoreSynced: boolean; firestoreError?: string }> {
    const payload = sanitizeManagedContestForFirestore(contest);
    const res = await firestoreUpsertDocument(FIRESTORE_COLLECTION, contest.id, payload, {
      idToken: idToken || undefined,
      timeoutMs: 8_000,
    });
    if (!res.ok) {
      return {
        firestoreSynced: false,
        firestoreError: res.error || `Firestore HTTP ${res.status}`,
      };
    }
    return { firestoreSynced: true };
  }

  private upsertLocalContest(contest: AdvancedContestRecord): void {
    const idx = this.state.contests.findIndex((c) => c.id === contest.id);
    if (idx === -1) {
      this.state.contests.unshift(contest);
    } else {
      this.state.contests[idx] = contest;
    }
    this.persistLocalState();
  }

  public mountRoutes(app: Express): void {
    // -------------------------------------------------------------------------
    // PUBLIC ENDPOINT (Strictly filters out draft and archived contests)
    // -------------------------------------------------------------------------
    app.get('/api/public/managed-contests', async (_req: Request, res: Response) => {
      try {
        await this.pullFromFirestore({ publicOnly: true });
        this.ensureLegacySeedPresent();
        await this.checkAndAutoFinalizeExpiredContests();
        const selection = selectPublicDisplayContests(this.state.contests);
        const publicContests = [
          ...selection.activeContests,
          ...selection.upcomingContests,
          ...selection.endedContests,
        ];
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          contests: publicContests,
          ...selection,
          updatedAt: this.state.updatedAt,
        });
      } catch (err) {
        console.error('[AdvancedContestBackend] public list failed:', err);
        res.status(500).json({ ok: false, error: 'Failed to load public contest notices.' });
      }
    });

    // -------------------------------------------------------------------------
    // PUBLIC INDIVIDUAL CONTEST DETAILS & HISTORICAL WINNERS SNAPSHOT
    // -------------------------------------------------------------------------
    app.get('/api/public/managed-contests/:id', async (req: Request, res: Response) => {
      try {
        const contestId = decodeURIComponent(String(req.params.id || '')).trim();
        await this.pullFromFirestore({ publicOnly: true });
        this.ensureLegacySeedPresent();
        await this.checkAndAutoFinalizeExpiredContests();

        const contest = this.state.contests.find(
          (c) => c.id === contestId && !c.archived && c.status !== 'draft'
        );
        if (!contest) {
          res.status(404).json({ ok: false, error: 'Contest not found.' });
          return;
        }

        res.setHeader('Cache-Control', 'no-store');
        if (contest.status === 'ended') {
          // NEVER recalculate completed results from current live article views:
          // use the permanent frozen snapshot saved at contest end.
          const frozenRows =
            Array.isArray(contest.finalLeaderboardSnapshot) &&
            contest.finalLeaderboardSnapshot.length > 0
              ? contest.finalLeaderboardSnapshot
              : toFinalLeaderboardRowsFromUserLeaderboard(
                  this.contestBackend.getUserLeaderboardForPeriod(contest.linkedMonthKey).leaderboard
                );
          res.json({
            ok: true,
            contest,
            rankings: frozenRows,
            isFrozenSnapshot: true,
            participationAllowed: false,
          });
          return;
        }

        if (contest.status === 'upcoming') {
          res.json({
            ok: true,
            contest,
            rankings: [],
            isFrozenSnapshot: false,
            participationAllowed: false,
            notStartedMessageKn: CONTEST_NOT_STARTED_MESSAGE_KN,
          });
          return;
        }

        const { leaderboard, isFrozen } = this.contestBackend.getUserLeaderboardForPeriod(
          contest.linkedMonthKey
        );
        res.json({
          ok: true,
          contest,
          rankings: toFinalLeaderboardRowsFromUserLeaderboard(leaderboard),
          isFrozenSnapshot: isFrozen,
          participationAllowed: true,
        });
      } catch (err) {
        console.error('[AdvancedContestBackend] public detail failed:', err);
        res.status(500).json({ ok: false, error: 'Failed to load contest details.' });
      }
    });

    // -------------------------------------------------------------------------
    // ADMIN: LIST ALL CONTESTS (Grouped by Active, Upcoming, Ended, Draft, Archived)
    // -------------------------------------------------------------------------
    app.get(
      '/api/admin2/managed-contests',
      this.authFactory('dashboard.view'),
      async (req: Request, res: Response) => {
        try {
          const idToken = extractFirebaseIdToken(req);
          await this.pullFromFirestore({ publicOnly: false, idToken, force: true });
          this.ensureLegacySeedPresent();
          await this.checkAndAutoFinalizeExpiredContests(idToken);
          const grouped = groupContestsByStatus(this.state.contests);
          res.setHeader('Cache-Control', 'no-store');
          res.json({
            ok: true,
            contests: this.state.contests,
            grouped,
            defaultEndAnnouncementKn: DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
            updatedAt: this.state.updatedAt,
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] admin list failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to load managed contests.' });
        }
      }
    );

    // -------------------------------------------------------------------------
    // ADMIN: CREATE NEW CONTEST (Full 19-field control, arbitrary duration)
    // -------------------------------------------------------------------------
    app.post(
      '/api/admin2/managed-contests',
      this.authFactory('settings.manage'),
      async (req: Request, res: Response) => {
        try {
          const input = (req.body || {}) as CreateOrUpdateAdvancedContestInput;
          const validation = validateAdvancedContestInput(input);
          if (!validation.ok) {
            res.status(400).json({ ok: false, error: validation.error });
            return;
          }

          const actor = extractAdminActorEmail(req);
          const idToken = extractFirebaseIdToken(req);
          const created = buildManagedContestRecord(input, null, actor);

          if (this.state.contests.some((c) => c.id === created.id)) {
            created.id = `${created.id}_${Date.now().toString(36)}`.slice(0, 100);
          }

          this.upsertLocalContest(created);
          const syncRes = await this.saveToFirestore(created, idToken);

          res.status(201).json({
            ok: true,
            contest: created,
            ...syncRes,
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] create failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to create contest.' });
        }
      }
    );

    // -------------------------------------------------------------------------
    // ADMIN: UPDATE / ACTIVATE / DEACTIVATE / ARCHIVE CONTEST (Never deletes!)
    // -------------------------------------------------------------------------
    app.put(
      '/api/admin2/managed-contests/:id',
      this.authFactory('settings.manage'),
      async (req: Request, res: Response) => {
        try {
          const contestId = String(req.params.id || '').trim();
          const idToken = extractFirebaseIdToken(req);
          await this.pullFromFirestore({ publicOnly: false, idToken });
          this.ensureLegacySeedPresent();

          const existing = this.state.contests.find((c) => c.id === contestId);
          if (!existing) {
            res.status(404).json({ ok: false, error: 'Contest not found.' });
            return;
          }

          const body = (req.body || {}) as Partial<CreateOrUpdateAdvancedContestInput> & {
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
            res.status(400).json({ ok: false, error: validation.error });
            return;
          }

          const actor = extractAdminActorEmail(req);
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

          this.upsertLocalContest(updated);

          // Keep linked ContestMonthRecord synchronized whenever an active contest is edited or status changes
          if (updated.status === 'active' && !updated.archived) {
            await this.contestBackend.activateLinkedContestPeriod({
              monthKey: updated.linkedMonthKey || updated.id,
              contestName: updated.contestName,
              startsAtIso: updated.startsAtIso,
              endsAtIso: updated.endsAtIso,
              totalPrizeAmountInr: updated.totalPrizeAmountInr,
              firstPrizeAmountInr: updated.firstPrizeAmountInr,
              secondPrizeAmountInr: updated.secondPrizeAmountInr,
              thirdPrizeAmountInr: updated.thirdPrizeAmountInr,
              additionalPrizes: updated.additionalPrizes,
              actorEmail: actor,
            });
          } else if (existing.status === 'active' && (updated.status !== 'active' || updated.archived)) {
            await this.contestBackend.setLinkedMonthParticipationState(
              updated.linkedMonthKey || updated.id,
              true,
              actor
            );
          } else if (updated.id === LEGACY_MONTHLY_CONTEST_ID && existing.status !== updated.status) {
            if (updated.status === 'ended') {
              await this.contestBackend.setLinkedMonthParticipationState(
                updated.linkedMonthKey || '',
                true,
                actor
              );
            }
          }

          const syncRes = await this.saveToFirestore(updated, idToken);
          res.json({
            ok: true,
            contest: updated,
            ...syncRes,
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] update failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to update contest.' });
        }
      }
    );

    // -------------------------------------------------------------------------
    // ADMIN: EXPLICITLY START CONTEST (Draft / Upcoming -> Active)
    // -------------------------------------------------------------------------
    app.post(
      '/api/admin2/managed-contests/:id/start',
      this.authFactory('settings.manage'),
      async (req: Request, res: Response) => {
        try {
          const contestId = decodeURIComponent(String(req.params.id || '')).trim();
          const idToken = extractFirebaseIdToken(req);
          await this.pullFromFirestore({ publicOnly: false, idToken });
          this.ensureLegacySeedPresent();

          const existing = this.state.contests.find((c) => c.id === contestId);
          if (!existing) {
            res.status(404).json({ ok: false, error: 'Contest not found.' });
            return;
          }

          const actor = extractAdminActorEmail(req);
          const transition = applyStartContestTransition(existing, actor);
          if (!transition.ok) {
            res.status(400).json({ ok: false, error: transition.error });
            return;
          }

          const updated = transition.updated;
          this.upsertLocalContest(updated);

          try {
            await this.contestBackend.activateLinkedContestPeriod({
              monthKey: updated.linkedMonthKey || updated.id,
              contestName: updated.contestName,
              startsAtIso: updated.startsAtIso,
              endsAtIso: updated.endsAtIso,
              totalPrizeAmountInr: updated.totalPrizeAmountInr,
              firstPrizeAmountInr: updated.firstPrizeAmountInr,
              secondPrizeAmountInr: updated.secondPrizeAmountInr,
              thirdPrizeAmountInr: updated.thirdPrizeAmountInr,
              additionalPrizes: updated.additionalPrizes,
              actorEmail: actor,
            });
          } catch (syncErr) {
            console.warn('[AdvancedContestBackend] Non-fatal start period sync warning:', syncErr);
          }

          const syncRes = await this.saveToFirestore(updated, idToken);
          res.json({
            ok: true,
            contest: updated,
            ...syncRes,
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] start contest failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to start contest.' });
        }
      }
    );

    // -------------------------------------------------------------------------
    // ADMIN: END CURRENT CONTEST & PUBLISH ANNOUNCEMENT (+ FREEZE FINAL SNAPSHOT)
    // -------------------------------------------------------------------------
    app.post(
      '/api/admin2/managed-contests/:id/end',
      this.authFactory('settings.manage'),
      async (req: Request, res: Response) => {
        try {
          const contestId = decodeURIComponent(String(req.params.id || '')).trim();
          const idToken = extractFirebaseIdToken(req);
          await this.pullFromFirestore({ publicOnly: false, idToken });
          this.ensureLegacySeedPresent();

          const existing = this.state.contests.find((c) => c.id === contestId);
          if (!existing) {
            res.status(404).json({ ok: false, error: 'Contest not found.' });
            return;
          }

          const body = (req.body || {}) as EndCurrentContestInput;
          const actor = extractAdminActorEmail(req);
          const transition = applyEndContestTransition(existing, body, actor);
          if (!transition.ok) {
            res.status(transition.alreadyEnded ? 409 : 400).json({
              ok: false,
              error: transition.error,
              alreadyEnded: Boolean(transition.alreadyEnded),
            });
            return;
          }

          const updated = transition.updated;
          // Permanently freeze participant combined-views snapshot when ending the contest
          if (!updated.finalLeaderboardSnapshot || updated.finalLeaderboardSnapshot.length === 0) {
            const { leaderboard } = this.contestBackend.getUserLeaderboardForPeriod(
              updated.linkedMonthKey
            );
            const frozenRows = toFinalLeaderboardRowsFromUserLeaderboard(leaderboard);
            if (frozenRows.length > 0) {
              updated.finalLeaderboardSnapshot = frozenRows;
            }
          }
          this.upsertLocalContest(updated);

          // Safely prevent new submissions while preserving ALL news articles, users & records
          if (updated.id === LEGACY_MONTHLY_CONTEST_ID || updated.linkedMonthKey) {
            try {
              const legacyMonths = this.contestBackend.getStoreState().months;
              const matchedMonth = legacyMonths.find(
                (m) => m.monthKey === updated.linkedMonthKey
              );
              if (matchedMonth || updated.id === LEGACY_MONTHLY_CONTEST_ID) {
                await this.contestBackend.setLinkedMonthParticipationState(
                  matchedMonth?.monthKey || updated.linkedMonthKey || '',
                  true,
                  actor
                );
              }
            } catch (syncErr) {
              console.warn('[AdvancedContestBackend] Non-fatal linked month sync warning:', syncErr);
            }
          }

          const syncRes = await this.saveToFirestore(updated, idToken);
          res.json({
            ok: true,
            contest: updated,
            ...syncRes,
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] end contest failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to end contest.' });
        }
      }
    );

    // -------------------------------------------------------------------------
    // ADMIN: SAFELY DELETE SELECTED CONTEST (NEVER deletes news articles, users, or other contests)
    // -------------------------------------------------------------------------
    app.delete(
      '/api/admin2/managed-contests/:id',
      this.authFactory('settings.manage'),
      async (req: Request, res: Response) => {
        try {
          const contestId = decodeURIComponent(String(req.params.id || '')).trim();
          const idToken = extractFirebaseIdToken(req);
          await this.pullFromFirestore({ publicOnly: false, idToken });

          const existing = this.state.contests.find((c) => c.id === contestId);
          if (!existing) {
            res.status(404).json({ ok: false, error: 'Contest not found.' });
            return;
          }

          const actor = extractAdminActorEmail(req);
          this.state.contests = this.state.contests.filter((c) => c.id !== contestId);
          const deletedIds = new Set(this.state.deletedContestIds || []);
          deletedIds.add(contestId);
          this.state.deletedContestIds = Array.from(deletedIds);
          this.state.updatedBy = actor;
          this.persistLocalState();

          // If this contest was actively accepting submissions, stop submissions safely without deleting any posts/entries
          if (existing.status === 'active' && existing.linkedMonthKey) {
            try {
              await this.contestBackend.setLinkedMonthParticipationState(
                existing.linkedMonthKey,
                true,
                actor
              );
            } catch {
              // Non-fatal
            }
          }

          const delRes = await firestoreDeleteDocument(FIRESTORE_COLLECTION, contestId, {
            idToken: idToken || undefined,
            timeoutMs: 8_000,
          });

          res.json({
            ok: true,
            deletedId: contestId,
            deletedName: existing.contestName,
            firestoreSynced: delRes.ok || delRes.status === 404,
            ...(delRes.ok || delRes.status === 404 ? {} : { firestoreError: delRes.error }),
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] delete contest failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to delete contest.' });
        }
      }
    );

    // -------------------------------------------------------------------------
    // ADMIN: MANAGE & PUBLISH WINNERS (Manual only — never auto-selects!)
    // -------------------------------------------------------------------------
    app.put(
      '/api/admin2/managed-contests/:id/winners',
      this.authFactory('settings.manage'),
      async (req: Request, res: Response) => {
        try {
          const contestId = String(req.params.id || '').trim();
          const idToken = extractFirebaseIdToken(req);
          await this.pullFromFirestore({ publicOnly: false, idToken });
          this.ensureLegacySeedPresent();

          const existing = this.state.contests.find((c) => c.id === contestId);
          if (!existing) {
            res.status(404).json({ ok: false, error: 'Contest not found.' });
            return;
          }

          const body = (req.body || {}) as SaveAdvancedWinnersInput;
          const actor = extractAdminActorEmail(req);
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

          this.upsertLocalContest(updated);
          const syncRes = await this.saveToFirestore(updated, idToken);
          res.json({
            ok: true,
            contest: updated,
            ...syncRes,
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] save winners failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to save winners.' });
        }
      }
    );

    // -------------------------------------------------------------------------
    // ADMIN: UPDATE / PUBLISH ANNOUNCEMENTS
    // -------------------------------------------------------------------------
    app.put(
      '/api/admin2/managed-contests/:id/announcement',
      this.authFactory('settings.manage'),
      async (req: Request, res: Response) => {
        try {
          const contestId = String(req.params.id || '').trim();
          const idToken = extractFirebaseIdToken(req);
          await this.pullFromFirestore({ publicOnly: false, idToken });
          this.ensureLegacySeedPresent();

          const existing = this.state.contests.find((c) => c.id === contestId);
          if (!existing) {
            res.status(404).json({ ok: false, error: 'Contest not found.' });
            return;
          }

          const actor = extractAdminActorEmail(req);
          const nowIso = new Date().toISOString();
          const customAnnouncement =
            req.body?.customAnnouncement !== undefined
              ? String(req.body.customAnnouncement || '').trim().slice(0, 2000)
              : existing.customAnnouncement;
          const endAnnouncementKn =
            req.body?.endAnnouncementKn !== undefined
              ? String(req.body.endAnnouncementKn || '').trim().slice(0, 2500) ||
                DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
              : existing.endAnnouncementKn;
          const endAnnouncementPublished =
            typeof req.body?.endAnnouncementPublished === 'boolean'
              ? req.body.endAnnouncementPublished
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

          this.upsertLocalContest(updated);
          const syncRes = await this.saveToFirestore(updated, idToken);
          res.json({
            ok: true,
            contest: updated,
            ...syncRes,
          });
        } catch (err) {
          console.error('[AdvancedContestBackend] update announcement failed:', err);
          res.status(500).json({ ok: false, error: 'Failed to update announcement.' });
        }
      }
    );
  }
}
