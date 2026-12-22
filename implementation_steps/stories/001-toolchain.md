# 001 · Install the toolchain (needs a person)

**Needs:** none · **Read:** nothing else · **Files:** none

## Goal

The development PC can build Rust and run the frontend tools. This installs software, so a person does it, or an agent
only after the person agrees.

## State on 2026-12-22 (Windows 11)

Present: Node 26.4, npm 11.3, Docker, Visual Studio Community 2022 and 2026.
Missing: Rust, and the C++ build tools that Rust needs on Windows. Neither Visual Studio has them.

## Build

1. Open **Visual Studio Installer** → one of the two versions → **Modify** → tick **Desktop development with C++** →
   install. It adds the linker and the Windows SDK.
2. Install Rust: `winget install Rustlang.Rustup`. Open a new terminal afterwards.
3. `rustup default stable` and `rustup component add clippy rustfmt`.
4. `cargo install sqlx-cli --version 0.9.1 --no-default-features --features rustls,sqlite`
   (no `--locked`: sqlx 0.9 ships no lock file).

On Linux or macOS: rustup from rustup.rs and a C compiler (`build-essential` or the Xcode command line tools).

## Done when

- [x] `rustc --version` prints 1.94 or newer
- [x] In an empty temporary folder, `cargo init` and `cargo run` print "Hello, world!"
- [x] `cargo sqlx --version` prints 0.9.1

## Notes

Done on 2026-12-22 with rustc 1.100.1. The C++ workload is in Visual Studio 2026 Insiders: the installer refuses to
modify the 2022 Preview install ("no longer supported").
