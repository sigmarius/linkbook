.PHONY: ralph check test ralph-test

ralph:
ifndef FEATURE
	$(error нужен FEATURE=<slug плана>)
endif
ifndef PHASE
	$(error нужен PHASE=<номер фазы>)
endif
	node tools/ralph/ralph.ts --feature $(FEATURE) --phase $(PHASE)

ralph-test:
	node --test tools/ralph/*.test.ts

check:
	@VERBOSE="$(VERBOSE)" bash scripts/check.sh

test: ralph-test
	cd web && npm test
	docker compose run --rm -T api go test ./...
	docker compose run --rm --no-deps -T worker go test ./...
