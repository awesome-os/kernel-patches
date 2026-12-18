/**
 * @file src/index.mts
 * @description Awesome-OS Kernel Patches Native Capability (`io.github.awesome-os.kernel-patches`).
 *
 * Provides deterministic Linux kernel patchset discovery, full CachyOS flavor
 * parity (`default-bore`, `lts`, `eevdf`, `bmq`, `rt-bore`, `hardened`, `server`,
 * `deckify`, `rc`, `embedded`), architecture tier selection (`x86_64`, `x86_64_v3`,
 * `x86_64_v4`, `znver4`, `aarch64`, `riscv64`), Kconfig fragment rendering, and
 * patchset consistency verification.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type KernelArch =
  | 'x86_64'
  | 'x86_64_v3'
  | 'x86_64_v4'
  | 'znver4'
  | 'aarch64'
  | 'riscv64';

export type KernelPatchProfile =
  | 'default'
  | 'desktop'
  | 'performance'
  | 'gaming'
  | 'server'
  | 'lts'
  | 'embedded'
  | 'legacy';

export type KernelFlavor =
  | 'default-bore'
  | 'lts'
  | 'eevdf'
  | 'bmq'
  | 'rt-bore'
  | 'hardened'
  | 'server'
  | 'deckify'
  | 'rc'
  | 'embedded';

export type KernelSeries = 'mainline' | 'lts' | 'rc' | 'embedded';

export type KernelScheduler = 'bore' | 'eevdf' | 'bmq' | 'rt-bore';

export type KernelPreemption = 'full' | 'voluntary' | 'rt' | 'none';

export type PatchsetCategory =
  | 'scheduler'
  | 'network'
  | 'compiler'
  | 'compatibility'
  | 'gpu';

export interface KernelPatchset {
  id: string;
  name: string;
  category: PatchsetCategory;
  description: string;
  upstream: string;
  architectures: KernelArch[];
  profiles: KernelPatchProfile[];
  kconfig: Record<string, string>;
  archKconfig?: Partial<Record<KernelArch, Record<string, string>>>;
  compilerFlags: string[];
  archCompilerFlags?: Partial<Record<KernelArch, string[]>>;
}

export interface KernelFlavorPreset {
  id: KernelFlavor;
  name: string;
  cachyosEquivalent: string;
  description: string;
  kernelSeries: KernelSeries;
  scheduler: KernelScheduler;
  hz: number;
  preemption: KernelPreemption;
  supportedArchitectures: KernelArch[];
  patchsetIds: string[];
  kconfig: Record<string, string>;
  compilerFlags: string[];
  upstreamPatches: string[];
}

export interface KernelPatchesCatalog {
  schemaVersion: number;
  defaultProfile: KernelPatchProfile;
  defaultFlavor: KernelFlavor;
  supportedArchitectures: KernelArch[];
  patchsets: KernelPatchset[];
  flavors: KernelFlavorPreset[];
}

export interface PatchsetVerificationResult {
  valid: boolean;
  arch?: KernelArch;
  patchsetIds: string[];
  conflicts: string[];
  compilerFlags: string[];
  kconfigCount: number;
}

export interface FlavorPatchPlan {
  flavor: KernelFlavor;
  name: string;
  cachyosEquivalent: string;
  description: string;
  archTier: KernelArch;
  kernelSeries: KernelSeries;
  scheduler: KernelScheduler;
  hz: number;
  preemption: KernelPreemption;
  patchsets: KernelPatchset[];
  patchsetIds: string[];
  upstreamPatches: string[];
  compilerFlags: string[];
  kconfig: Record<string, string>;
  kconfigFragment: string;
  verification: PatchsetVerificationResult;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const PATCHES_CATALOG: KernelPatchesCatalog = JSON.parse(
  readFileSync(join(root, 'patches.json'), 'utf8'),
) as KernelPatchesCatalog;

function clonePatchset(patchset: KernelPatchset): KernelPatchset {
  return {
    ...patchset,
    architectures: [...patchset.architectures],
    profiles: [...patchset.profiles],
    kconfig: { ...patchset.kconfig },
    ...(patchset.archKconfig
      ? {
          archKconfig: Object.fromEntries(
            Object.entries(patchset.archKconfig).map(([archKey, cfg]) => [
              archKey,
              { ...(cfg ?? {}) },
            ]),
          ) as Partial<Record<KernelArch, Record<string, string>>>,
        }
      : {}),
    compilerFlags: [...patchset.compilerFlags],
    ...(patchset.archCompilerFlags
      ? {
          archCompilerFlags: Object.fromEntries(
            Object.entries(patchset.archCompilerFlags).map(([archKey, flags]) => [
              archKey,
              [...(flags ?? [])],
            ]),
          ) as Partial<Record<KernelArch, string[]>>,
        }
      : {}),
  };
}

function cloneFlavor(flavor: KernelFlavorPreset): KernelFlavorPreset {
  return {
    ...flavor,
    supportedArchitectures: [...flavor.supportedArchitectures],
    patchsetIds: [...flavor.patchsetIds],
    kconfig: { ...flavor.kconfig },
    compilerFlags: [...flavor.compilerFlags],
    upstreamPatches: [...flavor.upstreamPatches],
  };
}

function resolvePatchsetForArch(patchset: KernelPatchset, arch: KernelArch): KernelPatchset {
  const cloned = clonePatchset(patchset);
  const extraKconfig = cloned.archKconfig?.[arch];
  if (extraKconfig) {
    cloned.kconfig = { ...cloned.kconfig, ...extraKconfig };
  }
  const extraFlags = cloned.archCompilerFlags?.[arch];
  if (extraFlags) {
    cloned.compilerFlags = [...cloned.compilerFlags, ...extraFlags];
  }
  return cloned;
}

function formatKconfigEntries(
  merged: ReadonlyMap<string, string>,
  headerLines: readonly string[],
): string {
  const lines = [...headerLines];
  const sortedKeys = [...merged.keys()].sort((a, b) => a.localeCompare(b));
  for (const key of sortedKeys) {
    const value = merged.get(key)!;
    if (value === 'n') {
      lines.push(`# ${key} is not set`);
    } else {
      lines.push(`${key}=${value}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Returns all kernel patchsets defined in `patches.json`.
 */
export function listPatchsets(): KernelPatchset[] {
  return PATCHES_CATALOG.patchsets.map(clonePatchset);
}

/**
 * Returns all kernel flavor presets defined in `patches.json`.
 */
export function listFlavors(): KernelFlavorPreset[] {
  return PATCHES_CATALOG.flavors.map(cloneFlavor);
}

/**
 * Selects all compatible kernel patchsets for a target architecture and profile,
 * resolving architecture-specific Kconfig entries and compiler flags.
 */
export function selectPatchsetsForArch(
  arch: KernelArch,
  profile: KernelPatchProfile = PATCHES_CATALOG.defaultProfile,
): KernelPatchset[] {
  if (!PATCHES_CATALOG.supportedArchitectures.includes(arch)) {
    throw new Error(
      `Unsupported kernel architecture "${arch}". Supported: ${PATCHES_CATALOG.supportedArchitectures.join(', ')}`,
    );
  }

  return PATCHES_CATALOG.patchsets
    .filter(
      (patchset) =>
        patchset.architectures.includes(arch) && patchset.profiles.includes(profile),
    )
    .map((patchset) => resolvePatchsetForArch(patchset, arch));
}

/**
 * Resolves a complete, deterministic kernel patch plan for a given flavor preset
 * and architecture tier, merging compatible patchsets, arch-specific flags, and
 * flavor-level Kconfig overrides.
 */
export function selectFlavorPatchPlan(
  flavor: KernelFlavor,
  archTier?: KernelArch,
): FlavorPatchPlan {
  const preset = PATCHES_CATALOG.flavors.find((f) => f.id === flavor);
  if (!preset) {
    const known = PATCHES_CATALOG.flavors.map((f) => f.id).join(', ');
    throw new Error(`Unsupported kernel flavor "${flavor}". Supported: ${known}`);
  }

  const resolvedArch: KernelArch =
    archTier ??
    (preset.supportedArchitectures.includes('x86_64_v3')
      ? 'x86_64_v3'
      : preset.supportedArchitectures[0]!);

  if (!PATCHES_CATALOG.supportedArchitectures.includes(resolvedArch)) {
    throw new Error(
      `Unsupported kernel architecture "${resolvedArch}". Supported: ${PATCHES_CATALOG.supportedArchitectures.join(', ')}`,
    );
  }

  if (!preset.supportedArchitectures.includes(resolvedArch)) {
    throw new Error(
      `Flavor "${flavor}" does not support architecture tier "${resolvedArch}". Supported: ${preset.supportedArchitectures.join(', ')}`,
    );
  }

  const patchsetById = new Map(PATCHES_CATALOG.patchsets.map((p) => [p.id, p]));
  const selectedPatchsets: KernelPatchset[] = [];

  for (const id of preset.patchsetIds) {
    const ps = patchsetById.get(id);
    if (!ps) continue;
    if (ps.architectures.includes(resolvedArch)) {
      selectedPatchsets.push(resolvePatchsetForArch(ps, resolvedArch));
    }
  }

  const verification = verifyPatchsets(selectedPatchsets, resolvedArch);

  const mergedKconfig = new Map<string, string>();
  for (const patchset of selectedPatchsets) {
    for (const [key, value] of Object.entries(patchset.kconfig)) {
      mergedKconfig.set(key, value);
    }
  }
  for (const [key, value] of Object.entries(preset.kconfig)) {
    mergedKconfig.set(key, value);
  }

  const flags = new Set<string>();
  for (const patchset of selectedPatchsets) {
    for (const flag of patchset.compilerFlags) {
      flags.add(flag);
    }
  }
  for (const flag of preset.compilerFlags) {
    flags.add(flag);
  }

  const kconfigObj = Object.fromEntries(
    [...mergedKconfig.entries()].sort(([a], [b]) => a.localeCompare(b)),
  );

  const headerLines = [
    '# Awesome-OS Kernel Patches Kconfig Fragment',
    `# Flavor: ${preset.id} (${preset.cachyosEquivalent})`,
    `# Target Arch: ${resolvedArch}`,
    `# Patchsets: ${selectedPatchsets.map((p) => p.id).join(', ') || 'none'}`,
  ];

  return {
    flavor: preset.id,
    name: preset.name,
    cachyosEquivalent: preset.cachyosEquivalent,
    description: preset.description,
    archTier: resolvedArch,
    kernelSeries: preset.kernelSeries,
    scheduler: preset.scheduler,
    hz: preset.hz,
    preemption: preset.preemption,
    patchsets: selectedPatchsets,
    patchsetIds: selectedPatchsets.map((p) => p.id),
    upstreamPatches: [...preset.upstreamPatches],
    compilerFlags: [...flags],
    kconfig: kconfigObj,
    kconfigFragment: formatKconfigEntries(mergedKconfig, headerLines),
    verification,
  };
}

/**
 * Renders a deterministic Linux Kconfig fragment from a list of selected patchsets.
 * Values set to `"n"` are rendered as `# CONFIG_<KEY> is not set`.
 */
export function renderKconfigFragment(
  patchsets: readonly KernelPatchset[],
  arch?: KernelArch,
): string {
  const merged = new Map<string, string>();

  for (const patchset of patchsets) {
    for (const [key, value] of Object.entries(patchset.kconfig)) {
      merged.set(key, value);
    }
    if (arch && patchset.archKconfig?.[arch]) {
      for (const [key, value] of Object.entries(patchset.archKconfig[arch] ?? {})) {
        merged.set(key, value);
      }
    }
  }

  const headerLines: string[] = [
    '# Awesome-OS Kernel Patches Kconfig Fragment',
    `# Patchsets: ${patchsets.map((p) => p.id).join(', ') || 'none'}`,
  ];

  if (arch) {
    headerLines.push(`# Target Arch: ${arch}`);
  }

  return formatKconfigEntries(merged, headerLines);
}

/**
 * Verifies a list of patchsets for target architecture compatibility,
 * duplicate IDs, and conflicting Kconfig assignments.
 */
export function verifyPatchsets(
  patchsets: readonly KernelPatchset[],
  arch?: KernelArch,
): PatchsetVerificationResult {
  const conflicts: string[] = [];
  const seenIds = new Set<string>();
  const seenKconfig = new Map<string, { value: string; source: string }>();
  const flags = new Set<string>();

  for (const patchset of patchsets) {
    if (seenIds.has(patchset.id)) {
      conflicts.push(`Duplicate patchset id: ${patchset.id}`);
    }
    seenIds.add(patchset.id);

    if (arch && !patchset.architectures.includes(arch)) {
      conflicts.push(`Patchset "${patchset.id}" does not support architecture "${arch}"`);
    }

    const effectiveKconfig: Record<string, string> = {
      ...patchset.kconfig,
      ...(arch && patchset.archKconfig?.[arch] ? patchset.archKconfig[arch] : {}),
    };

    for (const [key, value] of Object.entries(effectiveKconfig)) {
      const prev = seenKconfig.get(key);
      if (prev && prev.value !== value) {
        conflicts.push(
          `Kconfig conflict on ${key}: "${prev.value}" (${prev.source}) vs "${value}" (${patchset.id})`,
        );
      } else {
        seenKconfig.set(key, { value, source: patchset.id });
      }
    }

    for (const flag of patchset.compilerFlags) {
      flags.add(flag);
    }
    if (arch && patchset.archCompilerFlags?.[arch]) {
      for (const flag of patchset.archCompilerFlags[arch] ?? []) {
        flags.add(flag);
      }
    }
  }

  return {
    valid: conflicts.length === 0,
    ...(arch ? { arch } : {}),
    patchsetIds: patchsets.map((p) => p.id),
    conflicts,
    compilerFlags: [...flags],
    kconfigCount: seenKconfig.size,
  };
}
