import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import MileagePage from "../../../../apps/web/src/components/catalog/MileagePage";
import { renderWithProviders } from "../../../helpers/render";

const METRES_PER_MILE = 1609.344;

vi.mock("../../../../apps/web/src/hooks/useApi", async (actual) => ({
  ...(await actual<object>()),
  useHomeWork: () => ({ data: undefined }),
  useMileage: (year: number | null) => {
    const taxYear = year ?? 2026;
    return {
      data: {
        taxYear,
        latestTaxYear: 2026,
        journeys: [
          {
            start: `${taxYear}-05-01T08:00:00Z`,
            end: `${taxYear}-05-01T09:00:00Z`,
            date: `${taxYear}-05-01`,
            distanceMeters: 100 * METRES_PER_MILE,
            business: true,
            purpose: "Site visit",
            fromName: "Home",
            toName: "Client",
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    };
  },
}));
vi.mock("../../../../apps/web/src/lib/units", async (actual) => {
  const real = await actual<typeof import("../../../../apps/web/src/lib/units")>();
  return { ...real, useUnits: () => ({ ...real.useUnits(), isPro: true }) };
});

it("pays 55p a mile in 2026/27 and 45p when 2025/26 is picked", async () => {
  renderWithProviders(<MileagePage />);
  expect(await screen.findByText(/^55p a mile for the first 10,000/)).toBeTruthy();
  expect(screen.getAllByText("£55.00").length).toBeGreaterThan(0);

  fireEvent.change(screen.getByLabelText("Tax year"), { target: { value: "2025" } });
  expect(await screen.findByText(/^45p a mile for the first 10,000/)).toBeTruthy();
  expect(screen.getAllByText("£45.00").length).toBeGreaterThan(0);
  expect(screen.queryByText("£55.00")).toBeNull();
});
