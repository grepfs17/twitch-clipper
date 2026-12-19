import { describe, it, expect, beforeEach, vi } from "vitest";
import { resetElements } from "../dom";
import { setAllClips } from "../clips";
import { initFilters, updateYears, resetYearFilter } from "../filters";
import type { TwitchClip } from "../types";

const makeClip = (created_at: string) => ({ created_at }) as TwitchClip;

function setupDom() {
  document.body.innerHTML = `
    <button id="rangeFilterTrigger">All Time</button>
    <input type="hidden" id="rangeFilter" value="all" />
    <ul id="rangeFilterOptions"><li data-value="all">All Time</li></ul>
    <button id="yearFilterTrigger">All Years</button>
    <input type="hidden" id="yearFilter" value="all" />
    <ul id="yearFilterOptions"><li data-value="all">All Years</li></ul>
    <button id="sortFilterTrigger">Most Views</button>
    <input type="hidden" id="sortFilter" value="views" />
    <ul id="sortFilterOptions"><li data-value="views">Most Views</li></ul>
  `;
  resetElements();
}

describe("year filter", () => {
  beforeEach(() => {
    setupDom();
    setAllClips([]);
  });

  it("builds a descending deduplicated list of years present in clips", () => {
    setAllClips([
      makeClip("2021-05-01T12:00:00Z"),
      makeClip("2024-02-01T12:00:00Z"),
      makeClip("2021-08-01T12:00:00Z"),
    ]);
    updateYears();

    const items = [
      ...document.querySelectorAll<HTMLLIElement>("#yearFilterOptions li"),
    ];
    expect(items.map((li) => li.textContent)).toEqual([
      "All Years",
      "2024",
      "2021",
    ]);
    expect(items.map((li) => li.dataset.value)).toEqual(["all", "2024", "2021"]);
  });

  it("keeps a selected year that is still available", () => {
    const hidden = document.getElementById("yearFilter") as HTMLInputElement;
    hidden.value = "2021";
    setAllClips([
      makeClip("2021-05-01T12:00:00Z"),
      makeClip("2024-02-01T12:00:00Z"),
    ]);
    updateYears();
    expect(hidden.value).toBe("2021");
  });

  it("resets selection when the selected year disappears", () => {
    const hidden = document.getElementById("yearFilter") as HTMLInputElement;
    hidden.value = "2019";
    const trigger = document.getElementById(
      "yearFilterTrigger",
    ) as HTMLButtonElement;
    trigger.textContent = "2019";

    setAllClips([makeClip("2024-02-01T12:00:00Z")]);
    updateYears();

    expect(hidden.value).toBe("all");
    expect(trigger.textContent).toBe("All Years");
  });

  it("handles clicks on dynamically rebuilt options and fires change", () => {
    initFilters();
    setAllClips([makeClip("2024-02-01T12:00:00Z")]);
    updateYears();

    const hidden = document.getElementById("yearFilter") as HTMLInputElement;
    const onChange = vi.fn();
    hidden.addEventListener("change", onChange);

    const option = document.querySelector(
      '#yearFilterOptions li[data-value="2024"]',
    ) as HTMLLIElement;
    option.click();

    expect(hidden.value).toBe("2024");
    expect(
      document.getElementById("yearFilterTrigger")!.textContent,
    ).toBe("2024");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("resetYearFilter restores All Years", () => {
    const hidden = document.getElementById("yearFilter") as HTMLInputElement;
    hidden.value = "2024";
    const trigger = document.getElementById(
      "yearFilterTrigger",
    ) as HTMLButtonElement;
    trigger.textContent = "2024";

    resetYearFilter();

    expect(hidden.value).toBe("all");
    expect(trigger.textContent).toBe("All Years");
  });
});
