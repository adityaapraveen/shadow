//go:build linux && cgo

package backend

/*
#cgo pkg-config: sqlite3
#include <sqlite3.h>
#include <stdlib.h>

static int bind_text(sqlite3_stmt *statement, int index, const char *value) {
	return sqlite3_bind_text(statement, index, value, -1, SQLITE_TRANSIENT);
}
*/
import "C"

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

type store struct {
	db   *C.sqlite3
	lock *os.File
}

const migrationV1 = `
BEGIN IMMEDIATE;
CREATE TABLE workflows (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	folder TEXT NOT NULL,
	identity TEXT NOT NULL,
	digest TEXT NOT NULL,
	created_at TEXT NOT NULL
) STRICT;
CREATE TABLE runs (
	id TEXT PRIMARY KEY,
	workflow_id TEXT NOT NULL REFERENCES workflows(id),
	started_at TEXT NOT NULL,
	finished_at TEXT,
	status TEXT NOT NULL CHECK (status IN ('checking','running','verifying','verified','failed','cancelled','interrupted')),
	reason TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX runs_recent ON runs(started_at DESC, id DESC);
CREATE INDEX runs_workflow ON runs(workflow_id);
PRAGMA user_version = 1;
COMMIT;
`

const migrationV2 = `
BEGIN IMMEDIATE;
ALTER TABLE workflows ADD COLUMN destination_folder TEXT NOT NULL DEFAULT '';
ALTER TABLE workflows ADD COLUMN destination_identity TEXT NOT NULL DEFAULT '';
UPDATE workflows SET destination_folder=folder, destination_identity=identity;
PRAGMA user_version = 2;
COMMIT;
`

const migrationV3 = `
BEGIN IMMEDIATE;
CREATE TABLE media_approvals (
    target TEXT PRIMARY KEY CHECK(target IN ('Playing','Paused'))
) STRICT;
CREATE TABLE media_runs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL CHECK(status IN ('running','interrupted','verified','failed')),
    reason TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX media_recent ON media_runs(started_at DESC, id DESC);
PRAGMA user_version = 3;
COMMIT;
`

func openStore(ctx context.Context, directory string) (*store, error) {
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	info, err := os.Lstat(directory)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("Shadow requires a private local data directory with mode 0700.")
	}
	lockPath := filepath.Join(directory, "workspace.lock")
	lockFD, err := syscall.Open(lockPath, syscall.O_RDWR|syscall.O_CREAT|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0600)
	if err != nil {
		return nil, err
	}
	lock := os.NewFile(uintptr(lockFD), lockPath)
	deadline := time.Now().Add(10 * time.Second)
	for {
		if err = syscall.Flock(lockFD, syscall.LOCK_EX|syscall.LOCK_NB); err == nil {
			break
		}
		if err != syscall.EWOULDBLOCK || time.Now().After(deadline) || ctx.Err() != nil {
			lock.Close()
			return nil, errors.New("Shadow could not acquire the workspace lock. Try again after the other run finishes.")
		}
		time.Sleep(25 * time.Millisecond)
	}
	s := &store{lock: lock}
	filename := C.CString(filepath.Join(directory, "workspace.sqlite3"))
	defer C.free(unsafe.Pointer(filename))
	if C.sqlite3_open_v2(filename, &s.db, C.SQLITE_OPEN_READWRITE|C.SQLITE_OPEN_CREATE|C.SQLITE_OPEN_NOFOLLOW, nil) != C.SQLITE_OK {
		s.close()
		return nil, errors.New("Could not open Shadow's local database.")
	}
	if err := s.script("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;"); err != nil {
		s.close()
		return nil, err
	}
	rows, err := s.query("PRAGMA user_version")
	if err != nil || len(rows) != 1 {
		s.close()
		return nil, errors.New("Could not determine Shadow's database schema.")
	}
	switch rows[0][0] {
	case "0":
		if err := s.script(migrationV1); err != nil {
			s.close()
			return nil, err
		}
		fallthrough
	case "1":
		if err := s.script(migrationV2); err != nil {
			s.close()
			return nil, err
		}
		fallthrough
	case "2":
		if err := s.script(migrationV3); err != nil {
			s.close()
			return nil, err
		}
	case "3":
	default:
		s.close()
		return nil, errors.New("This Shadow database needs a newer application.")
	}
	return s, nil
}

func (s *store) close() {
	if s.db != nil {
		C.sqlite3_close(s.db)
	}
	s.lock.Close()
}

func (s *store) script(sql string) error {
	statement := C.CString(sql)
	defer C.free(unsafe.Pointer(statement))
	if code := C.sqlite3_exec(s.db, statement, nil, nil, nil); code != C.SQLITE_OK {
		return fmt.Errorf("Local database operation failed (SQLite %d).", code)
	}
	return nil
}

func (s *store) query(sql string, args ...string) ([][]string, error) {
	var statement *C.sqlite3_stmt
	command := C.CString(sql)
	defer C.free(unsafe.Pointer(command))
	if code := C.sqlite3_prepare_v2(s.db, command, -1, &statement, nil); code != C.SQLITE_OK {
		return nil, fmt.Errorf("Could not prepare local database operation (SQLite %d).", code)
	}
	defer C.sqlite3_finalize(statement)
	for index, value := range args {
		item := C.CString(value)
		code := C.bind_text(statement, C.int(index+1), item)
		C.free(unsafe.Pointer(item))
		if code != C.SQLITE_OK {
			return nil, fmt.Errorf("Could not bind local database parameter (SQLite %d).", code)
		}
	}
	var rows [][]string
	for {
		switch code := C.sqlite3_step(statement); code {
		case C.SQLITE_DONE:
			return rows, nil
		case C.SQLITE_ROW:
			row := make([]string, int(C.sqlite3_column_count(statement)))
			for column := range row {
				raw := C.sqlite3_column_text(statement, C.int(column))
				if raw != nil {
					row[column] = C.GoString((*C.char)(unsafe.Pointer(raw)))
				}
			}
			rows = append(rows, row)
		default:
			return nil, fmt.Errorf("Local database operation failed (SQLite %d).", code)
		}
	}
}
