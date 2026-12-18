/**
 * @file src/capability.mts
 * @description Native Capability entrypoint (`io.github.awesome-os.kernel-patches`).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  listFlavors,
  listPatchsets,
  renderKconfigFragment,
  selectFlavorPatchPlan,
  selectPatchsetsForArch,
  verifyPatchsets,
  type KernelArch,
  type KernelFlavor,
  type KernelPatchProfile,
  type KernelPatchset,
} from './index.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const capabilityManifest = JSON.parse(
  readFileSync(join(root, 'manifest.json'), 'utf8'),
) as Record<string, unknown>;

export function createKernelPatchesCapability() {
  return {
    'patches.list': () => listPatchsets(),
    'patches.select': (arch: KernelArch, profile?: KernelPatchProfile) =>
      selectPatchsetsForArch(arch, profile),
    'patches.kconfig': (patchsets: readonly KernelPatchset[], arch?: KernelArch) =>
      renderKconfigFragment(patchsets, arch),
    'patches.verify': (patchsets: readonly KernelPatchset[], arch?: KernelArch) =>
      verifyPatchsets(patchsets, arch),
    'patches.flavors': () => listFlavors(),
    'patches.flavorPlan': (flavor: KernelFlavor, archTier?: KernelArch) =>
      selectFlavorPatchPlan(flavor, archTier),
  };
}
