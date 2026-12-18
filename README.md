# Awesome-OS Kernel Patches Capability (`@awesome-os/kernel-patches`)

Deterministic Linux kernel patchsets, Kconfig fragments, and multi-arch compiler profiles provided as a **SHA-256-pinned Awesome-OS Native Capability** (`io.github.awesome-os.kernel-patches`).

## Patchsets Included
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

## Build & Test

```powershell
npm run build:prebuilt
npm test
```

## License

Copyright 2027 AwesomeOs contributors — Licensed under the **Apache License 2.0** (`LICENSE`).
