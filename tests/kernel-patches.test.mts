import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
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
} from '../src/index.mts';
import {
  capabilityManifest,
  createKernelPatchesCapability,
} from '../src/capability.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const ALL_EXPECTED_FLAVORS: readonly KernelFlavor[] = [
  'default-bore',
  'lts',
  'eevdf',
  'bmq',
  'rt-bore',
  'hardened',
  'server',
  'deckify',
  'rc',
  'embedded',
];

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

test('listFlavors exposes all 10 CachyOS-parity kernel flavors', () => {
  const flavors = listFlavors();
  assert.equal(flavors.length, 10);
  assert.deepEqual(
    flavors.map((f) => f.id),
    [...ALL_EXPECTED_FLAVORS],
  );
  for (const flavor of flavors) {
    assert.ok(flavor.cachyosEquivalent.startsWith('linux-cachyos'));
    assert.ok(flavor.supportedArchitectures.length > 0);
    assert.ok(flavor.hz > 0);
  }
});

test('selectPatchsetsForArch resolves target-specific patchsets across x86_64, znver4, aarch64, and riscv64', () => {
  const x86Legacy = selectPatchsetsForArch('x86_64', 'legacy');
  const x86LegacyIds = x86Legacy.map((p) => p.id);
  assert.ok(x86LegacyIds.includes('legacy-and-embedded'));
  assert.ok(x86LegacyIds.includes('bbr3-tcp'));
  assert.ok(!x86LegacyIds.includes('clang-o3-lto'));
  assert.equal(
    x86Legacy.find((p) => p.id === 'legacy-and-embedded')?.kconfig.CONFIG_GENERIC_CPU,
    'y',
  );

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

  const aarch64Embedded = selectPatchsetsForArch('aarch64', 'embedded');
  assert.deepEqual(
    aarch64Embedded.map((p) => p.id),
    ['bbr3-tcp', 'legacy-and-embedded'],
  );
  assert.equal(
    aarch64Embedded.find((p) => p.id === 'legacy-and-embedded')?.kconfig.CONFIG_ARCH_BCM2835,
    'y',
  );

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

test('selectFlavorPatchPlan builds verified plans and Kconfig fragments for all 10 flavors', () => {
  const flavorArchCases: Array<{
    flavor: KernelFlavor;
    arch: KernelArch;
    expectedLines: string[];
  }> = [
    {
      flavor: 'default-bore',
      arch: 'x86_64_v3',
      expectedLines: [
        'CONFIG_SCHED_BORE=y',
        'CONFIG_SCHED_CLASS_EXT=y',
        'CONFIG_TCP_CONG_BBR=y',
        'CONFIG_LTO_CLANG_THIN=y',
        'CONFIG_HZ_1000=y',
      ],
    },
    {
      flavor: 'lts',
      arch: 'x86_64_v3',
      expectedLines: [
        'CONFIG_SCHED_BORE=y',
        'CONFIG_DRM=y',
        'CONFIG_HMM_MIRROR=y',
        'CONFIG_MODVERSIONS=y',
      ],
    },
    {
      flavor: 'eevdf',
      arch: 'znver4',
      expectedLines: [
        '# CONFIG_SCHED_BORE is not set',
        'CONFIG_SCHED_CLASS_EXT=y',
        'CONFIG_TCP_CONG_BBR=y',
        'CONFIG_HZ_1000=y',
      ],
    },
    {
      flavor: 'bmq',
      arch: 'x86_64_v4',
      expectedLines: [
        'CONFIG_SCHED_ALT=y',
        'CONFIG_SCHED_BMQ=y',
        '# CONFIG_SCHED_BORE is not set',
        'CONFIG_HZ_1000=y',
      ],
    },
    {
      flavor: 'rt-bore',
      arch: 'x86_64_v3',
      expectedLines: [
        'CONFIG_PREEMPT_RT=y',
        '# CONFIG_PREEMPT is not set',
        'CONFIG_SCHED_BORE=y',
        'CONFIG_HIGH_RES_TIMERS=y',
        'CONFIG_NO_HZ_FULL=y',
      ],
    },
    {
      flavor: 'hardened',
      arch: 'x86_64_v3',
      expectedLines: [
        'CONFIG_HARDENED_USERCOPY=y',
        'CONFIG_SLAB_FREELIST_HARDENED=y',
        'CONFIG_SECURITY_LOCKDOWN_LSM=y',
        'CONFIG_INIT_ON_ALLOC_DEFAULT_ON=y',
        'CONFIG_BPF_UNPRIV_DEFAULT_OFF=y',
      ],
    },
    {
      flavor: 'server',
      arch: 'x86_64_v3',
      expectedLines: [
        'CONFIG_HZ_300=y',
        'CONFIG_HZ=300',
        'CONFIG_PREEMPT_VOLUNTARY=y',
        'CONFIG_TCP_CONG_BBR=y',
        'CONFIG_VIRTIO=y',
        'CONFIG_BLK_DEV_NVME=y',
        '# CONFIG_SOUND is not set',
      ],
    },
    {
      flavor: 'deckify',
      arch: 'znver4',
      expectedLines: [
        'CONFIG_SCHED_BORE=y',
        'CONFIG_AMD_PMC=y',
        'CONFIG_DRM_AMD_DC_HDR=y',
        'CONFIG_HID_STEAM=y',
        'CONFIG_STEAM_DECK_TDP=y',
        'CONFIG_SENSORS_JUPITER=y',
      ],
    },
    {
      flavor: 'rc',
      arch: 'x86_64_v3',
      expectedLines: [
        'CONFIG_LOCALVERSION="-awesome-rc"',
        'CONFIG_SCHED_BORE=y',
        'CONFIG_SCHED_CLASS_EXT=y',
        'CONFIG_TCP_CONG_BBR=y',
      ],
    },
    {
      flavor: 'embedded',
      arch: 'riscv64',
      expectedLines: [
        'CONFIG_EMBEDDED=y',
        'CONFIG_CC_OPTIMIZE_FOR_SIZE=y',
        'CONFIG_HZ_250=y',
        'CONFIG_HZ=250',
        'CONFIG_RISCV_ISA_C=y',
        '# CONFIG_SOUND is not set',
      ],
    },
  ];

  assert.equal(flavorArchCases.length, 10);

  for (const { flavor, arch, expectedLines } of flavorArchCases) {
    const plan = selectFlavorPatchPlan(flavor, arch);
    assert.equal(plan.flavor, flavor);
    assert.equal(plan.archTier, arch);
    assert.equal(plan.verification.valid, true, `Plan verification failed for ${flavor}/${arch}`);
    assert.ok(plan.kconfigFragment.includes(`# Flavor: ${flavor} (`));
    assert.ok(plan.kconfigFragment.includes(`# Target Arch: ${arch}`));
    for (const line of expectedLines) {
      assert.ok(
        plan.kconfigFragment.includes(line),
        `Expected "${line}" in Kconfig fragment for flavor "${flavor}" (${arch})`,
      );
    }
  }

  // Embedded flavor also resolves aarch64 SBC and legacy x86_64 tiers
  const embeddedArm = selectFlavorPatchPlan('embedded', 'aarch64');
  assert.ok(embeddedArm.kconfigFragment.includes('CONFIG_ARCH_BCM2835=y'));
  assert.equal(embeddedArm.hz, 250);

  const embeddedX86 = selectFlavorPatchPlan('embedded', 'x86_64');
  assert.ok(embeddedX86.kconfigFragment.includes('CONFIG_GENERIC_CPU=y'));
  assert.ok(embeddedX86.compilerFlags.includes('-march=x86-64'));

  // Default archTier resolution when omitted
  const defaultEmbedded = selectFlavorPatchPlan('embedded');
  assert.equal(defaultEmbedded.archTier, 'x86_64');

  // Validation errors
  assert.throws(
    () => selectFlavorPatchPlan('unknown-flavor' as KernelFlavor, 'x86_64_v3'),
    /Unsupported kernel flavor/,
  );
  assert.throws(
    () => selectFlavorPatchPlan('deckify', 'riscv64'),
    /does not support architecture tier/,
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

test('patches-lock.json records valid upstream CachyOS/kernel-patches SHA-256 digests', () => {
  const lock = JSON.parse(readFileSync(join(root, 'patches-lock.json'), 'utf8')) as {
    schemaVersion: number;
    upstreamRepo: string;
    series: string;
    fallback: boolean;
    patchCount: number;
    patches: Array<{
      filename: string;
      path: string;
      url: string;
      sha256: string;
      size: number;
    }>;
  };

  assert.equal(lock.schemaVersion, 1);
  assert.equal(lock.upstreamRepo, 'CachyOS/kernel-patches');
  assert.equal(lock.patchCount, lock.patches.length);
  if (!lock.fallback) {
    assert.match(lock.series, /^\d+\.\d+$/);
    assert.ok(lock.patches.length > 0);
    for (const entry of lock.patches) {
      assert.ok(entry.filename.endsWith('.patch'));
      assert.ok(entry.url.startsWith('https://'));
      assert.match(entry.sha256, /^[a-f0-9]{64}$/);
      assert.ok(entry.size > 0);
    }
  }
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
    'patches.flavors',
    'patches.flavorPlan',
  ]);
  assert.match(
    String(capabilityManifest.version),
    /^0\.0\.0-t[a-f0-9]{8}\.[a-f0-9]{8}\.[a-f0-9]{8}\.0$/,
  );

  const cap = createKernelPatchesCapability();
  assert.equal(cap['patches.list']().length, 6);
  assert.equal(cap['patches.flavors']().length, 10);

  const rtPlan = cap['patches.flavorPlan']('rt-bore', 'x86_64_v3');
  assert.ok(rtPlan.kconfigFragment.includes('CONFIG_PREEMPT_RT=y'));
  assert.equal(rtPlan.verification.valid, true);

  const serverPlan = cap['patches.flavorPlan']('server', 'x86_64_v3');
  assert.ok(serverPlan.kconfigFragment.includes('CONFIG_HZ_300=y'));

  const selected = cap['patches.select']('x86_64', 'default');
  assert.ok(selected.length >= 4);
  const kconfig = cap['patches.kconfig'](selected, 'x86_64');
  assert.ok(kconfig.includes('CONFIG_SCHED_CLASS_EXT=y'));
  assert.equal(cap['patches.verify'](selected, 'x86_64').valid, true);

  const prebuiltText = readFileSync(join(root, 'prebuilt', 'manifest'), 'utf8');
  assert.match(prebuiltText, /^abi=[a-f0-9]{8}$/m);
  assert.match(prebuiltText, /^signature=[a-f0-9]{8}$/m);
  assert.match(prebuiltText, /^impl=[a-f0-9]{8}$/m);
  assert.ok(
    prebuiltText.includes(`version=${String(capabilityManifest.version)}`),
    'prebuilt/manifest version must match manifest.json SemVer-Triplet version',
  );
});
