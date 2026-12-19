import { elements } from "./dom";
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
  const toolbar = document.getElementById("favoritesToolbar");

  if (!grid) return;

  const favorites = loadFavorites();

  if (favorites.length === 0) {
    empty?.classList.remove("hidden");
    toolbar?.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }

  empty?.classList.add("hidden");
  toolbar?.classList.remove("hidden");

  const sortSelect = document.getElementById(
    "favoritesSort",
  ) as HTMLSelectElement | null;
  const sortMode = sortSelect?.value === "tag" ? "tag" : "channel";

  grid.innerHTML =
    sortMode === "tag"
      ? renderTagTree(favorites)
      : renderChannelTree(favorites);
}
