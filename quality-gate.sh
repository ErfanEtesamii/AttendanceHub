#!/usr/bin/env bash
# R11 — one command, honest result. A step whose tools are missing is SKIPPED (never reported as passed).
# Exit code 1 if any step FAILED; skipped steps are listed so you know what was not verified.
cd "$(dirname "$0")"
pass=(); fail=(); skip=()
run() { # name, dir, cmd...
  local name="$1" dir="$2"; shift 2
  if (cd "$dir" && "$@" >/tmp/qg.$$.log 2>&1); then pass+=("$name"); else fail+=("$name"); echo "---- $name (last lines)"; tail -15 /tmp/qg.$$.log; fi
}
need() { command -v "$1" >/dev/null 2>&1; }
have_mod() { [ -d "$1/node_modules" ]; }

# engine
if have_mod engine; then run "engine: npm test (full)" engine npm test
else skip+=("engine: npm test (run 'npm ci' in engine/ — also covers the 2,600+ original tests)"); fi
if [ -d .verify/node_modules ]; then
  NODE_PATH="$PWD/.verify/node_modules" run "engine: tenancy+policy (shim env)" engine bash -c "node --test test/tenancy/*.test.js test/policy/*.test.js"
fi
# hub backend
if python3 -c "import fastapi,sqlalchemy,httpx,pydantic_settings" 2>/dev/null; then run "hub: pytest" hub/backend python3 -m pytest -q tests
else
  skip+=("hub: full pytest (pip install -r hub/backend/requirements.txt)")
  run "hub: pure-logic tests (plans, import)" hub/backend python3 -m pytest -q tests/test_plans.py tests/test_employee_import.py
fi
run "hub: py_compile" hub/backend python3 -m compileall -q app alembic
# frontend
if have_mod hub/frontend; then
  run "frontend: lint" hub/frontend npm run lint
  run "frontend: build" hub/frontend npm run build
else skip+=("frontend: lint/build (npm ci in hub/frontend)"); fi
# cross-cutting
run "design tokens in sync" . hub/scripts/sync-tokens.sh --check
run "secret scan" . python3 hub/scripts/secret_scan.py
run "compose yaml parses" . python3 -c "import yaml;yaml.safe_load(open('deploy/docker-compose.prod.yml'))"
if need docker; then
  tmpenv=$(mktemp); { cat deploy/.env.prod.example; deploy/gen-secrets.sh; echo "CLOUDFLARE_API_TOKEN=x SHARED_BOT_TOKEN=x SMTP_HOST=h SMTP_USERNAME=u SMTP_PASSWORD=p SMTP_FROM_EMAIL=a@b.co" | tr ' ' '\n'; } | awk -F= '!seen[$1]++ || $2!=""' | tac | awk -F= '!s[$1]++' > "$tmpenv"
  run "compose config (dummy env)" deploy docker compose --env-file "$tmpenv" -f docker-compose.prod.yml config -q; rm -f "$tmpenv"
else skip+=("docker compose config (docker not installed)"); fi

echo; echo "PASSED (${#pass[@]}):"; printf '  ✓ %s\n' "${pass[@]}"
[ ${#skip[@]} -gt 0 ] && { echo "NOT VERIFIED (${#skip[@]}):"; printf '  ? %s\n' "${skip[@]}"; }
[ ${#fail[@]} -gt 0 ] && { echo "FAILED (${#fail[@]}):"; printf '  ✗ %s\n' "${fail[@]}"; exit 1; }
rm -f /tmp/qg.$$.log; exit 0
