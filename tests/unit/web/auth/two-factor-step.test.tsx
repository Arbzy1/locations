import { beforeEach, describe, expect, it, vi } from "vitest";
import TwoFactorStep from "@locations/web/components/auth/TwoFactorStep";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

const twoFactor = vi.hoisted(() => ({ verifyTotp: vi.fn(), verifyBackupCode: vi.fn() }));
vi.mock("@locations/web/lib/auth", () => ({
  authClient: { twoFactor },
  useSession: () => ({ data: null, isPending: false }),
}));

const signIn = () => screen.getByRole("button", { name: "Sign in" });

describe("TwoFactorStep", () => {
  beforeEach(() => {
    for (const verify of Object.values(twoFactor)) verify.mockReset().mockResolvedValue({ error: {} });
  });

  it("only submits once there is a code", async () => {
    renderWithProviders(<TwoFactorStep onCancel={vi.fn()} />);
    expect(signIn()).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Authenticator code"), "  ");
    expect(signIn()).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Authenticator code"), "123 456");
    expect(signIn()).toBeEnabled();
  });

  it("sends the code without spaces and shows why it was refused", async () => {
    twoFactor.verifyTotp.mockResolvedValue({ error: { message: "Invalid code" } });
    renderWithProviders(<TwoFactorStep onCancel={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Authenticator code"), "123 456");
    await userEvent.click(screen.getByRole("checkbox", { name: /Don't ask again/ }));
    await userEvent.click(signIn());
    expect(twoFactor.verifyTotp).toHaveBeenCalledWith({ code: "123456", trustDevice: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Invalid code");
    expect(signIn()).toBeEnabled();
  });

  it("switches to a backup code, clearing the old code and error", async () => {
    renderWithProviders(<TwoFactorStep onCancel={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Authenticator code"), "111111");
    await userEvent.click(signIn());
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Use a backup code" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Backup code")).toHaveValue("");
    expect(signIn()).toBeDisabled();

    await userEvent.type(screen.getByLabelText("Backup code"), "made-up-code");
    await userEvent.click(signIn());
    expect(twoFactor.verifyBackupCode).toHaveBeenCalledWith({ code: "made-up-code", trustDevice: false });
  });

  it("says so when the connection fails, and Back leaves", async () => {
    twoFactor.verifyTotp.mockRejectedValue(new Error("offline"));
    const onCancel = vi.fn();
    renderWithProviders(<TwoFactorStep onCancel={onCancel} />);
    await userEvent.type(screen.getByLabelText("Authenticator code"), "123456{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Check your connection");
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
