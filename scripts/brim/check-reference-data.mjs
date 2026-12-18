#!/usr/bin/env node
/**
 * Inspect Journey cost (Brim) reference files, validate verified_on dates,
 * optionally compare against public official source URLs, and render a Markdown report.
 *
 * Usage:
 *   node scripts/brim/check-reference-data.mjs [--today=YYYY-MM-DD] [--fetch]
 *     [--out=docs/architecture/brim-reference-report.md]
 *     [--summary-json=reports/brim-check-summary.json]
 *     [--fail-on-findings]
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_AGE_DAYS = 180;
export const HMRC_AMAP_SOURCE_URL =
  "https://www.gov.uk/government/publications/rates-and-allowances-travel-mileage-and-fuel-allowances/travel-mileage-and-fuel-allowances-rates-for-vehicles";
export const USER_AGENT = "Locations-BrimReferenceCheck/1.0 (https://github.com/Arbzy1/locations)";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_FETCH_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Return true when value is a valid YYYY-MM-DD calendar date.
 * @param {unknown} value
 * @returns {value is string}
 */
export function isIsoDate(value) {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) return false;
  return new Date(ms).toISOString().slice(0, 10) === value;
}

/**
 * Compute whole UTC days between two YYYY-MM-DD dates.
 * @param {string} fromDate
 * @param {string} toDate
 * @returns {number}
 */
export function daysBetween(fromDate, toDate) {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.floor((b - a) / 86_400_000);
}

/**
 * Format a numeric value or class map from a GeoJSON scheme into a compact summary string.
 * @param {Record<string, unknown>} props
 * @returns {string}
 */
function formatSchemeCharge(props) {
  if (props.is_restriction === true) return "restriction (LEZ)";
  if (typeof props.charge_pence === "number") return `${props.charge_pence}p`;
  if (props.charge_pence_by_class && typeof props.charge_pence_by_class === "object") {
    const entries = Object.entries(props.charge_pence_by_class).map(([k, v]) => `${k}:${v}p`);
    if (typeof props.offpeak_charge_pence_by_class === "object" && props.offpeak_charge_pence_by_class) {
      const off = Object.entries(props.offpeak_charge_pence_by_class).map(
        ([k, v]) => `${k}:${v}p`,
      );
      return `peak(${entries.join(",")}) offpeak(${off.join(",")})`;
    }
    return entries.join(",");
  }
  return "unspecified";
}

/**
 * Read GeoJSON reference entries from a directory under data/brim.
 * @param {string} rootDir
 * @param {string} relDir
 * @param {"zone" | "toll"} kind
 */
async function collectGeoJsonEntries(rootDir, relDir, kind) {
  const absDir = path.join(rootDir, relDir);
  const names = (await readdir(absDir).catch(() => []))
    .filter((n) => n.endsWith(".geojson"))
    .sort();
  const entries = [];
  for (const name of names) {
    const file = `${relDir}/${name}`;
    const raw = JSON.parse(await readFile(path.join(absDir, name), "utf8"));
    const features = raw.type === "FeatureCollection" ? raw.features : [raw];
    for (const feature of features) {
      const props = feature?.properties ?? {};
      entries.push({
        kind,
        file,
        item: String(props.id ?? name),
        name: String(props.name ?? props.id ?? name),
        sourceUrl: typeof props.source_url === "string" ? props.source_url : "",
        verifiedOn: typeof props.verified_on === "string" ? props.verified_on : null,
        datasetVersion:
          typeof props.dataset_version === "string" ? props.dataset_version : null,
        summaryValue: formatSchemeCharge(props),
      });
    }
  }
  return entries;
}

/**
 * Collect all Journey cost reference data entries in the repository.
 * @param {string} rootDir
 */
export async function collectReferenceEntries(rootDir) {
  const zones = await collectGeoJsonEntries(rootDir, "data/brim/zones", "zone");
  const tolls = await collectGeoJsonEntries(rootDir, "data/brim/tolls", "toll");

  const tariffsFile = "data/brim/tariffs/networks.json";
  const tariffsRaw = JSON.parse(await readFile(path.join(rootDir, tariffsFile), "utf8"));
  const tariffs = [];
  if (tariffsRaw.fallbacks?.home) {
    tariffs.push({
      kind: "tariff",
      file: tariffsFile,
      item: "fallback:home",
      name: "Home EV fallback tariff",
      sourceUrl: tariffsRaw.fallbacks.home.source_url ?? "",
      verifiedOn: tariffsRaw.fallbacks.home.verified_on ?? tariffsRaw.verified_on ?? null,
      datasetVersion: null,
      summaryValue: `${tariffsRaw.fallbacks.home.pencePerKwh}p/kWh`,
    });
  }
  if (tariffsRaw.fallbacks?.public) {
    tariffs.push({
      kind: "tariff",
      file: tariffsFile,
      item: "fallback:public",
      name: "Public EV fallback tariff",
      sourceUrl: tariffsRaw.fallbacks.public.source_url ?? "",
      verifiedOn: tariffsRaw.fallbacks.public.verified_on ?? tariffsRaw.verified_on ?? null,
      datasetVersion: null,
      summaryValue: `${tariffsRaw.fallbacks.public.pencePerKwh}p/kWh`,
    });
  }
  for (const net of tariffsRaw.networks ?? []) {
    tariffs.push({
      kind: "tariff",
      file: tariffsFile,
      item: `${net.id}`,
      name: `${net.network} (${net.speed})`,
      sourceUrl: net.source_url ?? "",
      verifiedOn: net.verified_on ?? tariffsRaw.verified_on ?? null,
      datasetVersion: null,
      summaryValue: `${net.pencePerKwh}p/kWh`,
    });
  }

  const vcaFile = "data/brim/vca/metadata.json";
  const vcaRaw = JSON.parse(await readFile(path.join(rootDir, vcaFile), "utf8"));
  const vca = [
    {
      kind: "vca",
      file: vcaFile,
      item: "vca-metadata",
      name: "VCA car fuel dataset",
      sourceUrl: typeof vcaRaw.source_url === "string" ? vcaRaw.source_url : "",
      verifiedOn: typeof vcaRaw.verified_on === "string" ? vcaRaw.verified_on : null,
      datasetVersion:
        typeof vcaRaw.dataset_version === "string" ? vcaRaw.dataset_version : null,
      summaryValue: String(vcaRaw.dataset_version ?? "unknown"),
    },
  ];

  const emissionsFile = "packages/brim/src/shared/constants/emissions.2025.ts";
  const emissionsSrc = await readFile(path.join(rootDir, emissionsFile), "utf8");
  const yearMatch = emissionsSrc.match(/export\s+const\s+DATASET_YEAR\s*=\s*(\d{4})\s*;/);
  const petrolMatch = emissionsSrc.match(
    /export\s+const\s+PETROL_KG_CO2E_PER_LITRE\s*=\s*([0-9.]+)\s*;/,
  );
  const dieselMatch = emissionsSrc.match(
    /export\s+const\s+DIESEL_KG_CO2E_PER_LITRE\s*=\s*([0-9.]+)\s*;/,
  );
  const emissionsUrlMatch = emissionsSrc.match(/Source:\s*(https:\/\/\S+)/);
  const datasetYear = yearMatch ? Number(yearMatch[1]) : null;
  const emissions = [
    {
      kind: "emissions",
      file: emissionsFile,
      item: "defra-ghg-factors",
      name: "DEFRA/DESNZ GHG conversion factors",
      sourceUrl: emissionsUrlMatch?.[1] ?? "",
      verifiedOn: datasetYear ? `${datasetYear}-06-01` : null,
      datasetVersion: datasetYear ? String(datasetYear) : null,
      datasetYear,
      summaryValue: `year=${datasetYear ?? "?"}, petrol=${petrolMatch?.[1] ?? "?"}, diesel=${dieselMatch?.[1] ?? "?"}`,
    },
  ];

  const hmrcFile = "packages/brim/src/shared/hmrc.ts";
  const hmrcSrc = await readFile(path.join(rootDir, hmrcFile), "utf8");
  const firstPence = hmrcSrc.match(/HMRC_AMAP_PENCE_FIRST\s*=\s*(\d+)/)?.[1] ?? "?";
  const afterPence = hmrcSrc.match(/HMRC_AMAP_PENCE_AFTER\s*=\s*(\d+)/)?.[1] ?? "?";
  const motoPence = hmrcSrc.match(/HMRC_AMAP_MOTORCYCLE_PENCE\s*=\s*(\d+)/)?.[1] ?? "?";
  const hmrc = [
    {
      kind: "hmrc",
      file: hmrcFile,
      item: "hmrc-amap-rates",
      name: "HMRC AMAP mileage rates",
      sourceUrl: HMRC_AMAP_SOURCE_URL,
      verifiedOn: null,
      dateOptional: true,
      datasetVersion: null,
      summaryValue: `car=${firstPence}p/${afterPence}p, motorcycle=${motoPence}p`,
    },
  ];

  return [...zones, ...tolls, ...tariffs, ...vca, ...emissions, ...hmrc];
}

/**
 * Fetch a single public URL and return status/redirect/diff hints without throwing.
 * @param {string} url
 * @param {typeof globalThis.fetch} fetchImpl
 * @param {number} timeoutMs
 */
async function probeUrl(url, fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS) {
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const finalUrl = res.url || url;
    const body = res.ok ? await res.text() : "";
    return {
      ok: res.ok,
      status: res.status,
      finalUrl,
      redirected: finalUrl !== url,
      body,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      finalUrl: url,
      redirected: false,
      body: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Inspect a probe response against an entry for public-source differences.
 * @param {ReturnType<typeof collectReferenceEntries> extends Promise<infer T> ? T[number] : never} entry
 * @param {Awaited<ReturnType<typeof probeUrl>>} probe
 * @param {{ today: string, fetchImpl: typeof globalThis.fetch, timeoutMs?: number }} ctx
 */
async function inspectLiveDiff(entry, probe, ctx) {
  const diffs = [];
  if (probe.error) {
    diffs.push(`Fetch error: ${probe.error}`);
    return { status: "fetch-error", diffs, hasFinding: true };
  }
  if (probe.status === 403 || probe.status === 429) {
    return {
      status: `http-${probe.status}-blocked`,
      diffs: [`HTTP ${probe.status} (automated fetch blocked; verify manually)`],
      hasFinding: false,
    };
  }
  if (!probe.ok) {
    diffs.push(`HTTP ${probe.status} from source URL`);
    return { status: `http-${probe.status}`, diffs, hasFinding: true };
  }
  if (probe.redirected) {
    try {
      const a = new URL(entry.sourceUrl);
      const b = new URL(probe.finalUrl);
      if (a.hostname !== b.hostname || a.pathname.replace(/\/$/, "") !== b.pathname.replace(/\/$/, "")) {
        diffs.push(`Redirected to ${probe.finalUrl}`);
      }
    } catch {
      diffs.push(`Redirected to ${probe.finalUrl}`);
    }
  }

  if (entry.kind === "vca" && probe.body) {
    const years = [...probe.body.matchAll(/20\d{2}/g)].map((m) => Number(m[0]));
    const maxYear = years.length > 0 ? Math.max(...years) : null;
    const versionYearMatch = entry.datasetVersion?.match(/20\d{2}/);
    const currentVersionYear = versionYearMatch ? Number(versionYearMatch[0]) : null;
    if (maxYear && currentVersionYear && maxYear > currentVersionYear) {
      diffs.push(`VCA page mentions ${maxYear} while dataset_version is ${entry.datasetVersion}`);
    }
  }

  if (entry.kind === "emissions" && entry.datasetYear) {
    const currentYear = Number(ctx.today.slice(0, 4));
    if (currentYear > entry.datasetYear) {
      const nextUrl = `https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-${currentYear}`;
      const nextProbe = await probeUrl(nextUrl, ctx.fetchImpl, ctx.timeoutMs);
      if (nextProbe.ok) {
        diffs.push(`Newer GOV.UK publication available at ${nextUrl}`);
      }
    }
  }

  if (entry.kind === "hmrc" && probe.body) {
    if (!probe.body.includes("45p") || !probe.body.includes("25p")) {
      diffs.push("Expected 45p/25p AMAP rates not matched in static HTML");
    }
  }

  return {
    status: diffs.length > 0 ? "diff-found" : "ok",
    diffs,
    hasFinding: diffs.length > 0,
  };
}

/**
 * Run bounded-concurrency async mapping.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Evaluate all entries for date freshness and optional live public-source checks.
 * @param {Awaited<ReturnType<typeof collectReferenceEntries>>} entries
 * @param {{ today?: string, fetch?: boolean, fetchImpl?: typeof globalThis.fetch, maxAgeDays?: number, timeoutMs?: number }} [options]
 */
export async function evaluateEntries(entries, options = {}) {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(today)) {
    throw new Error(`Invalid today date: ${today}`);
  }
  const maxAgeDays = options.maxAgeDays ?? MAX_AGE_DAYS;
  const doFetch = Boolean(options.fetch);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const urlCache = new Map();
  if (doFetch) {
    const uniqueUrls = [...new Set(entries.map((e) => e.sourceUrl).filter(Boolean))];
    await mapLimit(uniqueUrls, DEFAULT_FETCH_CONCURRENCY, async (url) => {
      urlCache.set(url, await probeUrl(url, fetchImpl, timeoutMs));
    });
  }

  const results = [];
  for (const entry of entries) {
    const notes = [];
    let stale = false;
    let invalidDate = false;
    let ageDays = null;

    if (!entry.sourceUrl || !/^https?:\/\//.test(entry.sourceUrl)) {
      notes.push("Missing or invalid source_url");
    }

    if (!entry.dateOptional) {
      if (!entry.verifiedOn || !isIsoDate(entry.verifiedOn)) {
        invalidDate = true;
        notes.push(`Missing or invalid verified_on (${String(entry.verifiedOn)})`);
      } else {
        ageDays = daysBetween(entry.verifiedOn, today);
        if (ageDays > maxAgeDays) {
          stale = true;
          notes.push(`verified_on ${entry.verifiedOn} is ${ageDays} days old (limit ${maxAgeDays})`);
        }
      }
    }

    if (entry.kind === "emissions" && entry.datasetYear) {
      const currentYear = Number(today.slice(0, 4));
      if (currentYear > entry.datasetYear) {
        notes.push(`Dataset year ${entry.datasetYear} is behind current year ${currentYear}`);
      }
    }

    let liveStatus = doFetch ? "not-checked" : "offline";
    let liveFinding = false;
    if (doFetch && entry.sourceUrl && urlCache.has(entry.sourceUrl)) {
      const live = await inspectLiveDiff(entry, urlCache.get(entry.sourceUrl), {
        today,
        fetchImpl,
        timeoutMs,
      });
      liveStatus = live.status;
      liveFinding = live.hasFinding;
      notes.push(...live.diffs);
    }

    const hasFinding =
      invalidDate ||
      stale ||
      liveFinding ||
      (entry.kind === "emissions" && entry.datasetYear !== null && Number(today.slice(0, 4)) > entry.datasetYear) ||
      !entry.sourceUrl;

    const status = invalidDate
      ? "invalid-date"
      : stale
        ? "stale"
        : hasFinding
          ? liveStatus === "offline"
            ? "outdated"
            : liveStatus
          : doFetch
            ? liveStatus
            : "ok";

    results.push({
      ...entry,
      ageDays,
      stale,
      invalidDate,
      hasFinding,
      status,
      difference: notes.length > 0 ? notes.join("; ") : "No differences detected",
    });
  }

  return {
    today,
    maxAgeDays,
    fetchEnabled: doFetch,
    totalEntries: results.length,
    staleCount: results.filter((r) => r.stale || r.invalidDate).length,
    findingCount: results.filter((r) => r.hasFinding).length,
    results,
  };
}

function escapeCell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/**
 * Render the evaluation summary as a Markdown report (without em dashes).
 * @param {Awaited<ReturnType<typeof evaluateEntries>>} summary
 * @param {{ extraChecks?: Array<{ name: string, ok: boolean, output: string }> }} [options]
 */
export function renderMarkdownReport(summary, options = {}) {
  const lines = [
    "# Journey cost reference data check",
    "",
    `- Checked on: ${summary.today}`,
    `- Mode: ${summary.fetchEnabled ? "live public source check" : "offline metadata check"}`,
    `- Max age limit: ${summary.maxAgeDays} days`,
    `- Items inspected: ${summary.totalEntries}`,
    `- Stale or invalid dates: ${summary.staleCount}`,
    `- Total items with findings: ${summary.findingCount}`,
    "",
  ];

  const extraChecks = options.extraChecks ?? [];
  if (extraChecks.length > 0) {
    lines.push("## Script checks", "");
    for (const check of extraChecks) {
      lines.push(`- ${check.name}: ${check.ok ? "passed" : "failed"} (${escapeCell(check.output)})`);
    }
    lines.push("");
  }

  lines.push(
    "## Reference files",
    "",
    "| File | Item | Source URL | Last Verified | Status | Difference |",
    "| --- | --- | --- | --- | --- | --- |",
  );

  for (const row of summary.results) {
    const verifiedLabel = row.verifiedOn
      ? row.ageDays !== null
        ? `${row.verifiedOn} (${row.ageDays}d)`
        : row.verifiedOn
      : "n/a";
    lines.push(
      `| \`${escapeCell(row.file)}\` | ${escapeCell(row.item)} | ${escapeCell(row.sourceUrl || "missing")} | ${escapeCell(verifiedLabel)} | ${escapeCell(row.status)} | ${escapeCell(row.difference)} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

function parseArg(prefix) {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (hit) return hit.slice(prefix.length);
  const flag = prefix.slice(0, -1);
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return null;
}

function parseExtraChecks() {
  return process.argv
    .filter((a) => a.startsWith("--extra-check="))
    .map((a) => {
      const raw = a.slice("--extra-check=".length);
      const [name = "check", okStr = "true", ...rest] = raw.split("|");
      return {
        name,
        ok: okStr === "true" || okStr === "0",
        output: rest.join("|").trim() || "completed",
      };
    });
}

async function main() {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const today = parseArg("--today=") ?? new Date().toISOString().slice(0, 10);
  const doFetch = process.argv.includes("--fetch");
  const failOnFindings = process.argv.includes("--fail-on-findings");
  const outPath = parseArg("--out=");
  const summaryJsonPath = parseArg("--summary-json=");
  const extraChecks = parseExtraChecks();

  const entries = await collectReferenceEntries(rootDir);
  const summary = await evaluateEntries(entries, { today, fetch: doFetch });
  const markdown = renderMarkdownReport(summary, { extraChecks });

  if (outPath) {
    const absOut = path.isAbsolute(outPath) ? outPath : path.join(rootDir, outPath);
    await mkdir(path.dirname(absOut), { recursive: true });
    await writeFile(absOut, markdown, "utf8");
  }

  if (summaryJsonPath) {
    const absJson = path.isAbsolute(summaryJsonPath)
      ? summaryJsonPath
      : path.join(rootDir, summaryJsonPath);
    await mkdir(path.dirname(absJson), { recursive: true });
    await writeFile(absJson, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  }

  console.log(
    `brim:check-ref checked ${summary.totalEntries} items (stale=${summary.staleCount}, findings=${summary.findingCount})`,
  );

  if (failOnFindings && summary.findingCount > 0) {
    process.exit(1);
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
