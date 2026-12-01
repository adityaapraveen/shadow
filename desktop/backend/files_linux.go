//go:build linux && cgo

package backend

/*
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdlib.h>
#include <unistd.h>
*/
import "C"

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"shadow/runtime"
)

const maxFileSize = 256 << 20

type folder struct {
	fd      *os.File
	binding runtime.FolderBinding
}

func openFolder(path string) (*folder, error) {
	if !filepath.IsAbs(path) || filepath.Clean(path) != path || path == "/" {
		return nil, errors.New("Choose a local folder other than the filesystem root.")
	}
	const flags = syscall.O_RDONLY | syscall.O_DIRECTORY | syscall.O_NOFOLLOW | syscall.O_CLOEXEC
	fd, err := syscall.Open("/", flags, 0)
	if err != nil {
		return nil, err
	}
	for _, part := range strings.Split(strings.TrimPrefix(path, "/"), "/") {
		next, openErr := syscall.Openat(fd, part, flags, 0)
		_ = syscall.Close(fd)
		if openErr != nil {
			return nil, errors.New("The folder is missing, inaccessible, or contains a symbolic link.")
		}
		fd = next
	}
	file := os.NewFile(uintptr(fd), path)
	var status syscall.Stat_t
	if err := syscall.Fstat(fd, &status); err != nil {
		file.Close()
		return nil, err
	}
	return &folder{
		fd:      file,
		binding: runtime.FolderBinding{Path: path, Identity: fmt.Sprintf("%d:%d", status.Dev, status.Ino)},
	}, nil
}

type copyFolders struct {
	source      *folder
	destination *folder
}

func openCopyFolders(source, destination string) (copyFolders, error) {
	input, err := openFolder(source)
	if err != nil {
		return copyFolders{}, fmt.Errorf("Source folder: %w", err)
	}
	if source == destination {
		return copyFolders{input, input}, nil
	}
	output, err := openFolder(destination)
	if err != nil {
		input.fd.Close()
		return copyFolders{}, fmt.Errorf("Destination folder: %w", err)
	}
	return copyFolders{input, output}, nil
}

func (f copyFolders) scope() runtime.CopyScope {
	return runtime.CopyScope{Source: f.source.binding, Destination: f.destination.binding}
}

func (f copyFolders) close() {
	f.source.fd.Close()
	if f.source != f.destination {
		f.destination.fd.Close()
	}
}

func (f *folder) path(name string) string {
	return fmt.Sprintf("/proc/self/fd/%d/%s", f.fd.Fd(), name)
}

func (f *folder) openRegular(name string) (*os.File, os.FileInfo, error) {
	fd, err := syscall.Openat(int(f.fd.Fd()), name, syscall.O_RDONLY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
	if err != nil {
		return nil, nil, err
	}
	file := os.NewFile(uintptr(fd), name)
	info, err := file.Stat()
	if err == nil && (!info.Mode().IsRegular() || info.Size() > maxFileSize) {
		err = errors.New("unsupported file")
	}
	if err != nil {
		file.Close()
		return nil, nil, err
	}
	return file, info, nil
}

// A destination of any type, including a dangling symlink, is a collision.
func (folders copyFolders) check(files runtime.FileArguments) string {
	source, _, err := folders.source.openRegular(files.Source)
	if err != nil {
		return "source_unavailable"
	}
	source.Close()
	_, err = os.Lstat(folders.destination.path(files.Destination))
	switch {
	case err == nil:
		return "destination_exists"
	case errors.Is(err, os.ErrNotExist):
		return "absent"
	default:
		return "folder_unavailable"
	}
}

type receipt struct {
	hash [sha256.Size]byte
	info os.FileInfo
}

func (folders copyFolders) copy(ctx context.Context, files runtime.FileArguments) (receipt, string) {
	f := folders.destination
	source, before, err := folders.source.openRegular(files.Source)
	if err != nil {
		return receipt{}, "source_unavailable"
	}
	defer source.Close()

	temp, err := os.CreateTemp(f.path(""), ".shadow-copy-")
	if err != nil {
		return receipt{}, "copy_failed"
	}
	defer func() {
		temp.Close()
		_ = syscall.Unlinkat(int(f.fd.Fd()), filepath.Base(temp.Name()))
	}()
	hash := sha256.New()
	count, err := io.Copy(io.MultiWriter(temp, hash), io.LimitReader(contextReader{ctx, source}, maxFileSize+1))
	if err != nil || count > maxFileSize {
		if ctx.Err() != nil {
			return receipt{}, "cancelled"
		}
		return receipt{}, "copy_failed"
	}
	after, err := source.Stat()
	if err != nil || count != before.Size() || after.Size() != before.Size() || after.ModTime() != before.ModTime() {
		return receipt{}, "source_changed"
	}
	if err := temp.Sync(); err != nil {
		return receipt{}, "copy_failed"
	}
	info, err := temp.Stat()
	if err != nil {
		return receipt{}, "copy_failed"
	}
	if ctx.Err() != nil {
		return receipt{}, "cancelled"
	}

	// Link the open inode itself. A replaced staging name cannot change what is published.
	// The destination is relative to the already-open directory, and the link never replaces it.
	if err := f.publish(temp, files.Destination); err != nil {
		if errors.Is(err, os.ErrExist) {
			return receipt{}, "destination_exists"
		}
		return receipt{}, "copy_failed"
	}
	if err := f.fd.Sync(); err != nil {
		return receipt{}, "publish_uncertain"
	}
	var sum [sha256.Size]byte
	copy(sum[:], hash.Sum(nil))
	return receipt{hash: sum, info: info}, "ok"
}

func (f *folder) publish(temp *os.File, name string) error {
	source := C.CString(fmt.Sprintf("/proc/self/fd/%d", temp.Fd()))
	destination := C.CString(name)
	defer C.free(unsafe.Pointer(source))
	defer C.free(unsafe.Pointer(destination))
	result, err := C.linkat(C.AT_FDCWD, source, C.int(f.fd.Fd()), destination, C.AT_SYMLINK_FOLLOW)
	if result != 0 {
		return err
	}
	return nil
}

func (f *folder) verify(files runtime.FileArguments, staged receipt) string {
	output, info, err := f.openRegular(files.Destination)
	if err != nil {
		return "verification_failed"
	}
	defer output.Close()
	if !os.SameFile(info, staged.info) || info.Size() != staged.info.Size() {
		return "verification_failed"
	}
	hash := sha256.New()
	count, err := io.Copy(hash, io.LimitReader(output, maxFileSize+1))
	var sum [sha256.Size]byte
	copy(sum[:], hash.Sum(nil))
	after, statErr := output.Stat()
	current, pathErr := os.Lstat(f.path(files.Destination))
	if err != nil || statErr != nil || pathErr != nil || !os.SameFile(info, current) ||
		count != staged.info.Size() || after.ModTime() != info.ModTime() || sum != staged.hash {
		return "verification_failed"
	}
	return "match"
}

type contextReader struct {
	ctx    context.Context
	source *os.File
}

func (r contextReader) Read(buffer []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.source.Read(buffer)
}
