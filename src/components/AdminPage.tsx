import { useState } from 'react';
import {
  Check,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  Plus,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { CatalogLink, CollectedSiteGroup, LinkItem } from '../types/linksphere';
import {
  catalogLinkToLinkItem,
  createCatalogLink,
  deleteCatalogLink,
  getAverageRating,
  updateCatalogLink,
} from '../lib/catalogStore';
import { DOMAIN_PALETTE, getDomainCoverColor, isSafeHttpUrl, normalizeDomain } from '../lib/colors';
import { CoverVisual } from './CoverVisual';
import { LinkCollectorPanel } from './LinkCollectorPanel';
import { StarRating } from './StarRating';

interface AdminPageProps {
  userUid: string | null;
  userEmail: string | null;
  isAdmin: boolean;
  authReady: boolean;
  catalogLinks: CatalogLink[];
  isLoading: boolean;
  onRefresh: () => Promise<void>;
  onSelectPreview: (link: LinkItem) => void;
  onRequestSignIn: () => void;
  onOpenUserPage: () => void;
  onNotify: (message: string) => void;
}

export function AdminPage({
  userUid,
  userEmail,
  isAdmin,
  authReady,
  catalogLinks,
  isLoading,
  onRefresh,
  onSelectPreview,
  onRequestSignIn,
  onOpenUserPage,
  onNotify,
}: AdminPageProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [coverColor, setCoverColor] = useState('#0EA5E9');
  const [isPublished, setIsPublished] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [isFetchingMeta, setIsFetchingMeta] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  if (!authReady) {
    return (
      <div className="py-20 flex items-center justify-center gap-3 text-sm text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
        Checking account permissions…
      </div>
    );
  }

  if (!userUid) {
    return (
      <div className="max-w-xl mx-auto py-12 animate-fade-in">
        <div className="glass-panel rounded-3xl p-8 sm:p-10 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/15 flex items-center justify-center text-sky-500">
            <Shield className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-bold tracking-tight">Admin Access</h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
              Sign in with the admin Google account to add, edit, publish, or remove shared links.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onRequestSignIn}
              className="min-h-[46px] px-6 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Sign in with Google
            </button>
            <button
              type="button"
              onClick={onOpenUserPage}
              className="min-h-[46px] px-5 rounded-2xl border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-200/50 dark:hover:bg-slate-800/50 cursor-pointer"
            >
              Go to User Page
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto py-12 animate-fade-in">
        <div className="glass-panel rounded-3xl p-8 sm:p-10 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 flex items-center justify-center text-amber-500">
            <Shield className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-bold tracking-tight">View-Only Account</h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
              Signed in as <span className="font-mono text-xs text-slate-800 dark:text-slate-200">{userEmail}</span>. Only the admin can add or manage links. You can visit and rate all published links on the User Page.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUserPage}
            className="min-h-[46px] px-6 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
          >
            Open User Page
          </button>
        </div>
      </div>
    );
  }

  const publishedCount = catalogLinks.filter((l) => l.isPublished).length;
  const draftCount = catalogLinks.length - publishedCount;
  const totalRatings = catalogLinks.reduce((sum, l) => sum + l.ratingCount, 0);
  const totalRatingSum = catalogLinks.reduce((sum, l) => sum + l.ratingSum, 0);
  const overallAvg = totalRatings > 0 ? totalRatingSum / totalRatings : 0;

  const previewUrlRaw = url.trim();
  const previewNormalizedUrl = previewUrlRaw
    ? previewUrlRaw.includes('://')
      ? previewUrlRaw
      : `https://${previewUrlRaw}`
    : '';
  const previewDomain = previewNormalizedUrl ? normalizeDomain(previewNormalizedUrl) : 'example.com';

  function resetForm() {
    setUrl('');
    setTitle('');
    setDescription('');
    setTagsInput('');
    setCoverColor('#0EA5E9');
    setIsPublished(true);
    setEditingId(null);
    setFormError('');
  }

  function startEdit(item: CatalogLink) {
    setEditingId(item.id);
    setUrl(item.url);
    setTitle(item.title);
    setDescription(item.description);
    setTagsInput(item.topicTags.join(', '));
    setCoverColor(item.coverColor);
    setIsPublished(item.isPublished);
    setFormError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleAutoFill() {
    const raw = url.trim();
    if (!raw) {
      setFormError('Enter a website URL first to auto-fill its title and description.');
      return;
    }
    const candidate = raw.includes('://') ? raw : `https://${raw}`;
    setIsFetchingMeta(true);
    setFormError('');
    try {
      const res = await fetch('/api/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: candidate }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not inspect that URL.');
      const finalUrl = typeof data.finalUrl === 'string' ? data.finalUrl : candidate;
      setUrl(finalUrl);
      if (data.pageTitle && !title.trim()) setTitle(String(data.pageTitle).slice(0, 200));
      if (data.pageDescription && !description.trim()) setDescription(String(data.pageDescription).slice(0, 500));
      setCoverColor(getDomainCoverColor(normalizeDomain(finalUrl)));
      onNotify('Metadata pulled from webpage');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to fetch page info.');
    } finally {
      setIsFetchingMeta(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!userUid) return;
    setFormError('');

    const raw = url.trim();
    const normalized = raw.includes('://') ? raw : `https://${raw}`;
    if (!isSafeHttpUrl(normalized)) {
      setFormError('Please enter a valid http:// or https:// web address.');
      return;
    }

    const topicTags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);

    setIsSubmitting(true);
    try {
      if (editingId) {
        await updateCatalogLink(editingId, {
          url: normalized,
          domain: normalizeDomain(normalized),
          title: title.trim() || normalizeDomain(normalized),
          description: description.trim(),
          topicTags,
          coverColor,
          isPublished,
        });
        onNotify('Updated catalog link');
      } else {
        await createCatalogLink(userUid, {
          url: normalized,
          title: title.trim() || normalizeDomain(normalized),
          description: description.trim(),
          topicTags,
          coverColor,
          isPublished,
        });
        onNotify(isPublished ? 'Published new link to User Page' : 'Saved link as draft');
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save link.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleTogglePublish(item: CatalogLink) {
    try {
      await updateCatalogLink(item.id, { isPublished: !item.isPublished });
      onNotify(item.isPublished ? 'Moved link to drafts' : 'Published link live');
      await onRefresh();
    } catch {
      onNotify('Could not update publish status');
    }
  }

  async function handleDelete(item: CatalogLink) {
    try {
      await deleteCatalogLink(item.id);
      setConfirmDeleteId(null);
      if (editingId === item.id) resetForm();
      onNotify('Deleted link from catalog');
      await onRefresh();
    } catch {
      onNotify('Could not delete link');
    }
  }

  async function handleScannerPublishSingle(payload: {
    url: string;
    domain: string;
    title: string;
    description?: string;
    topicTags?: string[];
  }) {
    if (!userUid) return;
    try {
      await createCatalogLink(userUid, {
        url: payload.url,
        title: payload.title || payload.domain,
        description: payload.description || `Published from ${payload.domain}.`,
        topicTags: payload.topicTags?.length ? payload.topicTags : [payload.domain.split('.')[0] || 'Web'],
        coverColor: getDomainCoverColor(payload.domain),
        isPublished: true,
      });
      await onRefresh();
      onNotify(`Published ${payload.domain}`);
    } catch {
      onNotify('Could not publish scanned link');
    }
  }

  async function handleScannerPublishGroup(group: CollectedSiteGroup) {
    if (!userUid) return;
    let added = 0;
    for (const entry of group.links.slice(0, 6)) {
      try {
        await createCatalogLink(userUid, {
          url: entry.url,
          title: entry.label || group.domain,
          description: `Grouped from ${group.domain}.`,
          topicTags: [group.domain.split('.')[0] || 'Web'],
          coverColor: getDomainCoverColor(group.domain),
          isPublished: true,
        });
        added++;
      } catch {
        // continue with remaining entries
      }
    }
    await onRefresh();
    onNotify(`Published ${added} links from ${group.domain}`);
  }

  const publishedUrls = new Set(catalogLinks.map((l) => l.url));

  return (
    <div className="space-y-10 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400">
            <Shield className="w-3.5 h-3.5" />
            Admin Studio · {userEmail}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]">
            Manage Shared Links
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400 max-w-2xl">
            Only you can add, edit, publish, or delete links here. Published links appear immediately on the User Page for everyone to visit and rate.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenUserPage}
          className="min-h-[44px] px-5 rounded-2xl glass-panel hover:border-sky-400/60 text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Eye className="w-4 h-4 text-sky-500" />
          Preview User Page
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Published</p>
          <p className="font-display text-3xl font-bold mt-1 tabular-nums text-slate-900 dark:text-white">
            {publishedCount}
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Drafts</p>
          <p className="font-display text-3xl font-bold mt-1 tabular-nums text-slate-900 dark:text-white">
            {draftCount}
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Ratings</p>
          <p className="font-display text-3xl font-bold mt-1 tabular-nums text-slate-900 dark:text-white">
            {totalRatings}
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Average Score</p>
          <p className="font-display text-3xl font-bold mt-1 tabular-nums text-slate-900 dark:text-white inline-flex items-center gap-1.5">
            {overallAvg > 0 ? overallAvg.toFixed(1) : '—'}
            {overallAvg > 0 && <Star className="w-5 h-5 text-amber-400 fill-amber-400" />}
          </p>
        </div>
      </div>

      {/* Add / Edit Link Form + Live Card Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="lg:col-span-2 glass-panel rounded-3xl p-6 sm:p-7 space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight">
              {editingId ? 'Edit catalog link' : 'Add a new link'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Cancel edit
              </button>
            )}
          </div>

          {formError && (
            <div className="rounded-xl px-4 py-3 bg-rose-500/10 border border-rose-500/30 text-sm text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="admin-link-url" className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Website URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="admin-link-url"
                type="text"
                required
                value={url}
                onChange={(e) => {
                  const val = e.target.value;
                  setUrl(val);
                  if (!editingId && val.includes('.')) {
                    setCoverColor(getDomainCoverColor(normalizeDomain(val.includes('://') ? val : `https://${val}`)));
                  }
                }}
                placeholder="https://linear.app"
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/75 dark:bg-slate-900/75 border border-slate-300/80 dark:border-slate-700/80 text-sm focus:outline-none focus:border-sky-400"
              />
              <button
                type="button"
                onClick={() => void handleAutoFill()}
                disabled={isFetchingMeta}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-sky-400/60 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {isFetchingMeta ? <Loader2 className="w-4 h-4 animate-spin text-sky-500" /> : <Wand2 className="w-4 h-4 text-sky-500" />}
                Auto-fill info
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-link-title" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Title
              </label>
              <input
                id="admin-link-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Linear — Product Planning"
                maxLength={240}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white/75 dark:bg-slate-900/75 border border-slate-300/80 dark:border-slate-700/80 text-sm focus:outline-none focus:border-sky-400"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-link-tags" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Topics (comma-separated)
              </label>
              <input
                id="admin-link-tags"
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Design, Productivity, SaaS"
                className="w-full min-h-[44px] px-4 rounded-xl bg-white/75 dark:bg-slate-900/75 border border-slate-300/80 dark:border-slate-700/80 text-sm focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="admin-link-desc" className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Description
            </label>
            <textarea
              id="admin-link-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={800}
              placeholder="Short summary explaining why this website is worth visiting…"
              className="w-full px-4 py-3 rounded-xl bg-white/75 dark:bg-slate-900/75 border border-slate-300/80 dark:border-slate-700/80 text-sm focus:outline-none focus:border-sky-400 resize-none"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 block">
                Fallback cover color
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {DOMAIN_PALETTE.slice(0, 8).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setCoverColor(hex)}
                    aria-label={`Select color ${hex}`}
                    className={`w-7 h-7 rounded-lg transition-transform cursor-pointer flex items-center justify-center ${
                      coverColor.toLowerCase() === hex.toLowerCase() ? 'ring-2 ring-sky-400 ring-offset-2 ring-offset-transparent scale-110' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  >
                    {coverColor.toLowerCase() === hex.toLowerCase() && (
                      <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => setIsPublished((p) => !p)}
                className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isPublished
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                {isPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {isPublished ? 'Published' : 'Draft'}
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-[44px] px-6 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                {editingId ? 'Save changes' : isPublished ? 'Publish link' : 'Save draft'}
              </button>
            </div>
          </div>
        </form>

        {/* Live Card Preview */}
        <div className="glass-panel rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Live User Page preview
            </p>
            <div className="rounded-3xl overflow-hidden border border-slate-200/80 dark:border-slate-800/80 bg-white/40 dark:bg-slate-900/40">
              <div className="relative h-44 w-full overflow-hidden">
                <CoverVisual
                  color={coverColor}
                  url={previewNormalizedUrl && isSafeHttpUrl(previewNormalizedUrl) ? previewNormalizedUrl : undefined}
                  eager
                  title={title || previewDomain}
                  domain={previewDomain}
                  className="w-full h-full"
                />
                <div className="absolute bottom-3 left-3.5 right-3.5">
                  <p className="font-mono text-[11px] text-white/80 truncate">{previewDomain}</p>
                  <p className="font-display text-lg font-semibold text-white line-clamp-2 mt-0.5">
                    {title || 'Your website title'}
                  </p>
                </div>
              </div>
              <div className="p-4 space-y-2">
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                  {description || 'A short description helps users decide whether to visit and rate.'}
                </p>
                <StarRating value={0} count={0} size="sm" />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowScanner((s) => !s)}
            className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-sky-400/60 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-500" />
            {showScanner ? 'Hide page scanner' : 'Bulk import links from a webpage'}
          </button>
        </div>
      </div>

      {/* Optional Webpage Scanner for Bulk Publishing */}
      {showScanner && (
        <div className="space-y-3 animate-sheet-up">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Scan any webpage below to discover links and publish them directly to the shared catalog.
          </p>
          <LinkCollectorPanel
            onSaveLink={(p) => void handleScannerPublishSingle(p)}
            onSaveGroupAsCollection={(g) => void handleScannerPublishGroup(g)}
            onOpenPreview={(p) =>
              onSelectPreview({
                id: `preview_${Date.now()}`,
                url: p.url,
                domain: p.domain,
                title: p.title || p.domain,
                description: `Scanned from ${p.sourcePageUrl || p.domain}.`,
                coverColor: getDomainCoverColor(p.domain),
                topicTags: ['Preview'],
                collectionIds: [],
                isSaved: false,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              })
            }
            savedUrls={publishedUrls}
          />
        </div>
      )}

      {/* Existing Catalog Management Grid */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Catalog links ({catalogLinks.length})
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Sorted by domain (A–Z). Edit details, toggle visibility, inspect live ratings, or remove entries.
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
            Loading catalog…
          </div>
        ) : catalogLinks.length === 0 ? (
          <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
            <p className="font-display text-lg font-semibold">No links in the shared catalog yet</p>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Use the form above or bulk scanner to publish your first link.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[...catalogLinks]
              .sort((a, b) => a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title))
              .map((item) => {
              const avg = getAverageRating(item.ratingSum, item.ratingCount);
              const confirmingDelete = confirmDeleteId === item.id;
              return (
                <article key={item.id} className="glass-panel rounded-3xl overflow-hidden flex flex-col">
                  <button
                    type="button"
                    onClick={() => onSelectPreview(catalogLinkToLinkItem(item, false))}
                    className="relative h-40 w-full overflow-hidden text-left cursor-pointer focus:outline-none group"
                  >
                    <CoverVisual
                      color={item.coverColor}
                      imageKey={item.coverImageKey}
                      url={item.url}
                      title={item.title}
                      domain={item.domain}
                      className="w-full h-full"
                    />
                    <div className="absolute bottom-3 left-3.5 right-3.5">
                      <p className="font-mono text-[11px] text-white/80 truncate">
                        {item.domain} · {item.isPublished ? 'Published' : 'Draft'}
                      </p>
                      <h3 className="font-display text-lg font-semibold text-white line-clamp-1">
                        {item.title}
                      </h3>
                    </div>
                  </button>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {item.description}
                      </p>
                      <StarRating value={avg} count={item.ratingCount} size="sm" />
                    </div>

                    <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleTogglePublish(item)}
                          title={item.isPublished ? 'Move to drafts' : 'Publish live'}
                          className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800/60 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          {item.isPublished ? <Eye className="w-4 h-4 text-emerald-500" /> : <EyeOff className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          title="Edit link"
                          className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800/60 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {isSafeHttpUrl(item.url) && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Visit website"
                            className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800/60 flex items-center justify-center text-slate-600 dark:text-slate-300"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        )}
                      </div>

                      {confirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[34px] px-2 rounded-lg text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          title="Delete link"
                          className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-rose-500/10 flex items-center justify-center text-rose-600 dark:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
