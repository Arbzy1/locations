import { beforeEach, describe, expect, it, vi } from "vitest";
import PricingPage from "@locations/web/components/marketing/PricingPage";
import { renderWithProviders, screen } from "@tests/helpers/render";

let billingConfigured = false;
vi.mock("@locations/web/hooks/useApi", async (original) => ({
  ...(await original<object>()),
  usePublicConfig: () => ({ data: { billingConfigured } }),
}));

describe("PricingPage", () => {
  beforeEach(() => {
    billingConfigured = false;
  });

  it("never says importing needs a plan, because the free tier includes it", () => {
    billingConfigured = true;
    const { container } = renderWithProviders(<PricingPage />);
    expect(screen.getByText(/Free covers one Timeline import/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/unlocks Timeline imports|trial/i);
  });

  it("says nothing needs a subscription while billing is off", () => {
    renderWithProviders(<PricingPage />);
    expect(screen.getByText(/nothing here needs a subscription/)).toBeInTheDocument();
  });
});
