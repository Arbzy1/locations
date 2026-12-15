#!/usr/bin/env node
/**
 * Fail if a tracked file is over 1 MB and is not on the allow-list.
 * Git keeps every version of a file forever, so a large one slows every clone for good.
 *
 *   npm run check:file-size
 */
import { execFileSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const LIMIT_BYTES = 1024 * 1024;

/** A path ending in "/" allows the whole folder. Every entry needs a reason. */
export const ALLOWED = [
  { path: "data/sample-location-history.json", reason: "made-up sample export for the demo and tests" },
  { path: "apps/web/public/assets/rail/", reason: "generated rail tiles that the app serves" },
  { path: "brag-output/brag.mp4", reason: "already in git history; keeping it is a separate decision" },
];

/** @param {{ path: string, bytes: number }[]} files */
export function findOversized(files, allowed = ALLOWED, limit = LIMIT_BYTES) {
  return files.filter(
    ({ path, bytes }) =>
      bytes > limit &&
      !allowed.some((a) => (a.path.endsWith("/") ? path.startsWith(a.path) : path === a.path)),
  );
}

function trackedFiles(root) {
  const out = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out
    .split("\0")
    .filter(Boolean)
    .flatMap((path) => {
      // Deleted in the working tree but not committed yet.
      const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
      return stat?.isFile() ? [{ path, bytes: stat.size }] : [];
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const tooBig = findOversized(trackedFiles(root));
  if (tooBig.length > 0) {
    console.error("check:file-size failed. These files are over 1 MB:\n");
    for (const { path, bytes } of tooBig) console.error(`  ${path} (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
    console.error("\nShrink or leave the file out, or add it to ALLOWED in scripts/check-file-size.mjs with a reason.");
    process.exit(1);
  }
  console.log("check:file-size ok");
}
