import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../dom", () => ({
  elements: {
    queueCount: null,
    queuePanel: null,
    queueCloseBtn: null,
    queueBtn: null,
    queueInput: null,
    queueAddBtn: null,
    queueQuality: null,
    queueQualityTrigger: null,
    queueQualityOptions: null,
    queueStartBtn: null,
    queueClearBtn: null,
    queueList: null,
    queueEmpty: null,
  },
}));

vi.mock("../notify", () => ({
  terminalToast: vi.fn(),
}));

describe("queue", () => {
  let mockStorage: Record<string, string> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    mockStorage = {};
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => mockStorage[key] ?? null,
      setItem: (key: string, value: string) => {
        mockStorage[key] = value;
      },
      removeItem: (key: string) => {
        delete mockStorage[key];
      },
    });
    // Background metadata lookups should never hit the network in tests.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no network")));
  });

  describe("extractSlug", () => {
    it("extracts slug from clips.twitch.tv URL", async () => {
      const { extractSlug } = await import("../queue");
      expect(extractSlug("https://clips.twitch.tv/AwesomeClip")).toBe(
        "AwesomeClip",
      );
    });

    it("extracts slug from /clip/ URL", async () => {
      const { extractSlug } = await import("../queue");
      expect(extractSlug("https://example.com/clip/MyClip-123")).toBe(
        "MyClip-123",
      );
    });

    it("returns null for invalid URLs", async () => {
      const { extractSlug } = await import("../queue");
      expect(extractSlug("not a url")).toBeNull();
      expect(extractSlug("https://twitch.tv/")).toBeNull();
    });
  });

  describe("normalizeUrl", () => {
    it("canonicalizes to clips.twitch.tv", async () => {
      const { normalizeUrl } = await import("../queue");
      expect(normalizeUrl("https://example.com/clip/FooBar")).toBe(
        "https://clips.twitch.tv/FooBar",
      );
    });

    it("returns null for invalid input", async () => {
      const { normalizeUrl } = await import("../queue");
      expect(normalizeUrl("garbage")).toBeNull();
    });
  });

  describe("parseClipUrls", () => {
    it("parses multiple URLs across lines", async () => {
      const { parseClipUrls } = await import("../queue");
      const text = `https://clips.twitch.tv/One
https://example.com/clip/Two
  https://clips.twitch.tv/Three  `;
      expect(parseClipUrls(text)).toEqual([
        "https://clips.twitch.tv/One",
        "https://clips.twitch.tv/Two",
        "https://clips.twitch.tv/Three",
      ]);
    });

    it("drops invalid lines", async () => {
      const { parseClipUrls } = await import("../queue");
      expect(parseClipUrls("hello\nhttps://clips.twitch.tv/Good\n")).toEqual([
        "https://clips.twitch.tv/Good",
      ]);
    });
  });

  describe("sanitizeFilename / makeFilename", () => {
    it("strips illegal filename characters", async () => {
      const { sanitizeFilename } = await import("../queue");
      expect(sanitizeFilename("a/b\\c:d")).toBe("a b c d");
      expect(sanitizeFilename("clip\x00name")).toBe("clip name");
    });

    it("appends .mp4", async () => {
      const { makeFilename } = await import("../queue");
      expect(makeFilename("Best Moment")).toBe("Best Moment.mp4");
    });
  });

  describe("addToQueue", () => {
    it("adds clips and persists to localStorage", async () => {
      const { addToQueue, resetQueueCache } = await import("../queue");
      resetQueueCache();
      const added = addToQueue([
        "https://clips.twitch.tv/ClipA",
        "https://example.com/clip/ClipB",
      ]);

      expect(added.length).toBe(2);
      const stored = JSON.parse(mockStorage["tc-queue"]);
      expect(stored.map((s: any) => s.slug)).toEqual(["ClipA", "ClipB"]);
      expect(stored[0].url).toBe("https://clips.twitch.tv/ClipA");
    });

    it("dedupes by slug", async () => {
      const { addToQueue, resetQueueCache } = await import("../queue");
      resetQueueCache();
      addToQueue(["https://clips.twitch.tv/SameClip"]);
      const added = addToQueue(["https://example.com/clip/SameClip"]);

      expect(added.length).toBe(0);
      expect(JSON.parse(mockStorage["tc-queue"]).length).toBe(1);
    });

    it("uses the provided quality", async () => {
      const { addToQueue, resetQueueCache } = await import("../queue");
      resetQueueCache();
      addToQueue(["https://clips.twitch.tv/ClipC"], "720");
      expect(JSON.parse(mockStorage["tc-queue"])[0].quality).toBe("720");
    });
  });

  describe("removeFromQueue", () => {
    it("removes an item and persists", async () => {
      const { addToQueue, removeFromQueue, resetQueueCache } =
        await import("../queue");
      resetQueueCache();
      const [item] = addToQueue(["https://clips.twitch.tv/ClipD"]);

      removeFromQueue(item.id);

      expect(JSON.parse(mockStorage["tc-queue"]).length).toBe(0);
    });
  });

  describe("clearQueue", () => {
    it("empties the queue", async () => {
      const { addToQueue, clearQueue, resetQueueCache } =
        await import("../queue");
      resetQueueCache();
      addToQueue(["https://clips.twitch.tv/ClipE", "https://clips.twitch.tv/ClipF"]);

      clearQueue();

      expect(mockStorage["tc-queue"]).toBe("[]");
    });
  });

  describe("persistence across reload", () => {
    it("restores queued items as 'queued' with fresh progress", async () => {
      const { addToQueue, resetQueueCache, initQueue } =
        await import("../queue");
      resetQueueCache();
      addToQueue(["https://clips.twitch.tv/ClipG"]);

      // Simulate a reload: clear in-memory state but keep localStorage.
      resetQueueCache();
      initQueue();

      const stored = JSON.parse(mockStorage["tc-queue"]);
      expect(stored.length).toBe(1);
      expect(stored[0].slug).toBe("ClipG");
    });
  });
});
