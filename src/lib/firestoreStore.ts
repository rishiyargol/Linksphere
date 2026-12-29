import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, sanitizeId } from './firebase';
import type {
  ChatMessage,
  ChatPersona,
  ChatThread,
  Citation,
  CollectionItem,
  GeminiMode,
  LinkItem,
  ThemeMode,
} from '../types/linksphere';
import { getDomainCoverColor, isSafeHttpUrl, isValidHexColor, normalizeDomain } from './colors';
import { SAMPLE_COLLECTIONS, SAMPLE_LINKS } from './seedData';

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

export interface UserProfileData {
  uid: string;
  displayName?: string;
  email?: string;
  photoURL?: string;
  theme: ThemeMode;
  lastOpenedLinkId?: string;
  samplesImported: boolean;
}

export async function ensureUserProfile(
  uid: string,
  meta: { displayName?: string | null; email?: string | null; photoURL?: string | null },
  preferredTheme: ThemeMode,
): Promise<UserProfileData> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
        email: typeof data.email === 'string' ? data.email : undefined,
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        theme: data.theme === 'light' ? 'light' : 'dark',
        lastOpenedLinkId: typeof data.lastOpenedLinkId === 'string' ? data.lastOpenedLinkId : undefined,
        samplesImported: Boolean(data.samplesImported),
      };
    }

    const payload: Record<string, unknown> = {
      uid,
      theme: preferredTheme,
      samplesImported: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (meta.displayName) payload.displayName = meta.displayName.slice(0, 120);
    if (meta.email) payload.email = meta.email.slice(0, 200);
    if (meta.photoURL && isSafeHttpUrl(meta.photoURL)) payload.photoURL = meta.photoURL.slice(0, 600);

    await setDoc(ref, payload);
    return {
      uid,
      displayName: meta.displayName ?? undefined,
      email: meta.email ?? undefined,
      photoURL: meta.photoURL ?? undefined,
      theme: preferredTheme,
      samplesImported: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  updates: { theme?: ThemeMode; lastOpenedLinkId?: string; samplesImported?: boolean },
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.theme === 'dark' || updates.theme === 'light') {
      payload.theme = updates.theme;
    }
    if (typeof updates.lastOpenedLinkId === 'string') {
      payload.lastOpenedLinkId = updates.lastOpenedLinkId.slice(0, 128);
    }
    if (typeof updates.samplesImported === 'boolean') {
      payload.samplesImported = updates.samplesImported;
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserLibrary(uid: string): Promise<{
  links: LinkItem[];
  collections: CollectionItem[];
}> {
  const linksPath = `users/${uid}/links`;
  const colsPath = `users/${uid}/collections`;
  try {
    const [linksSnap, colsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'users', uid, 'links'),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'collections'),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(50),
        ),
      ),
    ]);

    const links: LinkItem[] = linksSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        url: String(data.url || ''),
        domain: String(data.domain || normalizeDomain(String(data.url || ''))),
        title: String(data.title || data.domain || 'Untitled link'),
        description: String(data.description || ''),
        coverColor: isValidHexColor(String(data.coverColor || ''))
          ? String(data.coverColor)
          : getDomainCoverColor(String(data.domain || '')),
        coverImageKey: typeof data.coverImageKey === 'string' && data.coverImageKey ? data.coverImageKey : undefined,
        topicTags: Array.isArray(data.topicTags) ? data.topicTags.filter((t) => typeof t === 'string').slice(0, 8) : [],
        collectionIds: Array.isArray(data.collectionIds)
          ? data.collectionIds.filter((t) => typeof t === 'string').slice(0, 12)
          : [],
        sourcePageUrl: typeof data.sourcePageUrl === 'string' && data.sourcePageUrl ? data.sourcePageUrl : undefined,
        aiSummary: typeof data.aiSummary === 'string' && data.aiSummary ? data.aiSummary : undefined,
        isSaved: Boolean(data.isSaved),
        lastOpenedAt: data.lastOpenedAt ? toIso(data.lastOpenedAt) : undefined,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });

    const collections: CollectionItem[] = colsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || 'Collection'),
        description: String(data.description || ''),
        accentColor: isValidHexColor(String(data.accentColor || '')) ? String(data.accentColor) : '#0EA5E9',
        coverImageKey: typeof data.coverImageKey === 'string' && data.coverImageKey ? data.coverImageKey : undefined,
        isSuggested: Boolean(data.isSuggested),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });

    return { links, collections };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${linksPath} | ${colsPath}`);
  }
}

export async function importSampleLibrary(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    // Keep initial import compact (5 collections + 5 featured links = 10 docs)
    for (const col of SAMPLE_COLLECTIONS) {
      const ref = doc(db, 'users', uid, 'collections', col.id);
      batch.set(ref, {
        ownerId: uid,
        name: col.name.slice(0, 120),
        description: col.description.slice(0, 500),
        accentColor: isValidHexColor(col.accentColor) ? col.accentColor : '#0EA5E9',
        ...(col.coverImageKey ? { coverImageKey: col.coverImageKey.slice(0, 200) } : {}),
        isSuggested: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const item of SAMPLE_LINKS.slice(0, 5)) {
      const ref = doc(db, 'users', uid, 'links', item.id);
      batch.set(ref, {
        ownerId: uid,
        url: item.url.slice(0, 1200),
        domain: item.domain.slice(0, 200),
        title: item.title.slice(0, 240),
        description: item.description.slice(0, 800),
        coverColor: isValidHexColor(item.coverColor) ? item.coverColor : getDomainCoverColor(item.domain),
        ...(item.coverImageKey ? { coverImageKey: item.coverImageKey.slice(0, 200) } : {}),
        topicTags: item.topicTags.slice(0, 8),
        collectionIds: item.collectionIds.slice(0, 12),
        isSaved: item.isSaved,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'users', uid), {
      samplesImported: true,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveLinkToCloud(uid: string, item: LinkItem): Promise<void> {
  const safeId = sanitizeId(item.id);
  const path = `users/${uid}/links/${safeId}`;
  if (!isSafeHttpUrl(item.url)) {
    throw new Error('Only http and https links can be saved.');
  }
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      url: item.url.slice(0, 1200),
      domain: item.domain.slice(0, 200),
      title: (item.title || item.domain).slice(0, 240),
      description: (item.description || '').slice(0, 800),
      coverColor: isValidHexColor(item.coverColor) ? item.coverColor : getDomainCoverColor(item.domain),
      topicTags: item.topicTags.filter(Boolean).map((t) => t.slice(0, 40)).slice(0, 8),
      collectionIds: item.collectionIds.filter(Boolean).map((t) => sanitizeId(t)).slice(0, 12),
      isSaved: Boolean(item.isSaved),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (item.coverImageKey) payload.coverImageKey = item.coverImageKey.slice(0, 200);
    if (item.sourcePageUrl && isSafeHttpUrl(item.sourcePageUrl)) {
      payload.sourcePageUrl = item.sourcePageUrl.slice(0, 1200);
    }
    if (item.aiSummary) payload.aiSummary = item.aiSummary.slice(0, 2000);
    await setDoc(doc(db, 'users', uid, 'links', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLinkInCloud(
  uid: string,
  linkId: string,
  updates: Partial<Pick<LinkItem, 'isSaved' | 'collectionIds' | 'aiSummary' | 'topicTags' | 'title' | 'description' | 'coverColor' | 'coverImageKey'>> & {
    touchOpened?: boolean;
  },
): Promise<void> {
  const safeId = sanitizeId(linkId);
  const path = `users/${uid}/links/${safeId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof updates.isSaved === 'boolean') payload.isSaved = updates.isSaved;
    if (Array.isArray(updates.collectionIds)) {
      payload.collectionIds = updates.collectionIds.map((c) => sanitizeId(c)).slice(0, 12);
    }
    if (Array.isArray(updates.topicTags)) {
      payload.topicTags = updates.topicTags.map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 8);
    }
    if (typeof updates.aiSummary === 'string') payload.aiSummary = updates.aiSummary.slice(0, 2000);
    if (typeof updates.title === 'string' && updates.title.trim()) payload.title = updates.title.trim().slice(0, 240);
    if (typeof updates.description === 'string') payload.description = updates.description.slice(0, 800);
    if (typeof updates.coverColor === 'string' && isValidHexColor(updates.coverColor)) {
      payload.coverColor = updates.coverColor;
    }
    if (typeof updates.coverImageKey === 'string') payload.coverImageKey = updates.coverImageKey.slice(0, 200);
    if (updates.touchOpened) payload.lastOpenedAt = serverTimestamp();

    await updateDoc(doc(db, 'users', uid, 'links', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteLinkFromCloud(uid: string, linkId: string): Promise<void> {
  const safeId = sanitizeId(linkId);
  const path = `users/${uid}/links/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'links', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCollectionToCloud(uid: string, col: CollectionItem): Promise<void> {
  const safeId = sanitizeId(col.id);
  const path = `users/${uid}/collections/${safeId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      name: (col.name || 'Untitled collection').slice(0, 120),
      description: (col.description || '').slice(0, 500),
      accentColor: isValidHexColor(col.accentColor) ? col.accentColor : '#0EA5E9',
      isSuggested: Boolean(col.isSuggested),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (col.coverImageKey) payload.coverImageKey = col.coverImageKey.slice(0, 200);
    await setDoc(doc(db, 'users', uid, 'collections', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCollectionFromCloud(uid: string, collectionId: string): Promise<void> {
  const safeId = sanitizeId(collectionId);
  const path = `users/${uid}/collections/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'collections', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchChatThreads(uid: string): Promise<ChatThread[]> {
  const path = `users/${uid}/chatThreads`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'chatThreads'),
        where('ownerId', '==', uid),
        orderBy('updatedAt', 'desc'),
        limit(25),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || 'New chat'),
        persona: (data.persona === 'analyst' || data.persona === 'summarizer' ? data.persona : 'curator') as ChatPersona,
        modelMode: (data.modelMode === 'fast' || data.modelMode === 'thinking' ? data.modelMode : 'search') as GeminiMode,
        linkedUrl: typeof data.linkedUrl === 'string' && data.linkedUrl ? data.linkedUrl : undefined,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchChatMessages(uid: string, threadId: string): Promise<ChatMessage[]> {
  const safeThreadId = sanitizeId(threadId);
  const path = `users/${uid}/chatThreads/${safeThreadId}/messages`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'chatThreads', safeThreadId, 'messages'),
        where('ownerId', '==', uid),
        orderBy('createdAt', 'asc'),
        limit(80),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === 'assistant' ? 'assistant' : 'user',
        text: String(data.text || ''),
        thoughtSummary: typeof data.thoughtSummary === 'string' && data.thoughtSummary ? data.thoughtSummary : undefined,
        modelUsed: typeof data.modelUsed === 'string' && data.modelUsed ? data.modelUsed : undefined,
        citations: Array.isArray(data.citations) ? (data.citations as Citation[]).slice(0, 12) : undefined,
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createChatThreadInCloud(uid: string, thread: ChatThread): Promise<void> {
  const safeId = sanitizeId(thread.id);
  const path = `users/${uid}/chatThreads/${safeId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      title: thread.title.slice(0, 160),
      persona: thread.persona,
      modelMode: thread.modelMode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (thread.linkedUrl && isSafeHttpUrl(thread.linkedUrl)) {
      payload.linkedUrl = thread.linkedUrl.slice(0, 1200);
    }
    await setDoc(doc(db, 'users', uid, 'chatThreads', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveChatMessageToCloud(
  uid: string,
  threadId: string,
  message: ChatMessage,
): Promise<void> {
  const safeThreadId = sanitizeId(threadId);
  const safeMessageId = sanitizeId(message.id);
  const path = `users/${uid}/chatThreads/${safeThreadId}/messages/${safeMessageId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      role: message.role,
      text: message.text.slice(0, 12000),
      createdAt: serverTimestamp(),
    };
    if (message.thoughtSummary) payload.thoughtSummary = message.thoughtSummary.slice(0, 4000);
    if (message.modelUsed) payload.modelUsed = message.modelUsed.slice(0, 80);
    if (Array.isArray(message.citations) && message.citations.length > 0) {
      payload.citations = message.citations.slice(0, 12).map((c) => ({
        url: c.url.slice(0, 1200),
        ...(c.title ? { title: c.title.slice(0, 200) } : {}),
      }));
    }
    await setDoc(doc(db, 'users', uid, 'chatThreads', safeThreadId, 'messages', safeMessageId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteChatThreadFromCloud(uid: string, threadId: string): Promise<void> {
  const safeThreadId = sanitizeId(threadId);
  const path = `users/${uid}/chatThreads/${safeThreadId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'chatThreads', safeThreadId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
