import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GarageView } from "@locations/web/components/brim/GarageView";
import { renderWithProviders, screen, userEvent, waitFor } from "@tests/helpers/render";

vi.mock("@locations/web/lib/auth", () => ({
  useSession: () => ({ data: { user: { id: "test-user", role: "user" } }, isPending: false, error: null }),
}));

const vehicle = {
  id: "veh-1",
  nickname: "Test car",
  propulsion: "petrol",
  kind: "car",
  is_default: true,
};

let fillPostBody: Record<string, unknown> | null;

beforeEach(() => {
  fillPostBody = null;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const path = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (path === "/api/brim/vehicles" && method === "GET") {
        return Promise.resolve(Response.json({ vehicles: [vehicle] }));
      }
      if (path === "/api/brim/fill-ups" && method === "POST") {
        fillPostBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return Promise.resolve(
          Response.json({ error: "odometer_rollback" }, { status: 400 }),
        );
      }
      if (path === "/api/brim/saved-places") return Promise.resolve(Response.json({ places: [] }));
      if (path.endsWith("/fill-ups")) return Promise.resolve(Response.json({ fillUps: [] }));
      if (path.endsWith("/calibration")) {
        return Promise.resolve(Response.json({ sampleCount: 0, confidence: "building" }));
      }
      if (path.endsWith("/compliance")) return Promise.resolve(Response.json({ zones: [] }));
      return Promise.resolve(Response.json({}));
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("GarageView fill-up form validation", () => {
  it("shows the server validation message on an odometer rollback and keeps the entry", async () => {
    const user = userEvent.setup();
    renderWithProviders(<GarageView />);

    const odo = await screen.findByLabelText("Odometer miles");
    await waitFor(() => expect(screen.getByDisplayValue("Test car")).toBeInTheDocument());
    await user.type(odo, "12000");
    await user.type(screen.getByLabelText("Litres"), "40");
    await user.type(screen.getByLabelText("Price ?"), "60");
    await user.click(screen.getByRole("button", { name: "Store fill-up" }));

    await waitFor(() => expect(fillPostBody).not.toBeNull());
    expect(fillPostBody).toMatchObject({
      vehicleId: "veh-1",
      odometerMiles: 12000,
      quantity: 40,
      unit: "litres",
      price: 6000,
    });
    await waitFor(() =>
      expect(document.getElementById("fill-error")).toHaveTextContent(
        "Odometer must increase in chronological order with your other entries.",
      ),
    );
    expect(odo).toHaveAttribute("aria-invalid", "true");
  });
});
