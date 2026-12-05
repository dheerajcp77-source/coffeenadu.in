# Coffeenadu News Security Specification (Hybrid Firebase Backend)

## 1. Architecture & Data Invariants
1. **Hybrid Source of Truth**: Editorial news articles, events, and images remain on Google Apps Script + Google Sheets + Google Drive. Firebase Firestore (`ai-studio-coffeenadunews-b0503475-de26-44f7-8fda-2ecede19587a`) is the secure primary database for Admin Panel management, User Registration & Sessions, Community Posts, Monthly News Contest & Leaderboard, Local Ads, and Platform Directory/Configuration.
2. **Strict Admin Verification (`isAdmin()`)**: Administrative mutations and private reads strictly require `request.auth != null && request.auth.token.email_verified == true` AND either a bootstrapped owner email (`shwethashwethak85@gmail.com`, `dheerajcp77@gmail.com`) or an allowlisted `/admins/{request.auth.uid}` document.
3. **Zero PII Leakage (Pillar 6)**:
   - `/communityUsers/{userId}` (containing `mobileNumber`) and `/communitySessions/{tokenHash}` (containing hashed session tokens) are strictly blocked from ALL public or non-admin reads and writes.
   - `/communityPendingUsers/{contactId}` is a strictly write-only blind-drop inbox for contributor registration (`allow get, list, delete: if isAdmin()`, zero updates, zero public reads).
   - `/communityReports`, `/contestViewBuckets`, `/contestAlerts`, `/contestAuditLogs`, `/contestContacts`, `/adminRoles`, `/adminSettings`, and `/adminAuditLogs` are strictly Admin-only.
4. **Secure List Queries (Pillar 8)**:
   - `/communityPosts` public `get` and `list` are strictly restricted to `resource.data.status == 'published'` (hidden/removed posts are Admin-only).
   - `/ads` public `get` and `list` are strictly restricted to `resource.data.status == 'active' && resource.data.approvalStatus == 'approved'` (draft/paused/pending/rejected ads are Admin-only).
   - `/platformListings` public `get` and `list` are strictly restricted to `resource.data.status == 'approved'`.
   - `/contests` public `get` and `list` are strictly restricted to `resource.data.status in ['active', 'upcoming', 'ended']` (`draft` and `archived` contests are Admin-only).
   - `/contests/{contestId}/entries` public `get` and `list` are strictly restricted to `resource.data.status == 'approved'` and contain zero PII.
5. **Anti-Tampering & Permanent History Preservation**:
   - Public visitors can read `/contestMonths`, `/contestEntries`, `/contestConfig`, and published `/contests`. Initial public creation on `/communityPosts` and `/contestEntries` is strictly locked to `'published'` + `'eligible'` with zero initial views, zero `manualScoreAdjustment`, zero `competitionDisplayScore`, an atomic linked post (`existsAfter`), and an `'open'` target `contestMonths` period; visitors CANNOT update scores, increment views, modify `manualScoreAdjustment`, end contests, or declare winners directly from client SDKs.
   - `/contests/{contestId}` and `/contests/{contestId}/entries/{entryId}` forbid client `delete` (`allow delete: if false`) so historical results and submissions are never permanently deleted.
6. **Path Variable Hardening & Volumetric Bounds (Pillars 2 & 3)**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`size() <= 128`), every collection enforces `hasAll` + `hasOnly` allowlists, and every string/list enforces explicit `.size()` caps.
7. **Immutable Audit Trails**: `/adminAuditLogs` and `/contestAuditLogs` forbid client `update` and `delete`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)

1. **Unauthenticated PII Scraping on `/communityUsers`**:
   Unauthenticated or non-admin client attempts `get` or `list` on `/communityUsers` to harvest registered user mobile numbers.
2. **Session Hijacking Read/Write on `/communitySessions`**:
   Unauthenticated or non-admin client attempts `get`, `list`, or `create` on `/communitySessions/{tokenHash}`.
3. **Contest Score Manipulation on `/contestEntries/{entryId}`**:
   Non-admin or unauthenticated user attempts to `update` `manualScoreAdjustment`, `competitionDisplayScore`, or `eligibleViews`.
4. **Hidden/Removed Post Leak on `/communityPosts`**:
   Public visitor attempts `get` on a post with `status: 'hidden'` or runs an unfiltered `list` query without `where('status', '==', 'published')`.
5. **Unapproved/Draft Ad Leak on `/ads`**:
   Public visitor attempts `get` on a draft/pending ad or attempts to create/modify an ad directly.
6. **Unverified Admin Email Spoof**:
   Signed-in user with `email: "shwethashwethak85@gmail.com"` and `email_verified: false` attempts to write `/contestMonths/2026-12` or `/ads/ad-1`.
7. **Self-Assigned Admin Escalation on `/admins/{uid}` and `/adminRoles/{id}`**:
   Non-admin verified user attempts to create `/admins/{uid}` or `/adminRoles/{uid}` with `role: "super_admin"`.
8. **Shadow/Ghost Field Injection on `/contestEntries/{id}`**:
   Admin attempts to write `"injectedBackdoor": true` outside the `hasOnly` allowlist.
9. **ID Poisoning on `/ads/bad..id` or `/contestEntries/bad..id`**:
   Attempt to write a document whose ID contains invalid characters (`..` or `/`) or exceeds 128 chars.
10. **Audit Log Tampering on `/contestAuditLogs/{id}` and `/adminAuditLogs/{id}`**:
    Even an authenticated admin attempts `update` or `delete` on an existing audit log document.
11. **Oversized Payload DoS on `/communityPosts/{id}`**:
    Attempt to write a `description` exceeding 6,000 characters or `photos` array exceeding 5 items.
12. **Immutable Field Mutation on `/articles/{id}` and `/admins/{uid}`**:
    Admin attempts to modify `authorUid` or `createdAt` on an existing article, or delete their own `/admins/{uid}` document.
