//go:build linux && cgo

package main

import (
	"context"
	"encoding/json"
	"flag"
	"io"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"shadow/desktop/backend"
)

func main() {
	// Keep the local SQLite database and related files private.
	syscall.Umask(0077)
	defaultDir := os.Getenv("XDG_DATA_HOME")
	if !filepath.IsAbs(defaultDir) {
		home, err := os.UserHomeDir()
		if err != nil {
			log.Fatal(err)
		}
		defaultDir = filepath.Join(home, ".local", "share")
	}
	dataDir := flag.String("data-dir", filepath.Join(defaultDir, "shadow"), "local Shadow data directory")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	output := json.NewEncoder(os.Stdout)
	var request backend.Request
	decoder := json.NewDecoder(io.LimitReader(os.Stdin, 32768))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil {
		_ = output.Encode(map[string]string{"error": "Invalid desktop request."})
		return
	}
	value, err := backend.Handle(ctx, *dataDir, request)
	if err != nil {
		_ = output.Encode(map[string]string{"error": err.Error()})
		return
	}
	if err := output.Encode(map[string]any{"value": value}); err != nil {
		log.Fatal(err)
	}
}
