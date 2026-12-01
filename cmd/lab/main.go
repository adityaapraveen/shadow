package main

import (
	"embed"
	"flag"
	"io/fs"
	"log"
	"net"
	"net/http"
	"time"
)

//go:embed web/*
var assets embed.FS

func main() {
	port := flag.String("port", "8765", "loopback port; use 0 to select a free port")
	flag.Parse()

	files, err := fs.Sub(assets, "web")
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", *port))
	if err != nil {
		log.Fatal(err)
	}
	fileServer := http.FileServer(http.FS(files))
	mux := http.NewServeMux()
	mux.HandleFunc("GET /redirect-report.csv", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/weekly-report.csv", http.StatusFound)
	})
	mux.Handle("GET /", fileServer)
	server := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			mux.ServeHTTP(w, r)
		}),
		ReadHeaderTimeout: 3 * time.Second,
		IdleTimeout:       10 * time.Second,
	}
	log.Printf("Shadow Lab http://%s", listener.Addr())
	log.Fatal(server.Serve(listener))
}
