# Threat model

The packaged extension, local profile and Go runtime form the trusted base. Web pages and demonstrations are untrusted data.

- **Ambient control.** Manual recording uses activeTab. Automatic opening requests persistent site access on opt-in and requires a remembered address, authenticated desktop session and exact document binding. A narrowly scoped localhost launch script signals the worker. Compromise of either local profile can expose navigation credentials. Revoke automatic opening in the extension and remove site permissions if exposed.
- **Sensitive capture.** Recording is initiated explicitly, indicated on the page and expires. The log captures labels with bounded lengths and an explicitly selected visible outcome. Text edits require opt-in and the recorder reads no typed values. Use nonsensitive labels and outcomes.
- **Target manipulation.** Exact semantic resolution rejects ambiguous, unavailable and unsupported controls. DOM data is rendered as text. A page can still attach arbitrary effects to a button. Workflows should use a trusted local app.
- **False proof.** The result must be false before the run and true afterward. DOM evidence does not establish a durable external write. Such an adapter needs independent read-back.
- **Duplicated effects.** Journal before dispatch, serialize runs, avoid effect retries and mark abandoned runs interrupted. Cancellation stops later dispatches but cannot retract a browser event already delivered.
- **Local compromise.** The approval digest binds exact content under a trusted host. Browser storage belongs to the profile and is not encrypted by Shadow.

## Desktop boundary

The app uses an ephemeral embedded web context with a local asset allowlist, a restrictive content policy and no external navigation. The bridge accepts named operations and sends bounded structured data to a short-lived Go process via private pipes. Local package integrity remains part of the trust boundary.

The adapter opens each directory component without following symlinks, binds both roles to directory identities, and uses plain basenames. It stages into a private temporary file in the approved destination and publishes a hard link to the open inode with no overwrite. History is updated before effect dispatch. A crash across publication and journal persistence can leave a copy or a staging file requiring inspection. A privileged or same-user process able to edit Shadow's private store is outside the application's trust boundary.
