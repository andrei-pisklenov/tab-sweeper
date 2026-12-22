# Bug Assessment: The popup says "Closes at the next check" while nothing closes

- **Slug**: due-tooltip-while-paused
- **Created**: 2026-12-19
- **Source**: pasted text (open item from the pre-publication code review)
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> The popup's "Due" tooltip says "Closes at the next check" while paused or held (popup.js:306).

## Symptom

In the popup's All tabs view, a due tab's "Due" label has the tooltip "Closes at the next check"
even when automatic closing is paused, or when the large-batch guard holds the due tabs for an OK.
In both cases the next check closes nothing. The "in 3 days" label of a tab that is not due yet
says "Closes around <time>", which is also untrue while paused. Expected: the tooltips match what
the status line already says ("Automatic closing is paused" or the tabs waiting for an OK).

## Reproduction

Read from the code, not run:

1. Pause automatic closing in the popup while a tab is due.
2. Open All tabs and point at the tab's "Due" label: "Closes at the next check".
3. The same with the guard on and more due tabs than its limit after a check held them.

## Suspected Code Paths

- `extension/popup.js:306` `allRow()` — the "Due" tooltip is a fixed text.
- `extension/popup.js:311` — the "Closes around <time>" tooltip ignores `settings.paused`.
- `extension/popup.js:61` `heldActive()` and `:65` `renderStatus()` — already tell the paused and
  held states apart for the status line.

## Root Cause Hypothesis

Confidence: high. The tooltips were written for the normal state, and the paused and held states
came later (the status line and Due now handle them; the All tabs tooltips were not updated).

## Proposed Remediation

**Preferred**: build both tooltips from the state `renderStatus()` uses:

- paused: "Past the limit. Automatic closing is paused." and "Due around <time>. Automatic closing
  is paused.";
- held (`heldActive()`): "Past the limit. Waits for your OK under Due now.";
- otherwise the current texts.

**Files likely to change**:

- `extension/popup.js`
- `tests/ui.spec.mjs`

**Tests to add or update**:

- Popup with a due tab: the "Due" tooltip in the normal, paused and held states.

## Risks & Considerations

- Wording only; nothing else reads these tooltips.

## Open Questions

- None.
