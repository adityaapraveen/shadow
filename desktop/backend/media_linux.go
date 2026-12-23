//go:build linux && cgo

package backend

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"
)

const playerPath = "/org/mpris/MediaPlayer2"
const playerInterface = "org.mpris.MediaPlayer2.Player"

var unavailable = errors.New("Open the system VLC player and play or pause a track, then try again.")

type mediaState struct {
	Owner  string `json:"owner"`
	Target string `json:"target"`
}

func bus(ctx context.Context, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	return exec.CommandContext(ctx, "/usr/bin/busctl", append([]string{"--user", "--json=short", "--auto-start=no"}, args...)...).Output()
}

func playerOwner(ctx context.Context) (string, error) {
	query := func(method, name string) ([]byte, error) {
		return bus(ctx, "call", "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", method, "s", name)
	}
	raw, err := query("GetNameOwner", "org.mpris.MediaPlayer2.vlc")
	var owner struct{ Data []string }
	if err != nil || json.Unmarshal(raw, &owner) != nil || len(owner.Data) != 1 || !strings.HasPrefix(owner.Data[0], ":") {
		return "", unavailable
	}
	raw, err = query("GetConnectionUnixProcessID", owner.Data[0])
	var pid struct{ Data []uint32 }
	if err != nil || json.Unmarshal(raw, &pid) != nil || len(pid.Data) != 1 {
		return "", unavailable
	}
	path, err := os.Readlink(fmt.Sprintf("/proc/%d/exe", pid.Data[0]))
	if err != nil || path != "/usr/bin/vlc" {
		return "", unavailable
	}
	return owner.Data[0], nil
}

func playback(ctx context.Context, owner string) (string, error) {
	raw, err := bus(ctx, "get-property", owner, playerPath, playerInterface, "PlaybackStatus")
	var state struct{ Data string }
	if err != nil || json.Unmarshal(raw, &state) != nil || (state.Data != "Playing" && state.Data != "Paused") {
		return "", unavailable
	}
	return state.Data, nil
}

func observeMedia(ctx context.Context) (mediaState, error) {
	owner, err := playerOwner(ctx)
	if err != nil {
		return mediaState{}, err
	}
	state, err := playback(ctx, owner)
	return mediaState{owner, state}, err
}

func mediaAction(target string) string {
	switch target {
	case "Playing":
		return "Play"
	case "Paused":
		return "Pause"
	}
	return ""
}

func (s *store) media(ctx context.Context, r Request) (any, error) {
	if r.Op == "mediaObserve" {
		return observeMedia(ctx)
	}
	action := mediaAction(r.Target)
	if action == "" {
		return nil, errors.New("Choose a supported playback state.")
	}
	if r.Op == "mediaForget" {
		_, err := s.query("DELETE FROM media_approvals WHERE target=?", r.Target)
		return true, err
	}
	if r.Op == "mediaSave" {
		current, err := observeMedia(ctx)
		if err != nil {
			return nil, err
		}
		if current.Owner != r.Owner || current.Target != r.Target {
			return nil, errors.New("VLC changed. Teach the action again.")
		}
		_, err = s.query("INSERT OR IGNORE INTO media_approvals(target) VALUES(?)", r.Target)
		return true, err
	}
	rows, err := s.query("SELECT target FROM media_approvals WHERE target=?", r.Target)
	if err != nil {
		return nil, err
	}
	if len(rows) != 1 {
		return nil, errors.New("Approve this VLC workflow first.")
	}
	run := Run{ID: id(), Name: action + " VLC", StartedAt: now(), Status: "running"}
	if _, err = s.query("INSERT INTO media_runs(id,name,started_at,status) VALUES(?,?,?,?)", run.ID, run.Name, run.StartedAt, run.Status); err != nil {
		return nil, err
	}
	run.Status, run.Reason = applyPlayback(ctx, r.Target)
	run.FinishedAt = now()
	if _, err = s.query("UPDATE media_runs SET status=?, reason=?, finished_at=? WHERE id=?", run.Status, run.Reason, run.FinishedAt, run.ID); err != nil {
		return nil, errors.New("Check VLC before retrying. Shadow could not save the result.")
	}
	run.Reason = reasonMessage(run.Reason)
	return run, nil
}

func applyPlayback(ctx context.Context, target string) (string, string) {
	state, err := observeMedia(ctx)
	if err != nil {
		return "failed", "player_unavailable"
	}
	if state.Target == target {
		return "verified", "already_set"
	}
	// Address the unique owner so a replacement player never receives the command.
	if _, err = bus(ctx, "call", state.Owner, playerPath, playerInterface, mediaAction(target)); err == nil {
		for i := 0; i < 8; i++ {
			actual, err := playback(ctx, state.Owner)
			if err != nil {
				break
			}
			if actual == target {
				return "verified", ""
			}
			time.Sleep(100 * time.Millisecond)
		}
	}
	return "failed", "playback_uncertain"
}
