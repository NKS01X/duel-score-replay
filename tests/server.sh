#!/bin/sh
# Run the Go package tests and exercise the built server over loopback.
set -eu
cd "$(dirname "$0")/../server"
build_dir=$(mktemp -d)
trap 'rm -rf "$build_dir"' EXIT

go test -race ./...
go build -race -o "$build_dir/duel-server" .
DUEL_TEST_BINARY="$build_dir/duel-server" go test -race -count=1 ../tests/*_test.go
