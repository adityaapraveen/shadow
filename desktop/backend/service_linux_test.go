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
	if _, result := f.copy(ctx, files); result != "cancelled" {
		t.Fatalf("expected cancellation, got %s", result)
	}
	if _, err := os.Stat(filepath.Join(path, files.Destination)); !os.IsNotExist(err) {
		t.Fatalf("cancelled run published a file: %v", err)
	}
	receipt, result := f.copy(context.Background(), files)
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
