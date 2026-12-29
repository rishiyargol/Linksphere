import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderPlus,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Search,
  Shield,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, sanitizeId, testConnection } from './lib/firebase';
import {
  createChatThreadInCloud,
  deleteCollectionFromCloud,
  deleteLinkFromCloud,
  ensureUserProfile,
  fetchChatMessages,
  fetchChatThreads,
  fetchUserLibrary,
  saveChatMessageToCloud,
  saveCollectionToCloud,
  saveLinkToCloud,
  updateLinkInCloud,
  updateUserPreferences,
} from './lib/firestoreStore';
import {
  catalogLinkToLinkItem,
  checkUserIsAdmin,
  fetchAllCatalogLinksForAdmin,
  fetchMyLinkRating,
  subscribePublishedCatalogLinks,
  submitLinkRating,
} from './lib/catalogStore';
import { getDomainCoverColor, normalizeDomain } from './lib/colors';
import { DISCOVER_TOPICS } from './lib/seedData';
import type {
  CatalogLink,
  ChatMessage,
  ChatPersona,
  ChatThread,
  Citation,
  CollectedSiteGroup,
  CollectionItem,
  DirectoryEntry,
  DirectoryResponse,
  GeminiMode,
  LinkItem,
  NavTab,
  ThemeMode,
} from './types/linksphere';
import { LinkCard } from './components/LinkCard';
import { CollectionCard } from './components/CollectionCard';
import { FloatingDock } from './components/FloatingDock';
import { LinkCollectorPanel } from './components/LinkCollectorPanel';
import { LinkDetailModal } from './components/LinkDetailModal';
import { AiChatDrawer } from './components/AiChatDrawer';
import { TopMillionBrowser } from './components/TopMillionBrowser';
import { UserCatalogPage } from './components/UserCatalogPage';
import { AdminPage } from './components/AdminPage';
import { Toast } from './components/Toast';

const CUSTOM_COVERS_KEY = 'linksphere-custom-covers';
const LAST_OPENED_LOCAL_KEY = 'linksphere-last-opened';

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  );
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  // Shared Admin-published catalog & per-user ratings
  const [publishedCatalog, setPublishedCatalog] = useState<CatalogLink[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [adminCatalog, setAdminCatalog] = useState<CatalogLink[]>([]);
  const [adminCatalogLoading, setAdminCatalogLoading] = useState(false);
  const [myRatings, setMyRatings] = useState<Record<string, number>>({});

  const [links, setLinks] = useState<LinkItem[]>([]);
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [customCovers, setCustomCovers] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_COVERS_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  const [lastOpenedLinkId, setLastOpenedLinkId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_OPENED_LOCAL_KEY) || null;
    } catch {
      return null;
    }
  });
  const [selectedLink, setSelectedLink] = useState<LinkItem | null>(null);
  const [selectedCollection, setSelectedCollection] = useState<CollectionItem | null>(null);

  // Discover state
  const [discoverSection, setDiscoverSection] = useState<'curated' | 'directory'>('directory');
  const [discoverTopic, setDiscoverTopic] = useState<string>('All');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverResult, setDiscoverResult] = useState<{
    topic: string;
    overview: string;
    sources: Citation[];
  } | null>(null);
  const [discoverError, setDiscoverError] = useState('');

  // 1M Web Index state
  const [topDirectoryCount, setTopDirectoryCount] = useState<number>(1_000_000);
  const [searchIndexMatches, setSearchIndexMatches] = useState<DirectoryEntry[]>([]);
  const [searchIndexTotal, setSearchIndexTotal] = useState(0);
  const [searchIndexLoading, setSearchIndexLoading] = useState(false);

  // Collections creation state
  const [showNewCollection, setShowNewCollection] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColDesc, setNewColDesc] = useState('');

  // Search state
  const [searchQuery, setSearchQuery] = useState('');

  // AI Drawer state
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiContextLink, setAiContextLink] = useState<LinkItem | null>(null);
  const [aiPersona, setAiPersona] = useState<ChatPersona>('curator');
  const [aiMode, setAiMode] = useState<GeminiMode>('search');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [chatError, setChatError] = useState('');

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Carousel scroll refs
  const publishedRowRef = useRef<HTMLDivElement | null>(null);
  const recentRowRef = useRef<HTMLDivElement | null>(null);
  const collectionRowRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Test Firestore connection and load total count from the 1M index on startup
  useEffect(() => {
    void testConnection();
    fetch('/api/directory/stats')
      .then((res) => res.json())
      .then((data: { totalSites?: number }) => {
        if (typeof data.totalSites === 'number') {
          setTopDirectoryCount(data.totalSites);
        }
      })
      .catch(() => {});
  }, []);

  // Live 1M index search inside Search tab
  useEffect(() => {
    if (activeTab !== 'search') return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchIndexMatches([]);
      setSearchIndexTotal(0);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchIndexLoading(true);
      try {
        const res = await fetch(`/api/directory?q=${encodeURIComponent(q)}&limit=18&page=1&sort=domain`);
        const data = (await res.json()) as DirectoryResponse;
        if (!cancelled && res.ok && Array.isArray(data.items)) {
          setSearchIndexMatches(data.items);
          setSearchIndexTotal(data.totalMatches || 0);
        }
      } catch {
        // non-blocking
      } finally {
        if (!cancelled) setSearchIndexLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, searchQuery]);

  // Keep <html> dark class and localStorage synced
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('linksphere-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Subscribe to Firebase Auth & verify Admin role
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setIsAdmin(false);
        setAdminCatalog([]);
        setMyRatings({});
        return;
      }
      void checkUserIsAdmin(currentUser).then((adminStatus) => {
        setIsAdmin(adminStatus);
      });
    });
    return unsubscribe;
  }, []);

  // Live subscription to Admin-published shared links (readable by all users)
  useEffect(() => {
    const unsubscribe = subscribePublishedCatalogLinks(
      (items) => {
        setPublishedCatalog(items);
        setCatalogLoading(false);
      },
      () => {
        setCatalogLoading(false);
      },
    );
    return unsubscribe;
  }, []);

  // Load current user's personal ratings for published links
  useEffect(() => {
    if (!user || publishedCatalog.length === 0) {
      if (!user) setMyRatings({});
      return;
    }
    let cancelled = false;
    const sample = publishedCatalog.slice(0, 30);
    Promise.all(
      sample.map((item) =>
        fetchMyLinkRating(item.id, user.uid)
          .then((r) => (r ? [item.id, r.rating] as const : null))
          .catch(() => null),
      ),
    ).then((pairs) => {
      if (cancelled) return;
      const map: Record<string, number> = {};
      for (const pair of pairs) {
        if (pair) map[pair[0]] = pair[1];
      }
      setMyRatings((prev) => ({ ...prev, ...map }));
    });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, publishedCatalog]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshAdminCatalog = useCallback(async () => {
    if (!isAdmin) return;
    setAdminCatalogLoading(true);
    try {
      const items = await fetchAllCatalogLinksForAdmin();
      setAdminCatalog(items);
    } catch {
      showToast('Could not load admin catalog');
    } finally {
      setAdminCatalogLoading(false);
    }
  }, [isAdmin, showToast]);

  useEffect(() => {
    if (isAdmin) {
      void refreshAdminCatalog();
    }
  }, [isAdmin, refreshAdminCatalog]);

  // Load user cloud library when signed in
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setLinks([]);
      setCollections([]);
      setActiveThreadId(null);
      return;
    }

    let cancelled = false;
    async function loadCloud() {
      if (!user) return;
      try {
        const profile = await ensureUserProfile(
          user.uid,
          {
            displayName: user.displayName,
            email: user.email,
            photoURL: user.photoURL,
          },
          theme,
        );
        if (cancelled) return;
        setTheme(profile.theme);
        if (profile.lastOpenedLinkId) {
          setLastOpenedLinkId(profile.lastOpenedLinkId);
        }

        const [library, threads] = await Promise.all([
          fetchUserLibrary(user.uid),
          fetchChatThreads(user.uid),
        ]);
        if (cancelled) return;

        setLinks(library.links.filter((l) => !l.isSample));
        setCollections(library.collections.filter((c) => !c.isSample));

        if (threads.length > 0) {
          setActiveThreadId(threads[0].id);
          setAiPersona(threads[0].persona);
          setAiMode(threads[0].modelMode);
          const msgs = await fetchChatMessages(user.uid, threads[0].id);
          if (!cancelled) setChatMessages(msgs);
        }
      } catch (err) {
        console.error('Failed to sync cloud library:', err);
        showToast('Could not load cloud library');
      }
    }

    void loadCloud();
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastOpenedLink = useMemo(() => {
    if (!lastOpenedLinkId) return links[0] || null;
    return links.find((l) => l.id === lastOpenedLinkId) || links[0] || null;
  }, [links, lastOpenedLinkId]);

  const savedUrls = useMemo(
    () => new Set(links.filter((l) => l.isSaved).map((l) => l.url)),
    [links],
  );

  const sortedLinksByDomain = useMemo(
    () => [...links].sort((a, b) => a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title)),
    [links],
  );

  const sortedPublishedByDomain = useMemo(
    () => [...publishedCatalog].sort((a, b) => a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title)),
    [publishedCatalog],
  );

  const filteredDiscoverLinks = useMemo(() => {
    if (discoverTopic === 'All') return sortedLinksByDomain;
    const q = discoverTopic.toLowerCase();
    return sortedLinksByDomain.filter(
      (l) =>
        l.topicTags.some((t) => t.toLowerCase().includes(q)) ||
        l.title.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q),
    );
  }, [sortedLinksByDomain, discoverTopic]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedLinksByDomain;
    return sortedLinksByDomain.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.domain.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q) ||
        l.topicTags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [sortedLinksByDomain, searchQuery]);

  async function handleToggleTheme() {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (user) {
      try {
        await updateUserPreferences(user.uid, { theme: next });
      } catch {
        // non-blocking preference sync
      }
    }
  }

  async function handleSignIn() {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in with Google');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      if (!msg.includes('popup-closed-by-user')) {
        showToast('Could not complete Google sign-in');
      }
    }
  }

  async function handleSignOut() {
    try {
      await signOut(auth);
      showToast('Signed out');
    } catch {
      showToast('Could not sign out');
    }
  }

  async function handleQuickRateCatalogLink(item: CatalogLink, score: number) {
    if (!user) {
      showToast('Sign in with Google to rate links');
      await handleSignIn();
      return;
    }
    try {
      const updated = await submitLinkRating(item.id, user, score);
      setMyRatings((prev) => ({ ...prev, [item.id]: score }));
      setPublishedCatalog((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, ratingSum: updated.ratingSum, ratingCount: updated.ratingCount } : c)),
      );
      if (isAdmin) {
        setAdminCatalog((prev) =>
          prev.map((c) => (c.id === item.id ? { ...c, ratingSum: updated.ratingSum, ratingCount: updated.ratingCount } : c)),
        );
      }
      if (selectedLink?.id === item.id) {
        setSelectedLink((prev) =>
          prev ? { ...prev, ratingSum: updated.ratingSum, ratingCount: updated.ratingCount } : null,
        );
      }
      showToast(`Rated ${item.title} ${score}/5`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save rating');
    }
  }

  function handleCatalogRatingChanged(linkId: string, ratingSum: number, ratingCount: number, myScore: number | null) {
    setMyRatings((prev) => {
      const next = { ...prev };
      if (myScore === null) {
        delete next[linkId];
      } else {
        next[linkId] = myScore;
      }
      return next;
    });
    setPublishedCatalog((prev) =>
      prev.map((c) => (c.id === linkId ? { ...c, ratingSum, ratingCount } : c)),
    );
    if (isAdmin) {
      setAdminCatalog((prev) =>
        prev.map((c) => (c.id === linkId ? { ...c, ratingSum, ratingCount } : c)),
      );
    }
    if (selectedLink?.id === linkId) {
      setSelectedLink((prev) => (prev ? { ...prev, ratingSum, ratingCount } : null));
    }
  }

  function recordOpenedLink(link: LinkItem) {
    setSelectedLink(link);
    setLastOpenedLinkId(link.id);
    try {
      localStorage.setItem(LAST_OPENED_LOCAL_KEY, link.id);
    } catch {
      // ignore
    }
    if (user && !link.isSample && !link.isCatalogLink && links.some((l) => l.id === link.id)) {
      void updateLinkInCloud(user.uid, link.id, { touchOpened: true }).catch(() => {});
      void updateUserPreferences(user.uid, { lastOpenedLinkId: link.id }).catch(() => {});
    }
  }

  async function handleToggleSave(link: LinkItem) {
    const existsInUserLibrary = links.some((l) => l.id === link.id);
    const nextSaved = !link.isSaved;
    const updated: LinkItem = {
      ...link,
      isSaved: nextSaved,
      isSample: user ? false : link.isSample,
      updatedAt: new Date().toISOString(),
    };

    setLinks((prev) => {
      const exists = prev.some((l) => l.id === link.id);
      return exists ? prev.map((l) => (l.id === link.id ? updated : l)) : [updated, ...prev];
    });
    if (selectedLink?.id === link.id) {
      setSelectedLink(updated);
    }
    showToast(nextSaved ? 'Saved to library' : 'Removed from saved');

    if (user) {
      try {
        if (link.isSample || link.isCatalogLink || !existsInUserLibrary) {
          await saveLinkToCloud(user.uid, updated);
        } else {
          await updateLinkInCloud(user.uid, link.id, { isSaved: nextSaved });
        }
      } catch {
        showToast('Cloud sync failed for that update');
      }
    }
  }

  async function handleSaveCollectedLink(payload: {
    url: string;
    domain: string;
    title: string;
    sourcePageUrl?: string;
    description?: string;
    topicTags?: string[];
  }) {
    const existing = links.find((l) => l.url === payload.url);
    if (existing) {
      await handleToggleSave(existing);
      return;
    }

    const now = new Date().toISOString();
    const newItem: LinkItem = {
      id: sanitizeId(`link_${Date.now()}_${payload.domain}`),
      url: payload.url,
      domain: payload.domain,
      title: payload.title || payload.domain,
      description: payload.description || `Collected from ${payload.domain}.`,
      coverColor: getDomainCoverColor(payload.domain),
      topicTags: payload.topicTags?.length ? payload.topicTags : [payload.domain.split('.')[0] || 'Web'],
      collectionIds: [],
      sourcePageUrl: payload.sourcePageUrl,
      isSaved: true,
      createdAt: now,
      updatedAt: now,
    };

    setLinks((prev) => [newItem, ...prev]);
    setLastOpenedLinkId(newItem.id);
    showToast(`Saved ${payload.domain}`);

    if (user) {
      try {
        await saveLinkToCloud(user.uid, newItem);
      } catch {
        showToast('Could not save link to cloud');
      }
    }
  }

  function handlePreviewCollectedLink(payload: {
    url: string;
    domain: string;
    title: string;
    sourcePageUrl?: string;
  }) {
    const existing = links.find((l) => l.url === payload.url);
    if (existing) {
      recordOpenedLink(existing);
      return;
    }
    const now = new Date().toISOString();
    const temp: LinkItem = {
      id: sanitizeId(`link_${Date.now()}_${payload.domain}`),
      url: payload.url,
      domain: payload.domain,
      title: payload.title || payload.domain,
      description: `Collected from ${payload.sourcePageUrl || payload.domain}.`,
      coverColor: getDomainCoverColor(payload.domain),
      topicTags: ['Collected', payload.domain.split('.')[0] || 'Web'],
      collectionIds: [],
      sourcePageUrl: payload.sourcePageUrl,
      isSaved: false,
      createdAt: now,
      updatedAt: now,
    };
    setLinks((prev) => [temp, ...prev]);
    recordOpenedLink(temp);
  }

  async function handleSaveGroupAsCollection(group: CollectedSiteGroup, sourcePageUrl: string) {
    const now = new Date().toISOString();
    const colId = sanitizeId(`col_${group.domain}_${Date.now()}`);
    const newCol: CollectionItem = {
      id: colId,
      name: group.domain,
      description: `${group.links.length} links collected from ${normalizeDomain(sourcePageUrl)}.`,
      accentColor: getDomainCoverColor(group.domain),
      isSuggested: false,
      createdAt: now,
      updatedAt: now,
    };
    setCollections((prev) => [newCol, ...prev]);

    const addedLinks: LinkItem[] = group.links.slice(0, 8).map((entry, idx) => ({
      id: sanitizeId(`link_${colId}_${idx}`),
      url: entry.url,
      domain: group.domain,
      title: entry.label || group.domain,
      description: `Grouped from ${group.domain}.`,
      coverColor: getDomainCoverColor(group.domain),
      topicTags: ['Collected', group.domain.split('.')[0] || 'Web'],
      collectionIds: [colId],
      sourcePageUrl,
      isSaved: true,
      createdAt: now,
      updatedAt: now,
    }));

    setLinks((prev) => [...addedLinks, ...prev]);
    showToast(`Created collection "${group.domain}"`);

    if (user) {
      try {
        await saveCollectionToCloud(user.uid, newCol);
        for (const item of addedLinks) {
          await saveLinkToCloud(user.uid, item);
        }
      } catch {
        showToast('Could not sync entire group to cloud');
      }
    }
  }

  async function handleToggleCollection(link: LinkItem, collectionId: string) {
    const has = link.collectionIds.includes(collectionId);
    const nextIds = has
      ? link.collectionIds.filter((c) => c !== collectionId)
      : [...link.collectionIds, collectionId].slice(0, 12);

    const updated: LinkItem = {
      ...link,
      collectionIds: nextIds,
      isSaved: true,
      isSample: user ? false : link.isSample,
      updatedAt: new Date().toISOString(),
    };
    setLinks((prev) => prev.map((l) => (l.id === link.id ? updated : l)));
    if (selectedLink?.id === link.id) setSelectedLink(updated);
    showToast(has ? 'Removed from collection' : 'Added to collection');

    if (user) {
      try {
        if (link.isSample) {
          await saveLinkToCloud(user.uid, updated);
        } else {
          await updateLinkInCloud(user.uid, link.id, { collectionIds: nextIds, isSaved: true });
        }
      } catch {
        showToast('Could not update collection assignment');
      }
    }
  }

  async function handleUpdateAiSummary(link: LinkItem, summary: string, tags: string[]) {
    const cleanTags = tags.slice(0, 8);
    const updated: LinkItem = {
      ...link,
      aiSummary: summary,
      topicTags: cleanTags.length ? cleanTags : link.topicTags,
      isSample: user ? false : link.isSample,
      updatedAt: new Date().toISOString(),
    };
    setLinks((prev) => prev.map((l) => (l.id === link.id ? updated : l)));
    if (selectedLink?.id === link.id) setSelectedLink(updated);

    if (user) {
      try {
        if (link.isSample) {
          await saveLinkToCloud(user.uid, updated);
        } else {
          await updateLinkInCloud(user.uid, link.id, {
            aiSummary: summary,
            topicTags: updated.topicTags,
          });
        }
      } catch {
        // non-blocking
      }
    }
  }

  function handleApplyCustomCover(linkId: string, dataUrl: string, color: string) {
    setCustomCovers((prev) => {
      const next = { ...prev, [linkId]: dataUrl };
      try {
        localStorage.setItem(CUSTOM_COVERS_KEY, JSON.stringify(next));
      } catch {
        // quota fallback: keep in memory for this session
      }
      return next;
    });
    setLinks((prev) =>
      prev.map((l) => (l.id === linkId ? { ...l, coverColor: color } : l)),
    );
    if (selectedLink?.id === linkId) {
      setSelectedLink((prev) => (prev ? { ...prev, coverColor: color } : null));
    }
    if (user) {
      const target = links.find((l) => l.id === linkId);
      if (target && !target.isSample) {
        void updateLinkInCloud(user.uid, linkId, { coverColor: color }).catch(() => {});
      }
    }
  }

  async function handleDeleteLink(link: LinkItem) {
    setLinks((prev) => prev.filter((l) => l.id !== link.id));
    showToast('Removed link');
    if (user && !link.isSample) {
      try {
        await deleteLinkFromCloud(user.uid, link.id);
      } catch {
        showToast('Could not delete link from cloud');
      }
    }
  }

  async function handleCreateCollection(e: React.FormEvent) {
    e.preventDefault();
    const name = newColName.trim();
    if (!name) return;
    const now = new Date().toISOString();
    const col: CollectionItem = {
      id: sanitizeId(`col_${Date.now()}_${name}`),
      name: name.slice(0, 120),
      description: newColDesc.trim().slice(0, 500) || `Custom collection for ${name}.`,
      accentColor: getDomainCoverColor(name),
      isSuggested: false,
      createdAt: now,
      updatedAt: now,
    };
    setCollections((prev) => [col, ...prev]);
    setNewColName('');
    setNewColDesc('');
    setShowNewCollection(false);
    showToast(`Created "${col.name}"`);

    if (user) {
      try {
        await saveCollectionToCloud(user.uid, col);
      } catch {
        showToast('Could not save collection to cloud');
      }
    }
  }

  async function handleDeleteCollection(col: CollectionItem) {
    setCollections((prev) => prev.filter((c) => c.id !== col.id));
    if (selectedCollection?.id === col.id) setSelectedCollection(null);
    showToast(`Deleted "${col.name}"`);
    if (user && !col.isSample) {
      try {
        await deleteCollectionFromCloud(user.uid, col.id);
      } catch {
        showToast('Could not delete collection from cloud');
      }
    }
  }

  async function handleDiscoverSearch(e?: React.FormEvent, topicOverride?: string) {
    e?.preventDefault();
    const topic = (topicOverride ?? discoverQuery).trim();
    if (!topic) return;
    setDiscoverQuery(topic);
    setDiscoverLoading(true);
    setDiscoverError('');
    try {
      const response = await fetch('/api/gemini/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not run web discovery.');
      }
      setDiscoverResult({
        topic: String(data.topic || topic),
        overview: String(data.overview || ''),
        sources: Array.isArray(data.sources) ? data.sources : [],
      });
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Discovery search failed.');
    } finally {
      setDiscoverLoading(false);
    }
  }

  async function handleSendChatMessage(text: string) {
    setChatError('');
    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: sanitizeId(`msg_u_${Date.now()}`),
      role: 'user',
      text,
      createdAt: now,
    };

    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setIsSendingChat(true);

    let threadId = activeThreadId;
    if (user && !threadId) {
      threadId = sanitizeId(`thread_${Date.now()}`);
      setActiveThreadId(threadId);
      const thread: ChatThread = {
        id: threadId,
        title: text.slice(0, 80),
        persona: aiPersona,
        modelMode: aiMode,
        linkedUrl: aiContextLink?.url,
        createdAt: now,
        updatedAt: now,
      };
      try {
        await createChatThreadInCloud(user.uid, thread);
      } catch {
        // non-blocking
      }
    }

    if (user && threadId) {
      void saveChatMessageToCloud(user.uid, threadId, userMsg).catch(() => {});
    }

    try {
      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          persona: aiPersona,
          mode: aiMode,
          contextLink: aiContextLink
            ? {
                title: aiContextLink.title,
                url: aiContextLink.url,
                domain: aiContextLink.domain,
                description: aiContextLink.description,
              }
            : undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not get a response.');
      }

      const assistantMsg: ChatMessage = {
        id: sanitizeId(`msg_a_${Date.now()}`),
        role: 'assistant',
        text: String(data.text || ''),
        thoughtSummary: typeof data.thoughtSummary === 'string' && data.thoughtSummary ? data.thoughtSummary : undefined,
        modelUsed: typeof data.modelUsed === 'string' ? data.modelUsed : undefined,
        citations: Array.isArray(data.citations) ? data.citations : undefined,
        createdAt: new Date().toISOString(),
      };
      setChatMessages((prev) => [...prev, assistantMsg]);

      if (user && threadId) {
        void saveChatMessageToCloud(user.uid, threadId, assistantMsg).catch(() => {});
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setIsSendingChat(false);
    }
  }

  function handleNewChatThread() {
    setActiveThreadId(null);
    setChatMessages([]);
    setChatError('');
  }

  function scrollCarousel(ref: React.RefObject<HTMLDivElement | null>, direction: 'left' | 'right') {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: direction === 'left' ? -380 : 380, behavior: 'smooth' });
  }

  const collectionLinkCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const link of links) {
      for (const colId of link.collectionIds) {
        counts[colId] = (counts[colId] || 0) + 1;
      }
    }
    return counts;
  }, [links]);

  function formatDirectoryTitle(domain: string): string {
    const base = domain.replace(/^www\./i, '').split('.')[0] || domain;
    if (base.length <= 3) return base.toUpperCase();
    return base
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join(' ');
  }

  function handleSaveDirectoryEntry(entry: DirectoryEntry) {
    void handleSaveCollectedLink({
      url: entry.url,
      domain: entry.domain,
      title: formatDirectoryTitle(entry.domain),
      description: `Global rank #${entry.rank.toLocaleString()} website indexed from your directory. Tap to preview, summarize, or save.`,
      topicTags: [`#${entry.rank.toLocaleString()}`, entry.tld ? `.${entry.tld}` : 'Web', 'Top 1M'],
    });
  }

  function handlePreviewDirectoryEntry(entry: DirectoryEntry) {
    const existing = links.find((l) => l.url === entry.url);
    if (existing) {
      recordOpenedLink(existing);
      return;
    }
    const now = new Date().toISOString();
    const item: LinkItem = {
      id: sanitizeId(`idx_${entry.rank}_${entry.domain}`),
      url: entry.url,
      domain: entry.domain,
      title: formatDirectoryTitle(entry.domain),
      description: `Global rank #${entry.rank.toLocaleString()} website indexed from your directory. Tap to preview, summarize, or save.`,
      coverColor: getDomainCoverColor(entry.domain),
      topicTags: ['Top 1M', `#${entry.rank.toLocaleString()}`, entry.tld ? `.${entry.tld}` : 'Web'],
      collectionIds: [],
      isSaved: false,
      createdAt: now,
      updatedAt: now,
    };
    setLinks((prev) => [item, ...prev]);
    recordOpenedLink(item);
  }

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100">
      <Toast message={toast} />

      {/* Clean Single-Row Top Bar */}
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-[#F4F7FB]/80 dark:bg-[#070B14]/75 border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setSelectedCollection(null);
            }}
            className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            LinkSphere
          </button>

          <div className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-400">
            {([
              { id: 'home', label: 'Home' },
              { id: 'user', label: 'User Page' },
              { id: 'discover', label: 'Discover' },
              { id: 'collections', label: 'Collections' },
              { id: 'search', label: 'Search' },
              { id: 'admin', label: 'Admin' },
            ] as Array<{ id: NavTab; label: string }>).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setSelectedCollection(null);
                }}
                className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === id
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {id === 'admin' && <Shield className="w-3.5 h-3.5" />}
                {id === 'user' && <Star className="w-3.5 h-3.5" />}
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('admin');
                setSelectedCollection(null);
              }}
              aria-label="Open Admin page"
              className={`md:hidden min-h-[40px] px-3 rounded-xl border inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'admin'
                  ? 'border-sky-400/60 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                  : 'border-slate-200/90 dark:border-slate-800/90 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Admin
            </button>

            <button
              type="button"
              onClick={() => void handleToggleTheme()}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200/90 dark:border-slate-800/90 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title={`Signed in as ${user.email || user.displayName} — click to sign out`}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200/90 dark:border-slate-800/90 inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="max-w-[110px] truncate hidden sm:inline">
                  {user.displayName?.split(' ')[0] || 'Account'}
                </span>
                <LogOut className="w-4 h-4 text-slate-500" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="min-h-[40px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="max-w-7xl mx-auto px-4 sm:px-8 pt-8 sm:pt-12 pb-44 space-y-12">
        {/* HOME VIEW */}
        {activeTab === 'home' && (
          <div className="space-y-12 animate-fade-in">
            <section className="space-y-6">
              <div className="max-w-2xl space-y-2.5">
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] text-balance">
                  Your web, organized by sight.
                </h1>
                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 leading-relaxed">
                  Scan any page to group its links by website, browse them in fluid collections, and preview every destination with clarity.
                </p>
              </div>

              {isAdmin ? (
                <LinkCollectorPanel
                  onSaveLink={(p) => void handleSaveCollectedLink(p)}
                  onSaveGroupAsCollection={(g, s) => void handleSaveGroupAsCollection(g, s)}
                  onOpenPreview={handlePreviewCollectedLink}
                  savedUrls={savedUrls}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('user')}
                    className="min-h-[46px] px-6 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Star className="w-4 h-4 fill-current" />
                    Visit & rate links
                  </button>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    Only the admin can add new links. You can explore, visit, and rate every published site.
                  </p>
                </div>
              )}
            </section>

            {/* Shared Admin-Published Links Row (sorted by domain, sample-style carousel) */}
            {sortedPublishedByDomain.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                      Published for you
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                      {sortedPublishedByDomain.length} links sorted by domain (A–Z) · tap to visit or rate
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab('user')}
                      className="text-xs sm:text-sm font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Open User Page
                    </button>
                    <div className="hidden sm:flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => scrollCarousel(publishedRowRef, 'left')}
                        aria-label="Scroll published links left"
                        className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollCarousel(publishedRowRef, 'right')}
                        aria-label="Scroll published links right"
                        className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
                <div
                  ref={publishedRowRef}
                  className="flex gap-5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                  {sortedPublishedByDomain.slice(0, 15).map((item) => (
                    <LinkCard
                      key={item.id}
                      link={catalogLinkToLinkItem(item, savedUrls.has(item.url))}
                      customCoverUrl={customCovers[item.id]}
                      onSelect={recordOpenedLink}
                      onToggleSave={(l) => void handleToggleSave(l)}
                      layout="carousel"
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Personal Saved Links Row (only when user has saved links, sorted by domain) */}
            {sortedLinksByDomain.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                      Your saved links
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                      {sortedLinksByDomain.length} websites sorted by domain (A–Z)
                    </p>
                  </div>
                  <div className="hidden sm:flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => scrollCarousel(recentRowRef, 'left')}
                      aria-label="Scroll saved links left"
                      className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollCarousel(recentRowRef, 'right')}
                      aria-label="Scroll saved links right"
                      className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div
                  ref={recentRowRef}
                  className="flex gap-5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                  {sortedLinksByDomain.map((link) => (
                    <LinkCard
                      key={link.id}
                      link={link}
                      customCoverUrl={customCovers[link.id]}
                      onSelect={recordOpenedLink}
                      onToggleSave={(l) => void handleToggleSave(l)}
                      layout="carousel"
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Personal Collections Row (only when collections exist) */}
            {collections.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                      Your collections
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                      {collections.length} shelves ready to explore
                    </p>
                  </div>
                  <div className="hidden sm:flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => scrollCarousel(collectionRowRef, 'left')}
                      aria-label="Scroll collections left"
                      className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollCarousel(collectionRowRef, 'right')}
                      aria-label="Scroll collections right"
                      className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div
                  ref={collectionRowRef}
                  className="flex gap-5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                  {collections.map((col) => (
                    <CollectionCard
                      key={col.id}
                      collection={col}
                      linkCount={collectionLinkCounts[col.id] || 0}
                      onSelect={(c) => {
                        setSelectedCollection(c);
                        setActiveTab('collections');
                      }}
                      layout="carousel"
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Full Interactive 1,000,000 Websites Index on Home (sorted by domain) */}
            <section className="space-y-5 pt-2">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  All {topDirectoryCount.toLocaleString()} links
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                  Organized by what you do on each site — Watch &amp; Listen, Chat &amp; Connect, Learn &amp; Research, Use AI &amp; Create, Code &amp; Build, Shop &amp; Book, Play Games, and Search Daily — with quick switching to domain shelves or the full 1M grid.
                </p>
              </div>
              <TopMillionBrowser
                savedUrls={savedUrls}
                customCovers={customCovers}
                onSaveEntry={handleSaveDirectoryEntry}
                onPreviewEntry={handlePreviewDirectoryEntry}
              />
            </section>
          </div>
        )}

        {/* USER PAGE VIEW (Visit & Rate Published Links Only) */}
        {activeTab === 'user' && (
          <UserCatalogPage
            catalogLinks={publishedCatalog}
            myRatings={myRatings}
            customCovers={customCovers}
            isLoading={catalogLoading}
            isSignedIn={Boolean(user)}
            isAdmin={isAdmin}
            onSelectLink={recordOpenedLink}
            onQuickRate={(item, score) => void handleQuickRateCatalogLink(item, score)}
            onRequestSignIn={() => void handleSignIn()}
            onOpenAdminPage={() => setActiveTab('admin')}
          />
        )}

        {/* ADMIN PAGE VIEW (Admin-Only Link Management) */}
        {activeTab === 'admin' && (
          <AdminPage
            userUid={user?.uid ?? null}
            userEmail={user?.email ?? null}
            isAdmin={isAdmin}
            authReady={authReady}
            catalogLinks={adminCatalog}
            isLoading={adminCatalogLoading}
            onRefresh={refreshAdminCatalog}
            onSelectPreview={recordOpenedLink}
            onRequestSignIn={() => void handleSignIn()}
            onOpenUserPage={() => setActiveTab('user')}
            onNotify={showToast}
          />
        )}

        {/* DISCOVER VIEW */}
        {activeTab === 'discover' && (
          <div className="space-y-8 animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-2">
                <h1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Discover
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-400 max-w-2xl">
                  Search all {topDirectoryCount.toLocaleString()} indexed websites, filter curated picks, or explore the live web with Gemini.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900/75 shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setDiscoverSection('directory')}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    discoverSection === 'directory'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  1M Directory
                </button>
                <button
                  type="button"
                  onClick={() => setDiscoverSection('curated')}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    discoverSection === 'curated'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Curated & Web
                </button>
              </div>
            </div>

            {discoverSection === 'directory' ? (
              <TopMillionBrowser
                savedUrls={savedUrls}
                customCovers={customCovers}
                onSaveEntry={handleSaveDirectoryEntry}
                onPreviewEntry={handlePreviewDirectoryEntry}
              />
            ) : (
            <>
            {/* Live Web Discovery Search */}
            <form
              onSubmit={(e) => void handleDiscoverSearch(e)}
              className="glass-panel rounded-3xl p-2 flex flex-col sm:flex-row gap-2"
            >
              <div className="flex items-center gap-3 flex-1 px-3 py-2">
                <Search className="w-5 h-5 text-sky-500 shrink-0" />
                <input
                  type="text"
                  value={discoverQuery}
                  onChange={(e) => setDiscoverQuery(e.target.value)}
                  placeholder="Discover fresh links about any topic (e.g. spatial computing essays)"
                  className="w-full bg-transparent text-sm sm:text-base focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-500"
                />
              </div>
              <button
                type="submit"
                disabled={discoverLoading}
                className="min-h-[44px] px-6 rounded-2xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                {discoverLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Search web
              </button>
            </form>

            {discoverError && (
              <div className="glass-panel rounded-2xl px-5 py-4 text-sm text-rose-700 dark:text-rose-300 border-rose-500/30">
                {discoverError}
              </div>
            )}

            {discoverResult && (
              <div className="glass-panel rounded-3xl p-6 space-y-5 animate-sheet-up">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                      {discoverResult.topic}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Live web overview · gemini-helium
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDiscoverResult(null)}
                    aria-label="Close web discovery results"
                    className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {discoverResult.overview}
                </p>
                {discoverResult.sources.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                    {discoverResult.sources.map((src) => {
                      const domain = normalizeDomain(src.url);
                      return (
                        <div
                          key={src.url}
                          className="rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-800/80 bg-white/60 dark:bg-slate-900/50 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {src.title || domain}
                            </p>
                            <p className="text-xs font-mono text-slate-500 truncate">{domain}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void handleSaveCollectedLink({
                                  url: src.url,
                                  domain,
                                  title: src.title || domain,
                                  topicTags: [discoverResult.topic.split(' ')[0] || 'Web'],
                                })
                              }
                              className="px-3 py-1.5 rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-300 text-xs font-medium hover:bg-sky-500/25 cursor-pointer"
                            >
                              Save
                            </button>
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${src.title || domain}`}
                              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Interactive Topic Filter Bar */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {DISCOVER_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => setDiscoverTopic(topic)}
                  className={`min-h-[40px] px-4 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    discoverTopic === topic
                      ? 'bg-sky-500 text-slate-950'
                      : 'glass-panel text-slate-700 dark:text-slate-300 hover:border-sky-400/50'
                  }`}
                >
                  {topic}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredDiscoverLinks.map((link) => (
                <LinkCard
                  key={link.id}
                  link={link}
                  customCoverUrl={customCovers[link.id]}
                  onSelect={recordOpenedLink}
                  onToggleSave={(l) => void handleToggleSave(l)}
                  layout="grid"
                />
              ))}
            </div>
            </>
            )}
          </div>
        )}

        {/* COLLECTIONS VIEW */}
        {activeTab === 'collections' && (
          <div className="space-y-8 animate-fade-in">
            {selectedCollection ? (
              <>
                <div className="flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setSelectedCollection(null)}
                    className="min-h-[42px] px-4 rounded-xl glass-panel inline-flex items-center gap-2 text-sm font-medium hover:border-sky-400/50 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    All collections
                  </button>
                  {!selectedCollection.isSample && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteCollection(selectedCollection)}
                      className="min-h-[42px] px-4 rounded-xl text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <h1 className="font-display text-4xl font-bold tracking-tight">
                    {selectedCollection.name}
                  </h1>
                  <p className="text-base text-slate-600 dark:text-slate-400 max-w-2xl">
                    {selectedCollection.description}
                  </p>
                </div>

                {links.filter((l) => l.collectionIds.includes(selectedCollection.id)).length === 0 ? (
                  <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
                    <p className="font-display text-lg font-semibold">No links in this collection yet</p>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Open any link card and click Collections to organize it here.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {links
                      .filter((l) => l.collectionIds.includes(selectedCollection.id))
                      .map((link) => (
                        <LinkCard
                          key={link.id}
                          link={link}
                          customCoverUrl={customCovers[link.id]}
                          onSelect={recordOpenedLink}
                          onToggleSave={(l) => void handleToggleSave(l)}
                          layout="grid"
                        />
                      ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-2">
                    <h1 className="font-display text-4xl font-bold tracking-tight">Collections</h1>
                    <p className="text-base text-slate-600 dark:text-slate-400">
                      Group collected websites into themed shelves synced across your devices.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewCollection((prev) => !prev)}
                    className="min-h-[44px] px-5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    New collection
                  </button>
                </div>

                {showNewCollection && (
                  <form
                    onSubmit={(e) => void handleCreateCollection(e)}
                    className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4 animate-sheet-up"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <input
                        type="text"
                        value={newColName}
                        onChange={(e) => setNewColName(e.target.value)}
                        placeholder="Collection name"
                        required
                        className="min-h-[44px] px-4 rounded-xl bg-white/70 dark:bg-slate-900/70 border border-slate-300/80 dark:border-slate-700/80 text-sm focus:outline-none focus:border-sky-400"
                      />
                      <input
                        type="text"
                        value={newColDesc}
                        onChange={(e) => setNewColDesc(e.target.value)}
                        placeholder="Short description (optional)"
                        className="min-h-[44px] px-4 rounded-xl bg-white/70 dark:bg-slate-900/70 border border-slate-300/80 dark:border-slate-700/80 text-sm focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewCollection(false)}
                        className="min-h-[40px] px-4 rounded-xl text-sm text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="min-h-[40px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Create
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {collections.map((col) => (
                    <CollectionCard
                      key={col.id}
                      collection={col}
                      linkCount={collectionLinkCounts[col.id] || 0}
                      onSelect={setSelectedCollection}
                      layout="grid"
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* SEARCH VIEW */}
        {activeTab === 'search' && (
          <div className="space-y-8 animate-fade-in">
            <div className="space-y-2">
              <h1 className="font-display text-4xl font-bold tracking-tight">Search</h1>
              <p className="text-base text-slate-600 dark:text-slate-400">
                Filter your saved links by title, domain, URL, or topic.
              </p>
            </div>

            <div className="glass-panel rounded-3xl p-2 flex items-center gap-3 px-4">
              <Search className="w-5 h-5 text-sky-500 shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search titles, domains, tags, or URLs…"
                className="w-full min-h-[44px] bg-transparent text-base focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {searchResults.length === 0 && !searchQuery.trim() ? null : searchResults.length === 0 && searchIndexMatches.length === 0 && !searchIndexLoading ? (
              <div className="glass-panel rounded-3xl p-10 text-center space-y-4">
                <p className="font-display text-xl font-semibold">No links match "{searchQuery}"</p>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Try searching the live web with Gemini to find fresh websites on this topic.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setAiContextLink(null);
                    setAiMode('search');
                    setAiDrawerOpen(true);
                    void handleSendChatMessage(`Find authoritative websites about: ${searchQuery}`);
                  }}
                  className="min-h-[44px] px-5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm cursor-pointer"
                >
                  Ask Gemini instead
                </button>
              </div>
            ) : (
              <div className="space-y-10">
                {searchResults.length > 0 && (
                  <div className="space-y-4">
                    {searchQuery.trim() && (
                      <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                        In your library ({searchResults.length})
                      </h2>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      {searchResults.map((link) => (
                        <LinkCard
                          key={link.id}
                          link={link}
                          customCoverUrl={customCovers[link.id]}
                          onSelect={recordOpenedLink}
                          onToggleSave={(l) => void handleToggleSave(l)}
                          layout="grid"
                        />
                      ))}
                    </div>
                  </div>
                )}

                {searchQuery.trim() && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                        From the 1M Web Index
                        {!searchIndexLoading && (
                          <span className="ml-2 text-sm font-mono font-normal text-sky-600 dark:text-sky-400 tabular-nums">
                            {searchIndexTotal.toLocaleString()}
                          </span>
                        )}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscoverSection('directory');
                          setActiveTab('discover');
                        }}
                        className="text-xs sm:text-sm font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        Open full directory
                      </button>
                    </div>

                    {searchIndexLoading ? (
                      <div className="py-8 flex items-center gap-2 text-sm text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                        Searching {topDirectoryCount.toLocaleString()} websites…
                      </div>
                    ) : searchIndexMatches.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {searchIndexMatches.map((entry) => {
                          const now = new Date().toISOString();
                          const cardId = sanitizeId(`idx_${entry.rank}_${entry.domain}`);
                          const cardItem: LinkItem = {
                            id: cardId,
                            url: entry.url,
                            domain: entry.domain,
                            title: formatDirectoryTitle(entry.domain),
                            description: `Global rank #${entry.rank.toLocaleString()} website indexed from your directory. Tap to preview, summarize, or save.`,
                            coverColor: getDomainCoverColor(entry.domain),
                            topicTags: [`#${entry.rank.toLocaleString()}`, entry.tld ? `.${entry.tld}` : 'Web', 'Top 1M'],
                            collectionIds: [],
                            isSaved: savedUrls.has(entry.url),
                            createdAt: now,
                            updatedAt: now,
                          };
                          return (
                            <LinkCard
                              key={`srch-${entry.rank}-${entry.domain}`}
                              link={cardItem}
                              customCoverUrl={customCovers[cardId]}
                              onSelect={() => handlePreviewDirectoryEntry(entry)}
                              onToggleSave={() => handleSaveDirectoryEntry(entry)}
                              layout="grid"
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        No domains in the 1M index matched "{searchQuery}".
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Last-Opened Panel + Bottom Navigation Bar */}
      <FloatingDock
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab !== 'collections') setSelectedCollection(null);
        }}
        lastOpenedLink={lastOpenedLink}
        onReopenLastLink={recordOpenedLink}
        onOpenAiDrawer={() => {
          setAiContextLink(selectedLink);
          setAiDrawerOpen(true);
        }}
      />

      {/* Full-Screen Link Detail View */}
      {selectedLink && (
        <LinkDetailModal
          link={selectedLink}
          collections={collections}
          customCoverUrl={customCovers[selectedLink.id]}
          currentUser={user}
          onRequestSignIn={() => void handleSignIn()}
          onCatalogRatingChanged={handleCatalogRatingChanged}
          onClose={() => setSelectedLink(null)}
          onToggleSave={(l) => void handleToggleSave(l)}
          onToggleCollection={(l, cid) => void handleToggleCollection(l, cid)}
          onUpdateAiSummary={(l, s, t) => void handleUpdateAiSummary(l, s, t)}
          onApplyCustomCover={handleApplyCustomCover}
          onAskAiAboutLink={(l, preferredMode) => {
            setAiContextLink(l);
            if (preferredMode) setAiMode(preferredMode);
            setAiDrawerOpen(true);
          }}
          onDeleteLink={
            selectedLink.isCatalogLink
              ? undefined
              : (l) => void handleDeleteLink(l)
          }
          onShareFeedback={showToast}
        />
      )}

      {/* Slide-Up Gemini Research Drawer */}
      <AiChatDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        contextLink={aiContextLink}
        onClearContextLink={() => setAiContextLink(null)}
        messages={chatMessages}
        persona={aiPersona}
        mode={aiMode}
        onChangePersona={setAiPersona}
        onChangeMode={setAiMode}
        onSendMessage={handleSendChatMessage}
        onNewThread={handleNewChatThread}
        isSending={isSendingChat}
        error={chatError}
      />
    </div>
  );
}
