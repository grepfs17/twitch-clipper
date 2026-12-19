import { describe, it, expect } from "vitest";
import { __testing } from "../clips";
import type { TwitchClip } from "../types";

const makeClip = (created_at: string) => ({ created_at }) as TwitchClip;

describe("filterByYear", () => {
  it("keeps only clips from the selected year", () => {
    const clips = [
      makeClip("2023-06-15T12:00:00Z"),
      makeClip("2024-01-20T12:00:00Z"),
      makeClip("2023-11-02T12:00:00Z"),
    ];

    const result = __testing.filterByYear(clips, "2023");

    expect(result).toHaveLength(2);
    expect(result.every((c) => c.created_at.startsWith("2023"))).toBe(true);
  });

  it("ignores clips with invalid dates", () => {
    const clips = [makeClip("not-a-date"), makeClip("2024-03-10T12:00:00Z")];

    expect(__testing.filterByYear(clips, "2024")).toHaveLength(1);
    expect(__testing.filterByYear(clips, "NaN")).toHaveLength(0);
  });
});
