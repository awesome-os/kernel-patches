import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  listPatchsets,
  renderKconfigFragment,
  selectPatchsetsForArch,
  verifyPatchsets,
} from '../src/index.mts';
import {
  capabilityManifest,
  createKernelPatchesCapability,
} from '../src/capability.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('listPatchsets exposes all six core Awesome-OS kernel patchsets', () => {
  const ids = listPatchsets().map((p) => p.id);
  assert.deepEqual(ids, [
    'bore-scheduler',
    'sched-ext',
    'bbr3-tcp',
    'clang-o3-lto',
    'legacy-and-embedded',
    'open-gpu-modules',
  ]);
});

test('selectPatchsetsForArch resolves target-specific patchsets across x86_64, znver4, aarch64, and riscv64', () => {
  // Baseline x86_64 legacy profile: includes legacy-and-embedded + bbr3-tcp, excludes clang-o3-lto
  const x86Legacy = selectPatchsetsForArch('x86_64', 'legacy');
  const x86LegacyIds = x86Legacy.map((p) => p.id);
  assert.ok(x86LegacyIds.includes('legacy-and-embedded'));
  assert.ok(x86LegacyIds.includes('bbr3-tcp'));
  assert.ok(!x86LegacyIds.includes('clang-o3-lto'));
  assert.equal(
    x86Legacy.find((p) => p.id === 'legacy-and-embedded')?.kconfig.CONFIG_GENERIC_CPU,
    'y',
  );

  // znver4 performance profile: includes BORE, sched-ext, BBRv3, Clang -O3 ThinLTO, open-gpu-modules
  const znver4Perf = selectPatchsetsForArch('znver4', 'performance');
  const znver4Ids = znver4Perf.map((p) => p.id);
  assert.ok(znver4Ids.includes('bore-scheduler'));
  assert.ok(znver4Ids.includes('sched-ext'));
  assert.ok(znver4Ids.includes('bbr3-tcp'));
  assert.ok(znver4Ids.includes('clang-o3-lto'));
  assert.ok(znver4Ids.includes('open-gpu-modules'));
  assert.ok(!znver4Ids.includes('legacy-and-embedded'));
  assert.ok(
    znver4Perf
      .find((p) => p.id === 'clang-o3-lto')
      ?.compilerFlags.includes('-march=znver4'),
  );

  // aarch64 embedded profile: includes Raspberry Pi / SBC configs
  const aarch64Embedded = selectPatchsetsForArch('aarch64', 'embedded');
  assert.deepEqual(
    aarch64Embedded.map((p) => p.id),
    ['bbr3-tcp', 'legacy-and-embedded'],
  );
  assert.equal(
    aarch64Embedded.find((p) => p.id === 'legacy-and-embedded')?.kconfig.CONFIG_ARCH_BCM2835,
    'y',
  );

  // riscv64 embedded profile: includes minimal RISC-V configs, excludes x86/GPU/Clang-O3-LTO
  const riscvEmbedded = selectPatchsetsForArch('riscv64', 'embedded');
  assert.deepEqual(
    riscvEmbedded.map((p) => p.id),
    ['bbr3-tcp', 'legacy-and-embedded'],
  );
  assert.equal(
    riscvEmbedded.find((p) => p.id === 'legacy-and-embedded')?.kconfig.CONFIG_RISCV_ISA_C,
    'y',
  );
});

test('renderKconfigFragment emits deterministic Kconfig lines and handles disabled options', () => {
  const selected = selectPatchsetsForArch('znver4', 'performance');
  const fragment = renderKconfigFragment(selected, 'znver4');

  assert.ok(fragment.includes('# Awesome-OS Kernel Patches Kconfig Fragment'));
  assert.ok(fragment.includes('# Target Arch: znver4'));
  assert.ok(fragment.includes('CONFIG_SCHED_BORE=y'));
  assert.ok(fragment.includes('CONFIG_SCHED_CLASS_EXT=y'));
  assert.ok(fragment.includes('CONFIG_TCP_CONG_BBR=y'));
  assert.ok(fragment.includes('CONFIG_LTO_CLANG_THIN=y'));
  assert.ok(fragment.includes('# CONFIG_INIT_STACK_NONE is not set'));
  assert.ok(fragment.includes('CONFIG_HMM_MIRROR=y'));
});

test('verifyPatchsets validates clean selections and reports incompatible architectures', () => {
  const znver4Perf = selectPatchsetsForArch('znver4', 'performance');
  const okRes = verifyPatchsets(znver4Perf, 'znver4');
  assert.equal(okRes.valid, true);
  assert.equal(okRes.conflicts.length, 0);
  assert.ok(okRes.compilerFlags.includes('-flto=thin'));
  assert.ok(okRes.kconfigCount >= 15);

  const badRes = verifyPatchsets(znver4Perf, 'riscv64');
  assert.equal(badRes.valid, false);
  assert.ok(badRes.conflicts.some((c) => c.includes('clang-o3-lto')));
});

test('Native Capability facade, manifest.json, and prebuilt/manifest conform to SemVer-Triplet Algebra', () => {
  assert.equal(capabilityManifest.id, 'io.github.awesome-os.kernel-patches');
  assert.equal(capabilityManifest.license, 'Apache-2.0');
  assert.equal(capabilityManifest.isolation, 'section');
  assert.deepEqual(capabilityManifest.kinds, ['driver', 'service']);
  assert.deepEqual(capabilityManifest.provides, [
    'patches.list',
    'patches.select',
    'patches.kconfig',
    'patches.verify',
  ]);
  assert.match(
    String(capabilityManifest.version),
    /^0\.0\.0-t[a-f0-9]{8}\.[a-f0-9]{8}\.[a-f0-9]{8}\.0$/,
  );

  const cap = createKernelPatchesCapability();
  assert.equal(cap['patches.list']().length, 6);
  const selected = cap['patches.select']('x86_64', 'default');
  assert.ok(selected.length >= 4);
  const kconfig = cap['patches.kconfig'](selected, 'x86_64');
  assert.ok(kconfig.includes('CONFIG_SCHED_CLASS_EXT=y'));
  assert.equal(cap['patches.verify'](selected, 'x86_64').valid, true);

  const prebuiltText = readFileSync(join(root, 'prebuilt', 'manifest'), 'utf8');
  assert.match(prebuiltText, /^abi=[a-f0-9]{8}$/m);
  assert.match(prebuiltText, /^signature=[a-f0-9]{8}$/m);
  assert.match(prebuiltText, /^impl=[a-f0-9]{8}$/m);
});
