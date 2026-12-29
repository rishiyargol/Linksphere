# LinkSphere Security Specification (Firestore Rules TDD)

## 1. Data Invariants

1. **Owner-Only Access**: Every document under `/users/{userId}`—including profiles (which hold email/PII), links, collections, chat threads, and chat messages—is readable and writable strictly by `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`) for writes.
2. **Master Gate Continuity**: Every subcollection write (`links`, `collections`, `chatThreads`, `messages`) verifies `exists(/databases/$(database)/documents/users/$(userId))` or binds `ownerId == request.auth.uid` on both the path wildcard and incoming document.
3. **Immutable Ownership & Timestamps**: `ownerId` / `uid` and `createdAt` can never change on update. `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. **Strict Field Allowlists & Bounds**: No shadow fields (`hasOnly`), every string has a bounded `.size()`, every URL matches `^https?://`, every cover color matches `^#[0-9a-fA-F]{6}$`, and every array (`topicTags`, `collectionIds`, `citations`) is strictly size-capped.
5. **Path ID Poisoning Guard**: Every single-document ID (`userId`, `linkId`, `collectionId`, `threadId`, `messageId`) matches `^[a-zA-Z0-9_\-]+$` and `<= 128` chars.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. Unauthenticated read on `/users/alice`.
2. Authenticated user `bob` reading `/users/alice` (PII cross-user read).
3. Unverified email user creating `/users/alice/links/link1`.
4. Shadow field injection: creating a link with `isAdmin: true`.
5. Identity spoofing: creating `/users/alice/links/link1` with `ownerId: "bob"`.
6. Scheme poisoning: creating a link with `url: "javascript:alert(1)"`.
7. Oversized ID poisoning: writing to `/users/alice/links/` + 200-char ID.
8. Client-forged timestamp: creating a link with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
9. Array bombing: creating a link with 50 `topicTags`.
10. Color injection: updating `coverColor` to `"red; background:url(x)"`.
11. Immutable owner tampering: updating `ownerId` on an existing collection.
12. Cross-user list query: `bob` listing `/users/alice/links`.
