import { beforeEach, describe, expect, it, vi } from "vitest";
import { offerUpdate } from "@locations/web/lib/app-update";

const toast = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast }));

function waitingWorker(build: string) {
  const sent: unknown[] = [];
  const postMessage = (message: unknown, ports?: MessagePort[]) => {
    sent.push(message);
    if (message === "build") ports![0].postMessage(build);
  };
  return { sent, worker: { postMessage } as unknown as ServiceWorker };
}

describe("app updates", () => {
  beforeEach(() => toast.mockClear());

  it("switches quietly when the page is already the new version", async () => {
    const { sent, worker } = waitingWorker("index-b.js");
    await offerUpdate(worker, "index-b.js");
    expect(sent).toEqual(["build", "activate"]);
    expect(toast).not.toHaveBeenCalled();
  });

  it("asks first on an older page, and only switches when Refresh is pressed", async () => {
    const reload = vi.fn();
    const { sent, worker } = waitingWorker("index-b.js");
    await offerUpdate(worker, "index-a.js", reload);
    expect(sent).toEqual(["build"]);
    expect(toast).toHaveBeenCalledOnce();
    toast.mock.calls[0][1].action.onClick();
    expect(sent).toEqual(["build", "activate"]);
    expect(reload).toHaveBeenCalledOnce();
  });
});
