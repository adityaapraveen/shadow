//go:build linux && cgo

package backend

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
)

const sampleText = "Weekly report\nCompleted tasks: 12\nOpen tasks: 3\n"

// The host supplies the workspace. No path or content comes from the UI.
func createSample(directory string) (map[string]string, error) {
	failure := errors.New("Could not create a practice file. Check workspace permissions and free space.")
	parent, err := openFolder(directory)
	if err != nil {
		return nil, failure
	}
	defer parent.fd.Close()
	name := "practice-" + id()
	base := int(parent.fd.Fd())
	if syscall.Mkdirat(base, name, 0700) != nil {
		return nil, failure
	}
	dir, err := syscall.Openat(base, name, syscall.O_DIRECTORY|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
	if err != nil {
		return nil, failure
	}
	defer syscall.Close(dir)
	const source = "weekly-report.txt"
	fd, err := syscall.Openat(dir, source, syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL|syscall.O_CLOEXEC, 0600)
	if err != nil {
		return nil, failure
	}
	file := os.NewFile(uintptr(fd), source)
	_, writeErr := file.WriteString(sampleText)
	if file.Close() != nil || writeErr != nil {
		return nil, failure
	}
	return map[string]string{"folder": filepath.Join(directory, name), "source": source}, nil
}
