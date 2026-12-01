package runtime

import "testing"

func TestCopyPlanBindsApproval(t *testing.T) {
	workflow := CompileCopy("  Make a copy  ")
	folder := FolderBinding{"/tmp/example", "2:10"}
	digest, err := ApproveCopy(workflow, folder)
	if err != nil {
		t.Fatal(err)
	}
	files := FileArguments{"source.txt", "copy.txt"}
	caps := []string{CopyFile, VerifyFile}
	plan, err := PrepareCopy(workflow, folder, digest, folder, caps, files)
	if err != nil {
		t.Fatal(err)
	}
	initial, err := Next(plan, Start())
	if err != nil || initial.Action != VerifyFile {
		t.Fatalf("expected file preflight, got %+v, %v", initial, err)
	}
	for _, tc := range []struct {
		name   string
		folder FolderBinding
		caps   []string
		files  FileArguments
	}{
		{"replaced folder", FolderBinding{folder.Path, "2:11"}, caps, files},
		{"missing verifier", folder, []string{CopyFile}, files},
		{"path traversal", folder, caps, FileArguments{"../outside", "copy.txt"}},
		{"existing source name", folder, caps, FileArguments{"source.txt", "source.txt"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := PrepareCopy(workflow, folder, digest, tc.folder, tc.caps, tc.files); err == nil {
				t.Fatal("unexpected authorization")
			}
		})
	}
}
