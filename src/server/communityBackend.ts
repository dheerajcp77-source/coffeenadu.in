import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, RequestHandler, Response } from 'express';
import type { AdminPermission } from '../types/admin2.ts';
import type {
  AdminCommunityPostView,
  AdminCommunityUserSummary,
  CommunityCategoryId,
  CommunityPostRecord,
  CommunityPostStatus,
  CommunityReportRecord,
  CommunitySelfProfile,
  CommunityUserPrivate,
  CommunityUserStatus,
} from '../types/community.ts';
import {
  MAX_COMMUNITY_PHOTOS,
  filterCommunityPosts,
  generateCommunitySlug,
  isValidCommunityCategory,
  maskMobileNumber,
  normalizeCommunityMobile,
  toPublicCommunityPost,
  validateCommunityPhotoInput,
} from '../utils/communityHelpers.ts';
import { isLikelyBotUserAgent } from '../utils/contestHelpers.ts';
import type { Admin2Request } from './admin2Backend.ts';
import type { AppsScriptCommunityContestCoordinator } from './appsScriptCommunitySync.ts';

export interface CommunitySessionRecord {
  tokenHash: string;
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface CommunityStoreState {
  version: number;
  users: CommunityUserPrivate[];
  sessions: CommunitySessionRecord[];
  posts: CommunityPostRecord[];
  reports: CommunityReportRecord[];
}

const SESSION_COOKIE_NAME = 'cn_community_sid';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function cleanSingleLine(raw: unknown, maxLen = 200): string {
  return String(raw ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanMultiline(raw: unknown, maxLen = 4000): string {
  return String(raw ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLen);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || '127.0.0.1';
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      result[k] = decodeURIComponent(v);
    } catch {
      result[k] = v;
    }
  }
  return result;
}

function hasValidImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (mime === 'image/webp') {
    return (
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    );
  }
  return false;
}

export class CommunityBackend {
  private readonly storePath: string;
  private readonly backupPath: string;
  private readonly uploadsDir: string;
  private state: CommunityStoreState;
  private readonly rateBuckets = new Map<string, number[]>();
  private readonly communityViewDedup = new Map<string, number>();
  private readonly postDeletedListeners: Array<(postId: string) => void> = [];
  private cloudSync?: AppsScriptCommunityContestCoordinator;

  constructor(
    dataDir: string,
    private readonly authFactory: (perm?: AdminPermission) => RequestHandler
  ) {
    this.storePath = path.join(dataDir, 'community-store.json');
    this.backupPath = path.join(dataDir, 'community-store.backup.json');
    this.uploadsDir = path.resolve(dataDir, 'community-uploads');
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    this.state = this.loadState();
  }

  public attachCloudSync(sync: AppsScriptCommunityContestCoordinator): void {
    this.cloudSync = sync;
  }

  public getStoreState(): {
    users: CommunityUserPrivate[];
    sessions: CommunitySessionRecord[];
    posts: CommunityPostRecord[];
    reports: CommunityReportRecord[];
  } {
    return {
      users: this.state.users,
      sessions: this.state.sessions,
      posts: this.state.posts,
      reports: this.state.reports,
    };
  }

  public applyMergedStoreState(next: {
    users: CommunityUserPrivate[];
    sessions: CommunitySessionRecord[];
    posts: CommunityPostRecord[];
    reports: CommunityReportRecord[];
  }): void {
    this.state = {
      version: 1,
      users: next.users,
      sessions: next.sessions,
      posts: next.posts,
      reports: next.reports,
    };
    this.persistState();
  }

  private createDefaultState(): CommunityStoreState {
    return {
      version: 1,
      users: [],
      sessions: [],
      posts: [],
      reports: [],
    };
  }

  private loadState(): CommunityStoreState {
    const tryRead = (filePath: string): CommunityStoreState | null => {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CommunityStoreState>;
      const defaults = this.createDefaultState();
      return {
        version: 1,
        users: Array.isArray(parsed.users) ? parsed.users : defaults.users,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : defaults.sessions,
        posts: Array.isArray(parsed.posts) ? parsed.posts : defaults.posts,
        reports: Array.isArray(parsed.reports) ? parsed.reports : defaults.reports,
      };
    };

    try {
      const primary = tryRead(this.storePath);
      if (primary) return primary;
    } catch {
      // Fallback to rotating backup if primary is unreadable
    }
    try {
      const backup = tryRead(this.backupPath);
      if (backup) return backup;
    } catch {
      // Fall through to clean state
    }
    return this.createDefaultState();
  }

  private persistState(): void {
    const dir = path.dirname(this.storePath);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = JSON.stringify(this.state, null, 2);

    // Keep rotating backup of last known good state
    if (fs.existsSync(this.storePath)) {
      try {
        fs.copyFileSync(this.storePath, this.backupPath);
      } catch {
        // Non-fatal backup copy error
      }
    }

    const tmp = `${this.storePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, serialized, 'utf8');
    fs.renameSync(tmp, this.storePath);
  }

  public onPostDeleted(listener: (postId: string) => void): void {
    this.postDeletedListeners.push(listener);
  }

  private emitPostDeleted(postId: string): void {
    for (const listener of this.postDeletedListeners) {
      try {
        listener(postId);
      } catch {
        // Non-fatal listener error
      }
    }
  }

  private checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const list = (this.rateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      this.rateBuckets.set(bucketKey, list);
      return false;
    }
    list.push(now);
    this.rateBuckets.set(bucketKey, list);
    return true;
  }

  private isSecureRequest(req: Request): boolean {
    const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return req.secure || fwdProto.includes('https');
  }

  private setSessionCookie(req: Request, res: Response, rawToken: string): void {
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
    const secure = this.isSecureRequest(req);
    const cookieParts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
      'Path=/',
      `Max-Age=${maxAgeSec}`,
      'HttpOnly',
      secure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (secure) {
      cookieParts.push('Secure', 'Partitioned');
    }
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  }

  private clearSessionCookie(req: Request, res: Response): void {
    const secure = this.isSecureRequest(req);
    const cookieParts = [
      `${SESSION_COOKIE_NAME}=`,
      'Path=/',
      'Max-Age=0',
      'HttpOnly',
      secure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (secure) {
      cookieParts.push('Secure', 'Partitioned');
    }
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  }

  private extractRawToken(req: Request): { token: string | null; viaCookie: boolean } {
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const t = authHeader.slice(7).trim();
      if (t) return { token: t, viaCookie: false };
    }
    const cookies = parseCookies(req);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken && cookieToken.trim()) {
      return { token: cookieToken.trim(), viaCookie: true };
    }
    return { token: null, viaCookie: false };
  }

  private verifyCsrfIfCookieAuth(req: Request, viaCookie: boolean): boolean {
    if (!viaCookie) return true;
    const xrw = String(req.headers['x-requested-with'] || '').trim();
    if (xrw === 'CoffeenaduCommunity') return true;
    const origin = String(req.headers.origin || '').trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    if (origin && host) {
      try {
        return new URL(origin).host === host;
      } catch {
        return false;
      }
    }
    return false;
  }

  private resolveSessionUser(
    req: Request,
    requireMutationCsrf = false
  ): { user: CommunityUserPrivate; tokenHash: string } | null {
    const { token, viaCookie } = this.extractRawToken(req);
    if (!token) return null;
    if (requireMutationCsrf && !this.verifyCsrfIfCookieAuth(req, viaCookie)) {
      return null;
    }

    const hash = sha256(token);
    const now = Date.now();
    const session = this.state.sessions.find((s) => s.tokenHash === hash && s.expiresAtMs > now);
    if (!session) return null;

    const user = this.state.users.find((u) => u.id === session.userId);
    if (!user) return null;

    return { user, tokenHash: hash };
  }

  private buildSelfProfile(user: CommunityUserPrivate): CommunitySelfProfile {
    const totalPosts = this.state.posts.filter(
      (p) => p.authorUserId === user.id && p.status !== 'removed'
    ).length;
    return {
      fullName: user.fullName,
      maskedMobile: maskMobileNumber(user.mobileNumber),
      registeredAt: user.registeredAt,
      status: user.status,
      totalPosts,
    };
  }

  private async processUploadedPhotos(
    rawPhotos: unknown
  ): Promise<{ ok: boolean; photos: string[]; error?: string }> {
    if (!Array.isArray(rawPhotos) || rawPhotos.length === 0) {
      return { ok: true, photos: [] };
    }
    if (rawPhotos.length > MAX_COMMUNITY_PHOTOS) {
      return {
        ok: false,
        photos: [],
        error: `ಗರಿಷ್ಠ ${MAX_COMMUNITY_PHOTOS} ಫೋಟೋಗಳನ್ನು ಮಾತ್ರ ಅಪ್‌ಲೋಡ್ ಮಾಡಬಹುದು.`,
      };
    }

    const savedUrls: string[] = [];
    for (const item of rawPhotos) {
      const check = validateCommunityPhotoInput(item);
      if (!check.ok) {
        return { ok: false, photos: [], error: check.error || 'ಅಮಾನ್ಯ ಫೋಟೋ ಫೈಲ್.' };
      }

      if (check.kind === 'existing-media') {
        savedUrls.push(String(item).trim());
        continue;
      }

      if (check.kind === 'data-url' && check.base64Body && check.mime && check.ext) {
        const buffer = Buffer.from(check.base64Body, 'base64');
        if (!hasValidImageMagicBytes(buffer, check.mime)) {
          return {
            ok: false,
            photos: [],
            error: 'ದಯವಿಟ್ಟು ಸರಿಯಾದ JPG, PNG ಅಥವಾ WebP ಫೋಟೋ ಆಯ್ಕೆಮಾಡಿ.',
          };
        }

        // Prefer Google Drive upload when Apps Script is configured so photos load identically on coffeenadu.in & AI Studio
        if (this.cloudSync?.isConfigured()) {
          const driveProxyUrl = await this.cloudSync.uploadPhotoToDrive(
            check.base64Body,
            check.mime,
            check.ext
          );
          if (driveProxyUrl) {
            savedUrls.push(driveProxyUrl);
            continue;
          }
        }

        const filename = `cm_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}.${check.ext}`;
        const resolvedPath = path.resolve(this.uploadsDir, filename);
        if (!resolvedPath.startsWith(this.uploadsDir + path.sep)) {
          return { ok: false, photos: [], error: 'Invalid file destination.' };
        }
        fs.writeFileSync(resolvedPath, buffer);
        savedUrls.push(`/api/community/media/${filename}`);
      }
    }

    return { ok: true, photos: savedUrls };
  }

  private cleanupUnusedMedia(urlsToCheck: string[]): void {
    const referenced = new Set<string>();
    for (const post of this.state.posts) {
      for (const p of post.photos) referenced.add(p);
    }
    for (const url of urlsToCheck) {
      if (referenced.has(url)) continue;
      const m = url.match(/^\/api\/community\/media\/([a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp))$/);
      if (!m) continue;
      const resolved = path.resolve(this.uploadsDir, m[1]);
      if (resolved.startsWith(this.uploadsDir + path.sep) && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
        } catch {
          // Non-fatal cleanup error
        }
      }
    }
  }

  /**
   * Used by server-side OG metadata injection for permanent `/community/:slug` links.
   */
  public getPublicPostBySlugOrId(slugOrId: string) {
    const key = String(slugOrId || '').trim().toLowerCase();
    if (!key) return null;
    const found = this.state.posts.find(
      (p) =>
        p.status === 'published' &&
        (p.slug.toLowerCase() === key || p.id.toLowerCase() === key)
    );
    return found ? toPublicCommunityPost(found, null) : null;
  }

  /**
   * Internal admin-only lookup used by ContestBackend to show contributor mobile numbers
   * exclusively inside the Admin Dashboard (never on public APIs).
   */
  public getPrivateMobileByUserId(userId: string): string {
    const user = this.state.users.find((u) => u.id === userId);
    return user?.mobileNumber || '';
  }

  /**
   * Internal admin-only lookup returning all registered community users for
   * participant aggregation in the Monthly Contest Admin Dashboard.
   */
  public getAllUsersInternal(): CommunityUserPrivate[] {
    return this.state.users;
  }

  /**
   * Internal lookup used by ContestBackend to resolve published/hidden contest posts.
   */
  public getInternalPostByIdOrSlug(idOrSlug: string): CommunityPostRecord | null {
    const key = String(idOrSlug || '').trim().toLowerCase();
    if (!key) return null;
    return (
      this.state.posts.find(
        (p) => p.id.toLowerCase() === key || p.slug.toLowerCase() === key
      ) || null
    );
  }

  /**
   * Keeps the existing CommunityPostRecord view count aligned when contest views increment.
   */
  public syncContestPostTotalViews(postId: string, totalViews: number): void {
    const post = this.state.posts.find((p) => p.id === postId);
    if (!post) return;
    if (totalViews > (post.viewsCount || 0)) {
      post.viewsCount = totalViews;
      this.persistState();
    }
  }

  /**
   * Allows ContestBackend to optionally hide or restore a contest post when disqualifying
   * or reinstating duplicate/off-topic entries from the Monthly News Contest tab.
   */
  public setPostStatusInternal(
    postId: string,
    status: CommunityPostStatus,
    reason?: string
  ): CommunityPostRecord | null {
    const post = this.state.posts.find((p) => p.id === postId);
    if (!post) return null;
    post.status = status;
    post.hiddenReason = status !== 'published' ? reason || post.hiddenReason : undefined;
    post.updatedAt = new Date().toISOString();
    this.persistState();
    return post;
  }

  /**
   * Synchronizes a contributor's updated display name across their user record (and any duplicate
   * mobile record) plus all existing community posts authored by that user.
   */
  public syncUserDisplayNameAcrossPostsInternal(
    user: CommunityUserPrivate,
    nextName: string,
    nowIso = new Date().toISOString()
  ): CommunityPostRecord[] {
    const cleanName = cleanSingleLine(nextName, 80);
    if (cleanName.length < 2) return [];

    const targetUserIds = new Set<string>([user.id]);
    user.fullName = cleanName;
    user.lastActiveAt = nowIso;

    if (user.mobileNumber) {
      for (const u of this.state.users) {
        if (u?.id && u.mobileNumber === user.mobileNumber) {
          targetUserIds.add(u.id);
          if (u.fullName !== cleanName) {
            u.fullName = cleanName;
            u.lastActiveAt = nowIso;
          }
        }
      }
    }

    const updatedPosts: CommunityPostRecord[] = [];
    for (const post of this.state.posts) {
      if (targetUserIds.has(post.authorUserId) && post.authorName !== cleanName) {
        post.authorName = cleanName;
        post.updatedAt = nowIso;
        updatedPosts.push(post);
      }
    }
    return updatedPosts;
  }

  /**
   * Reuses the EXISTING community registration/session pipeline (Full Name + Mobile Number,
   * NO OTP, NO fee) for Monthly News Contest contributors.
   */
  public resolveOrRegisterContestContributor(
    req: Request,
    res: Response,
    input: { fullName?: unknown; mobileNumber?: unknown; switchContributor?: boolean }
  ):
    | {
        ok: true;
        user: CommunityUserPrivate;
        token: string | null;
        profile: CommunitySelfProfile;
        updatedPosts: CommunityPostRecord[];
      }
    | { ok: false; status: number; error: string } {
    const existingSession =
      input.switchContributor === true ? null : this.resolveSessionUser(req, false);
    const providedName = cleanSingleLine(input.fullName, 80);
    const providedMobile = normalizeCommunityMobile(input.mobileNumber);

    if (
      existingSession &&
      (!providedMobile || providedMobile === existingSession.user.mobileNumber)
    ) {
      if (existingSession.user.status === 'suspended') {
        return {
          ok: false,
          status: 403,
          error:
            'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ. ಹೆಚ್ಚಿನ ಮಾಹಿತಿಗಾಗಿ ಕಾಫಿನಾಡು ಆಡ್ಮಿನ್ ಸಂಪರ್ಕಿಸಿ.',
        };
      }
      const nowIso = new Date().toISOString();
      const updatedPosts =
        providedName.length >= 2
          ? this.syncUserDisplayNameAcrossPostsInternal(existingSession.user, providedName, nowIso)
          : [];
      existingSession.user.lastActiveAt = nowIso;
      this.persistState();
      return {
        ok: true,
        user: existingSession.user,
        token: null,
        profile: this.buildSelfProfile(existingSession.user),
        updatedPosts,
      };
    }

    const ip = getClientIp(req);
    if (!this.checkRateLimit(`creg:${ip}`, 30, 60 * 60 * 1000)) {
      return {
        ok: false,
        status: 429,
        error: 'ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      };
    }

    if (providedName.length < 2) {
      return {
        ok: false,
        status: 400,
        error: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳು).',
      };
    }
    if (!providedMobile) {
      return {
        ok: false,
        status: 400,
        error: 'ದಯವಿಟ್ಟು ಸರಿಯಾದ 10 ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ (ಬಹುಮಾನ ಸಂಪರ್ಕಕ್ಕಾಗಿ ಅಗತ್ಯ).',
      };
    }

    const nowIso = new Date().toISOString();
    let user = this.state.users.find((u) => u.mobileNumber === providedMobile);
    if (user) {
      if (user.status === 'suspended') {
        return {
          ok: false,
          status: 403,
          error:
            'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ. ಹೆಚ್ಚಿನ ಮಾಹಿತಿಗಾಗಿ ಕಾಫಿನಾಡು ಆಡ್ಮಿನ್ ಸಂಪರ್ಕಿಸಿ.',
        };
      }
      user.fullName = providedName;
      user.lastActiveAt = nowIso;
    } else {
      user = {
        id: makeId('cuser'),
        fullName: providedName,
        mobileNumber: providedMobile,
        registeredAt: nowIso,
        lastActiveAt: nowIso,
        status: 'active',
      };
      this.state.users.unshift(user);
    }

    const updatedPosts = this.syncUserDisplayNameAcrossPostsInternal(user, providedName, nowIso);

    const nowMs = Date.now();
    this.state.sessions = this.state.sessions.filter((s) => s.expiresAtMs > nowMs);
    const userSessions = this.state.sessions.filter((s) => s.userId === user.id);
    if (userSessions.length >= 5) {
      const oldest = userSessions.sort((a, b) => a.createdAtMs - b.createdAtMs)[0];
      this.state.sessions = this.state.sessions.filter((s) => s.tokenHash !== oldest.tokenHash);
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    this.state.sessions.push({
      tokenHash: sha256(rawToken),
      userId: user.id,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + SESSION_TTL_MS,
    });

    try {
      this.persistState();
      this.setSessionCookie(req, res, rawToken);
    } catch (err) {
      console.error('[CommunityBackend] Failed persisting contest contributor:', err);
      return {
        ok: false,
        status: 500,
        error: 'ಬಳಕೆದಾರರ ಮಾಹಿತಿಯನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      };
    }

    return {
      ok: true,
      user,
      token: rawToken,
      profile: this.buildSelfProfile(user),
      updatedPosts,
    };
  }

  /**
   * Publishes a Monthly News Contest article directly through the existing community
   * publishing store under the dedicated `monthly-news-contest` category.
   */
  public async createContestPostInternal(
    req: Request,
    user: CommunityUserPrivate,
    input: {
      title: unknown;
      description: unknown;
      location: unknown;
      photos?: unknown;
      contributorName?: unknown;
    }
  ): Promise<
    | {
        ok: true;
        post: CommunityPostRecord;
        publicPost: ReturnType<typeof toPublicCommunityPost>;
        duplicatePrevented?: boolean;
      }
    | { ok: false; status: number; error: string }
  > {
    const ip = getClientIp(req);
    if (!this.checkRateLimit(`cpost:${user.id}:${ip}`, 20, 60 * 60 * 1000)) {
      return {
        ok: false,
        status: 429,
        error: 'ಒಂದು ಗಂಟೆಯಲ್ಲಿ ಗರಿಷ್ಠ ಮಿತಿ ತಲುಪಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.',
      };
    }

    const title = cleanSingleLine(input.title, 160);
    const description = cleanMultiline(input.description, 4000);
    const location = cleanSingleLine(input.location, 100);
    const providedAuthorName = cleanSingleLine(input.contributorName, 80);

    if (title.length < 5) {
      return {
        ok: false,
        status: 400,
        error: 'ದಯವಿಟ್ಟು ಸ್ಪಷ್ಟವಾದ ಸುದ್ದಿ ಶೀರ್ಷಿಕೆಯನ್ನು ನಮೂದಿಸಿ (ಕನಿಷ್ಠ 5 ಅಕ್ಷರಗಳು).',
      };
    }
    if (description.length < 20) {
      return {
        ok: false,
        status: 400,
        error: 'ದಯವಿಟ್ಟು ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿಯ ವಿವರಣೆಯನ್ನು ನಮೂದಿಸಿ (ಕನಿಷ್ಠ 20 ಅಕ್ಷರಗಳು).',
      };
    }
    if (location.length < 2) {
      return {
        ok: false,
        status: 400,
        error: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಊರು / ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
      };
    }

    const nowMs = Date.now();
    const duplicate = this.state.posts.find(
      (p) =>
        p.authorUserId === user.id &&
        p.category === 'monthly-news-contest' &&
        p.title.toLowerCase() === title.toLowerCase() &&
        nowMs - Date.parse(p.createdAt) < 10 * 60_000
    );
    if (duplicate) {
      return {
        ok: true,
        duplicatePrevented: true,
        post: duplicate,
        publicPost: toPublicCommunityPost(duplicate, user.id),
      };
    }

    let photoResult: { ok: boolean; photos: string[]; error?: string };
    try {
      photoResult = await this.processUploadedPhotos(input.photos);
    } catch (err) {
      console.error('[CommunityBackend] Contest photo processing error:', err);
      return {
        ok: false,
        status: 500,
        error: 'ಫೋಟೋವನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಚಿಕ್ಕ ಫೋಟೋ ಪ್ರಯತ್ನಿಸಿ.',
      };
    }
    if (!photoResult.ok) {
      return {
        ok: false,
        status: 400,
        error: photoResult.error || 'ಅಮಾನ್ಯ ಫೋಟೋ ಫೈಲ್.',
      };
    }

    const nowIso = new Date().toISOString();
    const id = makeId('cpost');
    const uniqueToken = crypto.randomBytes(4).toString('hex');
    const slug = generateCommunitySlug(title, uniqueToken);

    const newPost: CommunityPostRecord = {
      id,
      slug,
      authorUserId: user.id,
      authorName: providedAuthorName.length >= 2 ? providedAuthorName : user.fullName,
      title,
      category: 'monthly-news-contest',
      description,
      location,
      photos: photoResult.photos,
      status: 'published',
      createdAt: nowIso,
      updatedAt: nowIso,
      viewsCount: 0,
      sharesCount: 0,
    };

    try {
      this.state.posts.unshift(newPost);
      user.lastActiveAt = nowIso;
      this.persistState();
    } catch (err) {
      console.error('[CommunityBackend] Failed saving contest post:', err);
      this.state.posts = this.state.posts.filter((p) => p.id !== id);
      return {
        ok: false,
        status: 500,
        error: 'ಸುದ್ದಿಯನ್ನು ಸರ್ವರ್‌ನಲ್ಲಿ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      };
    }

    return {
      ok: true,
      post: newPost,
      publicPost: toPublicCommunityPost(newPost, user.id),
    };
  }

  public mountRoutes(app: Express): void {
    // -------------------------------------------------------------------------
    // PUBLIC MEDIA SERVING (strictly confined to community-uploads/)
    // -------------------------------------------------------------------------
    app.get('/api/community/media/:filename', (req, res) => {
      const filename = String(req.params.filename || '').trim();
      if (!/^[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(filename)) {
        res.status(400).json({ ok: false, error: 'Invalid media filename.' });
        return;
      }
      const resolved = path.resolve(this.uploadsDir, filename);
      if (!resolved.startsWith(this.uploadsDir + path.sep) || !fs.existsSync(resolved)) {
        res.status(404).json({ ok: false, error: 'Photo not found.' });
        return;
      }
      const ext = path.extname(filename).toLowerCase();
      const contentType =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=604800');
      fs.createReadStream(resolved).pipe(res);
    });

    // -------------------------------------------------------------------------
    // SIMPLE USER REGISTRATION & SESSION (Full Name + Mobile Number, NO OTP)
    // -------------------------------------------------------------------------
    app.post('/api/community/auth/register', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const ip = getClientIp(req);
      if (!this.checkRateLimit(`creg:${ip}`, 30, 60 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          error: 'ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        });
        return;
      }

      const fullName = cleanSingleLine(req.body?.fullName, 80);
      const mobile = normalizeCommunityMobile(req.body?.mobileNumber);

      if (fullName.length < 2) {
        res.status(400).json({
          ok: false,
          error: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳು).',
        });
        return;
      }
      if (!mobile) {
        res.status(400).json({
          ok: false,
          error: 'ದಯವಿಟ್ಟು ಸರಿಯಾದ 10 ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      let user = this.state.users.find((u) => u.mobileNumber === mobile);

      if (user) {
        if (user.status === 'suspended') {
          res.status(403).json({
            ok: false,
            error:
              'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ. ಹೆಚ್ಚಿನ ಮಾಹಿತಿಗಾಗಿ ಕಾಫಿನಾಡು ಆಡ್ಮಿನ್ ಸಂಪರ್ಕಿಸಿ.',
          });
          return;
        }
        user.fullName = fullName;
        user.lastActiveAt = nowIso;
      } else {
        user = {
          id: makeId('cuser'),
          fullName,
          mobileNumber: mobile,
          registeredAt: nowIso,
          lastActiveAt: nowIso,
          status: 'active',
        };
        this.state.users.unshift(user);
      }

      const updatedPosts = this.syncUserDisplayNameAcrossPostsInternal(user, fullName, nowIso);

      // Prune expired sessions and limit to 5 active sessions per user
      const nowMs = Date.now();
      this.state.sessions = this.state.sessions.filter((s) => s.expiresAtMs > nowMs);
      const userSessions = this.state.sessions.filter((s) => s.userId === user.id);
      if (userSessions.length >= 5) {
        const oldest = userSessions.sort((a, b) => a.createdAtMs - b.createdAtMs)[0];
        this.state.sessions = this.state.sessions.filter((s) => s.tokenHash !== oldest.tokenHash);
      }

      const rawToken = crypto.randomBytes(32).toString('hex');
      const newSession: CommunitySessionRecord = {
        tokenHash: sha256(rawToken),
        userId: user.id,
        createdAtMs: nowMs,
        expiresAtMs: nowMs + SESSION_TTL_MS,
      };
      this.state.sessions.push(newSession);

      this.persistState();
      this.setSessionCookie(req, res, rawToken);
      void this.cloudSync?.pushDelta({
        user,
        session: newSession,
        extraPosts: updatedPosts.length > 0 ? updatedPosts : undefined,
        bumpContestVersion: updatedPosts.length > 0,
      });

      res.json({
        ok: true,
        token: rawToken,
        profile: this.buildSelfProfile(user),
      });
    });

    app.get('/api/community/auth/me', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const resolved = this.resolveSessionUser(req, false);
      if (!resolved) {
        res.json({ ok: true, authenticated: false, profile: null });
        return;
      }
      if (resolved.user.status === 'suspended') {
        res.json({ ok: true, authenticated: false, suspended: true, profile: null });
        return;
      }
      res.json({
        ok: true,
        authenticated: true,
        profile: this.buildSelfProfile(resolved.user),
      });
    });

    app.put('/api/community/auth/profile', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const resolved = this.resolveSessionUser(req, true);
      if (!resolved) {
        res.status(401).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಮೊದಲು ನೋಂದಣಿ ಮಾಡಿ.' });
        return;
      }
      const fullName = cleanSingleLine(req.body?.fullName, 80);
      if (fullName.length < 2) {
        res.status(400).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಸರಿಯಾದ ಪೂರ್ಣ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const updatedPosts = this.syncUserDisplayNameAcrossPostsInternal(
        resolved.user,
        fullName,
        nowIso
      );

      this.persistState();
      void this.cloudSync?.pushDelta({
        user: resolved.user,
        extraPosts: updatedPosts.length > 0 ? updatedPosts : undefined,
        bumpContestVersion: updatedPosts.length > 0,
      });
      res.json({ ok: true, profile: this.buildSelfProfile(resolved.user) });
    });

    app.post('/api/community/auth/logout', (req, res) => {
      const resolved = this.resolveSessionUser(req, true);
      if (resolved) {
        this.state.sessions = this.state.sessions.filter(
          (s) => s.tokenHash !== resolved.tokenHash
        );
        this.persistState();
        void this.cloudSync?.pushDelta({ revokeSessionTokenHash: resolved.tokenHash });
      }
      this.clearSessionCookie(req, res);
      res.json({ ok: true });
    });

    // -------------------------------------------------------------------------
    // PUBLIC COMMUNITY FEED & SINGLE PERMANENT POST ROUTE (STRICT PRIVACY WALL)
    // -------------------------------------------------------------------------
    app.get('/api/community/posts', async (req, res) => {
      const forceSync = String(req.query.refresh || '') === '1';
      await this.cloudSync?.syncIfNeeded(forceSync);
      const resolved = this.resolveSessionUser(req, false);
      const viewerUserId = resolved?.user.id || null;

      const published = this.state.posts
        .filter((p) => p.status === 'published')
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map((p) => toPublicCommunityPost(p, viewerUserId));

      const filtered = filterCommunityPosts(published, {
        tab: (req.query.tab ? String(req.query.tab) : 'all') as never,
        category: (req.query.category ? String(req.query.category) : 'all') as
          | CommunityCategoryId
          | 'all',
        location: req.query.location ? String(req.query.location) : 'all',
        nearbyLocation: req.query.nearby ? String(req.query.nearby) : 'all',
        query: req.query.q ? String(req.query.q) : '',
      });

      const limit = Math.min(Math.max(Number(req.query.limit || 60), 1), 200);
      res.json({
        ok: true,
        total: filtered.length,
        posts: filtered.slice(0, limit),
      });
    });

    app.get('/api/community/posts/:slugOrId', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const key = String(req.params.slugOrId || '').trim().toLowerCase();
      const resolved = this.resolveSessionUser(req, false);
      const viewerUserId = resolved?.user.id || null;

      const post = this.state.posts.find(
        (p) =>
          p.status === 'published' &&
          (p.slug.toLowerCase() === key || p.id.toLowerCase() === key)
      );
      if (!post) {
        res.status(404).json({ ok: false, error: 'ಈ ಸಮುದಾಯ ಪ್ರಕಟಣೆ ಲಭ್ಯವಿಲ್ಲ.' });
        return;
      }

      const isPreview =
        String(req.query.preview || '') === '1' ||
        String(req.headers['x-admin-preview'] || '') === '1' ||
        String(req.headers['x-no-view'] || '') === '1';
      const ua = String(req.headers['user-agent'] || '');
      if (
        post.category !== 'monthly-news-contest' &&
        !isPreview &&
        !isLikelyBotUserAgent(ua)
      ) {
        const ip = getClientIp(req);
        const dedupKey = `${post.id}:${ip}:${ua.slice(0, 80)}`;
        const nowMs = Date.now();
        const prevMs = this.communityViewDedup.get(dedupKey) || 0;
        if (nowMs - prevMs >= 30 * 60 * 1000) {
          this.communityViewDedup.set(dedupKey, nowMs);
          if (this.communityViewDedup.size > 4000) {
            const firstKey = this.communityViewDedup.keys().next().value;
            if (firstKey) this.communityViewDedup.delete(firstKey);
          }
          post.viewsCount = (post.viewsCount || 0) + 1;
          this.persistState();
          void this.cloudSync?.pushDelta({ post });
        }
      }

      res.json({
        ok: true,
        post: toPublicCommunityPost(post, viewerUserId),
      });
    });

    app.post('/api/community/posts/:id/share', (req, res) => {
      const post = this.state.posts.find(
        (p) => p.id === req.params.id || p.slug === req.params.id
      );
      if (post && post.status === 'published') {
        post.sharesCount = (post.sharesCount || 0) + 1;
        this.persistState();
        void this.cloudSync?.pushDelta({ post });
      }
      res.json({ ok: true });
    });

    app.post('/api/community/posts/:id/report', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const ip = getClientIp(req);
      if (!this.checkRateLimit(`crep:${ip}`, 15, 60 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          error: 'ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        });
        return;
      }

      const targetId = cleanSingleLine(req.params.id, 160);
      const post = this.state.posts.find(
        (p) => p.id === targetId || p.slug === targetId
      );
      const fallbackTitle = cleanSingleLine(req.body?.postTitle, 240);
      const fallbackSlug = cleanSingleLine(req.body?.postSlug, 160);
      const rawTargetType = cleanSingleLine(req.body?.targetType, 32);
      const targetType: 'community' | 'contest' | 'news' =
        rawTargetType === 'news'
          ? 'news'
          : post?.category === 'monthly-news-contest' || rawTargetType === 'contest'
          ? 'contest'
          : 'community';

      if (!post && !fallbackTitle) {
        res.status(404).json({ ok: false, error: 'ವರದಿ ಮಾಡಬೇಕಾದ ಸುದ್ದಿ ಅಥವಾ ಪ್ರಕಟಣೆ ಕಂಡುಬಂದಿಲ್ಲ.' });
        return;
      }

      const reason = cleanSingleLine(req.body?.reason, 180);
      const details = cleanMultiline(req.body?.details, 800);
      if (!reason || reason.length < 2) {
        res.status(400).json({ ok: false, error: 'ದಯವಿಟ್ಟು ವರದಿಯ ಕಾರಣವನ್ನು ಆಯ್ಕೆಮಾಡಿ.' });
        return;
      }

      const resolvedPostId = post ? post.id : targetId;
      const resolvedTitle = post ? post.title : fallbackTitle;
      const resolvedSlug = post ? post.slug : fallbackSlug || undefined;

      // Prevent accidental duplicate reports for the same article + reason within 10 minutes
      const nowMs = Date.now();
      const existingDuplicate = this.state.reports.find((r) => {
        if (r.postId !== resolvedPostId || r.status !== 'open') return false;
        if (r.reason !== reason) return false;
        const createdMs = Date.parse(r.createdAt);
        return Number.isFinite(createdMs) && nowMs - createdMs < 10 * 60 * 1000;
      });
      if (existingDuplicate) {
        res.status(200).json({
          ok: true,
          duplicatePrevented: true,
          id: existingDuplicate.id,
        });
        return;
      }

      const report: CommunityReportRecord = {
        id: makeId('crep'),
        postId: resolvedPostId,
        postSlug: resolvedSlug,
        postTitle: resolvedTitle,
        targetType,
        reason,
        details: details || undefined,
        createdAt: new Date().toISOString(),
        status: 'open',
      };
      this.state.reports.unshift(report);
      this.persistState();
      await this.cloudSync?.pushDelta({ report }, { awaitRemote: true });
      res.status(201).json({ ok: true, duplicatePrevented: false, id: report.id });
    });

    // -------------------------------------------------------------------------
    // USER SUBMISSIONS & DASHBOARD (IMMEDIATE PUBLISH — NO ADMIN APPROVAL!)
    // -------------------------------------------------------------------------
    app.get('/api/community/my-posts', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const resolved = this.resolveSessionUser(req, false);
      if (!resolved) {
        res.status(401).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಮೊದಲು ನೋಂದಣಿ ಮಾಡಿ.' });
        return;
      }

      const myPosts = this.state.posts
        .filter((p) => p.authorUserId === resolved.user.id && p.status !== 'removed')
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map((p) => ({
          ...toPublicCommunityPost(p, resolved.user.id),
          status: p.status,
        }));

      res.json({ ok: true, posts: myPosts });
    });

    app.post('/api/community/posts', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const resolved = this.resolveSessionUser(req, true);
      if (!resolved) {
        res.status(401).json({
          ok: false,
          error: 'ಮಾಹಿತಿ ಸೇರಿಸಲು ದಯವಿಟ್ಟು ಮೊದಲು ನಿಮ್ಮ ಹೆಸರು ಮತ್ತು ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ.',
        });
        return;
      }
      if (resolved.user.status === 'suspended') {
        res.status(403).json({
          ok: false,
          error: 'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.',
        });
        return;
      }

      const ip = getClientIp(req);
      if (!this.checkRateLimit(`cpost:${resolved.user.id}:${ip}`, 20, 60 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          error: 'ಒಂದು ಗಂಟೆಯಲ್ಲಿ ಗರಿಷ್ಠ ಮಿತಿ ತಲುಪಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.',
        });
        return;
      }

      const title = cleanSingleLine(req.body?.title, 150);
      const category = req.body?.category;
      const description = cleanMultiline(req.body?.description, 3000);
      const location = cleanSingleLine(req.body?.location, 100);
      const price = cleanSingleLine(req.body?.price, 80);
      const optionalPublicContact = cleanSingleLine(req.body?.optionalPublicContact, 80);

      if (!isValidCommunityCategory(category)) {
        res.status(400).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಸೂಕ್ತ ವಿಭಾಗವನ್ನು ಆಯ್ಕೆಮಾಡಿ.' });
        return;
      }
      if (category === 'monthly-news-contest') {
        res.status(400).json({
          ok: false,
          error:
            'ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆಯ ಸುದ್ದಿಗಳನ್ನು ದಯವಿಟ್ಟು /contest ಪುಟದ ಮೂಲಕವೇ ಪ್ರಕಟಿಸಿ.',
        });
        return;
      }
      if (location.length < 2) {
        res.status(400).json({ ok: false, error: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಊರು / ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ.' });
        return;
      }

      const photoResult = await this.processUploadedPhotos(req.body?.photos);
      if (!photoResult.ok) {
        res.status(400).json({ ok: false, error: photoResult.error });
        return;
      }

      const hasPhotos = photoResult.photos.length > 0;
      if (!hasPhotos) {
        if (title.length < 3 && description.length < 5) {
          res.status(400).json({
            ok: false,
            error:
              'ದಯವಿಟ್ಟು ಸುದ್ದಿಯ ಶೀರ್ಷಿಕೆ ಮತ್ತು ವಿವರಣೆಯನ್ನು ನಮೂದಿಸಿ ಅಥವಾ ಕನಿಷ್ಠ ಒಂದು ಫೋಟೋವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
          });
          return;
        }
        if (title.length < 3) {
          res.status(400).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಮಾಹಿತಿಯ ಶೀರ್ಷಿಕೆಯನ್ನು ನಮೂದಿಸಿ.' });
          return;
        }
        if (description.length < 5) {
          res.status(400).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಮಾಹಿತಿಯ ವಿವರಣೆಯನ್ನು ನಮೂದಿಸಿ.' });
          return;
        }
      }

      // Idempotent duplicate submission protection
      const nowMs = Date.now();
      const duplicate = this.state.posts.find((p) => {
        if (p.authorUserId !== resolved.user.id || p.category !== category) return false;
        const ageMs = nowMs - Date.parse(p.createdAt);
        if (title.length > 0) {
          return p.title.toLowerCase() === title.toLowerCase() && ageMs < 10 * 60_000;
        }
        return (
          !p.title &&
          photoResult.photos.length > 0 &&
          p.photos[0] === photoResult.photos[0] &&
          ageMs < 2 * 60_000
        );
      });
      if (duplicate) {
        res.status(200).json({
          ok: true,
          duplicatePrevented: true,
          post: toPublicCommunityPost(duplicate, resolved.user.id),
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const id = makeId('cpost');
      const uniqueToken = crypto.randomBytes(4).toString('hex');
      const slug = generateCommunitySlug(title || 'photo-post', uniqueToken);

      const newPost: CommunityPostRecord = {
        id,
        slug,
        authorUserId: resolved.user.id,
        authorName: resolved.user.fullName,
        title,
        category,
        description,
        location,
        photos: photoResult.photos,
        price: price || undefined,
        optionalPublicContact: optionalPublicContact || undefined,
        status: 'published', // PUBLISH IMMEDIATELY — NO ADMIN APPROVAL
        createdAt: nowIso,
        updatedAt: nowIso,
        viewsCount: 0,
        sharesCount: 0,
      };

      this.state.posts.unshift(newPost);
      resolved.user.lastActiveAt = nowIso;
      this.persistState();
      const syncRes = await this.cloudSync?.pushDelta(
        { user: resolved.user, post: newPost, isNewSubmission: true },
        { awaitRemote: true }
      );

      res.status(201).json({
        ok: true,
        firestoreSynced: Boolean(syncRes?.firestoreSynced),
        post: toPublicCommunityPost(newPost, resolved.user.id),
      });
    });

    app.put('/api/community/posts/:id', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const resolved = this.resolveSessionUser(req, true);
      if (!resolved) {
        res.status(401).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಮೊದಲು ನೋಂದಣಿ ಮಾಡಿ.' });
        return;
      }
      if (resolved.user.status === 'suspended') {
        res.status(403).json({ ok: false, error: 'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.' });
        return;
      }

      const post = this.state.posts.find((p) => p.id === req.params.id);
      if (!post || post.status === 'removed') {
        res.status(404).json({ ok: false, error: 'ಪ್ರಕಟಣೆ ಕಂಡುಬಂದಿಲ್ಲ.' });
        return;
      }
      if (post.authorUserId !== resolved.user.id) {
        res.status(403).json({
          ok: false,
          error: 'ನೀವು ನಿಮ್ಮ ಸ್ವಂತ ಪ್ರಕಟಣೆಗಳನ್ನು ಮಾತ್ರ ಸಂಪಾದಿಸಬಹುದು.',
        });
        return;
      }

      const title = cleanSingleLine(
        req.body?.title !== undefined ? req.body.title : post.title,
        150
      );
      const category = req.body?.category ?? post.category;
      const description = cleanMultiline(
        req.body?.description !== undefined ? req.body.description : post.description,
        3000
      );
      const location = cleanSingleLine(
        req.body?.location !== undefined ? req.body.location : post.location,
        100
      );
      const price =
        req.body?.price !== undefined ? cleanSingleLine(req.body.price, 80) : post.price || '';
      const optionalPublicContact =
        req.body?.optionalPublicContact !== undefined
          ? cleanSingleLine(req.body.optionalPublicContact, 80)
          : post.optionalPublicContact || '';

      const previousPhotos = [...post.photos];
      let nextPhotos = post.photos;
      if (req.body?.photos !== undefined) {
        const photoResult = await this.processUploadedPhotos(req.body.photos);
        if (!photoResult.ok) {
          res.status(400).json({ ok: false, error: photoResult.error });
          return;
        }
        nextPhotos = photoResult.photos;
      }

      const hasPhotos = nextPhotos.length > 0;
      if (
        !isValidCommunityCategory(category) ||
        location.length < 2 ||
        (!hasPhotos && (title.length < 3 || description.length < 5))
      ) {
        res.status(400).json({
          ok: false,
          error: 'ದಯವಿಟ್ಟು ಎಲ್ಲಾ ಅಗತ್ಯ ವಿವರಗಳನ್ನು ಸರಿಯಾಗಿ ಭರ್ತಿ ಮಾಡಿ ಅಥವಾ ಕನಿಷ್ಠ ಒಂದು ಫೋಟೋ ಉಳಿಸಿ.',
        });
        return;
      }

      post.photos = nextPhotos;
      post.title = title;
      post.category = category;
      post.description = description;
      post.location = location;
      post.price = price || undefined;
      post.optionalPublicContact = optionalPublicContact || undefined;
      post.updatedAt = new Date().toISOString();
      resolved.user.lastActiveAt = post.updatedAt;

      this.persistState();
      this.cleanupUnusedMedia(previousPhotos);
      await this.cloudSync?.pushDelta({ post, user: resolved.user }, { awaitRemote: true });

      res.json({
        ok: true,
        post: toPublicCommunityPost(post, resolved.user.id),
      });
    });

    app.delete('/api/community/posts/:id', async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const resolved = this.resolveSessionUser(req, true);
      if (!resolved) {
        res.status(401).json({ ok: false, error: 'ದಯವಿಟ್ಟು ಮೊದಲು ನೋಂದಣಿ ಮಾಡಿ.' });
        return;
      }

      const idx = this.state.posts.findIndex((p) => p.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ ok: false, error: 'ಪ್ರಕಟಣೆ ಕಂಡುಬಂದಿಲ್ಲ.' });
        return;
      }
      const post = this.state.posts[idx];
      if (post.authorUserId !== resolved.user.id) {
        res.status(403).json({
          ok: false,
          error: 'ನೀವು ನಿಮ್ಮ ಸ್ವಂತ ಪ್ರಕಟಣೆಗಳನ್ನು ಮಾತ್ರ ಅಳಿಸಬಹುದು.',
        });
        return;
      }

      const removedPhotos = [...post.photos];
      const deletedId = post.id;
      this.state.posts.splice(idx, 1);
      this.persistState();
      this.cleanupUnusedMedia(removedPhotos);
      this.emitPostDeleted(deletedId);
      await this.cloudSync?.pushDelta({ deletePostId: deletedId }, { awaitRemote: true });

      res.json({ ok: true });
    });

    // -------------------------------------------------------------------------
    // ADMIN-ONLY PRIVATE REGISTERED USERS & MODERATION ENDPOINTS
    // -------------------------------------------------------------------------
    const requireAdminRead = this.authFactory('dashboard.view');
    const requireAdminManage = this.authFactory('messaging.manage');

    app.get('/api/admin2/community/users', requireAdminRead, async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const q = String(req.query.q || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || 'all').trim();

      const summaries: AdminCommunityUserSummary[] = this.state.users
        .map((u) => {
          const userPosts = this.state.posts.filter((p) => p.authorUserId === u.id);
          return {
            id: u.id,
            fullName: u.fullName,
            mobileNumber: u.mobileNumber,
            registeredAt: u.registeredAt,
            lastActiveAt: u.lastActiveAt,
            status: u.status,
            suspendedReason: u.suspendedReason,
            totalPosts: userPosts.length,
            publishedPosts: userPosts.filter((p) => p.status === 'published').length,
            hiddenPosts: userPosts.filter((p) => p.status !== 'published').length,
          };
        })
        .filter((u) => {
          if (statusFilter !== 'all' && u.status !== statusFilter) return false;
          if (q) {
            return (
              u.fullName.toLowerCase().includes(q) ||
              u.mobileNumber.includes(q.replace(/\D+/g, '') || q)
            );
          }
          return true;
        })
        .sort((a, b) => Date.parse(b.registeredAt) - Date.parse(a.registeredAt));

      res.json({
        ok: true,
        users: summaries,
        totals: {
          totalUsers: this.state.users.length,
          activeUsers: this.state.users.filter((u) => u.status === 'active').length,
          suspendedUsers: this.state.users.filter((u) => u.status === 'suspended').length,
          totalPosts: this.state.posts.length,
          publishedPosts: this.state.posts.filter((p) => p.status === 'published').length,
          openReports: this.state.reports.filter((r) => r.status === 'open').length,
        },
      });
    });

    app.get('/api/admin2/community/users/:id/posts', requireAdminRead, async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const user = this.state.users.find((u) => u.id === req.params.id);
      if (!user) {
        res.status(404).json({ ok: false, error: 'Registered user not found.' });
        return;
      }

      const posts: AdminCommunityPostView[] = this.state.posts
        .filter((p) => p.authorUserId === user.id)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map((p) => ({
          ...p,
          authorMobileNumber: user.mobileNumber,
          openReportsCount: this.state.reports.filter(
            (r) => r.postId === p.id && r.status === 'open'
          ).length,
        }));

      res.json({
        ok: true,
        user: {
          id: user.id,
          fullName: user.fullName,
          mobileNumber: user.mobileNumber,
          registeredAt: user.registeredAt,
          lastActiveAt: user.lastActiveAt,
          status: user.status,
          suspendedReason: user.suspendedReason,
        },
        posts,
      });
    });

    app.patch(
      '/api/admin2/community/users/:id/status',
      requireAdminManage,
      async (req: Admin2Request, res) => {
        await this.cloudSync?.syncIfNeeded();
        const user = this.state.users.find((u) => u.id === req.params.id);
        if (!user) {
          res.status(404).json({ ok: false, error: 'Registered user not found.' });
          return;
        }

        const nextStatus: CommunityUserStatus =
          req.body?.status === 'suspended' ? 'suspended' : 'active';
        user.status = nextStatus;
        user.suspendedReason =
          nextStatus === 'suspended' ? cleanSingleLine(req.body?.reason, 200) || undefined : undefined;

        // Revoke active sessions immediately when suspending a user
        if (nextStatus === 'suspended') {
          this.state.sessions = this.state.sessions.filter((s) => s.userId !== user.id);
        }

        this.persistState();
        await this.cloudSync?.pushDelta(
          {
            user,
            revokeSessionsForUserId: nextStatus === 'suspended' ? user.id : undefined,
          },
          { adminEmail: req.admin2User?.email, awaitRemote: true }
        );
        res.json({ ok: true, user });
      }
    );

    app.get('/api/admin2/community/posts', requireAdminRead, async (req, res) => {
      await this.cloudSync?.syncIfNeeded();
      const statusFilter = String(req.query.status || 'all').trim();
      const q = String(req.query.q || '').trim().toLowerCase();
      const userMap = new Map(this.state.users.map((u) => [u.id, u]));

      const posts: AdminCommunityPostView[] = this.state.posts
        .map((p) => ({
          ...p,
          authorMobileNumber: userMap.get(p.authorUserId)?.mobileNumber || '',
          openReportsCount: this.state.reports.filter(
            (r) => r.postId === p.id && r.status === 'open'
          ).length,
        }))
        .filter((p) => {
          if (statusFilter !== 'all' && p.status !== statusFilter) return false;
          if (q) {
            return (
              p.title.toLowerCase().includes(q) ||
              p.authorName.toLowerCase().includes(q) ||
              p.authorMobileNumber.includes(q) ||
              p.location.toLowerCase().includes(q)
            );
          }
          return true;
        })
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      res.json({ ok: true, posts });
    });

    app.patch(
      '/api/admin2/community/posts/:id/status',
      requireAdminManage,
      async (req: Admin2Request, res) => {
        await this.cloudSync?.syncIfNeeded();
        const post = this.state.posts.find((p) => p.id === req.params.id);
        if (!post) {
          res.status(404).json({ ok: false, error: 'Community post not found.' });
          return;
        }
        const allowed: CommunityPostStatus[] = ['published', 'hidden', 'removed'];
        const nextStatus = allowed.includes(req.body?.status)
          ? (req.body.status as CommunityPostStatus)
          : 'published';
        post.status = nextStatus;
        post.hiddenReason =
          nextStatus !== 'published' ? cleanSingleLine(req.body?.reason, 200) || undefined : undefined;
        post.updatedAt = new Date().toISOString();
        this.persistState();
        await this.cloudSync?.pushDelta(
          { post },
          { adminEmail: req.admin2User?.email, awaitRemote: true }
        );
        res.json({ ok: true, post });
      }
    );

    app.delete(
      '/api/admin2/community/posts/:id',
      requireAdminManage,
      async (req: Admin2Request, res) => {
        await this.cloudSync?.syncIfNeeded();
        const idx = this.state.posts.findIndex((p) => p.id === req.params.id);
        if (idx === -1) {
          res.status(404).json({ ok: false, error: 'Community post not found.' });
          return;
        }
        const removedPhotos = [...this.state.posts[idx].photos];
        const deletedId = this.state.posts[idx].id;
        this.state.posts.splice(idx, 1);
        this.persistState();
        this.cleanupUnusedMedia(removedPhotos);
        this.emitPostDeleted(deletedId);
        await this.cloudSync?.pushDelta(
          { deletePostId: deletedId },
          { adminEmail: req.admin2User?.email, awaitRemote: true }
        );
        res.json({ ok: true });
      }
    );

    app.get('/api/admin2/community/reports', requireAdminRead, async (_req, res) => {
      await this.cloudSync?.syncIfNeeded();
      res.json({ ok: true, reports: this.state.reports });
    });

    app.patch(
      '/api/admin2/community/reports/:id',
      requireAdminManage,
      async (req: Admin2Request, res) => {
        await this.cloudSync?.syncIfNeeded();
        const report = this.state.reports.find((r) => r.id === req.params.id);
        if (!report) {
          res.status(404).json({ ok: false, error: 'Report not found.' });
          return;
        }
        report.status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
        report.resolvedAt = new Date().toISOString();
        report.resolvedBy = req.admin2User?.email || 'admin';
        this.persistState();
        await this.cloudSync?.pushDelta(
          { report },
          { adminEmail: req.admin2User?.email, awaitRemote: true }
        );
        res.json({ ok: true, report });
      }
    );

    app.get('/api/admin2/community/export', requireAdminRead, (_req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="coffeenadu-community-backup-${new Date().toISOString().slice(0, 10)}.json"`
      );
      res.send(
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            users: this.state.users,
            posts: this.state.posts,
            reports: this.state.reports,
          },
          null,
          2
        )
      );
    });
  }
}
