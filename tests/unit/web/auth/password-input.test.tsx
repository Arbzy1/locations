import { describe, expect, it } from "vitest";
import PasswordInput from "@locations/web/components/auth/PasswordInput";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

describe("PasswordInput", () => {
  it("toggles between password and text when show/hide is clicked", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <PasswordInput title="Account password" defaultValue="secret" />,
    );

    const input = screen.getByTitle("Account password");
    expect(input).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute("title", "Hide password");
  });
});
