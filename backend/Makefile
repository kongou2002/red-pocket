# Red Pocket backend (Go). Secrets come from the environment or ../.env, never from this repo.
GO ?= go
LINKS ?= Lan-Bao,Bao-Chi
NONCES ?= 3

.PHONY: test build build-linux run-api run-meshsim vet mainnet-preflight devnet-preflight

test:
	$(GO) vet ./...
	$(GO) test ./...

build:
	$(GO) build -o bin/redpocket-api ./cmd/redpocket-api
	$(GO) build -o bin/meshsim ./cmd/meshsim
	$(GO) build -o bin/mainnet-preflight ./cmd/mainnet-preflight

# Static linux/amd64 binaries for the VPS (systemd units in ../deploy).
build-linux:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 $(GO) build -trimpath -ldflags="-s -w" -o bin/linux-amd64/redpocket-api ./cmd/redpocket-api
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 $(GO) build -trimpath -ldflags="-s -w" -o bin/linux-amd64/meshsim ./cmd/meshsim

# Local API: devnet (+ mainnet when MAINNET_RPC_URL is set). The venue key is the DEVNET faucet only.
run-api: build
	DATA_DIR=data VENUE_KEYPAIR=$${VENUE_KEYPAIR:-../.keys/venue.json} ./bin/redpocket-api

run-meshsim: build
	./bin/meshsim -links "$(LINKS)"

# READ-ONLY: what a giver's wallet pays on mainnet for an offline kit (rent, fee, simulation with sigVerify=false).
# Nothing is signed or sent. Needs MAINNET_RPC_URL.  make mainnet-preflight WALLET=<pubkey> [NONCES=3]
mainnet-preflight:
	@test -n "$(WALLET)" || (echo "usage: make mainnet-preflight WALLET=<your wallet pubkey> [NONCES=3]" && exit 1)
	$(GO) run ./cmd/mainnet-preflight --cluster mainnet-beta --wallet $(WALLET) --nonces $(NONCES)

devnet-preflight:
	@test -n "$(WALLET)" || (echo "usage: make devnet-preflight WALLET=<pubkey> [NONCES=3]" && exit 1)
	$(GO) run ./cmd/mainnet-preflight --cluster devnet --wallet $(WALLET) --nonces $(NONCES)
