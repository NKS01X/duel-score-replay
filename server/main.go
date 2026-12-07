package main

import (
	"flag"
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	addr := flag.String("addr", ":8090", "HTTP and WebSocket listen address")
	dbPath := flag.String("db", "duels.db", "room and event database")
	web := flag.String("web", "../frontend/dist", "built React frontend directory")
	export := flag.Bool("export-reports", false, "write private scoring reports from an offline database to stdout as JSON lines")
	flag.Parse()
	if *export {
		if err := exportReports(*dbPath, os.Stdout); err != nil {
			log.Fatal(err)
		}
		return
	}
	anchor := time.Now()
	s, err := openStore(*dbPath, func() int64 { return anchor.UnixMilli() + time.Since(anchor).Milliseconds() })
	if err != nil {
		log.Fatal(err)
	}
	defer s.db.Close()
	api := service{store: s, watchers: make(map[string]map[chan struct{}]bool)}
	server := http.Server{Addr: *addr, Handler: api.routes(*web), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("Serving duels on %s", *addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
