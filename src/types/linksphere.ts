export type NavTab = 'home' | 'discover' | 'collections' | 'search';
export type ThemeMode = 'dark' | 'light';
export type ChatPersona = 'curator' | 'analyst' | 'summarizer';
export type GeminiMode = 'fast' | 'search' | 'thinking';

export interface LinkItem {
  id: string;
  url: string;
  domain: string;
  title: string;
  description: string;
  coverColor: string;
  coverImageKey?: string;
  topicTags: string[];
  collectionIds: string[];
  sourcePageUrl?: string;
  aiSummary?: string;
  isSaved: boolean;
  lastOpenedAt?: string;
  createdAt: string;
  updatedAt: string;
  isSample?: boolean;
}

export interface CollectionItem {
  id: string;
  name: string;
  description: string;
  accentColor: string;
  coverImageKey?: string;
  isSuggested: boolean;
  createdAt: string;
  updatedAt: string;
  isSample?: boolean;
}

export interface Citation {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thoughtSummary?: string;
  modelUsed?: string;
  citations?: Citation[];
  createdAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  persona: ChatPersona;
  modelMode: GeminiMode;
  linkedUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CollectedSiteGroup {
  domain: string;
  links: Array<{ url: string; label: string }>;
}

export interface ScanResult {
  sourceUrl: string;
  finalUrl: string;
  pageTitle: string;
  pageDescription: string;
  totalLinks: number;
  siteGroups: CollectedSiteGroup[];
}

export interface DirectoryEntry {
  rank: number;
  domain: string;
  url: string;
  tld: string;
}

export interface DirectoryResponse {
  totalSites: number;
  totalMatches: number;
  page: number;
  limit: number;
  items: DirectoryEntry[];
}

export interface DirectoryStats {
  totalSites: number;
  topTlds: Array<{ tld: string; count: number }>;
}

