import { describe, expect, it, vi } from "vitest";
import { ErrorState } from "@locations/web/components/ui/states";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

describe("ErrorState", () => {
  it("calls onRetry when Try again is clicked", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderWithProviders(
      <ErrorState title="Load failed" message="Network error" onRetry={onRetry} />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Load failed");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
