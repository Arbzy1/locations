import { toast } from "sonner";

const RELOADED_KEY = "locations-reloaded-for-update";
const RELOAD_GAP_MS = 60_000;
const CHECK_GAP_MS = 30 * 60_000;

type Store = Pick<Storage, "getItem" | "setItem">;

/** One automatic reload a minute at most, so a file that is really missing can't loop. */
export function mayReload(store: Store, now = Date.now()): boolean {
  const last = Number(store.getItem(RELOADED_KEY) ?? 0);
  if (now - last < RELOAD_GAP_MS) return false;
  store.setItem(RELOADED_KEY, String(now));
  return true;
}

/**
 * A page left open across a deploy asks for files that no longer exist when it opens a
 * new screen. Loading the page again fetches the new version.
 */
export function reloadWhenFilesAreGone(win: Window = window) {
  win.addEventListener("vite:preloadError", (event) => {
    try {
      if (!mayReload(win.sessionStorage)) return;
    } catch {
      return; // Storage is blocked: show the error screen rather than risk a loop.
    }
    event.preventDefault();
    win.location.reload();
  });
}

function buildOf(worker: ServiceWorker): Promise<string> {
  return new Promise((done) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => done(String(event.data));
    worker.postMessage("build", [channel.port2]);
  });
}

/** Reloads once the new worker is in charge, or after two seconds if the browser never says so. */
function reloadAfterSwitch() {
  const reload = () => window.location.reload();
  navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
  setTimeout(reload, 2_000);
}

/** Switches to the new worker at once if this page is already that version, otherwise asks. */
export async function offerUpdate(worker: ServiceWorker, pageBuild: string, switched = reloadAfterSwitch) {
  if ((await buildOf(worker)) === pageBuild) {
    worker.postMessage("activate");
    return;
  }
  toast("A new version is available", {
    id: "app-update",
    duration: Infinity,
    action: {
      label: "Refresh",
      onClick: () => {
        switched();
        worker.postMessage("activate");
      },
    },
  });
}

export async function startServiceWorker(pageBuild: string) {
  const registration = await navigator.serviceWorker.register("/sw.js");
  // With no worker in charge yet this is a first visit, so there is nothing to update.
  const ready = (worker: ServiceWorker) => {
    if (navigator.serviceWorker.controller) void offerUpdate(worker, pageBuild);
  };
  if (registration.waiting) ready(registration.waiting);
  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed") ready(worker);
    });
  });
  let checked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || Date.now() - checked < CHECK_GAP_MS) return;
    checked = Date.now();
    registration.update().catch(() => undefined);
  });
}
