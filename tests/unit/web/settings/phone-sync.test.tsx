import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPhoneSync from "@locations/web/components/settings/SettingsPhoneSync";
import { renderWithProviders, screen, userEvent, waitFor } from "@tests/helpers/render";

vi.mock("@locations/web/lib/auth", () => ({
  useSession: () => ({ data: { user: { id: "test-user" } }, isPending: false, error: null }),
}));

const on = {
  enabled: true,
  status: {
    token: { createdAt: 1, device: "Test phone" },
    lastReceivedAt: null,
    today: { day: "2024-03-01", requests: 0, points: 0, dropped: 0, rejected: 0, unsupported: 0 },
    pending: { points: 5, batches: 1, oldest: 1, newest: 2 },
    caps: { requests: 1000, points: 10000 },
  },
};

const onMessage = vi.fn();
const onError = vi.fn();
let statusReply: () => Response;
let changes: string[];

beforeEach(() => {
  vi.clearAllMocks();
  changes = [];
  statusReply = () => Response.json(on);
  vi.stubGlobal("confirm", () => {
    throw new Error("window.confirm must not be used");
  });
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      if (init?.method) {
        changes.push(`${init.method} ${input}`);
        return Promise.resolve(Response.json({ token: "fake-token" }));
      }
      return Promise.resolve(input === "/api/live/status" ? statusReply() : Response.json({}));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = () => renderWithProviders(<SettingsPhoneSync onMessage={onMessage} onError={onError} />);

describe("Phone sync confirmations", () => {
  it.each([
    { trigger: "Make a new token", dialog: "Make a new token?", action: "Make a new token", sends: "POST /api/live/token" },
    { trigger: "Turn off", dialog: "Turn off phone sync?", action: "Turn off", sends: "DELETE /api/live/token" },
    {
      trigger: "Turn off and delete waiting points",
      dialog: "Turn off and delete waiting points?",
      action: "Turn off and delete",
      sends: "DELETE /api/live/token?wipe=1",
    },
  ])("$dialog asks first, and only acts on yes", async ({ trigger, dialog, action, sends }) => {
    const user = userEvent.setup();
    show();
    const button = await screen.findByRole("button", { name: trigger });

    await user.click(button);
    const box = await screen.findByRole("alertdialog", { name: dialog });
    expect(box).toContainElement(document.activeElement as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(changes).toEqual([]);
    expect(button).toHaveFocus();

    await user.click(button);
    await user.click(screen.getByRole("button", { name: action }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(changes).toEqual([sends]);
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(button).toHaveFocus();
  });

  it("does not ask before the first token", async () => {
    statusReply = () => Response.json({ ...on, status: { ...on.status, token: null } });
    show();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Turn on phone sync" }));
    expect(await screen.findByText("fake-token")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("says when the status fails, instead of coming soon", async () => {
    statusReply = () => new Response("{}", { status: 500 });
    show();
    expect(await screen.findByText("Phone sync did not load.")).toBeInTheDocument();
    expect(screen.queryByText(/coming soon/)).not.toBeInTheDocument();
  });
});
