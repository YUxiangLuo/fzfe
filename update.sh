#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$project_root"
./scripts/run-pinned-bun.sh --version

service_name="${FZFE_NGINX_SERVICE:-nginx}"
releases_root="${FZFE_RELEASES_ROOT:-/var/www/fangzhen-releases}"
# nginx-fangzhen intentionally uses this stable path; only its symlink target changes.
current_link="/var/www/fangzhen-current"
health_url="${FZFE_HEALTH_URL:-http://127.0.0.1/release.json}"
releases_to_keep="${FZFE_RELEASES_TO_KEEP:-5}"
backend_dir="${E2E_BACKEND_DIR:-$project_root/../fzbe}"

if [[ ! "$releases_to_keep" =~ ^[1-9][0-9]*$ ]]; then
  echo "Deployment aborted: FZFE_RELEASES_TO_KEEP must be a positive integer." >&2
  exit 1
fi
if [[ "$releases_root" != /* || "$current_link" != /* ]]; then
  echo "Deployment aborted: release and current-link paths must be absolute." >&2
  exit 1
fi
for command_name in bun curl cut find flock git install nginx realpath rsync sort sudo systemctl; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Deployment aborted: required command is missing: $command_name" >&2
    exit 1
  fi
done

releases_root="$(realpath -m -- "$releases_root")"
if [[ "$releases_root" == "/" || "$releases_root" == "/var" || "$releases_root" == "/var/www" ]]; then
  echo "Deployment aborted: FZFE_RELEASES_ROOT is too broad for retention cleanup: $releases_root" >&2
  exit 1
fi
if [[ "$current_link" == "$releases_root" || "$current_link" == "$releases_root/"* ]]; then
  echo "Deployment aborted: the current release link must be outside FZFE_RELEASES_ROOT." >&2
  exit 1
fi
if ! backend_dir="$(realpath -e -- "$backend_dir")"; then
  echo "Deployment aborted: E2E_BACKEND_DIR does not exist: $backend_dir" >&2
  exit 1
fi
for marker in package.json src/index.ts sql/schema.sql scripts/generate-e2e-fixtures.ts; do
  if [[ ! -f "$backend_dir/$marker" ]]; then
    echo "Deployment aborted: E2E_BACKEND_DIR is not a valid fzbe checkout: $backend_dir" >&2
    exit 1
  fi
done
if ! git -C "$backend_dir" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Deployment aborted: E2E_BACKEND_DIR must be a Git worktree: $backend_dir" >&2
  exit 1
fi
if [[ -n "$(git -C "$backend_dir" status --porcelain --untracked-files=normal)" ]]; then
  echo "Deployment aborted: the backend contract checkout contains uncommitted changes." >&2
  exit 1
fi
backend_commit="$(git -C "$backend_dir" rev-parse HEAD)"

if [[ -n "${FZFE_NGINX_CONFIG_PATH:-}" ]]; then
  nginx_config_path="$FZFE_NGINX_CONFIG_PATH"
elif [[ -f /etc/nginx/conf.d/fangzhen.conf ]]; then
  nginx_config_path="/etc/nginx/conf.d/fangzhen.conf"
elif [[ -f /etc/nginx/sites-available/fangzhen ]]; then
  nginx_config_path="/etc/nginx/sites-available/fangzhen"
elif [[ -d /etc/nginx/conf.d ]]; then
  nginx_config_path="/etc/nginx/conf.d/fangzhen.conf"
else
  nginx_config_path="/etc/nginx/sites-available/fangzhen"
fi
if [[ "$nginx_config_path" != /* ]]; then
  echo "Deployment aborted: FZFE_NGINX_CONFIG_PATH must be absolute." >&2
  exit 1
fi

if ! sudo systemctl is-active --quiet "$service_name"; then
  echo "Deployment aborted: $service_name is not currently active." >&2
  exit 1
fi

if [[ -e "$current_link" && ! -L "$current_link" ]]; then
  echo "Deployment aborted: current release path exists but is not a symlink: $current_link" >&2
  exit 1
fi

if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
  echo "Deployment aborted: the frontend worktree contains uncommitted changes." >&2
  exit 1
fi

upstream_ref="$(git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}')"
remote_name="${upstream_ref%%/*}"
current_commit="$(git rev-parse HEAD)"

git_common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
exec 9>"$git_common_dir/fzfe-deploy.lock"
if ! flock -n 9; then
  echo "Deployment aborted: another frontend deployment is already running." >&2
  exit 1
fi

echo "===========FETCH FRONTEND RELEASE============"
git fetch --prune "$remote_name"
target_commit="$(git rev-parse "$upstream_ref")"
if ! git merge-base --is-ancestor "$current_commit" "$target_commit"; then
  echo "Deployment aborted: $upstream_ref is not a fast-forward of $current_commit." >&2
  exit 1
fi

assert_live_checkout_unchanged() {
  if [[ "$(git rev-parse HEAD)" != "$current_commit" ]]; then
    echo "Deployment aborted: frontend HEAD changed while the release was being prepared." >&2
    return 1
  fi
  if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
    echo "Deployment aborted: frontend worktree changed while the release was being prepared." >&2
    return 1
  fi
}

assert_backend_checkout_unchanged() {
  if [[ "$(git -C "$backend_dir" rev-parse HEAD)" != "$backend_commit" \
    || -n "$(git -C "$backend_dir" status --porcelain --untracked-files=normal)" ]]; then
    echo "Deployment aborted: the backend contract checkout changed while the release was being prepared." >&2
    return 1
  fi
}

staging_parent="$(mktemp -d "${TMPDIR:-/tmp}/fzfe-release.XXXXXX")"
release_dir="$staging_parent/release"
nginx_config_backup="$staging_parent/nginx-config.backup"
release_id="${target_commit}-$(date -u +%Y%m%d%H%M%S)-$$"
web_release="$releases_root/$release_id"
web_stage="$releases_root/.${release_id}.tmp"
previous_link_target=""
had_previous_link=false
had_nginx_config=false
nginx_config_installed=false
checkout_advanced=false
release_activated=false
deployment_complete=false

cleanup_staging() {
  if [[ -d "$release_dir" ]]; then
    git worktree remove --force "$release_dir" >/dev/null 2>&1 || true
  fi
  rm -rf -- "$staging_parent"
}

restore_previous_release_link() {
  local replacement_link="${current_link}.rollback.$$"
  sudo rm -f -- "$replacement_link"
  if [[ "$had_previous_link" == true ]]; then
    sudo ln -s -- "$previous_link_target" "$replacement_link"
    sudo mv -Tf -- "$replacement_link" "$current_link"
  else
    sudo rm -f -- "$current_link"
  fi
}

restore_nginx_config() {
  if [[ "$nginx_config_installed" != true ]]; then
    return 0
  fi
  if [[ "$had_nginx_config" == true ]]; then
    sudo install -m 0644 -- "$nginx_config_backup" "$nginx_config_path"
  else
    sudo rm -f -- "$nginx_config_path"
  fi
}

recover_and_cleanup() {
  local status=$?
  trap - EXIT
  set +e

  if [[ "$deployment_complete" != true ]]; then
    if [[ "$release_activated" == true ]]; then
      echo "Frontend activation failed; restoring the previous static release." >&2
      restore_previous_release_link
    fi

    if [[ "$nginx_config_installed" == true ]]; then
      restore_nginx_config
      if sudo nginx -t; then
        sudo systemctl reload "$service_name" || true
      else
        echo "Previous nginx configuration could not be validated after restoration." >&2
      fi
    fi

    if [[ "$checkout_advanced" == true ]]; then
      rollback_head="$(git rev-parse HEAD 2>/dev/null)"
      rollback_status="$(git status --porcelain --untracked-files=normal 2>/dev/null)"
      if [[ "$rollback_head" == "$target_commit" && -z "$rollback_status" ]]; then
        git reset --hard "$current_commit" || true
      else
        echo "Automatic Git rollback refused: the frontend checkout changed unexpectedly." >&2
      fi
    fi

    sudo rm -rf -- "$web_stage" "$web_release"
  fi

  cleanup_staging
  exit "$status"
}
trap recover_and_cleanup EXIT

git worktree add --detach "$release_dir" "$target_commit"

echo "===========PREPARE FRONTEND RELEASE============"
(
  cd "$release_dir"
  ./scripts/run-pinned-bun.sh install --frozen-lockfile
  E2E_BACKEND_DIR="$backend_dir" ./scripts/run-pinned-bun.sh run e2e:gen
  API_BACKEND_DIR="$backend_dir" ./scripts/run-pinned-bun.sh run api:check
  TIMEOUT_BACKEND_DIR="$backend_dir" ./scripts/run-pinned-bun.sh run timeout:check
  ./actions.sh
  ./scripts/run-pinned-bun.sh audit
  ./scripts/run-pinned-bun.sh run test:check
  ./scripts/run-pinned-bun.sh x vite build
  printf '{"app":"fangzhen-fe","commit":"%s"}\n' "$target_commit" > dist/release.json
  (
    cd dist
    {
      find assets -type f -print
      find images -type f -name '*-v[0-9]*.webp' -print
    } | LC_ALL=C sort > release-assets.txt
  )
)

if [[ ! -f "$release_dir/dist/login.html" || ! -f "$release_dir/dist/release.json" ]]; then
  echo "Deployment aborted: production build is incomplete." >&2
  exit 1
fi
assert_backend_checkout_unchanged
assert_live_checkout_unchanged

if [[ -L "$current_link" ]]; then
  previous_link_target="$(realpath -e -- "$current_link")"
  had_previous_link=true
fi

copy_manifest_assets() {
  local source_release="$1"
  local manifest="$source_release/release-assets.txt"
  local relative_asset source_path destination_path

  [[ -f "$manifest" ]] || return 0
  while IFS= read -r relative_asset; do
    [[ -n "$relative_asset" ]] || continue
    if [[ ( "$relative_asset" != assets/* \
          && "$relative_asset" != images/*-v[0-9]*.webp ) \
      || "/$relative_asset/" == *"/../"* \
      || "/$relative_asset/" == *"/./"* ]]; then
      echo "Deployment aborted: unsafe asset path in $manifest: $relative_asset" >&2
      return 1
    fi
    source_path="$(realpath -e -- "$source_release/$relative_asset")"
    if [[ "$source_path" != "$source_release/"* || ! -f "$source_path" ]]; then
      echo "Deployment aborted: invalid compatibility asset in $manifest: $relative_asset" >&2
      return 1
    fi
    destination_path="$web_stage/$relative_asset"
    if ! sudo test -e "$destination_path"; then
      sudo install -D -m 0644 -- "$source_path" "$destination_path"
    fi
  done < "$manifest"
}

sudo install -d -m 0755 -- "$releases_root"
mapfile -t compatibility_releases < <(
  sudo find "$releases_root" -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%T@ %p\n' \
    | sort -rn \
    | cut -d' ' -f2-
)
sudo rm -rf -- "$web_stage"
sudo install -d -m 0755 -- "$web_stage"
sudo rsync -a --delete --chmod=D755,F644 "$release_dir/dist/" "$web_stage/"

# A browser can request a lazy Vite chunk from its already-loaded HTML while the
# release link changes. Preserve each retained release's hashed Vite assets and
# versioned teaching images; release-assets.txt deliberately excludes compatibility files
# so this set remains bounded. The one-time legacy branch covers migration from
# the former mutable /var/www/fangzhen document root.
compatibility_count=0
if [[ "$had_previous_link" == true && -f "$previous_link_target/release-assets.txt" ]]; then
  copy_manifest_assets "$previous_link_target"
  ((compatibility_count += 1))
fi
for source_release in "${compatibility_releases[@]}"; do
  if ((compatibility_count >= releases_to_keep)); then
    break
  fi
  source_release="$(realpath -e -- "$source_release")"
  if [[ "$had_previous_link" == true && "$source_release" == "$previous_link_target" ]]; then
    continue
  fi
  if [[ -f "$source_release/release-assets.txt" ]]; then
    copy_manifest_assets "$source_release"
    ((compatibility_count += 1))
  fi
done
if [[ "$had_previous_link" == true && ! -f "$previous_link_target/release-assets.txt" ]]; then
  compatibility_root="$previous_link_target"
elif [[ "$had_previous_link" == false && -d /var/www/fangzhen/assets ]]; then
  compatibility_root="/var/www/fangzhen"
else
  compatibility_root=""
fi
if [[ -n "$compatibility_root" && -d "$compatibility_root/assets" ]]; then
  sudo rsync -r --ignore-existing --chmod=D755,F644 "$compatibility_root/assets/" "$web_stage/assets/"
fi
sudo mv -- "$web_stage" "$web_release"

if sudo test -f "$nginx_config_path"; then
  sudo cp -L --preserve=mode,timestamps -- "$nginx_config_path" "$nginx_config_backup"
  sudo chown "$(id -u):$(id -g)" "$nginx_config_backup"
  had_nginx_config=true
fi
sudo install -d -m 0755 -- "$(dirname -- "$nginx_config_path")"
sudo install -m 0644 -- "$release_dir/nginx-fangzhen" "$nginx_config_path"
nginx_config_installed=true
sudo nginx -t

assert_live_checkout_unchanged
git merge --ff-only "$target_commit"
checkout_advanced=true

echo "===========ACTIVATE FRONTEND RELEASE============"
next_link="${current_link}.next.$$"
sudo rm -f -- "$next_link"
sudo ln -s -- "$web_release" "$next_link"
sudo mv -Tf -- "$next_link" "$current_link"
release_activated=true
sudo systemctl reload "$service_name"

health_ok=false
for _attempt in {1..20}; do
  health_payload="$(curl --noproxy '*' --fail --silent --connect-timeout 1 --max-time 2 "$health_url" 2>/dev/null || true)"
  if [[ "$health_payload" == *"\"commit\":\"$target_commit\""* ]]; then
    health_ok=true
    break
  fi
  sleep 0.5
done
if [[ "$health_ok" != true ]]; then
  echo "Frontend health check did not expose release $target_commit at $health_url" >&2
  exit 1
fi

deployment_complete=true

echo "===========CLEAN OLD FRONTEND RELEASES============"
current_release="$(realpath -e -- "$current_link")"
mapfile -t all_releases < <(
  sudo find "$releases_root" -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%T@ %p\n' \
    | sort -rn \
    | cut -d' ' -f2-
)
for ((index = releases_to_keep; index < ${#all_releases[@]}; index += 1)); do
  candidate="${all_releases[$index]}"
  candidate_realpath="$(realpath -e -- "$candidate" 2>/dev/null || true)"
  if [[ -n "$candidate_realpath" && "$candidate_realpath" != "$current_release" ]]; then
    sudo rm -rf -- "$candidate_realpath"
  fi
done

echo "Frontend release activated: $target_commit"
