import { elements } from "./dom";
import { terminalToast } from "./notify";
import type { TwitchClip } from "./types";

const STORAGE_KEY = "tc-favorites";

export interface FavoriteClip {
  url: string;
  channel: string;
  game: string;
  title: string;
  thumbnailUrl?: string;
  tags?: string[];
}

export function resetFavoritesCache() {
  _cacheLoaded = false;
  _cachedFavorites = [];
  _favUrls.clear();
}

let _cachedFavorites: FavoriteClip[] = [];
const _favUrls = new Set<string>();
let _cacheLoaded = false;

function loadFavorites(): FavoriteClip[] {
  if (_cacheLoaded) return _cachedFavorites;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    _cachedFavorites = raw ? JSON.parse(raw) : [];
  } catch {
    _cachedFavorites = [];
  }
  _favUrls.clear();
  for (const f of _cachedFavorites) _favUrls.add(f.url);
  _cacheLoaded = true;
  return _cachedFavorites;
}

function saveFavorites(list: FavoriteClip[]) {
  _cachedFavorites = list;
  _favUrls.clear();
  for (const f of list) _favUrls.add(f.url);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function isFavorite(clipUrl: string): boolean {
  loadFavorites();
  return _favUrls.has(clipUrl);
}

function addFavorite(clip: FavoriteClip) {
  let list = loadFavorites();
  if (!list.some((f) => f.url === clip.url)) {
    list = [clip, ...list];
    saveFavorites(list);
  }
  renderFavorites();
  updateButtonCount();
}

function removeFavorite(clipUrl: string) {
  let list = loadFavorites();
  list = list.filter((f) => f.url !== clipUrl);
  saveFavorites(list);
  renderFavorites();
  updateButtonCount();
}

export function toggleFavorite(clip: FavoriteClip) {
  if (isFavorite(clip.url)) {
    removeFavorite(clip.url);
  } else {
    addFavorite(clip);
  }
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .slice(0, 30);
}

export function parseTagInput(value: string): string[] {
  const tags = value
    .split(",")
    .map(normalizeTag)
    .filter(Boolean);
  return [...new Set(tags)];
}

export function getFavoriteTags(): string[] {
  const tags = new Set<string>();
  for (const fav of loadFavorites()) {
    for (const tag of fav.tags ?? []) tags.add(tag);
  }
  return [...tags].sort((a, b) => a.localeCompare(b));
}

export function addTagsToFavorite(clipUrl: string, rawTags: string) {
  const newTags = parseTagInput(rawTags);
  if (newTags.length === 0) return;

  let changed = false;
  const next = loadFavorites().map((fav) => {
    if (fav.url !== clipUrl) return fav;
    const existing = fav.tags ?? [];
    const seen = new Set(existing.map((t) => t.toLowerCase()));
    const merged = [...existing];
    for (const tag of newTags) {
      if (!seen.has(tag)) {
        seen.add(tag);
        merged.push(tag);
        changed = true;
      }
    }
    return changed ? { ...fav, tags: merged } : fav;
  });

  if (!changed) return;
  saveFavorites(next);
  renderFavorites();
}

export function removeTagFromFavorite(clipUrl: string, tag: string) {
  let changed = false;
  const next = loadFavorites().map((fav) => {
    if (fav.url !== clipUrl || !fav.tags?.includes(tag)) return fav;
    const remaining = fav.tags.filter((t) => t !== tag);
    changed = true;
    const updated = { ...fav };
    if (remaining.length > 0) updated.tags = remaining;
    else delete updated.tags;
    return updated;
  });

  if (!changed) return;
  saveFavorites(next);
  renderFavorites();
}

export interface FavoritesExportFile {
  app: "twitch-clip-explorer";
  version: 1;
  exportedAt: string;
  favorites: FavoriteClip[];
}

export function serializeFavoritesExport(): string {
  const data: FavoritesExportFile = {
    app: "twitch-clip-explorer",
    version: 1,
    exportedAt: new Date().toISOString(),
    favorites: loadFavorites(),
  };
  return JSON.stringify(data, null, 2);
}

export function exportFavorites() {
  const favorites = loadFavorites();
  if (favorites.length === 0) {
    terminalToast("No favorites to export.");
    return;
  }

  const blob = new Blob([serializeFavoritesExport()], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const dateStamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `twitch-clipper-favorites-${dateStamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  terminalToast(
    `Exported ${favorites.length} favorite${favorites.length === 1 ? "" : "s"}.`,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseImportedFavorite(item: unknown): FavoriteClip | null {
  if (!isRecord(item)) return null;
  const url = typeof item.url === "string" ? item.url.trim() : "";
  if (!url) return null;

  const tags = Array.isArray(item.tags)
    ? [
        ...new Set(
          item.tags
            .filter((tag): tag is string => typeof tag === "string")
            .map(normalizeTag)
            .filter(Boolean),
        ),
      ]
    : [];

  const clip: FavoriteClip = {
    url,
    channel: typeof item.channel === "string" ? item.channel : "",
    game: typeof item.game === "string" ? item.game : "",
    title: typeof item.title === "string" ? item.title : "Untitled clip",
  };
  if (typeof item.thumbnailUrl === "string" && item.thumbnailUrl) {
    clip.thumbnailUrl = item.thumbnailUrl;
  }
  if (tags.length > 0) clip.tags = tags;
  return clip;
}

export function parseFavoritesImport(raw: string): FavoriteClip[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("File is not valid JSON.");
  }

  let items: unknown[];
  if (Array.isArray(data)) {
    items = data;
  } else if (isRecord(data) && Array.isArray(data.favorites)) {
    items = data.favorites;
  } else {
    throw new Error("File does not contain a favorites list.");
  }

  const byUrl = new Map<string, FavoriteClip>();
  for (const item of items) {
    const clip = parseImportedFavorite(item);
    if (!clip) continue;
    const existing = byUrl.get(clip.url);
    if (!existing) {
      byUrl.set(clip.url, clip);
      continue;
    }
    const mergedTags = [
      ...new Set([...(existing.tags ?? []), ...(clip.tags ?? [])]),
    ];
    if (mergedTags.length > 0) existing.tags = mergedTags;
    if (!existing.thumbnailUrl && clip.thumbnailUrl) {
      existing.thumbnailUrl = clip.thumbnailUrl;
    }
  }
  return [...byUrl.values()];
}

function mergeFavorite(
  existing: FavoriteClip,
  imported: FavoriteClip,
): FavoriteClip {
  const merged: FavoriteClip = { ...existing };
  if (!merged.channel && imported.channel) merged.channel = imported.channel;
  if (!merged.game && imported.game) merged.game = imported.game;
  if (!merged.title && imported.title) merged.title = imported.title;
  if (!merged.thumbnailUrl && imported.thumbnailUrl) {
    merged.thumbnailUrl = imported.thumbnailUrl;
  }
  const tags = [
    ...new Set([...(existing.tags ?? []), ...(imported.tags ?? [])]),
  ];
  if (tags.length > 0) merged.tags = tags;
  return merged;
}

export interface ImportFavoritesResult {
  added: number;
  merged: number;
}

export function importFavoritesJson(raw: string): ImportFavoritesResult {
  const imported = parseFavoritesImport(raw);
  const next = loadFavorites().map((fav) => ({ ...fav }));
  const indexByUrl = new Map(next.map((fav, i) => [fav.url, i]));
  let added = 0;
  let merged = 0;

  for (const clip of imported) {
    const index = indexByUrl.get(clip.url);
    if (index === undefined) {
      next.push({ ...clip });
      indexByUrl.set(clip.url, next.length - 1);
      added++;
    } else {
      next[index] = mergeFavorite(next[index], clip);
      merged++;
    }
  }

  if (added > 0 || merged > 0) {
    saveFavorites(next);
    renderFavorites();
    updateButtonCount();
  }
  return { added, merged };
}

async function handleImportFileChange(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;

  try {
    const text = await file.text();
    const { added, merged } = importFavoritesJson(text);
    if (added === 0 && merged === 0) {
      terminalToast("No valid favorites found in file.");
      return;
    }
    terminalToast(`Imported favorites: ${added} new, ${merged} merged.`);
  } catch (err) {
    terminalToast(
      `Import failed: ${err instanceof Error ? err.message : "Unknown error"}`,
      4000,
    );
  }
}

function openFavoritesModal() {
  if (!elements.favoritesModal) return;
  elements.favoritesModal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeFavoritesModal() {
  if (!elements.favoritesModal) return;
  elements.favoritesModal.classList.add("hidden");
  document.body.style.overflow = "";
}

export function updateButtonCount() {
  const count = loadFavorites().length;
  if (elements.favoritesCount) {
    elements.favoritesCount.textContent = count.toString();
  }
}

export function initFavorites() {
  elements.favoritesBtn?.addEventListener("click", openFavoritesModal);
  elements.favoritesCloseBtn?.addEventListener("click", closeFavoritesModal);
  elements.favoritesModal?.addEventListener("click", (e) => {
    if (e.target === elements.favoritesModal) closeFavoritesModal();
  });

  const sortSelect = document.getElementById(
    "favoritesSort",
  ) as HTMLSelectElement | null;
  sortSelect?.addEventListener("change", renderFavorites);

  document
    .getElementById("favoritesExportBtn")
    ?.addEventListener("click", exportFavorites);
  const importInput = document.getElementById(
    "favoritesImportInput",
  ) as HTMLInputElement | null;
  document
    .getElementById("favoritesImportBtn")
    ?.addEventListener("click", () => importInput?.click());
  importInput?.addEventListener("change", handleImportFileChange);

  const grid = document.getElementById("favoritesGrid");
  if (grid) {
    grid.addEventListener("click", handleFavoritesGridClick);
    grid.addEventListener("keydown", handleFavoritesGridKeydown);
  }
  renderFavorites();
  updateButtonCount();
}

function toggleClosestCollapse(
  target: HTMLElement,
  headerSelector: string,
  nodeSelector: string,
): boolean {
  const header = target.closest(headerSelector);
  if (!header) return false;
  const node = header.closest(nodeSelector);
  if (node) (node as HTMLElement).classList.toggle("collapsed");
  return true;
}

function handleFavTagClick(target: HTMLElement): boolean {
  const removeTagBtn = target.closest(
    ".fav-tag-remove",
  ) as HTMLButtonElement | null;
  if (removeTagBtn) {
    const clipUrl = removeTagBtn
      .closest(".fav-clip")
      ?.getAttribute("data-clip-url");
    const tag = removeTagBtn.dataset.tag;
    if (clipUrl && tag) removeTagFromFavorite(clipUrl, tag);
    return true;
  }

  const addTagBtn = target.closest(".fav-tag-add") as HTMLButtonElement | null;
  if (addTagBtn) {
    const clipUrl = addTagBtn
      .closest(".fav-clip")
      ?.getAttribute("data-clip-url");
    const input = addTagBtn
      .closest(".fav-tag-editor")
      ?.querySelector(".fav-tag-input") as HTMLInputElement | null;
    if (clipUrl && input) addTagsToFavorite(clipUrl, input.value);
    return true;
  }

  return false;
}

function handleFavRemoveClick(target: HTMLElement): boolean {
  const removeBtn = target.closest(".fav-remove") as HTMLButtonElement | null;
  if (!removeBtn) return false;
  if (removeBtn.classList.contains("fav-remove-clip")) {
    const clipUrl = removeBtn
      .closest(".fav-clip")
      ?.getAttribute("data-clip-url");
    if (clipUrl) removeFavorite(clipUrl);
  }
  return true;
}

function handleFavoritesGridKeydown(e: KeyboardEvent) {
  const target = e.target as HTMLElement;
  if (!target.classList.contains("fav-tag-input")) return;

  if (e.key === "Enter") {
    e.preventDefault();
    const clipUrl = target.closest(".fav-clip")?.getAttribute("data-clip-url");
    if (clipUrl) addTagsToFavorite(clipUrl, (target as HTMLInputElement).value);
  } else if (e.key === "Escape") {
    e.stopPropagation();
    (target as HTMLInputElement).value = "";
    target.blur();
  }
}

async function handleFavClipClick(target: HTMLElement): Promise<boolean> {
  const clipItem = target.closest(".fav-clip") as HTMLElement | null;
  if (!clipItem) return false;
  const clipUrl = clipItem.getAttribute("data-clip-url");
  if (!clipUrl) return true;
  try {
    const r = await fetch(
      `/api/clips/lookup?url=${encodeURIComponent(clipUrl)}`,
    );
    const data: { clip?: TwitchClip } = await r.json();
    if (data.clip) {
      window.dispatchEvent(
        new CustomEvent("fav:openClip", { detail: data.clip }),
      );
    }
  } catch {
    /* ignore */
  }
  return true;
}

async function handleFavoritesGridClick(e: MouseEvent) {
  const target = e.target as HTMLElement;
  if (handleFavTagClick(target)) return;
  if (target.closest(".fav-tags")) return;
  if (handleFavRemoveClick(target)) return;
  if (toggleClosestCollapse(target, ".fav-channel-header", ".fav-channel"))
    return;
  if (toggleClosestCollapse(target, ".fav-game-header", ".fav-game")) return;
  await handleFavClipClick(target);
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderFavoriteClip(
  clip: FavoriteClip,
  showContext = false,
): string {
  const tags = clip.tags ?? [];
  const tagsHtml = tags
    .map(
      (tag) => `
          <span class="fav-tag">
            <span class="fav-tag-label">#${escapeHtml(tag)}</span>
            <button type="button" class="fav-tag-remove" data-tag="${escapeHtml(tag)}" aria-label="Remove tag ${escapeHtml(tag)}">&times;</button>
          </span>`,
    )
    .join("");
  const contextHtml = showContext
    ? `<span class="fav-clip-context">${escapeHtml(clip.channel || "Unknown Channel")} / ${escapeHtml(clip.game || "Unknown Game")}</span>`
    : "";

  return `
        <div class="fav-clip" data-clip-url="${escapeHtml(clip.url)}">
          ${clip.thumbnailUrl ? `<img class="fav-clip-thumb" src="${escapeHtml(clip.thumbnailUrl)}" alt="" loading="lazy" />` : ""}
          <div class="fav-clip-main">
            <span class="fav-clip-title">${escapeHtml(clip.title)}</span>
            ${contextHtml}
            <div class="fav-tags">
              ${tagsHtml}
              <span class="fav-tag-editor">
                <input type="text" class="fav-tag-input" placeholder="+ tag" aria-label="Add tag" spellcheck="false" autocomplete="off" />
                <button type="button" class="fav-tag-add" aria-label="Add tag">&plus;</button>
              </span>
            </div>
          </div>
          <button type="button" class="fav-remove fav-remove-clip" aria-label="Remove from favorites">&times;</button>
        </div>`;
}

function sortFavoriteClips(clips: FavoriteClip[]): FavoriteClip[] {
  return [...clips].sort(
    (a, b) =>
      (a.channel || "").localeCompare(b.channel || "") ||
      (a.game || "").localeCompare(b.game || "") ||
      (a.title || "").localeCompare(b.title || ""),
  );
}

function renderChannelTree(
  favorites: FavoriteClip[],
): string {
  const tree: Record<string, Record<string, FavoriteClip[]>> = {};
  for (const fav of favorites) {
    const channel = fav.channel || "Unknown Channel";
    const game = fav.game || "Unknown Game";
    if (!tree[channel]) tree[channel] = {};
    if (!tree[channel][game]) tree[channel][game] = [];
    tree[channel][game].push(fav);
  }

  const channels = Object.keys(tree).sort((a, b) => a.localeCompare(b));

  return channels
    .map((channel) => {
      const games = Object.keys(tree[channel]).sort((a, b) =>
        a.localeCompare(b),
      );
      const channelClipCount = games.reduce(
        (sum, g) => sum + tree[channel][g].length,
        0,
      );
      const gameHtml = games
        .map((game) => {
          const clips = tree[channel][game];
          const clipHtml = clips
            .map((clip) => renderFavoriteClip(clip))
            .join("");
          return `
        <div class="fav-game" data-game="${escapeHtml(game)}">
          <div class="fav-game-header">
            <span class="fav-chevron">&#9654;</span>
            <span class="fav-game-name">${escapeHtml(game)}</span>
            <span class="fav-game-count">${clips.length}</span>
          </div>
          <div class="fav-game-children">${clipHtml}</div>
        </div>`;
        })
        .join("");
      return `
      <div class="fav-channel" data-channel="${escapeHtml(channel)}">
        <div class="fav-channel-header">
          <span class="fav-chevron">&#9654;</span>
          <span class="fav-channel-name">${escapeHtml(channel)}</span>
          <span class="fav-channel-count">${channelClipCount}</span>
        </div>
        <div class="fav-channel-children">${gameHtml}</div>
      </div>`;
    })
    .join("");
}

function renderTagTree(favorites: FavoriteClip[]): string {
  const tagSet = new Set<string>();
  for (const fav of favorites) {
    for (const tag of fav.tags ?? []) tagSet.add(tag);
  }
  const tags = [...tagSet].sort((a, b) => a.localeCompare(b));
  const groups: { key: string; label: string; clips: FavoriteClip[] }[] = tags.map(
    (tag) => ({
      key: tag,
      label: `#${tag}`,
      clips: favorites.filter((fav) => (fav.tags ?? []).includes(tag)),
    }),
  );

  const untagged = favorites.filter((fav) => (fav.tags ?? []).length === 0);
  if (untagged.length > 0) {
    groups.push({ key: "untagged", label: "Untagged", clips: untagged });
  }

  return groups
    .map((group) => {
      const clips = sortFavoriteClips(group.clips);
      const clipHtml = clips
        .map((clip) => renderFavoriteClip(clip, true))
        .join("");
      return `
      <div class="fav-channel fav-tag-group" data-tag="${escapeHtml(group.key)}">
        <div class="fav-channel-header">
          <span class="fav-chevron">&#9654;</span>
          <span class="fav-channel-name">${escapeHtml(group.label)}</span>
          <span class="fav-channel-count">${clips.length}</span>
        </div>
        <div class="fav-channel-children">${clipHtml}</div>
      </div>`;
    })
    .join("");
}

function renderFavorites() {
  const grid = document.getElementById("favoritesGrid");
  const empty = document.getElementById("favoritesEmpty");
  const sortSelect = document.getElementById(
    "favoritesSort",
  ) as HTMLSelectElement | null;
  const exportBtn = document.getElementById(
    "favoritesExportBtn",
  ) as HTMLButtonElement | null;

  if (!grid) return;

  const favorites = loadFavorites();

  if (favorites.length === 0) {
    empty?.classList.remove("hidden");
    if (sortSelect) sortSelect.disabled = true;
    if (exportBtn) exportBtn.disabled = true;
    grid.innerHTML = "";
    return;
  }

  empty?.classList.add("hidden");
  if (sortSelect) sortSelect.disabled = false;
  if (exportBtn) exportBtn.disabled = false;

  const sortMode = sortSelect?.value === "tag" ? "tag" : "channel";

  grid.innerHTML =
    sortMode === "tag"
      ? renderTagTree(favorites)
      : renderChannelTree(favorites);
}
