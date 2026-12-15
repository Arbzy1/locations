import { describe, expect, it, vi } from "vitest";
import { ErrorState, InlineNote } from "@locations/web/components/ui/states";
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

describe("InlineNote", () => {
  it("announces an error, with an icon beside the words", () => {
    renderWithProviders(<InlineNote>Wrong password</InlineNote>);
    const note = screen.getByRole("alert");
    expect(note).toHaveTextContent("Wrong password");
    expect(note).toHaveClass("text-destructive");
    expect(note.querySelector("svg")).not.toBeNull();
  });

  it("does not announce warnings or past failures", () => {
    renderWithProviders(
      <>
        <InlineNote tone="warning">Prices are old</InlineNote>
        <InlineNote live={false}>Import failed</InlineNote>
      </>,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Prices are old").parentElement).toHaveClass("text-warning");
  });
});
