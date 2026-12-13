# Heswe AI Desktop

The desktop app runs the shared Svelte client inside sandboxed Chromium.
The Rust host and bundler are adapted from Heswe Notes (mindbook-app dev,
50eb9db). Cargo.lock pins the CEF distribution. The app builds independently
of a Notes checkout.

## Setup

Run `npm run setup` from the AI repository root with Node 22.20 or later
in the Node 22 line. Install stable Rust with Cargo, CMake, Ninja and a
native toolchain. Use Command Line Tools on macOS, Visual Studio C++ Build
Tools with MSVC on Windows, or a C++ compiler and Chromium runtime libraries
on Linux. Linux also needs a display and Chromium sandbox support.

Run these commands from the AI repository root.

- `npm run dev:desktop` builds a debug host and starts live reload.
- `npm run build:desktop` builds the renderer and bundles the release host
  under `packages/desktop/target/release/bundle/`.
- `npm run start:desktop` launches the built app and its local API.
- `npm run test:desktop` exercises the built window with a disposable
  profile, temporary workspaces and the Mock provider.

The first native build downloads CEF. Set `CEF_PATH` to an absolute path
to a matching unpacked distribution to reuse a local copy. Restart the
development command after editing Rust.

## Runtime

Launch through npm so the local API and renderer start on an available
loopback port pair. The app still needs Node to run the server and agents.
Quitting the window stops the services. The bundle is for local use and
does not include a standalone installer.

On macOS the tabs and sidebar share the title bar with the system window
buttons. Windows and Linux use the system frame. External web links open
in the default browser. The renderer has no Node or direct filesystem access.

Workspaces and authentication data still default to the checkout's `.data/`.
The host keeps its browser profile under `Heswe AI/Chromium` in the user
configuration directory. Set `HESWE_AI_USER_DATA` to override the parent
of `Chromium`. Sign in again after switching from Electron. Cookies and
local layout preferences start fresh. macOS may request Keychain access.

## App icon

The macOS bundle uses `resources/icon.icns`. Browser icons live under
`public/` and the web app's `static/` directory. Update the local copies
from the coordinator's `brand/app-icons/ai/` pack when changing the icon family.
