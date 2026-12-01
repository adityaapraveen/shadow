# Adapter guide

The current browser host demonstrates the adapter contract. It advertises its supported operations, checks scope, binds an exact document, resolves a semantic target, and returns a categorical result. The interpreter owns ordering and transitions. Pass a typed operation across the seam, never script or selector strings supplied by the workflow.

- Return ambiguous when multiple compatible visible controls match.
- Distinguish missing capability at preparation from a missing target during execution.
- Persist the dispatch boundary before an effect. Report interruption if the adapter cannot determine whether it completed.
- Verify observable state independently of the acknowledgment from the action.
- Bound I/O and cancellation and keep secret values out of diagnostics.

For the production browser boundary see [browser.js](extension/browser.js), [content.js](extension/content.js), and the [action protocol](ACTION_PROTOCOL.md). A native adapter SDK will follow the first native integration.
