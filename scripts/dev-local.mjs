#!/usr/bin/env node
/**
 * The whole app on this computer, with no Neon or Cloudflare account and no .env files:
 * Postgres in Docker, every migration, the demo data, the Worker and Vite.
 *
 *   npm run dev:local               start everything (stop the app with Ctrl+C)
 *   npm run dev:local -- --no-web   only the database and the Worker, for tests
 *   npm run dev:local -- --stop     stop the database and delete its data
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ensureWebDist } from "./ensure-web-dist.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dbDir = join(root, "scripts", "ci-db");

/** KEY=value lines, as printed by up.sh and create-demo. */
export function readPairs(text) {
  return Object.fromEntries([...text.matchAll(/^([A-Z_]+)=(.*?)\r?$/gm)].map((m) => [m[1], m[2]]));
}

/** Refuses anything but the Docker database: .env on some machines points at production. */
export function assertLocalDatabase(url) {
  const host = URL.canParse(url ?? "") ? new URL(url).hostname : "";
  if (host !== "db.localtest.me") throw new Error("dev:local only uses its own Docker database.");
  return url;
}

/**
 * Stripe test-mode billing for the e2e spec (tests/e2e/50-billing.spec.ts).
 * Only the STRIPE_TEST_* names are read, so a live key sitting in the shell
 * under STRIPE_SECRET_KEY can never reach the local Worker, and a key that
 * is not test-mode is refused outright. Returns worker env-file lines.
 */
export function stripeTestEnvLines(env = process.env) {
  const key = env.STRIPE_TEST_SECRET_KEY?.trim() ?? "";
  if (!key) return "";
  if (!key.startsWith("sk_test_")) {
    throw new Error("STRIPE_TEST_SECRET_KEY must be a Stripe test-mode key (sk_test_...). Refusing to start.");
  }
  const lines = [`STRIPE_SECRET_KEY=${key}`];
  const webhook = env.STRIPE_TEST_WEBHOOK_SECRET?.trim();
  if (webhook) lines.push(`STRIPE_WEBHOOK_SECRET=${webhook}`);
  const price = env.STRIPE_TEST_PRICE_MONTHLY?.trim();
  if (price) lines.push(`STRIPE_PRICE_MONTHLY=${price}`);
  return `${lines.join("\n")}\n`;
}

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

/** Git's bash on Windows: a bare `bash` there can be WSL, which sees other files. */
function bashPath() {
  if (process.platform !== "win32") return "bash";
  const git = spawnSync("where", ["git"], { encoding: "utf8" }).stdout?.split(/\r?\n/)[0] ?? "";
  const found = [resolve(git, "../../bin/bash.exe"), "C:/Program Files/Git/bin/bash.exe"].find((p) => existsSync(p));
  return found ?? fail("Git for Windows is needed: https://git-scm.com/download/win");
}

function run(command, args, env = process.env, shell = false) {
  const res = spawnSync(command, args, { cwd: root, env, shell, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (res.status !== 0) {
    if (res.stdout) console.error(res.stdout);
    fail(`This step failed: ${command} ${args.join(" ")}\nSee "Troubleshooting" in docs/engineering/local-setup.md.`);
  }
  return res.stdout;
}

function main() {
  if (spawnSync("docker", ["compose", "version"], { stdio: "ignore" }).status !== 0) {
    fail("Docker is needed, and isn't running or installed: https://docs.docker.com/get-started/get-docker/");
  }
  if (process.argv.includes("--stop")) {
    run("docker", ["compose", "--project-directory", dbDir, "down", "--volumes"]);
    console.log("Stopped. The local database and its data are gone.");
    return;
  }

  console.log("Starting the database (the first time downloads about 1 GB)...");
  const db = readPairs(run(bashPath(), [join(dbDir, "up.sh").replaceAll("\\", "/")]));
  const env = {
    ...process.env,
    NODE_EXTRA_CA_CERTS: db.NODE_EXTRA_CA_CERTS,
    DATABASE_URL: assertLocalDatabase(db.CI_DB_OWNER_URL),
  };
  console.log("Adding the demo...");
  const demo = readPairs(run("npm", ["run", "auth:create-demo"], env, true));
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${demo.DEMO_PASSWORD}`);
  run("npm", ["run", "db:import-demo"], env, true);

  // With --env-file, Wrangler ignores .dev.vars, which may hold a real database.
  let stripeLines = "";
  try {
    stripeLines = stripeTestEnvLines();
  } catch (err) {
    fail(err.message);
  }
  const secrets = mkdtempSync(join(tmpdir(), "locations-dev-"));
  const envFile = join(secrets, "worker.env");
  writeFileSync(
    envFile,
    `DATABASE_URL=${assertLocalDatabase(db.CI_DB_APP_URL)}\nBETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\n${stripeLines}`,
    { mode: 0o600 },
  );
  ensureWebDist();
  // The Worker gets the app's role from the file above, never the owner's address.
  const { DATABASE_URL: _owner, ...workerEnv } = env;
  const children = [
    spawn(
      process.execPath,
      [
        join(root, "node_modules", "wrangler", "bin", "wrangler.js"),
        ...["dev", "--port", "8787", "--env-file", envFile],
        ...["--var", `DEMO_EMAIL:${demo.DEMO_EMAIL}`, "--var", `DEMO_PASSWORD:${demo.DEMO_PASSWORD}`],
      ],
      { cwd: root, env: workerEnv, stdio: "inherit" },
    ),
  ];
  if (!process.argv.includes("--no-web")) {
    children.push(
      spawn(process.execPath, [join(root, "node_modules", "vite", "bin", "vite.js")], {
        cwd: join(root, "apps", "web"),
        env: workerEnv,
        stdio: "inherit",
      }),
    );
    console.log("\nOpen http://localhost:5173 and choose Try the demo. Press Ctrl+C to stop.\n");
  }
  const stop = () => {
    for (const child of children) child.kill();
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
  for (const child of children) child.on("exit", stop);
  process.on("exit", () => rmSync(secrets, { recursive: true, force: true }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
