package runtime

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

const (
	CopyFile   = "filesystem.copy"
	VerifyFile = "filesystem.verify_copy"
)

type FileArguments struct {
	Source      string `json:"source"`
	Destination string `json:"destination"`
}

// CopyWorkflow has two basename inputs. The desktop host binds the two local
// folder roles separately and includes those bindings in the approval.
type CopyWorkflow struct {
	Version int    `json:"version"`
	Name    string `json:"name"`
	Action  string `json:"action"`
}

type FolderBinding struct {
	Path     string `json:"path"`
	Identity string `json:"identity"`
}

type CopyScope struct {
	Source      FolderBinding
	Destination FolderBinding
}

func CompileCopy(name string) CopyWorkflow {
	return CopyWorkflow{Version: 1, Name: strings.TrimSpace(name), Action: CopyFile}
}

func ValidFilename(name string) bool {
	return validText(name, 255) && name != "." && name != ".." &&
		!strings.ContainsAny(name, "/\\") && !strings.HasPrefix(name, ".shadow-copy-")
}

func ValidateFileArguments(files FileArguments, scope CopyScope) error {
	if !ValidFilename(files.Source) || !ValidFilename(files.Destination) {
		return errors.New("Choose plain file names within the approved folders.")
	}
	if files.Source == files.Destination && scope.Source.Identity == scope.Destination.Identity {
		return errors.New("Choose a different name for the copy.")
	}
	return nil
}

func ApproveCopy(workflow CopyWorkflow, scope CopyScope) (string, error) {
	if workflow.Version != 1 || workflow.Action != CopyFile || !validText(workflow.Name, 100) {
		return "", errors.New("Enter a workflow name between 1 and 100 bytes.")
	}
	if scope.Source.Path == "" || scope.Source.Identity == "" || scope.Destination.Path == "" || scope.Destination.Identity == "" {
		return "", errors.New("Choose source and destination folders before approving.")
	}

	var approval any = struct {
		Workflow CopyWorkflow
		Scope    CopyScope
	}{workflow, scope}
	if scope.Source == scope.Destination {
		// Keep the original canonical payload so saved same-folder approvals still work.
		approval = struct {
			Workflow CopyWorkflow
			Folder   FolderBinding
		}{workflow, scope.Source}
	}
	data, err := json.Marshal(approval)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:]), nil
}

func PrepareCopy(workflow CopyWorkflow, approved CopyScope, digest string, current CopyScope, caps []string, files FileArguments) (Plan, error) {
	hash, err := ApproveCopy(workflow, approved)
	if err != nil {
		return Plan{}, err
	}
	if hash != digest || approved != current {
		return Plan{}, errors.New("The approved workflow or a folder changed. Teach the workflow again.")
	}
	if !slices.Contains(caps, CopyFile) || !slices.Contains(caps, VerifyFile) {
		return Plan{}, errors.New("This device cannot copy and verify files.")
	}
	if err := ValidateFileArguments(files, approved); err != nil {
		return Plan{}, err
	}
	return Plan{
		Steps:        []Operation{{Action: CopyFile, Files: &files}},
		Verification: &Operation{Action: VerifyFile, Files: &files},
	}, nil
}
