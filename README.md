# CBB Dynasty

CBB Dynasty is a desktop-first college-basketball program and coaching
simulation. Rust owns the authoritative simulation and SQLite save; Electron,
React, and TypeScript provide the playable interface.

For agent work, see the [T3 and GitHub workflow](docs/AGENT_GIT_WORKFLOW.md)
for worktrees, checks, inline PR screenshots and merging.

## Open the browser preview

From the repository root:

```sh
npm install
npm run build:native:dev
npm run dev:browser
```

Open [http://localhost:5173](http://localhost:5173). The browser preview uses
the same staged native addon and save-command boundaries as the desktop app.
Its local career is stored under `apps/desktop/.cbb-preview/`.

If T3 Code's collaborative browser isolates `localhost`, open the same server
through the Mac's active LAN address instead. List the active address with:

```sh
for device in en0 en1; do ipconfig getifaddr "$device" 2>/dev/null; done
```

Then open `http://<active-address>:5173/`. For the current workstation session,
that address is [http://192.168.53.7:5173](http://192.168.53.7:5173).

Verify both renderer transforms and the native save bridge at any time:

```sh
npm run preview:health
```

`dev:browser` listens on all local interfaces and remains independent of the
Electron window lifecycle. Stop it with `Ctrl+C`.

## Run the desktop app

```sh
npm run build:native:dev
npm run dev
```

## Validate the build

```sh
npm run typecheck
npm run test:ts
cargo test --workspace
npm run build
```

Release packaging and the complete verification matrix are documented in
[`docs/testing.md`](docs/testing.md) and [`docs/release-matrix.md`](docs/release-matrix.md).
