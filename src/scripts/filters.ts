import { elements } from "./dom";
import { allClips, getClipYear } from "./clips";

function initCustomSelect(
  triggerId: string,
  optionsId: string,
  hiddenId: string,
) {
  const trigger = document.getElementById(triggerId) as HTMLButtonElement;
  const options = document.getElementById(optionsId) as HTMLUListElement;
  const hidden = document.getElementById(hiddenId) as HTMLInputElement;
  if (!trigger || !options || !hidden) return;

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    document.querySelectorAll(".custom-select-options.open").forEach((el) => {
      if (el.id !== optionsId) el.classList.remove("open");
    });
    options.classList.toggle("open");
  });

  options.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest("li");
    if (!li || !options.contains(li) || li.dataset.value === undefined) return;
    hidden.value = li.dataset.value;
    trigger.textContent = li.textContent;
    options.classList.remove("open");
    hidden.dispatchEvent(new Event("change"));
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

export function updateYears() {
  const options = document.getElementById(
    "yearFilterOptions",
  ) as HTMLUListElement | null;
  if (!options) return;

  const years = [
    ...new Set(
      allClips
        .map((c) => getClipYear(c))
        .filter((y): y is number => y !== null),
    ),
  ].sort((a, b) => b - a);

  const currentValue = elements.yearFilter?.value || "all";
  const trigger = document.getElementById(
    "yearFilterTrigger",
  ) as HTMLButtonElement | null;

  options.innerHTML = "";
  const allItem = document.createElement("li");
  allItem.textContent = "All Years";
  allItem.dataset.value = "all";
  options.appendChild(allItem);

  for (const year of years) {
    const li = document.createElement("li");
    li.textContent = String(year);
    li.dataset.value = String(year);
    options.appendChild(li);
  }

  if (
    elements.yearFilter &&
    currentValue !== "all" &&
    !years.includes(Number(currentValue))
  ) {
    elements.yearFilter.value = "all";
    if (trigger) trigger.textContent = "All Years";
  }
}

export function resetYearFilter() {
  if (elements.yearFilter) elements.yearFilter.value = "all";
  const trigger = document.getElementById(
    "yearFilterTrigger",
  ) as HTMLButtonElement | null;
  if (trigger) trigger.textContent = "All Years";
}

export function initFilters() {
  initCustomSelect("rangeFilterTrigger", "rangeFilterOptions", "rangeFilter");
  initCustomSelect("yearFilterTrigger", "yearFilterOptions", "yearFilter");
  initCustomSelect("sortFilterTrigger", "sortFilterOptions", "sortFilter");
}
