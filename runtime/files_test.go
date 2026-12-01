package runtime

import "testing"

func TestCopyPlanBindsApproval(t *testing.T) {
	workflow := CompileCopy("  Make a copy  ")
	folder := FolderBinding{"/tmp/example", "2:10"}
	scope := CopyScope{Source: folder, Destination: folder}
	digest, err := ApproveCopy(workflow, scope)
	if err != nil {
		t.Fatal(err)
	}
	const legacyApproval = "b97762fe4543d1ac8d42f0510acf797fe2441462561d57dfa8f9ee19a38fcfb2"
	if digest != legacyApproval {
		t.Fatalf("changed the original same-folder approval: %s", digest)
	}
	files := FileArguments{"source.txt", "copy.txt"}
	caps := []string{CopyFile, VerifyFile}
	plan, err := PrepareCopy(workflow, scope, digest, scope, caps, files)
	if err != nil {
		t.Fatal(err)
	}
	initial, err := Next(plan, Start())
	if err != nil || initial.Action != VerifyFile {
		t.Fatalf("expected file preflight, got %+v, %v", initial, err)
	}
	for _, tc := range []struct {
		name  string
		scope CopyScope
		caps  []string
		files FileArguments
	}{
		{"replaced folder", CopyScope{Source: folder, Destination: FolderBinding{folder.Path, "2:11"}}, caps, files},
		{"missing verifier", scope, []string{CopyFile}, files},
		{"path traversal", scope, caps, FileArguments{"../outside", "copy.txt"}},
		{"existing source name", scope, caps, FileArguments{"source.txt", "source.txt"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := PrepareCopy(workflow, scope, digest, tc.scope, tc.caps, tc.files); err == nil {
				t.Fatal("unexpected authorization")
			}
		})
	}
}

func TestCopyApprovalKeepsFolderRolesDistinct(t *testing.T) {
	workflow := CompileCopy("Back up notes")
	source := FolderBinding{"/tmp/source", "2:10"}
	destination := FolderBinding{"/tmp/archive", "2:11"}
	scope := CopyScope{Source: source, Destination: destination}
	digest, err := ApproveCopy(workflow, scope)
	if err != nil {
		t.Fatal(err)
	}
	swapped := CopyScope{Source: destination, Destination: source}
	files := FileArguments{"notes.txt", "notes.txt"}
	caps := []string{CopyFile, VerifyFile}
	if _, err := PrepareCopy(workflow, scope, digest, scope, caps, files); err != nil {
		t.Fatalf("same basename should work with distinct directories: %v", err)
	}
	if _, err := PrepareCopy(workflow, swapped, digest, swapped, caps, files); err == nil {
		t.Fatal("approval applied to reversed folder roles")
	}
	alias := CopyScope{Source: source, Destination: FolderBinding{"/tmp/alias", source.Identity}}
	if err := ValidateFileArguments(files, alias); err == nil {
		t.Fatal("same basename accepted with the same directory identity")
	}
}
