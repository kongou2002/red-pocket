# Red Pocket backend (Go). Secrets come from the environment or ../.env, never from this repo.
GO ?= go
LINKS ?= Lan-Bao,Bao-Chi

.PHONY: test build build-linux run-api run-meshsim vet

test:
	$(GO) vet ./...
	$(GO) test ./...

build:
	$(GO) build -o bin/redpocket-api ./cmd/redpocket-api
	$(GO) build -o bin/meshsim ./cmd/meshsim

# Static linux/amd64 binaries for the VPS (systemd units in ../deploy).
build-linux:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 $(GO) build -trimpath -ldflags="-s -w" -o bin/linux-amd64/redpocket-api ./cmd/redpocket-api
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 $(GO) build -trimpath -ldflags="-s -w" -o bin/linux-amd64/meshsim ./cmd/meshsim

run-api: build
	DATA_DIR=data ./bin/redpocket-api

run-meshsim: build
	./bin/meshsim -links "$(LINKS)"
