# Bug Assessment: An agent's close says nothing about a tab Chrome failed to close

- **Slug**: agent-close-failure-unreported
- **Created**: 2026-12-19
- **Source**: pasted text (open item from the pre-publication code review)
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> An agent `close` reports nothing for a tab Chrome failed to close (FR-015 asks only for refused
> and unknown IDs).

## Symptom

`node agent/tabs.mjs close 812 815` where Chrome refuses to close tab 815 answers with 812 under
`closed` and no word about 815: it is in neither `closed` nor `skipped`. The agent cannot tell the
user that a tab it was asked to close is still open. Expected: every requested ID comes back,
closed or with the reason it is still open.

## Reproduction

Read from the code, not run. Chrome refuses `chrome.tabs.remove` for example while the user drags
a tab ("Tabs cannot be edited right now (user may be dragging a tab)."). A test can provoke it by
making `chrome.tabs.remove` reject for one ID in the worker.

1. Request `close` for two closable tabs, A and B, while Chrome refuses to remove B.
2. `closeTabs()` removes A, retries B on its own, fails, and drops B's restore entry.
3. The answer lists A under `closed`; B is missing from both lists.

## Suspected Code Paths

- `extension/worker/closing.js:32` `closeTabs()` — tabs that fail are collected in `failed`, their
  restore entries removed, and they are left out of the returned entries; the caller gets no list of
  failures.
- `extension/worker/agent-requests.js:92` `agentHandlers.close` — builds `closed` from the returned
  entries and `skipped` from its own checks; a failed tab falls through both.
- `specs/003-agent-bridge/spec.md` FR-015 — "MUST report every refused or unknown ID with its
  reason"; a tab Chrome could not close is neither, so the code matches the spec as written.
- `specs/003-agent-bridge/contracts/cli.md` — the `close` answer (`closed`, `skipped`) has no place
  for such a tab.

## Root Cause Hypothesis

Confidence: high. `closeTabs()` was written for automatic checks, where a tab that could not close
simply stays for the next check. The agent path reused it, and FR-015 only named the cases the
extension decides itself.

## Proposed Remediation

**Preferred**: the fix starts in the spec. Extend FR-015 so that `close` reports every requested ID
that is still open afterwards; then have `closeTabs()` also return the IDs it failed to close, and
`agentHandlers.close` add them to `skipped` with a reason such as `Chrome did not close this tab:
<message>. Try again.` The CLI contract gains that reason; the shape of the answer does
not change.

**Alternatives**:

- A separate `failed` list in the answer: clearer to tell apart from refusals, but a contract
  change agents must learn; `skipped` with a reason already means "still open, here is why".

**Files likely to change**:

- `specs/003-agent-bridge/spec.md`, `contracts/cli.md`
- `extension/worker/closing.js`, `extension/worker/agent-requests.js`
- `tests/agent.spec.mjs`

**Tests to add or update**:

- Agent close with `chrome.tabs.remove` made to reject for one tab: the answer lists the other tab
  under `closed` and the failed one under `skipped` with the reason, and the failed tab has no
  restore entry.

## Risks & Considerations

- `closeTabs()` also serves the automatic check and the popup's Close now; their callers must keep
  working with the extra return value (return an object or add a property, and update every
  caller).

## Open Questions

- None.
