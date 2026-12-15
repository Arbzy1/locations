import { describe, expect, it, vi } from "vitest";
import DayTable from "@locations/web/components/explorer/DayTable";
import type { Activity, Visit } from "@locations/web/types";
import { renderWithProviders, screen, userEvent, within } from "@tests/helpers/render";

const tea = {
  start: "2024-01-01T08:00:00Z", end: "2024-01-01T10:00:00Z", duration_minutes: 120,
  place_name: "Tea room", cluster: "Made Up Town", semantic_type: "Unknown",
} as unknown as Visit;
const walk = {
  start: "2024-01-01T10:00:00Z", end: "2024-01-01T10:20:00Z", duration_minutes: 20, mode: "walking",
  from_place: "Tea room", to_place: "Library", distance_meters: 1609.34,
} as unknown as Activity;
const library = { ...tea, start: "2024-01-01T11:00:00Z", end: "2024-01-01T12:00:00Z", duration_minutes: 60, place_name: "Library" };

describe("Day table", () => {
  it("lists the day in order under real headings, and shows a row on the map from the keyboard", async () => {
    const onVisitClick = vi.fn();
    const onActivityClick = vi.fn();
    const onUnknownClick = vi.fn();
    renderWithProviders(
      <DayTable
        visits={[library, tea]}
        activities={[walk]}
        date="2024-01-01"
        onVisitClick={onVisitClick}
        onActivityClick={onActivityClick}
        onUnknownClick={onUnknownClick}
      />,
    );
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Time", "Place or journey", "Duration", "Distance",
    ]);
    const names = screen.getAllByRole("rowheader");
    expect(names.map((h) => h.textContent)).toEqual([
      "Tea roomStay", "Tea room to LibraryWalking", "Unknown movementNothing recorded", "LibraryStay",
    ]);
    const journey = names[1].closest("tr")!;
    expect(within(journey).getByText("20 min")).toBeInTheDocument();
    expect(within(journey).getByText("1.0 mi")).toBeInTheDocument();

    for (const header of names) {
      within(header).getByRole("button").focus();
      await userEvent.keyboard("{Enter}");
    }
    expect(onVisitClick.mock.calls).toEqual([[tea], [library]]);
    expect(onActivityClick).toHaveBeenCalledExactlyOnceWith(walk);
    expect(onUnknownClick).toHaveBeenCalledExactlyOnceWith(null, walk.end);
  });
});
