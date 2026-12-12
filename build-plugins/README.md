# build-plugins/

Optional build-time plugins can live here. The Electron and web builds load
the entries listed in `OPENDRAFT_PLUGINS`
(`scripts/renderer_plugins.cjs`).

- `OD-Sidekick/`: <https://github.com/Proteus-Technologies-Private-Limited/OD-Sidekick>,
  at a reviewed revision.
- `OD-Scribe/`: <https://github.com/Proteus-Technologies-Private-Limited/OD-Scribe>,
  with its own runtime packages installed (`npm ci` below).

Everything here except this file is git-ignored. Nothing in this folder is
built unless `OPENDRAFT_PLUGINS` names it, so local builds are unchanged. To
build the release set locally:

```bash
git clone https://github.com/Proteus-Technologies-Private-Limited/OD-Sidekick build-plugins/OD-Sidekick
git clone https://github.com/Proteus-Technologies-Private-Limited/OD-Scribe build-plugins/OD-Scribe
npm ci --prefix build-plugins/OD-Scribe --omit=dev --legacy-peer-deps
OPENDRAFT_PLUGINS=build-plugins/OD-Sidekick/src/register.ts:build-plugins/OD-Scribe/src/register.ts npm run build:web
```

`Dockerfile.combined` copies this folder into its frontend build stage, so the
web build sees the same paths. This file keeps the folder in the Docker build
context even when no add-on is checked out.
