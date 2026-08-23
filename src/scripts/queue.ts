import { elements } from "./dom";
import { terminalToast } from "./notify";

const STORAGE_KEY = "tc-queue";
const CLIP_SLUG_REGEX = /(?:clips\.twitch\.tv\/|clip\/)([\w-]+)/i;

export type QueueStatus = "queued" | "downloading" | "done" | "error";

export interface QueueItem {
  id: string;
  url: string;
  slug: string;
  title: string;
  channel: string;
  quality: string;
  status: QueueStatus;
  progress: number;
  error?: string;
}

let queue: QueueItem[] = [];
let processing = false;
let paused = false;
let activeController: AbortController | null = null;

/* ---------- pure helpers (exported for tests) ---------- */

export function extractSlug(url: string): string | null {
  return url.trim().match(CLIP_SLUG_REGEX)?.[1] ?? null;
}

/** Normalize a clip URL to a canonical clips.twitch.tv URL. */
export function normalizeUrl(url: string): string | null {
  const slug = extractSlug(url);
  return slug ? `https://clips.twitch.tv/${slug}` : null;
}

/** Split pasted text into individual clip URLs, dropping invalid lines. */
export function parseClipUrls(text: string): string[] {
  const out: string[] = [];
  for (const token of text.split(/\s+/)) {
    const url = normalizeUrl(token);
    if (url) out.push(url);
  }
  return out;
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim();
}

export function makeFilename(name: string): string {
  return sanitizeFilename(name) + ".mp4";
}

/* ---------- persistence ---------- */

export function resetQueueCache() {
  queue = [];
  processing = false;
  paused = false;
  activeController = null;
}

function loadQueue() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    queue = Array.isArray(parsed)
      ? parsed.map(restoreItem).filter((i): i is QueueItem => !!i.url)
      : [];
  } catch {
    queue = [];
  }
}

function restoreItem(raw: any): QueueItem {
  const url = normalizeUrl(raw?.url || "");
  const slug = url ? extractSlug(url)! : raw?.slug || "";
  return {
    id: raw?.id || String(Math.random().toString(36).slice(2)),
    url: url || raw?.url || "",
    slug,
    title: raw?.title || slug || "clip",
    channel: raw?.channel || "",
    quality: raw?.quality || "best",
    // Transient fields — a reload resets everything to "queued".
    status: "queued",
    progress: 0,
  };
}

function saveQueue() {
  const toStore = queue.map(({ id, url, slug, title, channel, quality }) => ({
    id,
    url,
    slug,
    title,
    channel,
    quality,
  }));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
}

/* ---------- queue mutations ---------- */

function makeId(): string {
  return `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function defaultQuality(): string {
  return elements.queueQuality?.value || "best";
}

/** Add clip URLs to the queue. Resolves clip metadata in the background. */
export function addToQueue(urls: string[], quality = defaultQuality()): QueueItem[] {
  const added: QueueItem[] = [];
  const existing = new Set(queue.map((q) => q.slug));
  for (const url of urls) {
    const slug = extractSlug(url);
    if (!slug || existing.has(slug)) continue;
    const item: QueueItem = {
      id: makeId(),
      url: normalizeUrl(url)!,
      slug,
      title: slug,
      channel: "",
      quality,
      status: "queued",
      progress: 0,
    };
    queue.push(item);
    existing.add(slug);
    added.push(item);
    void resolveItemMeta(item);
  }
  if (added.length) {
    saveQueue();
    renderQueue();
    updateCount();
  }
  return added;
}

async function resolveItemMeta(item: QueueItem) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(
        `/api/clips/lookup?url=${encodeURIComponent(item.url)}`,
      );
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("Retry-After") || "1");
        await sleep(retryAfter * 1000);
        continue;
      }
      if (!res.ok) return;
      const data: { clip?: { title?: string; broadcaster_name?: string } } =
        await res.json();
      if (data.clip?.title) {
        item.title = data.clip.title;
        item.channel = data.clip.broadcaster_name || "";
        saveQueue();
        renderQueue();
      }
      return;
    } catch {
      if (attempt < 2) await sleep(500);
    }
  }
}

export function removeFromQueue(id: string) {
  const item = queue.find((q) => q.id === id);
  if (!item || item.status === "downloading") return;
  queue = queue.filter((q) => q.id !== id);
  saveQueue();
  renderQueue();
  updateCount();
}

export function clearQueue() {
  if (processing && !paused) {
    terminalToast("Pause the queue before clearing");
    return;
  }
  queue = [];
  saveQueue();
  renderQueue();
  updateCount();
}

/* ---------- downloading ---------- */

function buildDownloadUrl(item: QueueItem) {
  const params = new URLSearchParams({
    url: item.url,
    quality: item.quality,
    title: item.title,
  });
  return `/api/clips/download?${params.toString()}`;
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text();
    try {
      return JSON.parse(text).error || text.slice(0, 200) || "Download failed";
    } catch {
      return text.slice(0, 200) || "Download failed";
    }
  } catch {
    return `Server error ${response.status}`;
  }
}

async function readBlobWithProgress(
  response: Response,
  item: QueueItem,
): Promise<Blob> {
  const total = parseInt(response.headers.get("content-length") || "0") || 0;
  if (total > 0 && response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let downloaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      downloaded += value.length;
      item.progress = Math.round((downloaded / total) * 100);
      renderQueue();
    }
    return new Blob(chunks as BlobPart[]);
  }
  item.progress = 100;
  return await response.blob();
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function downloadItem(item: QueueItem): Promise<void> {
  item.status = "downloading";
  item.progress = 0;
  item.error = undefined;
  renderQueue();

  activeController = new AbortController();
  try {
    const response = await fetch(buildDownloadUrl(item), {
      signal: activeController.signal,
    });
    if (!response.ok) throw new Error(await extractErrorMessage(response));
    const blob = await readBlobWithProgress(response, item);
    saveBlob(blob, makeFilename(item.title));
    item.status = "done";
    item.progress = 100;
  } catch (err: any) {
    if (err?.name === "AbortError") {
      // Paused mid-download — put it back in the queue.
      item.status = "queued";
      item.progress = 0;
    } else {
      item.status = "error";
      item.error = err?.message || "Download failed";
    }
  } finally {
    activeController = null;
  }
  renderQueue();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Download every queued item sequentially. No-op while already running. */
export function startQueue() {
  if (processing) return;
  if (queue.length === 0) {
    terminalToast("Queue is empty — add clip URLs first");
    return;
  }
  if (!queue.some((q) => q.status !== "done")) {
    terminalToast("All downloads are already complete");
    return;
  }
  processing = true;
  paused = false;
  updateStartButton();
  void runQueue();
}

async function runQueue() {
  terminalToast(`Starting ${queue.filter((q) => q.status !== "done").length} downloads`);
  for (const item of queue) {
    if (paused) break;
    if (item.status === "done") continue;
    await downloadItem(item);
    if (paused) break;
    // Small gap between downloads to stay under the GQL rate limit.
    await sleep(800);
  }
  processing = false;
  activeController = null;
  updateStartButton();
  if (paused) {
    terminalToast("Queue paused");
  } else if (queue.some((q) => q.status === "error")) {
    terminalToast("Queue finished — some downloads failed");
  } else {
    terminalToast("All downloads complete");
  }
}

export function pauseQueue() {
  paused = true;
  activeController?.abort();
  updateStartButton();
}

/* ---------- rendering ---------- */

const STATUS_LABELS: Record<QueueStatus, string> = {
  queued: "queued",
  downloading: "downloading",
  done: "done",
  error: "error",
};

function buildQueueRow(item: QueueItem): HTMLElement {
  const row = document.createElement("div");
  row.className = "queue-item";
  row.dataset.id = item.id;

  const status = document.createElement("div");
  status.className = `queue-status queue-status-${item.status}`;
  status.textContent = STATUS_LABELS[item.status];

  const info = document.createElement("div");
  info.className = "queue-item-info";

  const title = document.createElement("div");
  title.className = "queue-item-title";
  title.textContent = item.title;
  title.title = item.url;

  const meta = document.createElement("div");
  meta.className = "queue-item-meta";
  const channelSpan = document.createElement("span");
  channelSpan.textContent = item.channel || "unknown channel";
  const slugSpan = document.createElement("span");
  slugSpan.className = "queue-item-slug";
  slugSpan.textContent = item.slug;
  meta.appendChild(channelSpan);
  meta.appendChild(slugSpan);

  info.appendChild(title);
  info.appendChild(meta);

  if (item.status === "downloading") {
    const bar = document.createElement("div");
    bar.className = "queue-progress";
    const fill = document.createElement("div");
    fill.className = "queue-progress-fill";
    fill.style.width = `${item.progress}%`;
    const pct = document.createElement("span");
    pct.className = "queue-progress-pct";
    pct.textContent = `${item.progress}%`;
    bar.appendChild(fill);
    info.appendChild(bar);
    info.appendChild(pct);
  }

  if (item.status === "error" && item.error) {
    const err = document.createElement("div");
    err.className = "queue-item-error";
    err.textContent = item.error;
    info.appendChild(err);
  }

  const actions = document.createElement("div");
  actions.className = "queue-item-actions";
  const quality = document.createElement("span");
  quality.className = "queue-item-quality";
  quality.textContent = item.quality;
  actions.appendChild(quality);

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "queue-remove-btn";
  removeBtn.setAttribute("aria-label", "Remove from queue");
  removeBtn.innerHTML =
    '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';
  actions.appendChild(removeBtn);

  row.appendChild(status);
  row.appendChild(info);
  row.appendChild(actions);
  return row;
}

function renderQueue() {
  const list = elements.queueList;
  const empty = elements.queueEmpty;
  if (!list) return;

  if (queue.length === 0) {
    list.innerHTML = "";
    empty?.classList.remove("hidden");
    updatePanelCount();
    return;
  }
  empty?.classList.add("hidden");

  const fragment = document.createDocumentFragment();
  for (const item of queue) fragment.appendChild(buildQueueRow(item));
  list.innerHTML = "";
  list.appendChild(fragment);
  updatePanelCount();
}

function updateCount() {
  if (elements.queueCount) {
    elements.queueCount.textContent = queue.length.toString();
  }
  updatePanelCount();
}

function updatePanelCount() {
  const panelCount = document.getElementById("queueCountPanel");
  if (panelCount) {
    const pending = queue.filter((q) => q.status !== "done").length;
    panelCount.textContent = pending ? `[${pending} pending]` : "";
  }
}

function updateStartButton() {
  const btn = elements.queueStartBtn;
  if (!btn) return;
  if (processing && !paused) {
    btn.textContent = "PAUSE";
  } else {
    btn.textContent = "START";
  }
}

function openPanel() {
  elements.queuePanel?.classList.remove("hidden");
  renderQueue();
  updateStartButton();
  elements.queueInput?.focus();
}

function closePanel() {
  elements.queuePanel?.classList.add("hidden");
}

/* ---------- init ---------- */

function initQueueQualitySelect() {
  const trigger = elements.queueQualityTrigger;
  const options = elements.queueQualityOptions;
  const hidden = elements.queueQuality;
  if (!trigger || !options || !hidden) return;

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    document.querySelectorAll(".custom-select-options.open").forEach((el) => {
      if (el !== options) el.classList.remove("open");
    });
    options.classList.toggle("open");
  });

  options.querySelectorAll("li").forEach((li) => {
    li.addEventListener("click", () => {
      hidden.value = li.dataset.value || "best";
      trigger.textContent = li.textContent;
      options.classList.remove("open");
    });
  });

  document.addEventListener("click", (e) => {
    if (
      !trigger.contains(e.target as Node) &&
      !options.contains(e.target as Node)
    ) {
      options.classList.remove("open");
    }
  });
}

export function initQueue() {
  loadQueue();
  renderQueue();
  updateCount();
  updateStartButton();

  elements.queueBtn?.addEventListener("click", openPanel);
  elements.queueCloseBtn?.addEventListener("click", closePanel);
  elements.queuePanel?.addEventListener("click", (e) => {
    if (e.target === elements.queuePanel) closePanel();
  });

  elements.queueAddBtn?.addEventListener("click", handleAddClick);
  elements.queueInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleAddClick();
    }
  });

  elements.queueStartBtn?.addEventListener("click", () => {
    if (processing && !paused) {
      pauseQueue();
    } else {
      startQueue();
    }
  });
  elements.queueClearBtn?.addEventListener("click", clearQueue);

  elements.queueList?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(".queue-remove-btn");
    const row = btn?.closest(".queue-item") as HTMLElement | null;
    if (btn && row?.dataset.id) removeFromQueue(row.dataset.id);
  });

  initQueueQualitySelect();
}

function handleAddClick() {
  const input = elements.queueInput;
  if (!input) return;
  const urls = parseClipUrls(input.value);
  if (urls.length === 0) {
    terminalToast("No valid clip URLs found");
    return;
  }
  const added = addToQueue(urls);
  input.value = "";
  terminalToast(
    added.length
      ? `Added ${added.length} clip${added.length > 1 ? "s" : ""} to queue`
      : "Clip already in queue",
  );
}
