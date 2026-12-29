# LinkSphere Security Specification (Firestore Rules TDD)

## 1. Data Invariants

1. **Owner-Only Private Data**: Every document under `/users/{userId}`—including profiles (which hold email/PII), personal saved links, collections, chat threads, and chat messages—is readable and writable strictly by `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`) for writes.
2. **Admin-Only Catalog Publishing**: Only a verified Admin (`request.auth.token.email_verified == true` AND either `request.auth.token.email == 'classmatepulse26@gmail.com'` or an existing `/admins/{request.auth.uid}` doc) may create, edit, publish/unpublish, or delete documents in `/catalogLinks/{linkId}`.
3. **Immutable Admin Registry**: `/admins/{adminUid}` denies all client writes so users can never self-assign admin privileges.
4. **Public Read Only for Published Links**: Non-admin users and guests can only read `/catalogLinks/{linkId}` documents where `isPublished == true`. No email or PII is stored on `catalogLinks` or `ratings`.
5. **One Rating Per User & Atomic Aggregates**: Each verified user can write at most one rating document at `/catalogLinks/{linkId}/ratings/{request.auth.uid}` with an integer `rating` from `1` to `5`. Updating `ratingSum` and `ratingCount` on `/catalogLinks/{linkId}` is enforced synchronously via `exists()`/`get()`/`existsAfter()`/`getAfter()` so forged totals are impossible.
6. **Strict Field Allowlists, Bounds & Timestamps**: No shadow fields (`hasOnly`), bounded `.size()` on all strings/arrays, `^https?://` URL validation, `^#[0-9a-fA-F]{6}$` cover colors, `request.time` server timestamps, and `^[a-zA-Z0-9_\-]+$` ID checks (`<= 128` chars).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. Unauthenticated read on `/users/alice`.
2. Authenticated user `bob` reading `/users/alice` (PII cross-user read).
3. Non-admin user creating a document in `/catalogLinks/new-link`.
4. Spoofed admin email with `email_verified: false` writing to `/catalogLinks/new-link`.
5. Self-privilege escalation: user creating `/admins/{uid}`.
6. Non-admin reading an unpublished draft `/catalogLinks/draft-1` (`isPublished: false`).
7. Rating spoofing: `bob` writing to `/catalogLinks/item1/ratings/alice`.
8. Out-of-range rating: user submitting `rating: 99` or `rating: 0` or `rating: 4.5`.
9. Detached aggregate tampering: user updating `ratingSum: 500` on `/catalogLinks/item1` without an atomic matching write to `/ratings/{uid}`.
10. Shadow field injection: creating a catalog link with `isFeatured: true` or `ownerRole: "superadmin"`.
11. Scheme poisoning: adding a catalog link with `url: "javascript:alert(1)"`.
12. Client-forged timestamp: submitting `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
