#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
bun="$project_root/scripts/run-pinned-bun.sh"
profile="${1:-smoke}"
backend_dir="${E2E_BACKEND_DIR:-$project_root/../fzbe}"
backend_dir="$(cd -- "$backend_dir" 2>/dev/null && pwd)" || {
  echo "E2E_BACKEND_DIR does not exist: ${E2E_BACKEND_DIR:-$project_root/../fzbe}" >&2
  exit 1
}

if [[ ! -x "$backend_dir/scripts/run-pinned-bun.sh" || ! -x "$backend_dir/py/install.sh" ]]; then
  echo "E2E_BACKEND_DIR is not a usable fzbe checkout: $backend_dir" >&2
  exit 1
fi

export CI="${CI:-1}"
export E2E_BACKEND_DIR="$backend_dir"
export API_BACKEND_DIR="${API_BACKEND_DIR:-$backend_dir}"
export TIMEOUT_BACKEND_DIR="${TIMEOUT_BACKEND_DIR:-$backend_dir}"
export PYTHONHASHSEED="${PYTHONHASHSEED:-20250308}"
export TF_CPP_MIN_LOG_LEVEL="${TF_CPP_MIN_LOG_LEVEL:-3}"
export TF_DETERMINISTIC_OPS="${TF_DETERMINISTIC_OPS:-1}"
export OMP_NUM_THREADS="${OMP_NUM_THREADS:-1}"
export OPENBLAS_NUM_THREADS="${OPENBLAS_NUM_THREADS:-1}"
export MKL_NUM_THREADS="${MKL_NUM_THREADS:-1}"
export NUMEXPR_NUM_THREADS="${NUMEXPR_NUM_THREADS:-1}"
export TF_NUM_INTRAOP_THREADS="${TF_NUM_INTRAOP_THREADS:-1}"
export TF_NUM_INTEROP_THREADS="${TF_NUM_INTEROP_THREADS:-1}"

run_verify() {
  "$bun" install --frozen-lockfile
  "$bun" run e2e:gen
  "$bun" run api:check
  "$bun" run timeout:check
  "$bun" run test:check
  "$bun" x vite build
  "$bun" run build:demo
  "$bun" run demo:artifacts:check
  "$bun" audit
}

prepare_browser_environment() {
  "$backend_dir/scripts/run-pinned-bun.sh" install --frozen-lockfile
  "$backend_dir/py/install.sh"
  "$bun" x playwright install chromium
  if [[ -z "${CHROMIUM_PATH:-}" ]]; then
    CHROMIUM_PATH="$("$bun" -e \
      'import { chromium } from "@playwright/test"; console.log(chromium.executablePath())')"
    export CHROMIUM_PATH
  fi
}

cd "$project_root"
case "$profile" in
  verify)
    run_verify
    ;;
  smoke)
    run_verify
    prepare_browser_environment
    "$bun" run test:e2e:smoke
    ;;
  full)
    run_verify
    prepare_browser_environment
    "$bun" run test:e2e:full
    "$bun" run test:e2e:concurrency
    ;;
  *)
    echo "Usage: $0 [verify|smoke|full]" >&2
    exit 2
    ;;
esac
