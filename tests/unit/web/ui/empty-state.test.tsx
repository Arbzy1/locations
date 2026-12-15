import { describe, expect, it } from "vitest";
import { EmptyState } from "@locations/web/components/ui/states";
import { renderWithProviders, screen } from "@tests/helpers/render";

describe("EmptyState", () => {
  it("shows the title and optional body copy", () => {
    renderWithProviders(
      <EmptyState title="No trips yet" body="Import a Timeline to get started." />,
    );

    expect(screen.getByText("No trips yet")).toBeInTheDocument();
    expect(screen.getByText("Import a Timeline to get started.")).toBeInTheDocument();
  });
});
