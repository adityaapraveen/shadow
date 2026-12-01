# Shadow repository instructions

- Keep the Go runtime independent of platform APIs, storage, network and models.
- Treat DOM and demonstration data as untrusted. Scope and approve exact workflows before dispatch.
- Keep typed demonstration values and run-time bindings out of storage and diagnostics.
- Journal before effects and verify outcomes. Avoid automatic effect retries.
- Run native and browser tests and update IMPLEMENTATION_STATUS.md when behavior changes.

## GitHub checkpoints

Commit small, coherent milestones on feature branches and push them to the Shadow project's personal GitHub remote. Open one pull request per small feature, include the verification results, and merge after required checks pass and actionable reviews are resolved. Synchronize local main after each merge. Keep generated packages and local test data out of commits.
