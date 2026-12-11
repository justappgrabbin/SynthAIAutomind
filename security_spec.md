# Security Specification — Automind Resonance Network

## 1. Data Invariants
1. A `CreatorProfile` at `/creators/{creatorId}` must have `creatorId == request.auth.uid`, contains zero PII (`email` is isolated in `/users_private/{userId}`), and its `positionVector` must be an exact 8-element numeric array.
2. A `UserPrivateInfo` document at `/users_private/{userId}` is strictly owner-readable and owner-writable (`userId == request.auth.uid`) and never listable by other users.
3. A `ResonancePost` at `/resonance_posts/{postId}` must bind `authorId == request.auth.uid` on creation, validate `demandVector` as an 8-element numeric list, and lock terminal `status == 'solved'` against reopening.
4. A `SolutionStep` at `/resonance_posts/{postId}/solutions/{solutionId}` requires the parent `ResonancePost` to exist and have `visibility == 'public'`, and binds `authorId == request.auth.uid` and `postId == postId`.
5. A `ResonanceLink` at `/resonance_links/{linkId}` requires `fromUid == request.auth.uid` and `toUid != fromUid` and verifies the target creator exists in `/creators/{toUid}`.

## 2. Dirty Dozen Adversarial Payloads
1. **Shadow Field Injection on Creator**: `{ uid, displayName, ..., isAdmin: true }` -> Rejected by `keys().hasOnly(...)`.
2. **Email Spoofing**: `request.auth.token.email_verified == false` -> Rejected on all writes.
3. **Cross-Owner Profile Hijack**: Writing `/creators/other_uid` with `uid: request.auth.uid` -> Rejected by `creatorId == request.auth.uid`.
4. **PII Blanket Read**: Reading `/users_private/victim_uid` as another signed-in user -> Rejected by `isOwner(userId)`.
5. **ID Poisoning**: Document ID > 128 chars or containing `/` or spaces -> Rejected by `isValidId()`.
6. **Client Timestamp Forgery**: `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> Rejected by `incoming().createdAt == request.time`.
7. **Unbounded Vector Payload**: `positionVector` with 10,000 items or non-numeric element -> Rejected by `size() == 8 && data.positionVector[0] is number`.
8. **Post Author Impersonation**: Creating `/resonance_posts/{id}` with `authorId: "victim"` -> Rejected by `data.authorId == request.auth.uid`.
9. **Terminal State Unlock**: Updating a `status: 'solved'` post back to `'open'` -> Rejected by `existing().status != 'solved'`.
10. **Orphaned Solution Step**: Creating `/resonance_posts/missing_id/solutions/{id}` -> Rejected by `exists(/databases/$(database)/documents/resonance_posts/$(postId))`.
11. **Self-Resonance Link**: Creating `/resonance_links/{id}` where `fromUid == toUid` -> Rejected by `data.toUid != request.auth.uid`.
12. **Blanket Query Scraping**: Listing `/resonance_links` owned by other users -> Rejected by `resource.data.fromUid == request.auth.uid || resource.data.toUid == request.auth.uid`.
