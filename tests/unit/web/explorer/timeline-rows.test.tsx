import { describe, expect, it, vi } from "vitest";
import Timeline from "@locations/web/components/explorer/Timeline";
import type { Activity } from "@locations/web/types";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

const walk = {
  start: "2024-01-01T10:00:00Z", end: "2024-01-01T10:20:00Z", mode: "walking",
  start_lat: 10, start_lon: 20, end_lat: 10.01, end_lon: 20.01,
  from_place: "Tea room", to_place: "Library", distance_meters: 1500, duration_minutes: 20,
  steps: [{ name: "Made Up Lane", direction: "left", distance_meters: 400 }],
} as unknown as Activity;

describe("Timeline journey rows", () => {
  it("shows the journey once, from the keyboard or by clicking anywhere in the row", async () => {
    const onActivityClick = vi.fn();
    renderWithProviders(<Timeline visits={[]} activities={[walk]} date="2024-01-01" onActivityClick={onActivityClick} />);
    const name = screen.getByRole("button", { name: "Tea room → Library" });
    name.focus();
    await userEvent.keyboard("{Enter}");
    expect(onActivityClick).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByText(/20\s?min/));
    expect(onActivityClick).toHaveBeenCalledTimes(2);
    expect(onActivityClick).toHaveBeenLastCalledWith(walk);
  });

  it("opens the road list without also showing the journey", async () => {
    const onActivityClick = vi.fn();
    renderWithProviders(<Timeline visits={[]} activities={[walk]} date="2024-01-01" onActivityClick={onActivityClick} />);
    await userEvent.click(screen.getByRole("button", { name: "1 road" }));
    expect(screen.getByText("onto Made Up Lane")).toBeInTheDocument();
    expect(onActivityClick).not.toHaveBeenCalled();
  });
});
