//go:build linux && cgo

package backend

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"time"

	"shadow/runtime"
)

type Request struct {
	Op       string                `json:"op"`
	ID       string                `json:"workflowId"`
	Name     string                `json:"name"`
	Folder   string                `json:"folder"`
	Approval string                `json:"approval"`
	Files    runtime.FileArguments `json:"files"`
}

type Workflow struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Folder    string `json:"folder"`
	CreatedAt string `json:"createdAt"`
}

type Run struct {
	ID         string `json:"id"`
	WorkflowID string `json:"workflowId"`
	Name       string `json:"name"`
	StartedAt  string `json:"startedAt"`
	FinishedAt string `json:"finishedAt"`
	Status     string `json:"status"`
	Reason     string `json:"reason"`
}

type Snapshot struct {
	Workflows []Workflow `json:"workflows"`
	Runs      []Run      `json:"runs"`
}

type Preview struct {
	Name     string `json:"name"`
	Folder   string `json:"folder"`
	Approval string `json:"approval"`
}

func Handle(ctx context.Context, dataDir string, request Request) (any, error) {
	if request.Op == "preview" {
		preview, f, err := inspectRequest(request)
		if f != nil {
			f.fd.Close()
		}
		return preview, err
	}
	s, err := openStore(ctx, dataDir)
	if err != nil {
		return nil, err
	}
	defer s.close()
	_, err = s.query("UPDATE runs SET status='interrupted', reason='interrupted', finished_at=? WHERE status IN ('checking','running','verifying')", now())
	if err != nil {
		return nil, err
	}
	switch request.Op {
	case "list":
		return s.list()
	case "save":
		return s.save(request)
	case "run":
		return s.run(ctx, request)
	default:
		return nil, errors.New("Unknown desktop operation.")
	}
}

func inspectRequest(request Request) (Preview, *folder, error) {
	workflow := runtime.CompileCopy(request.Name)
	if err := runtime.ValidateFileArguments(request.Files); err != nil {
		return Preview{}, nil, err
	}
	f, err := openFolder(request.Folder)
	if err != nil {
		return Preview{}, nil, err
	}
	digest, err := runtime.ApproveCopy(workflow, f.binding)
	if err != nil {
		return Preview{}, f, err
	}
	if code := f.check(request.Files); code != "absent" {
		return Preview{}, f, errors.New(reasonMessage(code))
	}
	return Preview{workflow.Name, f.binding.Path, digest}, f, nil
}

func (s *store) save(request Request) (Workflow, error) {
	preview, f, err := inspectRequest(request)
	if f != nil {
		defer f.fd.Close()
	}
	if err != nil {
		return Workflow{}, err
	}
	if request.Approval == "" || preview.Approval != request.Approval {
		return Workflow{}, errors.New("The approved details changed. Review the workflow again.")
	}
	rows, err := s.query("SELECT count(*) FROM workflows")
	if err != nil {
		return Workflow{}, err
	}
	if rows[0][0] == "100" {
		return Workflow{}, errors.New("This workspace has 100 saved workflows.")
	}
	item := Workflow{ID: id(), Name: preview.Name, Folder: preview.Folder, CreatedAt: now()}
	_, err = s.query("INSERT INTO workflows(id,name,folder,identity,digest,created_at) VALUES(?,?,?,?,?,?)",
		item.ID, item.Name, item.Folder, f.binding.Identity, preview.Approval, item.CreatedAt)
	return item, err
}

func (s *store) list() (Snapshot, error) {
	snapshot := Snapshot{Workflows: []Workflow{}, Runs: []Run{}}
	workflows, err := s.query("SELECT id,name,folder,created_at FROM workflows ORDER BY created_at DESC, id DESC")
	if err != nil {
		return snapshot, err
	}
	for _, w := range workflows {
		snapshot.Workflows = append(snapshot.Workflows, Workflow{w[0], w[1], w[2], w[3]})
	}
	runs, err := s.query(`SELECT r.id,r.workflow_id,w.name,r.started_at,r.finished_at,r.status,r.reason
FROM runs r JOIN workflows w ON w.id=r.workflow_id ORDER BY r.started_at DESC,r.id DESC LIMIT 50`)
	if err != nil {
		return snapshot, err
	}
	for _, r := range runs {
		snapshot.Runs = append(snapshot.Runs, Run{r[0], r[1], r[2], r[3], r[4], r[5], reasonMessage(r[6])})
	}
	return snapshot, nil
}

func (s *store) run(ctx context.Context, request Request) (Run, error) {
	rows, err := s.query("SELECT name,folder,identity,digest FROM workflows WHERE id=?", request.ID)
	if err != nil {
		return Run{}, err
	}
	if len(rows) == 0 {
		return Run{}, errors.New("This workflow does not exist.")
	}
	w := rows[0]
	f, err := openFolder(w[1])
	if err != nil {
		return Run{}, err
	}
	defer f.fd.Close()
	plan, err := runtime.PrepareCopy(runtime.CompileCopy(w[0]), runtime.FolderBinding{Path: w[1], Identity: w[2]}, w[3], f.binding,
		[]string{runtime.CopyFile, runtime.VerifyFile}, request.Files)
	if err != nil {
		return Run{}, err
	}
	run := Run{ID: id(), WorkflowID: request.ID, Name: w[0], StartedAt: now()}
	state := runtime.Start()
	_, err = s.query("INSERT INTO runs(id,workflow_id,started_at,status) VALUES(?,?,?,?)",
		run.ID, run.WorkflowID, run.StartedAt, state.Status)
	if err != nil {
		return Run{}, err
	}
	if _, err := s.query("DELETE FROM runs WHERE id IN (SELECT id FROM runs ORDER BY started_at DESC, id DESC LIMIT -1 OFFSET 50)"); err != nil {
		return Run{}, err
	}
	var staged receipt
	for {
		operation, nextErr := runtime.Next(plan, state)
		if nextErr != nil {
			break
		}
		if _, err = s.query("UPDATE runs SET status=? WHERE id=?", state.Status, run.ID); err != nil {
			return Run{}, errors.New("Could not save run progress. Inspect the folder before running again.")
		}
		var result string
		switch {
		case operation.Action == runtime.VerifyFile && state.Status == "verifying":
			// Once the file is visible, finish the read-back even if stop was requested.
			result = f.verify(*operation.Files, staged)
		case ctx.Err() != nil:
			result = "cancelled"
		case operation.Action == runtime.VerifyFile:
			result = f.check(*operation.Files)
		case operation.Action == runtime.CopyFile:
			staged, result = f.copy(ctx, *operation.Files)
		default:
			result = "unsupported"
		}
		state = runtime.Advance(plan, state, result)
	}
	run.Status, run.Reason, run.FinishedAt = state.Status, reasonMessage(state.Code), now()
	if _, err = s.query("UPDATE runs SET status=?,reason=?,finished_at=? WHERE id=?", run.Status, state.Code, run.FinishedAt, run.ID); err != nil {
		return Run{}, errors.New("Could not save the result. Inspect the folder before running again.")
	}
	return run, nil
}

func reasonMessage(code string) string {
	switch code {
	case "":
		return ""
	case "destination_exists":
		return "That name already exists. Shadow left it unchanged."
	case "folder_unavailable":
		return "Shadow could not check the destination folder."
	case "source_unavailable":
		return "The source must be an accessible regular file up to 256 MiB."
	case "source_changed":
		return "The source changed during the read. No verified copy was created."
	case "copy_failed":
		return "Shadow could not create the copy. Check folder access and available space."
	case "publish_uncertain", "verification_failed":
		return "Shadow could not verify the published copy. Inspect the folder before retrying."
	case "cancelled":
		return "Stopped before publishing the copy."
	case "interrupted":
		return "The previous run was interrupted. Inspect the folder before retrying."
	default:
		return "A required operation could not be completed."
	}
}

func id() string {
	var value [16]byte
	_, _ = rand.Read(value[:])
	return hex.EncodeToString(value[:])
}

func now() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000000000Z")
}
