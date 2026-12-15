import { toast } from "sonner";

const CHECK_GAP_MS = 30 * 60_000;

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
