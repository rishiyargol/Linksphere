import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, sanitizeId } from './firebase';
import { getDomainCoverColor, isSafeHttpUrl, isValidHexColor, normalizeDomain } from './colors';
import { SAMPLE_LINKS } from './seedData';
import type { CatalogLink, LinkItem, LinkRating } from '../types/linksphere';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'classmatepulse26@gmail.com';

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL);
}

export async function checkUserIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (isBootstrappedAdminEmail(user.email)) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', sanitizeId(user.uid)));
    return snap.exists();
  } catch {
    return false;
  }
}

function mapCatalogDoc(id: string, data: Record<string, unknown>): CatalogLink {
  const url = String(data.url || '');
  const domain = String(data.domain || normalizeDomain(url));
  const ratingSum = typeof data.ratingSum === 'number' && Number.isFinite(data.ratingSum) ? Math.max(0, Math.round(data.ratingSum)) : 0;
  const ratingCount = typeof data.ratingCount === 'number' && Number.isFinite(data.ratingCount) ? Math.max(0, Math.round(data.ratingCount)) : 0;
  return {
    id,
    createdBy: String(data.createdBy || ''),
    url,
    domain,
    title: String(data.title || domain || 'Untitled link'),
    description: String(data.description || ''),
    coverColor: isValidHexColor(String(data.coverColor || ''))
      ? String(data.coverColor)
      : getDomainCoverColor(domain),
    coverImageKey: typeof data.coverImageKey === 'string' && data.coverImageKey ? data.coverImageKey : undefined,
    topicTags: Array.isArray(data.topicTags) ? data.topicTags.filter((t): t is string => typeof t === 'string').slice(0, 8) : [],
    isPublished: Boolean(data.isPublished),
    ratingSum,
    ratingCount,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export function catalogLinkToLinkItem(item: CatalogLink, isSaved = false): LinkItem {
  return {
    id: item.id,
    url: item.url,
    domain: item.domain,
    title: item.title,
    description: item.description,
    coverColor: item.coverColor,
    coverImageKey: item.coverImageKey,
    topicTags: item.topicTags,
    collectionIds: [],
    isSaved,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    isCatalogLink: true,
    isPublished: item.isPublished,
    ratingSum: item.ratingSum,
    ratingCount: item.ratingCount,
  };
}

export function getAverageRating(ratingSum?: number, ratingCount?: number): number {
  if (!ratingCount || ratingCount <= 0 || !ratingSum || ratingSum <= 0) return 0;
  return Math.round((ratingSum / ratingCount) * 10) / 10;
}

export function subscribePublishedCatalogLinks(
  onUpdate: (items: CatalogLink[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'catalogLinks'),
    where('isPublished', '==', true),
    orderBy('updatedAt', 'desc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => mapCatalogDoc(d.id, d.data() as Record<string, unknown>));
      onUpdate(items);
    },
    (err) => {
      console.error('Catalog listener error:', err);
      onError?.(err);
    },
  );
}

export async function fetchAllCatalogLinksForAdmin(): Promise<CatalogLink[]> {
  const path = 'catalogLinks';
  try {
    const snap = await getDocs(
      query(collection(db, 'catalogLinks'), orderBy('updatedAt', 'desc'), limit(150)),
    );
    return snap.docs.map((d) => mapCatalogDoc(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CreateCatalogLinkInput {
  url: string;
  title?: string;
  description?: string;
  topicTags?: string[];
  coverColor?: string;
  coverImageKey?: string;
  isPublished?: boolean;
}

export async function createCatalogLink(
  adminUid: string,
  input: CreateCatalogLinkInput,
): Promise<CatalogLink> {
  const rawUrl = input.url.trim();
  const normalizedUrl = rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`;
  if (!isSafeHttpUrl(normalizedUrl)) {
    throw new Error('Only valid http:// and https:// URLs are allowed.');
  }
  const domain = normalizeDomain(normalizedUrl);
  const title = (input.title?.trim() || domain).slice(0, 240);
  const description = (input.description?.trim() || `Curated destination on ${domain}.`).slice(0, 800);
  const coverColor = input.coverColor && isValidHexColor(input.coverColor)
    ? input.coverColor
    : getDomainCoverColor(domain);
  const topicTags = (input.topicTags ?? [])
    .map((t) => t.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 8);
  const isPublished = input.isPublished !== false;

  const id = sanitizeId(`cat_${Date.now()}_${domain}`);
  const path = `catalogLinks/${id}`;

  try {
    const payload: Record<string, unknown> = {
      createdBy: adminUid,
      url: normalizedUrl.slice(0, 1200),
      domain: domain.slice(0, 200),
      title,
      description,
      coverColor,
      topicTags,
      isPublished,
      ratingSum: 0,
      ratingCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.coverImageKey) {
      payload.coverImageKey = input.coverImageKey.slice(0, 200);
    }
    await setDoc(doc(db, 'catalogLinks', id), payload);

    const now = new Date().toISOString();
    return {
      id,
      createdBy: adminUid,
      url: normalizedUrl,
      domain,
      title,
      description,
      coverColor,
      coverImageKey: input.coverImageKey,
      topicTags,
      isPublished,
      ratingSum: 0,
      ratingCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCatalogLink(
  linkId: string,
  updates: Partial<Pick<CatalogLink, 'url' | 'domain' | 'title' | 'description' | 'coverColor' | 'coverImageKey' | 'topicTags' | 'isPublished'>>,
): Promise<void> {
  const safeId = sanitizeId(linkId);
  const path = `catalogLinks/${safeId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof updates.url === 'string') {
      const normalized = updates.url.trim().includes('://') ? updates.url.trim() : `https://${updates.url.trim()}`;
      if (!isSafeHttpUrl(normalized)) throw new Error('Only http/https URLs are allowed.');
      payload.url = normalized.slice(0, 1200);
      payload.domain = (updates.domain?.trim() || normalizeDomain(normalized)).slice(0, 200);
    } else if (typeof updates.domain === 'string' && updates.domain.trim()) {
      payload.domain = updates.domain.trim().slice(0, 200);
    }
    if (typeof updates.title === 'string' && updates.title.trim()) {
      payload.title = updates.title.trim().slice(0, 240);
    }
    if (typeof updates.description === 'string') {
      payload.description = updates.description.trim().slice(0, 800);
    }
    if (typeof updates.coverColor === 'string' && isValidHexColor(updates.coverColor)) {
      payload.coverColor = updates.coverColor;
    }
    if (typeof updates.coverImageKey === 'string') {
      payload.coverImageKey = updates.coverImageKey.slice(0, 200);
    }
    if (Array.isArray(updates.topicTags)) {
      payload.topicTags = updates.topicTags.map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 8);
    }
    if (typeof updates.isPublished === 'boolean') {
      payload.isPublished = updates.isPublished;
    }
    await updateDoc(doc(db, 'catalogLinks', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCatalogLink(linkId: string): Promise<void> {
  const safeId = sanitizeId(linkId);
  const path = `catalogLinks/${safeId}`;
  try {
    await deleteDoc(doc(db, 'catalogLinks', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedStarterCatalogLinks(adminUid: string): Promise<number> {
  const path = 'catalogLinks';
  try {
    const batch = writeBatch(db);
    const items = SAMPLE_LINKS.slice(0, 6);
    for (const item of items) {
      const safeId = sanitizeId(`cat_${item.id}`);
      const ref = doc(db, 'catalogLinks', safeId);
      batch.set(ref, {
        createdBy: adminUid,
        url: item.url.slice(0, 1200),
        domain: item.domain.slice(0, 200),
        title: item.title.slice(0, 240),
        description: item.description.slice(0, 800),
        coverColor: isValidHexColor(item.coverColor) ? item.coverColor : getDomainCoverColor(item.domain),
        ...(item.coverImageKey ? { coverImageKey: item.coverImageKey.slice(0, 200) } : {}),
        topicTags: item.topicTags.slice(0, 8),
        isPublished: true,
        ratingSum: 0,
        ratingCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return items.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchLinkRatings(linkId: string): Promise<LinkRating[]> {
  const safeLinkId = sanitizeId(linkId);
  const path = `catalogLinks/${safeLinkId}/ratings`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'catalogLinks', safeLinkId, 'ratings'),
        where('linkId', '==', safeLinkId),
        orderBy('updatedAt', 'desc'),
        limit(50),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        linkId: String(data.linkId || safeLinkId),
        userId: String(data.userId || d.id),
        userDisplayName: typeof data.userDisplayName === 'string' && data.userDisplayName ? data.userDisplayName : undefined,
        rating: typeof data.rating === 'number' ? data.rating : 0,
        review: typeof data.review === 'string' && data.review ? data.review : undefined,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMyLinkRating(linkId: string, userId: string): Promise<LinkRating | null> {
  const safeLinkId = sanitizeId(linkId);
  const safeUserId = sanitizeId(userId);
  const path = `catalogLinks/${safeLinkId}/ratings/${safeUserId}`;
  try {
    const snap = await getDoc(doc(db, 'catalogLinks', safeLinkId, 'ratings', safeUserId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      linkId: String(data.linkId || safeLinkId),
      userId: String(data.userId || safeUserId),
      userDisplayName: typeof data.userDisplayName === 'string' && data.userDisplayName ? data.userDisplayName : undefined,
      rating: typeof data.rating === 'number' ? data.rating : 0,
      review: typeof data.review === 'string' && data.review ? data.review : undefined,
      createdAt: toIso(data.createdAt),
      updatedAt: toIso(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitLinkRating(
  linkId: string,
  user: User,
  ratingValue: number,
  review?: string,
): Promise<{ ratingSum: number; ratingCount: number }> {
  const safeLinkId = sanitizeId(linkId);
  const safeUserId = sanitizeId(user.uid);
  const score = Math.round(ratingValue);
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new Error('Rating must be a whole number from 1 to 5 stars.');
  }
  const cleanReview = (review ?? '').trim().slice(0, 400);
  const publicDisplayName = (user.displayName?.split(' ')[0] || 'Member').trim().slice(0, 80);

  const linkRef = doc(db, 'catalogLinks', safeLinkId);
  const ratingRef = doc(db, 'catalogLinks', safeLinkId, 'ratings', safeUserId);
  const path = `catalogLinks/${safeLinkId}/ratings/${safeUserId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const [linkSnap, ratingSnap] = await Promise.all([tx.get(linkRef), tx.get(ratingRef)]);
      if (!linkSnap.exists()) {
        throw new Error('This link is no longer available.');
      }
      const linkData = linkSnap.data();
      const prevCount = typeof linkData.ratingCount === 'number' ? Math.round(linkData.ratingCount) : 0;
      const prevSum = typeof linkData.ratingSum === 'number' ? Math.round(linkData.ratingSum) : 0;

      if (ratingSnap.exists()) {
        const oldScore = typeof ratingSnap.data().rating === 'number' ? Math.round(ratingSnap.data().rating) : score;
        const nextSum = Math.max(prevCount, prevSum - oldScore + score);
        const updatePayload: Record<string, unknown> = {
          rating: score,
          userDisplayName: publicDisplayName,
          review: cleanReview,
          updatedAt: serverTimestamp(),
        };
        tx.update(ratingRef, updatePayload);
        tx.update(linkRef, {
          ratingSum: nextSum,
          ratingCount: prevCount,
          updatedAt: serverTimestamp(),
        });
        return { ratingSum: nextSum, ratingCount: prevCount };
      }

      const nextCount = prevCount + 1;
      const nextSum = prevSum + score;
      tx.set(ratingRef, {
        linkId: safeLinkId,
        userId: safeUserId,
        userDisplayName: publicDisplayName,
        rating: score,
        review: cleanReview,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(linkRef, {
        ratingSum: nextSum,
        ratingCount: nextCount,
        updatedAt: serverTimestamp(),
      });
      return { ratingSum: nextSum, ratingCount: nextCount };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeLinkRating(
  linkId: string,
  userId: string,
): Promise<{ ratingSum: number; ratingCount: number }> {
  const safeLinkId = sanitizeId(linkId);
  const safeUserId = sanitizeId(userId);
  const linkRef = doc(db, 'catalogLinks', safeLinkId);
  const ratingRef = doc(db, 'catalogLinks', safeLinkId, 'ratings', safeUserId);
  const path = `catalogLinks/${safeLinkId}/ratings/${safeUserId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const [linkSnap, ratingSnap] = await Promise.all([tx.get(linkRef), tx.get(ratingRef)]);
      if (!linkSnap.exists() || !ratingSnap.exists()) {
        const currData = linkSnap.exists() ? linkSnap.data() : { ratingSum: 0, ratingCount: 0 };
        return {
          ratingSum: Number(currData.ratingSum || 0),
          ratingCount: Number(currData.ratingCount || 0),
        };
      }
      const prevCount = typeof linkSnap.data().ratingCount === 'number' ? Math.round(linkSnap.data().ratingCount) : 1;
      const prevSum = typeof linkSnap.data().ratingSum === 'number' ? Math.round(linkSnap.data().ratingSum) : 0;
      const oldScore = typeof ratingSnap.data().rating === 'number' ? Math.round(ratingSnap.data().rating) : 0;
      const nextCount = Math.max(0, prevCount - 1);
      const nextSum = Math.max(0, prevSum - oldScore);

      tx.delete(ratingRef);
      tx.update(linkRef, {
        ratingSum: nextSum,
        ratingCount: nextCount,
        updatedAt: serverTimestamp(),
      });
      return { ratingSum: nextSum, ratingCount: nextCount };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
