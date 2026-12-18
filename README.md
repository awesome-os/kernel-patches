# Awesome-OS Kernel Patches Capability (`@awesome-os/kernel-patches`)

Deterministic Linux kernel patchsets, full `CachyOS/linux-cachyos` 10-flavor parity, Kconfig fragments, upstream `CachyOS/kernel-patches` SHA-256 lockfile ingestion, and multi-arch compiler profiles provided as a **SHA-256-pinned Awesome-OS Native Capability** (`io.github.awesome-os.kernel-patches`).

## Kernel Flavors Included (10-Flavor Parity)
- `default-bore` (`linux-cachyos`) — BORE + `sched_ext` + BBRv3 + Clang `-O3` ThinLTO, 1000Hz.
- `lts` (`linux-cachyos-lts`) — LTS ABI + BORE + `open-gpu-modules`.
- `eevdf` (`linux-cachyos-eevdf`) — Mainline EEVDF + BBRv3 + `sched_ext`.
- `bmq` (`linux-cachyos-bmq`) — Project C BMQ scheduler.
- `rt-bore` (`linux-cachyos-rt-bore`) — `PREEMPT_RT` real-time + BORE.
- `hardened` (`linux-cachyos-hardened`) — Hardened usercopy, slab freelist hardening, kernel lockdown LSM.
- `server` (`linux-cachyos-server`) — 300Hz throughput, BBRv3, VirtIO/NVMe, no desktop overhead.
- `deckify` (`linux-cachyos-deckify`) — Handheld / Steam Deck / HDR / TDP patches.
- `rc` (`linux-cachyos-rc`) — Release candidate mainline.
- `embedded` (`linux-cachyos-embedded`) — Minimal footprint for `aarch64` SBC / `riscv64` / legacy `x86_64`.

## Core Patchsets Included
- `bore-scheduler` — BORE burst-oriented low-latency CPU scheduler.
- `sched-ext` — `CONFIG_SCHED_CLASS_EXT=y` BPF extensible scheduler with JIT/BTF support.
- `bbr3-tcp` — BBRv3 TCP congestion control with Fair Queueing pacing.
- `clang-o3-lto` — Clang `-O3` + ThinLTO compiler profile for `x86_64_v3`, `x86_64_v4`, `znver4`, and `aarch64`.
- `legacy-and-embedded` — Baseline `x86_64`, `aarch64` Raspberry Pi/SBC, and `riscv64` minimal configs.
- `open-gpu-modules` — NVIDIA open GPU kernel module ABI alignment (DRM/KMS, HMM, DMA-BUF).

## Capabilities Provided
- `patches.list` — Enumerates all Awesome-OS kernel patchsets from `patches.json`.
- `patches.select` — Selects compatible patchsets and resolves arch-specific Kconfig and compiler flags for a target architecture and profile.
- `patches.kconfig` — Renders deterministic Linux Kconfig fragments.
- `patches.verify` — Verifies patchset compatibility, uniqueness, and Kconfig conflict freedom.
- `patches.flavors` — Lists all 10 kernel flavor presets.
- `patches.flavorPlan` — Builds a complete, verified `FlavorPatchPlan` (patchsets, compiler flags, Kconfig fragment) for a flavor and architecture tier.

## Build, Sync & Test

```powershell
npm run sync:upstream
npm run build:prebuilt
npm test
```

## License

Copyright 2027 AwesomeOs contributors — Licensed under the **Apache License 2.0** (`LICENSE`).
