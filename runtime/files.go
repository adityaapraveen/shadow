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

// CopyWorkflow has two basename inputs. The desktop host binds its local folder
// separately, and includes that binding in the approval.
type CopyWorkflow struct {
	Version int    `json:"version"`
	Name    string `json:"name"`
	Action  string `json:"action"`
}

type FolderBinding struct {
	Path     string `json:"path"`
	Identity string `json:"identity"`
}

func CompileCopy(name string) CopyWorkflow {
	return CopyWorkflow{Version: 1, Name: strings.TrimSpace(name), Action: CopyFile}
}

func ValidFilename(name string) bool {
	return validText(name, 255) && name != "." && name != ".." &&
		!strings.ContainsAny(name, "/\\") && !strings.HasPrefix(name, ".shadow-copy-")
}

func ValidateFileArguments(files FileArguments) error {
	if !ValidFilename(files.Source) || !ValidFilename(files.Destination) {
		return errors.New("Choose two plain file names within the approved folder.")
	}
	if files.Source == files.Destination {
		return errors.New("Choose a different name for the copy.")
	}
	return nil
}

func ApproveCopy(workflow CopyWorkflow, folder FolderBinding) (string, error) {
	if workflow.Version != 1 || workflow.Action != CopyFile || !validText(workflow.Name, 100) {
		return "", errors.New("Enter a workflow name between 1 and 100 bytes.")
	}
	if folder.Path == "" || folder.Identity == "" {
		return "", errors.New("Choose a folder before approving.")
	}
	data, err := json.Marshal(struct {
		Workflow CopyWorkflow
		Folder   FolderBinding
	}{workflow, folder})
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:]), nil
}

func PrepareCopy(workflow CopyWorkflow, approved FolderBinding, digest string, current FolderBinding, caps []string, files FileArguments) (Plan, error) {
	hash, err := ApproveCopy(workflow, approved)
	if err != nil {
		return Plan{}, err
	}
	if hash != digest || approved != current {
		return Plan{}, errors.New("The approved workflow or folder changed. Teach the workflow again.")
	}
	if !slices.Contains(caps, CopyFile) || !slices.Contains(caps, VerifyFile) {
		return Plan{}, errors.New("This device cannot copy and verify files.")
	}
	if err := ValidateFileArguments(files); err != nil {
		return Plan{}, err
	}
	return Plan{
		Steps:        []Operation{{Action: CopyFile, Files: &files}},
		Verification: &Operation{Action: VerifyFile, Files: &files},
	}, nil
}
