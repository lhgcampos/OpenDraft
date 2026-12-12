# Saved browser editing benchmark

Run against the browser test build with a synthetic project. It exercises editing,
autosave and recovery using the fixture's local storage.

## Setup

Install the repository dependencies, build the fixture and serve it on loopback.
Install Playwright's Chromium build or set `OPENDRAFT_CHROMIUM` to a Chromium
executable on your machine.

```sh
npm ci
npx playwright install chromium
npm run build:web -- --test-fixtures --out-dir /tmp/od-editing-preview
python3 -m http.server 4187 --bind 127.0.0.1 --protocol HTTP/1.1 --directory /tmp/od-editing-preview
```

Keep each preview serving its own output directory. Record the source revision
and any uncommitted patch hash. Reports also hash the served entry bundle, so a
label cannot silently substitute for build identity. Validate a standard minified
production build separately before submitting a change.

## Measure

From the repository root (change the label, port and output prefix per revision):

```sh
node test-script/browser-editing/run.mjs http://127.0.0.1:4187 REVISION /tmp/main-short short
node test-script/browser-editing/run.mjs http://127.0.0.1:4187 REVISION /tmp/main-150 150
```

Optional arguments after the output prefix are:
`[short|150] [off|profile] [page|speed] [on|off navigator] [on|off spellcheck]`.
Run one browser at a time. Alternate/reverse revision order across rounds. Compare
unprofiled runs first, then make **separate** CPU-sampled runs:

```sh
node test-script/browser-editing/run.mjs http://127.0.0.1:4187 REVISION /tmp/main-cpu 150 profile
node test-script/browser-editing/profile-summary.mjs /tmp/main-cpu.cpuprofile > /tmp/main-cpu-summary.json
```

Open the `.cpuprofile` in Chrome DevTools Performance/JavaScript Profiler to inspect
the complete call tree. Summary inclusive times overlap and must not be summed.

The harness creates a saved project, loads it through the normal editor route and
waits for dictionaries. It inserts 120 characters in a dialogue near the middle,
then deletes them with 120 Backspace keydowns (119 repeat events). It verifies:

- A **measured 150 pages** for the long fixture (3,110 blocks), rather than a page
  estimate from character count. The short control currently measures 11 pages.
- Active Page/Speed view, Navigator and spellcheck settings; `en_US` works and
  the common word “the” is not marked as misspelled.
- Exactly +120/-120 document size changes, 120 events per phase, the restored
  document and caret, successful local saves, and actual recovery writes.
- The locally saved document contains the restored body.

Autosave is set to the supported minimum **5 seconds** to exercise it during both
phases (the normal default is 30 seconds). This is a persistence stress condition.
The measurement interval includes the 1.5-second tail after each input phase;
reported saves/recovery also include final settling. Recovery timings measure
`localStorage.setItem`, not the whole serialization path. CPU traces include the
serialization work.

Requested typing/repeat delays are 50/33 ms. Playwright serializes input commands,
so these are not guaranteed hardware or OS repeat rates. Keydown-to-rAF-plus-timeout
is an **event-loop/render opportunity proxy**, not input-to-photon latency. CPU
metrics are CDP Task/Script/Layout/Style duration deltas. Headless Chromium on a
cloud VM cannot reproduce a reporter's browser, GPU, WebKitGTK or desktop session.
Do not claim the issue fixed on that hardware solely from these measurements.

Outputs: JSON with validated metrics and build/fixture hashes, a screenshot, and
optionally a CPU trace. A failed fixture is an invalid run, not a fast result.
Keep raw results out of the repo. The recorded comparison, CPU traces and their
limits are in the description and branch of
[PR #277](https://github.com/Proteus-Technologies-Private-Limited/OpenDraft/pull/277).
