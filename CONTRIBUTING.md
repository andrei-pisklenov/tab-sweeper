# Contributing to Tab Sweeper

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Before you start

- **Bugs:** open an issue with the steps to reproduce, what you expected, and your Chrome version
  and operating system. The bug report form asks for these.
- **Features and larger changes:** open an issue first, so we can agree on the approach before you
  spend time on it.
- **Security problems:** don't open an issue. See [SECURITY.md](SECURITY.md).

## Set up

You need Node.js 20.19 or later (see `engines` in `package.json`), Yarn 4 and Google Chrome or
Chromium. Yarn comes through Corepack, which Node.js 20 to 24 include; on Node.js 26 and later,
install it first with `npm install --global corepack`. `packageManager` in `package.json` picks the
Yarn version, so everyone uses the same one.

```bash
corepack enable
```

```bash
yarn install
```

```bash
yarn playwright install chromium
```

For the development workflow you also need [Spec Kit](https://github.com/github/spec-kit) 1.5.1,
which needs Python 3.11 or later and [uv](https://docs.astral.sh/uv/), and
[Claude Code](https://www.anthropic.com/claude-code), which runs its skills:

```bash
uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.5.1
```

```bash
specify version
```

Load the extension as described in the [README](README.md#install).

## How we work

Tab Sweeper is developed with Spec Kit. The rules and the workflow for features, bugs and ideas are
in the [constitution](.specify/memory/constitution.md); read it before you start. How each existing
feature works, and why, is in [specs/](specs/); read the `research.md` of the feature you change.
Run the `/speckit-*` skills in Claude Code from the repository root.

The Spec Kit extensions `bug` and `assess` are installed. Two others are left out on purpose:
`git`, whose mandatory hook creates a branch before every `/speckit-specify` and which can commit
on its own after other commands (branches and commits stay your choice), and `agent-context`,
which rewrites a managed block in `CLAUDE.md` or `AGENTS.md` (both are written by hand here).

The skills' scripts find the feature folder in `.specify/feature.json`, which `/speckit-specify`
writes for the newest feature and git ignores. To work on an existing folder, have the scripts run
with two variables (tell Claude Code to put them in front of each script call): the first names
the folder, the second keeps the scripts from writing it into that file, where later runs would
pick it up. For example:

```bash
SPECIFY_FEATURE_DIRECTORY=specs/003-agent-bridge SPECIFY_FEATURE_NO_PERSIST=1 .specify/scripts/bash/check-prerequisites.sh --json
```

## Check your change

```bash
yarn lint
```

```bash
yarn test
```

The tests run Playwright's bundled Chromium headless, with a fresh profile per test, so no window
opens and nothing touches your own Chrome profile.

If your change shows in the popup or on the settings page, run `yarn screenshots` to retake the
README's pictures (`docs/media/`). It uses the same headless Chromium, with made-up tabs.

To try your change in your own Chrome, run `yarn release` (lint, tests, then a copy to
`release/extension/`). A loaded release copy picks it up within about a minute.

## Pull requests

Open a pull request for one spec folder or one bug report, and link it in the description.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE),
and you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
