# Workflow format v1

The Go structures in runtime/workflow.go define a versioned JSON representation. A workflow stores its name, origin and pathname, ordered actions and one outcome. A semantic target has a role and name. Query and fragment data are excluded from the stored scope.

The compiler derives one prompt per observed eligible text edit. The run binds values in memory. The user selects a literal outcome or verifies against a bound input. A digest of validated canonical JSON binds approval to workflow content.

## Desktop file copy v1

The versioned desktop definition has a workflow name and one filesystem.copy action. It prompts for a source and destination basename at each run. The host stores source and destination folder bindings using selected absolute paths and local directory identities. The approval digest commits to both roles when the bindings differ. A same-folder workflow uses the original canonical approval payload, so stored approvals remain valid after the SQLite v2 migration. The runtime prepares a file preflight, a copy, and a post-publication SHA-256 verification. The files named during teaching are examples in memory and do not become persistent inputs.


A browser workflow can also teach a download as its outcome. The outcome stores the named link and one approved local resource pathname. The compiler emits this download as the final operation. The browser checks the fresh transfer identifier as the postcondition, with no download bytes or identifier in the general run journal.


A download outcome can opt in to revealing the completed file in the desktop file manager. The choice is included in the approval digest. The runtime emits a separate post-verification action, and earlier workflow approvals remain valid when the option is absent.
