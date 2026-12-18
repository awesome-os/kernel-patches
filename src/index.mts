/**
 * @file src/index.mts
 * @description Awesome-OS Kernel Patches Native Capability (`io.github.awesome-os.kernel-patches`).
 *
 * Provides deterministic Linux kernel patchset discovery, architecture and profile
 * selection (`x86_64`, `x86_64_v3`, `x86_64_v4`, `znver4`, `aarch64`, `riscv64`),
 * Kconfig fragment rendering, and patchset consistency verification.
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

export interface KernelPatchesCatalog {
  schemaVersion: number;
  defaultProfile: KernelPatchProfile;
  supportedArchitectures: KernelArch[];
  patchsets: KernelPatchset[];
}

export interface PatchsetVerificationResult {
  valid: boolean;
  arch?: KernelArch;
  patchsetIds: string[];
  conflicts: string[];
  compilerFlags: string[];
  kconfigCount: number;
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

/**
 * Returns all kernel patchsets defined in `patches.json`.
 */
export function listPatchsets(): KernelPatchset[] {
  return PATCHES_CATALOG.patchsets.map(clonePatchset);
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
    .map((patchset) => {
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
    });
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

  const lines: string[] = [
    '# Awesome-OS Kernel Patches Kconfig Fragment',
    `# Patchsets: ${patchsets.map((p) => p.id).join(', ') || 'none'}`,
  ];

  if (arch) {
    lines.push(`# Target Arch: ${arch}`);
  }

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
