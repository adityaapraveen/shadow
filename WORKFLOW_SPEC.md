# Workflow format v1

The Go structures in runtime/workflow.go define a versioned JSON representation. A workflow stores its name, origin and pathname, ordered actions and one outcome. A semantic target has a role and name. Query and fragment data are excluded from the stored scope.

The compiler derives one prompt per observed eligible text edit. The run binds values in memory. The user selects a literal outcome or verifies against a bound input. A digest of validated canonical JSON binds approval to workflow content.

## Desktop file copy v1

The versioned desktop definition has a workflow name and one filesystem.copy action. It prompts for a source and destination basename at each run. The host stores a separate folder binding using the selected absolute path and local directory identity. Its approval digest covers both the definition and binding. The runtime prepares a file preflight, a copy, and a post-publication SHA-256 verification. The files named during teaching are examples in memory and do not become persistent inputs.
