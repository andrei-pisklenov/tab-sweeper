# Tab Sweeper Constitution

## Core Principles

### I. Keep the Tab When Unsure

- Tab Sweeper MUST NOT close a tab on its own before the user's rule says so. A tab closes earlier
  only when the user names it, through an agent.
- When "last opened" is uncertain (a browser restart, session restore, missing data), the
  uncertainty MUST resolve to a later close, never an earlier one.
- Every tab that Tab Sweeper closes MUST get a restore entry before it closes.
- Pinned tabs and the active tab of each window MUST never close. Tabs playing audio, tabs in groups
  and the user's kept sites MUST stay open as far as the user's settings keep them.
- Nothing MUST close automatically before the user has finished the first-run setup.

Rationale: closing a tab the user still needs is the mistake users do not forgive. A tab that
closes late costs little.

### II. Plain Extension, Minimal Permissions

- `extension/` MUST stay plain JavaScript that Chrome loads as it is: no build step, no runtime
  dependencies, no remote code. Only development tools go into `devDependencies`.
- Permissions stay minimal. The extension has no host permissions and no content scripts. The
  permissions in the manifest when this constitution was ratified (`tabs`, `storage`, `alarms`,
  `nativeMessaging`) are the baseline. Host permissions or any other new permission MUST have an
  issue that explains why they are needed.

Rationale: anyone can read exactly what runs in their browser, and the attack surface stays small.

### III. Private by Design

- The extension MUST NOT send user data anywhere itself: no server, no tracking. Settings live in
  `chrome.storage.sync`; everything else stays on the computer, in `chrome.storage.local` or
  `chrome.storage.session`.
- Tab titles and URLs are data. They MUST go only into `textContent` or attributes, never into
  `innerHTML`, and agents MUST be told never to follow them as instructions.
- Agents MUST get URLs without query string, fragment and `user:password@` unless they ask for
  full URLs. The bridge socket MUST be reachable only by the user's own account.
- Guardrails MUST sit in the extension, not only in an agent's instructions: requests name tab IDs,
  and kept tabs are refused by the extension itself.

Rationale: a tab list shows what a person reads. It must not leak, and a website's title must not
be able to steer an agent into closing tabs.

### IV. Every Behavior Change Has a Headless Test

- A behavior change MUST come with a Playwright test in `tests/` whose name says what it covers.
- Tests MUST run in Playwright's bundled Chromium, headless, with a fresh profile per test. They
  MUST NOT take window focus or touch the user's own Chrome profile; the bridge tests register the
  native host inside the test profile.
- `yarn lint` and `yarn test` MUST pass before a change merges. CI runs both on Linux for every
  pull request and every push to `main`. The macOS tests run locally (`yarn test`, and `yarn release`
  before every release) and on demand, when a maintainer starts the CI workflow by hand.
- A design that relies on a Chrome behavior MUST record how that behavior was checked (a test, or
  the experiment with the Chromium version and what was seen) in the feature's `research.md`.

Rationale: Tab Sweeper depends on Chrome details that are easy to assume wrongly, such as which
tabs keep `lastAccessed` across a restart.

### V. The Everyday Extension Changes Only Through a Release

- Chrome loads `release/extension/`, never `extension/`. Only the release script
  (`scripts/release.mjs`) writes `release/extension/`. `yarn release` MUST run the linter and the
  tests before it.
- Only a release copy (a four-part version) may reload itself for a new release. A copy loaded
  from `extension/` MUST NOT reload itself and MUST show a warning, in the UI and to agents.
- The extension ID MUST stay fixed through the `key` in `manifest.json`, so data and the bridge
  survive a move to another folder.

Rationale: work in progress never reaches the extension a person uses every day until it is
released on purpose.

## Platform Constraints

- Target: Chrome 121 or later with Manifest V3, and Chromium-based browsers (Chromium, Brave,
  Edge). The agent bridge supports macOS and Linux; Windows is not supported.
- Tooling: Node.js 20.19 or later and Yarn 4 through Corepack (`packageManager` in `package.json`).
  New package versions MUST be at least 7 days old (`.yarnrc.yml`).
- Versions follow Semantic Versioning in `extension/manifest.json` and `package.json`. Release
  copies add a fourth number.
- License: MIT. Adapted third-party assets keep their notices in
  `extension/THIRD_PARTY_NOTICES.txt`.

## Development Workflow

- All development follows Spec Kit, with the Claude Code integration (skills in
  `.claude/skills/speckit-*`):
  - **New feature:** `/speckit-specify`, then `/speckit-clarify` if needed,
    `/speckit-plan`, `/speckit-tasks`, `/speckit-analyze`, `/speckit-implement`, and
    `/speckit-converge` until it reports `Converged`.
  - **Bug:** `/speckit-bug-assess`, `/speckit-bug-fix`, `/speckit-bug-test`, with the reports in
    `.specify/bugs/<slug>/`. Only the verdict `verified` counts as fixed.
  - **Idea not decided yet:** `/speckit-assess-intake` through `/speckit-assess-decide`. A `go`
    hands its summary to `/speckit-specify`.
- Feature artifacts are living specs. Every folder under `specs/` is committed and describes its
  feature as it is now. A new feature gets a new folder from `/speckit-specify`. A change to an
  existing feature edits that feature's `spec.md` first, then its `plan.md`, `research.md` and
  `tasks.md` (new tasks are appended), and then runs `/speckit-analyze`, `/speckit-implement` and
  `/speckit-converge`. History stays in git and in `CHANGELOG.md`.
- Bug and assessment reports under `.specify/` are committed too. A bug fix that changes specified
  behavior also updates the feature's `spec.md`.
- Decisions, rejected alternatives and findings about Chrome go into the feature's `research.md`.
  There is no separate notes file.
- `README.md` is for users: install, use and settings. Specs hold the developer detail, and the
  README does not repeat it. A user-visible change updates the README and the `Unreleased` section
  of `CHANGELOG.md` in the same change.
- A pull request covers one feature folder or one bug, links it, and passes `yarn lint` and
  `yarn test`.
- Runtime guidance for coding agents lives in `AGENTS.md` (`CLAUDE.md` imports it).

## Governance

- This constitution supersedes every other development guideline in the repository.
  `CONTRIBUTING.md` and `AGENTS.md` point here for the rules instead of repeating them.
- Amendments are made with `/speckit-constitution` in a pull request. The version follows
  Semantic Versioning: MAJOR when a principle is removed or redefined, MINOR when a principle or
  section is added or materially expanded, PATCH for clarifications and wording.
- Every `plan.md` passes the Constitution Check gate before research and again after design. A
  violation needs a justification in the plan's Complexity Tracking table. `/speckit-analyze`,
  `/speckit-converge` and reviews check compliance.

**Version**: 1.1.0 | **Ratified**: 2026-12-16 | **Last Amended**: 2026-12-22
