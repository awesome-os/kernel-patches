#!/usr/bin/env node
/**
 * @file scripts/sync-cachyos-patches.mts
 * @description Queries `CachyOS/kernel-patches` via GitHub Contents API, discovers
 * the latest mainline Linux kernel series folder, downloads each `.patch` file to
 * compute its SHA-256 digest, and writes deterministic `patches-lock.json`.
 *
 * Falls back gracefully when rate-limited (HTTP 403/429) or offline.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface GitHubContentItem {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  sha: string;
  size: number;
  url: string;
  html_url: string | null;
  download_url: string | null;
}

export interface LockedUpstreamPatch {
  filename: string;
  path: string;
  category: string;
  url: string;
  htmlUrl: string;
  sha256: string;
  size: number;
}

export interface PatchesLockFile {
  schemaVersion: number;
  upstreamRepo: string;
  series: string;
  sourceUrl: string;
  fallback: boolean;
  patchCount: number;
  patches: LockedUpstreamPatch[];
}

const UPSTREAM_REPO = 'CachyOS/kernel-patches';
const CONTENTS_ROOT_URL = `https://api.github.com/repos/${UPSTREAM_REPO}/contents`;
const MAX_DEPTH = 3;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lockPath = join(root, 'patches-lock.json');

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'awesome-os-kernel-patches-sync',
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function parseSeriesVersion(name: string): [number, number] | null {
  const match = /^(\d+)\.(\d+)$/.exec(name);
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

function compareSeriesDesc(a: string, b: string): number {
  const va = parseSeriesVersion(a);
  const vb = parseSeriesVersion(b);
  if (!va || !vb) return b.localeCompare(a);
  if (va[0] !== vb[0]) return vb[0] - va[0];
  return vb[1] - va[1];
}

async function fetchJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, { headers });
  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    throw new Error(`RATE_LIMITED:${response.status}:remaining=${remaining ?? 'unknown'}`);
  }
  if (!response.ok) {
    throw new Error(`HTTP_${response.status}:${url}`);
  }
  return (await response.json()) as T;
}

async function collectPatchItems(
  url: string,
  headers: Record<string, string>,
  depth = 0,
): Promise<GitHubContentItem[]> {
  if (depth > MAX_DEPTH) return [];
  const items = await fetchJson<GitHubContentItem[]>(url, headers);
  if (!Array.isArray(items)) return [];

  const collected: GitHubContentItem[] = [];
  for (const item of items) {
    if (item.type === 'file' && item.name.endsWith('.patch') && item.download_url) {
      collected.push(item);
    } else if (item.type === 'dir' && depth < MAX_DEPTH) {
      const nested = await collectPatchItems(item.url, headers, depth + 1);
      collected.push(...nested);
    }
  }
  return collected;
}

async function digestPatchFile(
  item: GitHubContentItem,
  series: string,
): Promise<LockedUpstreamPatch> {
  const downloadUrl = item.download_url!;
  const response = await fetch(downloadUrl, {
    headers: { 'User-Agent': 'awesome-os-kernel-patches-sync' },
  });
  if (!response.ok) {
    throw new Error(`HTTP_${response.status}:${downloadUrl}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(buffer).digest('hex');

  const relativePath = item.path.startsWith(`${series}/`)
    ? item.path.slice(series.length + 1)
    : item.path;
  const slashIdx = relativePath.indexOf('/');
  const category = slashIdx === -1 ? 'root' : relativePath.slice(0, slashIdx);

  return {
    filename: item.name,
    path: item.path,
    category,
    url: downloadUrl,
    htmlUrl:
      item.html_url ??
      `https://github.com/${UPSTREAM_REPO}/blob/master/${item.path}`,
    sha256,
    size: buffer.byteLength,
  };
}

function handleFallback(reason: string): void {
  if (existsSync(lockPath)) {
    const existing = JSON.parse(readFileSync(lockPath, 'utf8')) as PatchesLockFile;
    console.log(
      JSON.stringify({
        ok: true,
        fallback: true,
        preservedExisting: true,
        series: existing.series,
        patchCount: existing.patchCount,
        reason,
      }),
    );
    return;
  }

  const fallbackLock: PatchesLockFile = {
    schemaVersion: 1,
    upstreamRepo: UPSTREAM_REPO,
    series: 'unavailable',
    sourceUrl: CONTENTS_ROOT_URL,
    fallback: true,
    patchCount: 0,
    patches: [],
  };
  writeFileSync(lockPath, `${JSON.stringify(fallbackLock, null, 2)}\n`, 'utf8');
  console.log(
    JSON.stringify({
      ok: true,
      fallback: true,
      preservedExisting: false,
      series: fallbackLock.series,
      patchCount: 0,
      reason,
    }),
  );
}

async function main(): Promise<void> {
  const headers = buildHeaders();
  try {
    const rootItems = await fetchJson<GitHubContentItem[]>(CONTENTS_ROOT_URL, headers);
    const seriesDirs = rootItems
      .filter((item) => item.type === 'dir' && parseSeriesVersion(item.name) !== null)
      .map((item) => item.name)
      .sort(compareSeriesDesc);

    if (seriesDirs.length === 0) {
      throw new Error('No mainline series directories found in upstream repository.');
    }

    const latestSeries = seriesDirs[0]!;
    const seriesUrl = `${CONTENTS_ROOT_URL}/${latestSeries}`;
    const patchItems = await collectPatchItems(seriesUrl, headers, 0);

    const lockedPatches: LockedUpstreamPatch[] = [];
    for (const item of patchItems) {
      lockedPatches.push(await digestPatchFile(item, latestSeries));
    }
    lockedPatches.sort((a, b) => a.path.localeCompare(b.path));

    const lockFile: PatchesLockFile = {
      schemaVersion: 1,
      upstreamRepo: UPSTREAM_REPO,
      series: latestSeries,
      sourceUrl: seriesUrl,
      fallback: false,
      patchCount: lockedPatches.length,
      patches: lockedPatches,
    };

    writeFileSync(lockPath, `${JSON.stringify(lockFile, null, 2)}\n`, 'utf8');
    console.log(
      JSON.stringify({
        ok: true,
        fallback: false,
        series: latestSeries,
        patchCount: lockedPatches.length,
        lockFile: 'patches-lock.json',
      }),
    );
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    handleFallback(reason);
  }
}

await main();
