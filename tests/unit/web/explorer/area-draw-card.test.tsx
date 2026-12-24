import { describe, expect, it, vi } from "vitest";
import { AreaDrawCard } from "@locations/web/components/explorer/AreaDrawCard";
import type { DrawnAreaStats } from "@locations/web/lib/explorer/area-draw";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

const stats: DrawnAreaStats = {
  visits: 5,
  days: 3,
  minutes: 130,
  firstDate: "2024-01-02",
  lastDate: "2024-03-04",
  dates: ["2024-01-02", "2024-02-01", "2024-03-04"],
};

describe("AreaDrawCard", () => {
  it("creates a circle from keyboard-friendly centre and radius fields", async () => {
    const onAreaChange = vi.fn();
    const onModeChange = vi.fn();
    renderWithProviders(
      <AreaDrawCard
        area={null}
        mode={null}
        stats={null}
        suggestedCenter={{ lat: 10, lon: 20 }}
        onAreaChange={onAreaChange}
        onModeChange={onModeChange}
      />,
    );
    const lat = screen.getByTitle("Area centre latitude in degrees");
    await userEvent.clear(lat);
    await userEvent.type(lat, "95");
    await userEvent.click(screen.getByTitle("Show stats for this centre and radius"));
    expect(onAreaChange).not.toHaveBeenCalled();
    expect(screen.getByText(/Enter a latitude from -90 to 90/)).toBeInTheDocument();

    await userEvent.clear(lat);
    await userEvent.type(lat, "10");
    await userEvent.click(screen.getByTitle("Show stats for this centre and radius"));
    expect(onAreaChange).toHaveBeenCalledTimes(1);
    const selected = onAreaChange.mock.calls[0]?.[0];
    expect(selected).toMatchObject({ kind: "circle", center: { lat: 10, lon: 20 } });
    expect(selected.radiusMeters).toBeGreaterThan(0);
    expect(onModeChange).toHaveBeenCalledWith(null);
  });

  it("shows visits, days, time, first/last dates and links to matching days", () => {
    renderWithProviders(
      <AreaDrawCard
        area={{ kind: "circle", center: { lat: 10, lon: 20 }, radiusMeters: 500 }}
        mode={null}
        stats={stats}
        onAreaChange={vi.fn()}
        onModeChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Visits").parentElement).toHaveTextContent("5");
    expect(screen.getByText("Days").parentElement).toHaveTextContent("3");
    expect(screen.getByText("Time").parentElement).toHaveTextContent("2h 10m");
    expect(screen.getByText("First visit").parentElement).toHaveTextContent("Tue, 2 Jan 2024");
    expect(screen.getByText("Last visit").parentElement).toHaveTextContent("Mon, 4 Mar 2024");
    expect(screen.getByRole("link", { name: "4 Mar 2024" })).toHaveAttribute("href", "/day/2024-03-04");
  });

  it("starts and clears drawing modes", async () => {
    const onAreaChange = vi.fn();
    const onModeChange = vi.fn();
    renderWithProviders(
      <AreaDrawCard
        area={{ kind: "circle", center: { lat: 10, lon: 20 }, radiusMeters: 500 }}
        mode={null}
        stats={stats}
        onAreaChange={onAreaChange}
        onModeChange={onModeChange}
      />,
    );
    await userEvent.click(screen.getByTitle("Draw a polygon on the map"));
    expect(onModeChange).toHaveBeenCalledWith("polygon");
    await userEvent.click(screen.getByTitle("Clear the drawn area and its stats"));
    expect(onAreaChange).toHaveBeenCalledWith(null);
    expect(onModeChange).toHaveBeenLastCalledWith(null);
  });
});
