//go:build linux && cgo

package backend

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"shadow/runtime"
)

func prepareFixture(t *testing.T) (string, string, Workflow, runtime.FileArguments) {
	t.Helper()
	root := t.TempDir()
	data := filepath.Join(root, "data")
	folder := filepath.Join(root, "files")
	if err := os.Mkdir(folder, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "source.md"), []byte("synthetic draft\n"), 0600); err != nil {
		t.Fatal(err)
	}
	files := runtime.FileArguments{Source: "source.md", Destination: "copy.md"}
	request := Request{Op: "preview", Name: "Preserve a draft", Folder: folder, Files: files}
	planned, err := Handle(context.Background(), data, request)
	if err != nil {
		t.Fatal(err)
	}
	request.Op, request.Approval = "save", planned.(Preview).Approval
	saved, err := Handle(context.Background(), data, request)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(folder, files.Destination)); !os.IsNotExist(err) {
		t.Fatalf("approval touched the destination: %v", err)
	}
	return data, folder, saved.(Workflow), files
}

func TestDurableCopyAndHistory(t *testing.T) {
	data, folder, saved, files := prepareFixture(t)
	ctx := context.Background()
	request := Request{Op: "run", ID: saved.ID, Files: files}
	value, err := Handle(ctx, data, request)
	if err != nil || value.(Run).Status != "verified" {
		t.Fatalf("expected a verified copy, got %+v: %v", value, err)
	}
	assertContent := func() {
		t.Helper()
		bytes, err := os.ReadFile(filepath.Join(folder, files.Destination))
		if err != nil || string(bytes) != "synthetic draft\n" {
			t.Fatalf("copy contents: %q, %v", bytes, err)
		}
	}
	assertContent()
	value, err = Handle(ctx, data, request)
	if err != nil || value.(Run).Status != "failed" || value.(Run).Reason != reasonMessage("destination_exists") {
		t.Fatalf("expected collision, got %+v: %v", value, err)
	}
	assertContent()
	snapshot, err := Handle(ctx, data, Request{Op: "list"})
	if err != nil || len(snapshot.(Snapshot).Workflows) != 1 || len(snapshot.(Snapshot).Runs) != 2 {
		t.Fatalf("unexpected reopened store: %+v, %v", snapshot, err)
	}
}

func TestFilesystemBoundaries(t *testing.T) {
	data, folder, saved, files := prepareFixture(t)
	outside := filepath.Join(t.TempDir(), "other.md")
	if err := os.WriteFile(outside, []byte("outside"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(folder, "linked.md")); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for _, args := range []runtime.FileArguments{
		{Source: "linked.md", Destination: files.Destination},
		{Source: files.Source, Destination: "linked.md"},
	} {
		value, err := Handle(ctx, data, Request{Op: "run", ID: saved.ID, Files: args})
		if err != nil || value.(Run).Status != "failed" {
			t.Fatalf("symlink accepted: %+v, %v", value, err)
		}
	}
	old := folder + "-old"
	if err := os.Rename(folder, old); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(folder, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := Handle(ctx, data, Request{Op: "run", ID: saved.ID, Files: files}); err == nil {
		t.Fatal("replacement directory accepted")
	}
	if data, err := os.ReadFile(outside); err != nil || string(data) != "outside" {
		t.Fatalf("file outside the scope was touched: %q, %v", data, err)
	}
}

func TestVerificationRejectsChangedCopyAndCancelPreventsPublish(t *testing.T) {
	_, path, _, files := prepareFixture(t)
	f, err := openFolder(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.fd.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, result := (copyFolders{f, f}).copy(ctx, files); result != "cancelled" {
		t.Fatalf("expected cancellation, got %s", result)
	}
	if _, err := os.Stat(filepath.Join(path, files.Destination)); !os.IsNotExist(err) {
		t.Fatalf("cancelled run published a file: %v", err)
	}
	receipt, result := (copyFolders{f, f}).copy(context.Background(), files)
	if result != "ok" {
		t.Fatal(result)
	}
	if err := os.WriteFile(filepath.Join(path, files.Destination), []byte("synthetic drift\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if result := f.verify(files, receipt); result != "verification_failed" {
		t.Fatalf("changed content was accepted: %s", result)
	}
}

func TestPublishUsesOpenInodeAndNeverReplaces(t *testing.T) {
	_, path, _, _ := prepareFixture(t)
	f, err := openFolder(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.fd.Close()
	stage, err := os.CreateTemp(path, ".shadow-copy-")
	if err != nil {
		t.Fatal(err)
	}
	defer stage.Close()
	if _, err := stage.WriteString("staged bytes"); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(stage.Name(), filepath.Join(path, "moved.txt")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("source.md", stage.Name()); err != nil {
		t.Fatal(err)
	}
	if err := f.publish(stage, "source.md"); !os.IsExist(err) {
		t.Fatalf("expected a collision, got %v", err)
	}
	if err := f.publish(stage, "published.txt"); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(path, "published.txt"))
	if err != nil || string(data) != "staged bytes" {
		t.Fatalf("published the wrong inode: %q, %v", data, err)
	}
}

func TestCopyAcrossApprovedFolders(t *testing.T) {
	ctx := context.Background()
	data, source, _, _ := prepareFixture(t)
	destination := filepath.Join(filepath.Dir(source), "archive")
	alternate := filepath.Join(filepath.Dir(source), "alternate")
	for _, path := range []string{destination, alternate} {
		if err := os.Mkdir(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	files := runtime.FileArguments{Source: "source.md", Destination: "source.md"}
	request := Request{Op: "preview", Name: "Back up notes", Folder: source, DestinationFolder: destination, Files: files}
	preview, err := Handle(ctx, data, request)
	if err != nil {
		t.Fatal(err)
	}
	request.Op, request.Approval, request.DestinationFolder = "save", preview.(Preview).Approval, alternate
	if _, err := Handle(ctx, data, request); err == nil {
		t.Fatal("draft approved writing to the wrong destination")
	}
	request.DestinationFolder = destination
	saved, err := Handle(ctx, data, request)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(destination, files.Destination)); !os.IsNotExist(err) {
		t.Fatalf("approval wrote a destination file: %v", err)
	}
	run := Request{Op: "run", ID: saved.(Workflow).ID, Files: files}
	outcome, err := Handle(ctx, data, run)
	if err != nil || outcome.(Run).Status != "verified" {
		t.Fatalf("expected a verified copy: %+v, %v", outcome, err)
	}
	for _, path := range []string{source, destination} {
		contents, err := os.ReadFile(filepath.Join(path, "source.md"))
		if err != nil || string(contents) != "synthetic draft\n" {
			t.Fatalf("unexpected file in %s: %q, %v", path, contents, err)
		}
	}
	if err := os.Rename(destination, destination+"-moved"); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(destination, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := Handle(ctx, data, run); err == nil {
		t.Fatal("copied into a replacement directory")
	}
	if _, err := os.Stat(filepath.Join(destination, files.Destination)); !os.IsNotExist(err) {
		t.Fatalf("replacement directory changed: %v", err)
	}
}

func TestMigratesV1WorkspaceWithoutReapproval(t *testing.T) {
	ctx := context.Background()
	data, folder, saved, files := prepareFixture(t)
	s, err := openStore(ctx, data)
	if err != nil {
		t.Fatal(err)
	}
	// Restore the original table shape and schema marker around a same-folder approval.
	err = s.script(`
BEGIN IMMEDIATE;
DROP TABLE media_runs;
DROP TABLE media_approvals;
ALTER TABLE workflows DROP COLUMN destination_folder;
ALTER TABLE workflows DROP COLUMN destination_identity;
INSERT INTO runs(id,workflow_id,started_at,finished_at,status)
SELECT 'legacy-run',id,created_at,created_at,'verified' FROM workflows;
PRAGMA user_version = 1;
COMMIT;
`)
	s.close()
	if err != nil {
		t.Fatal(err)
	}
	value, err := Handle(ctx, data, Request{Op: "list"})
	if err != nil {
		t.Fatal(err)
	}
	snapshot := value.(Snapshot)
	if len(snapshot.Workflows) != 1 || snapshot.Workflows[0].ID != saved.ID ||
		snapshot.Workflows[0].Folder != folder || snapshot.Workflows[0].DestinationFolder != folder ||
		len(snapshot.Runs) != 1 || snapshot.Runs[0].ID != "legacy-run" {
		t.Fatalf("original workspace state was not migrated: %+v", snapshot)
	}
	result, err := Handle(ctx, data, Request{Op: "run", ID: saved.ID, Files: files})
	if err != nil || result.(Run).Status != "verified" {
		t.Fatalf("original approval does not run: %+v, %v", result, err)
	}
}

func TestSampleInRelativeWorkspace(t *testing.T) {
	cwd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	relative, err := filepath.Rel(cwd, root)
	if err != nil {
		t.Fatal(err)
	}
	workspace := filepath.Join(relative, "data")
	result, err := Handle(context.Background(), workspace, Request{Op: "sample", Folder: root, Files: runtime.FileArguments{Source: "untrusted.txt"}})
	if err != nil {
		t.Fatal(err)
	}
	sample := result.(map[string]string)
	if filepath.Dir(sample["folder"]) != filepath.Join(root, "data") || sample["source"] != "weekly-report.txt" {
		t.Fatalf("Unexpected selection %v", sample)
	}
	data, err := os.ReadFile(filepath.Join(sample["folder"], sample["source"]))
	if err != nil || string(data) != sampleText {
		t.Fatalf("Unexpected report %q, %v", data, err)
	}
}

func TestMediaRecoveryAndScope(t *testing.T) {
	ctx := context.Background()
	data := t.TempDir()
	if err := os.Chmod(data, 0700); err != nil {
		t.Fatal(err)
	}
	s, err := openStore(ctx, data)
	if err != nil {
		t.Fatal(err)
	}
	err = s.script(`INSERT INTO media_runs(id,name,started_at,status) VALUES('unfinished','Pause VLC','2026-12-01T00:00:00Z','running');
 INSERT INTO media_approvals(target) VALUES('Paused');`)
	s.close()
	if err != nil {
		t.Fatal(err)
	}
	v, err := Handle(ctx, data, Request{Op: "list"})
	if err != nil {
		t.Fatal(err)
	}
	snapshot := v.(Snapshot)
	if len(snapshot.Runs) != 1 || snapshot.Runs[0].Status != "interrupted" || len(snapshot.Media) != 1 {
		t.Fatal(snapshot)
	}
	if _, err := Handle(ctx, data, Request{Op: "mediaForget", Target: "Paused"}); err != nil {
		t.Fatal(err)
	}
	for _, target := range []string{"Paused", "Playing", "Stop", "Quit", ""} {
		if _, err := Handle(ctx, data, Request{Op: "mediaRun", Target: target}); err == nil {
			t.Fatalf("allowed %q", target)
		}
	}
}

func TestRevealOnlyOriginalVerifiedFile(t *testing.T) {
	_, folder, _, _ := prepareFixture(t)
	dir, err := openFolder(folder)
	if err != nil {
		t.Fatal(err)
	}
	defer dir.fd.Close()
	name := "report #1%.txt"
	path := filepath.Join(folder, name)
	if err = os.WriteFile(path, []byte("report"), 0600); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	send := func(uri string) bool {
		calls++
		if uri != "file://"+folder+"/report%20%231%25.txt" {
			t.Errorf("unexpected URI %q", uri)
		}
		return false
	}
	check := func(ctx context.Context, want string) {
		t.Helper()
		if got := revealCopy(ctx, dir.binding, name, receipt{info: info}, send); got != want {
			t.Fatalf("got %s, want %s", got, want)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	check(ctx, "reveal_uncertain")
	cancel()
	check(ctx, "reveal_skipped")
	if err = os.Rename(path, path+".original"); err != nil {
		t.Fatal(err)
	}
	if err = os.Symlink(path+".original", path); err != nil {
		t.Fatal(err)
	}
	check(context.Background(), "reveal_skipped")
	if calls != 1 {
		t.Fatalf("sent %d requests", calls)
	}
}
