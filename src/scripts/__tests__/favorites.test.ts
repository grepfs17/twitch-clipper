import { describe, it, expect, vi, beforeEach } from "vitest";
import { elements } from "../dom";
import type { FavoriteClip } from "../favorites";

vi.mock("../dom", () => ({
  elements: {
    favoritesModal: null,
    favoritesBtn: null,
    favoritesCloseBtn: null,
    favoritesGrid: null,
    favoritesCount: null,
    favoritesEmpty: null,
  },
}));

describe("favorites", () => {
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
    elements.favoritesCount = { textContent: "" } as any;
  });

  describe("isFavorite", () => {
    it("returns false when no favorites stored", async () => {
      const { isFavorite, resetFavoritesCache } = await import("../favorites");
      resetFavoritesCache();
      expect(isFavorite("https://twitch.tv/clip/1")).toBe(false);
    });

    it("returns true when clip url is in favorites", async () => {
      const { isFavorite, resetFavoritesCache } = await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/TestClip",
        channel: "TestChannel",
        game: "TestGame",
        title: "Test Title",
      };
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      expect(isFavorite("https://twitch.tv/clip/TestClip")).toBe(true);
    });

    it("returns false when clip url is not in favorites", async () => {
      const { isFavorite, resetFavoritesCache } = await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/OtherClip",
        channel: "TestChannel",
        game: "TestGame",
        title: "Test Title",
      };
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      expect(isFavorite("https://twitch.tv/clip/NonExistent")).toBe(false);
    });
  });

  describe("toggleFavorite", () => {
    it("adds clip when not in favorites", async () => {
      const { toggleFavorite, isFavorite, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/NewClip",
        channel: "Channel",
        game: "Game",
        title: "New Clip",
      };

      toggleFavorite(clip);

      expect(isFavorite("https://twitch.tv/clip/NewClip")).toBe(true);
      expect(mockStorage["tc-favorites"]).toContain("NewClip");
    });

    it("removes clip when already in favorites", async () => {
      const { toggleFavorite, isFavorite, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/ExistingClip",
        channel: "Channel",
        game: "Game",
        title: "Existing Clip",
      };
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      toggleFavorite(clip);

      expect(isFavorite("https://twitch.tv/clip/ExistingClip")).toBe(false);
    });

    it("does not duplicate existing clip", async () => {
      const { toggleFavorite, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/DupClip",
        channel: "Channel",
        game: "Game",
        title: "Dup Clip",
      };
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      toggleFavorite(clip);
      toggleFavorite(clip);

      const stored = JSON.parse(mockStorage["tc-favorites"]);
      expect(
        stored.filter((f: FavoriteClip) => f.url === clip.url).length,
      ).toBe(1);
    });
  });

  describe("updateButtonCount", () => {
    it("updates favoritesCount text content", async () => {
      const { updateButtonCount, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/CountClip",
        channel: "Channel",
        game: "Game",
        title: "Count Clip",
      };
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      updateButtonCount();

      expect(elements.favoritesCount!.textContent).toBe("1");
    });

    it("shows 0 when no favorites", async () => {
      const { updateButtonCount, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      updateButtonCount();

      expect(elements.favoritesCount!.textContent).toBe("0");
    });
  });

  describe("escapeHtml", () => {
    it("escapes HTML special characters", async () => {
      const { escapeHtml } = await import("../favorites");
      expect(escapeHtml("<script>&")).toBe("&lt;script&gt;&amp;");
      expect(escapeHtml('"quotes"')).toBe("&quot;quotes&quot;");
    });
  });

  describe("tags", () => {
    it("normalizes and parses comma-separated tags", async () => {
      const { normalizeTag, parseTagInput } = await import("../favorites");
      expect(normalizeTag("  #Funny   Stuff  ")).toBe("funny stuff");
      expect(parseTagInput("funny, #Epic, funny, ,")).toEqual([
        "funny",
        "epic",
      ]);
    });

    it("adds unique normalized tags to a favorite and persists them", async () => {
      const { addTagsToFavorite, getFavoriteTags, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/TagClip",
        channel: "Channel",
        game: "Game",
        title: "Tag Clip",
      };
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      addTagsToFavorite(clip.url, "Funny, #epic, funny");

      const stored = JSON.parse(mockStorage["tc-favorites"]) as FavoriteClip[];
      expect(stored[0].tags).toEqual(["funny", "epic"]);
      expect(getFavoriteTags()).toEqual(["epic", "funny"]);
    });

    it("removes a tag and omits the tags field when none remain", async () => {
      const { removeTagFromFavorite, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      const clip: FavoriteClip = {
        url: "https://twitch.tv/clip/TagClip",
        channel: "Channel",
        game: "Game",
        title: "Tag Clip",
        tags: ["funny", "epic"],
      };
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      removeTagFromFavorite(clip.url, "funny");
      let stored = JSON.parse(mockStorage["tc-favorites"]) as FavoriteClip[];
      expect(stored[0].tags).toEqual(["epic"]);

      removeTagFromFavorite(clip.url, "epic");
      stored = JSON.parse(mockStorage["tc-favorites"]) as FavoriteClip[];
      expect(stored[0].tags).toBeUndefined();
    });

    it("renders favorite clips grouped by tag when sorted by tag", async () => {
      const { initFavorites, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      document.body.innerHTML = `
        <select id="favoritesSort"><option value="tag" selected>Tag</option></select>
        <div id="favoritesToolbar"></div>
        <div id="favoritesGrid"></div>
        <div id="favoritesEmpty"></div>
      `;
      mockStorage["tc-favorites"] = JSON.stringify([
        {
          url: "https://twitch.tv/clip/A",
          channel: "Alpha",
          game: "Game",
          title: "Clip A",
          tags: ["funny"],
        },
        {
          url: "https://twitch.tv/clip/B",
          channel: "Beta",
          game: "Game",
          title: "Clip B",
          tags: ["epic", "funny"],
        },
        {
          url: "https://twitch.tv/clip/C",
          channel: "Gamma",
          game: "Game",
          title: "Clip C",
        },
      ]);

      initFavorites();

      const groups = [
        ...document.querySelectorAll<HTMLElement>(".fav-tag-group"),
      ];
      expect(groups.map((g) => g.dataset.tag)).toEqual([
        "epic",
        "funny",
        "untagged",
      ]);
      expect(
        document.querySelectorAll('[data-tag="funny"] .fav-clip'),
      ).toHaveLength(2);
    });
  });

  describe("export / import", () => {
    const clip: FavoriteClip = {
      url: "https://twitch.tv/clip/ExportClip",
      channel: "Channel",
      game: "Game",
      title: "Export Clip",
      tags: ["funny"],
    };

    it("serializes favorites with export metadata", async () => {
      const { serializeFavoritesExport, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      const parsed = JSON.parse(serializeFavoritesExport());
      expect(parsed.app).toBe("twitch-clip-explorer");
      expect(parsed.version).toBe(1);
      expect(typeof parsed.exportedAt).toBe("string");
      expect(parsed.favorites).toEqual([clip]);
    });

    it("parses exported files and raw favorite arrays", async () => {
      const { parseFavoritesImport } = await import("../favorites");

      const exported = parseFavoritesImport(
        JSON.stringify({
          favorites: [
            {
              url: "https://twitch.tv/clip/A",
              channel: "Alpha",
              game: "Game",
              title: "Clip A",
              tags: [" #Funny ", "FUNNY", 42],
            },
            { title: "Missing URL" },
          ],
        }),
      );
      expect(exported).toEqual([
        {
          url: "https://twitch.tv/clip/A",
          channel: "Alpha",
          game: "Game",
          title: "Clip A",
          tags: ["funny"],
        },
      ]);

      expect(
        parseFavoritesImport(
          JSON.stringify([
            {
              url: "https://twitch.tv/clip/B",
              channel: "Beta",
              game: "Game",
              title: "Clip B",
            },
          ]),
        ),
      ).toHaveLength(1);
    });

    it("rejects invalid import files", async () => {
      const { parseFavoritesImport } = await import("../favorites");
      expect(() => parseFavoritesImport("not json")).toThrow(
        "not valid JSON",
      );
      expect(() => parseFavoritesImport(JSON.stringify({ foo: [] }))).toThrow(
        "favorites list",
      );
    });

    it("merges imported favorites without duplicating URLs", async () => {
      const { importFavoritesJson, resetFavoritesCache } =
        await import("../favorites");
      resetFavoritesCache();
      mockStorage["tc-favorites"] = JSON.stringify([clip]);

      const result = importFavoritesJson(
        JSON.stringify({
          favorites: [
            {
              url: clip.url,
              channel: "Channel",
              game: "Game",
              title: "Export Clip",
              tags: ["Epic"],
            },
            {
              url: "https://twitch.tv/clip/NewClip",
              channel: "Other",
              game: "Game",
              title: "New Clip",
              tags: ["new"],
            },
          ],
        }),
      );

      expect(result).toEqual({ added: 1, merged: 1 });
      const stored = JSON.parse(
        mockStorage["tc-favorites"],
      ) as FavoriteClip[];
      expect(stored.map((f) => f.url)).toEqual([
        clip.url,
        "https://twitch.tv/clip/NewClip",
      ]);
      expect(stored[0].tags).toEqual(["funny", "epic"]);
      expect(stored[1].tags).toEqual(["new"]);
    });
  });
});
