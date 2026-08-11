# Frontend deployment

Use `./update.sh` for production frontend releases. The script is fail-closed and must not be replaced with `git pull && vite build`.

## Host prerequisites

- The checkout has a configured upstream branch and no local changes.
- A clean Git checkout of the matching, already-deployed `fzbe` revision is available at `../fzbe`, or `E2E_BACKEND_DIR` points to it. The script aborts if that checkout changes during staging.
- Bun, Git, curl, rsync, nginx, systemd, `flock`, `realpath`, and passwordless deployment `sudo` are available.
- nginx is already active.
- The backend `.env` must select production mode and is permanently deployed as exactly one `fzbe` Bun/systemd process on `127.0.0.1:3001`. The service must use `KillMode=control-group` so Bun and its Python/Chromium children stop together. Do not configure multiple upstreams, rolling/surge overlap, or a separate model worker: model admission, per-experiment/model exclusion, PDF queueing, auth limits, and managed-deletion admission are intentionally process-local.
- The tracked `nginx-fangzhen` server block is included by nginx. `update.sh` reuses an existing config in this order:
  - `/etc/nginx/conf.d/fangzhen.conf`;
  - `/etc/nginx/sites-available/fangzhen`;
  - otherwise it creates the first path when `/etc/nginx/conf.d` exists, or the second path as a fallback.

Override the destination with `FZFE_NGINX_CONFIG_PATH` when the host uses another include layout.

## Release flow

`update.sh` performs the following sequence:

1. Acquires a repository deployment lock and rejects a dirty checkout.
2. Fetches the upstream revision and permits fast-forward deployments only.
3. Creates a detached staging worktree for the exact target commit.
4. Installs from `bun.lock`, generates cross-repository E2E fixtures, verifies generated API types against the backend OpenAPI contract, audits dependencies, runs the frontend verification suite, and builds production assets.
5. Copies the build into a new immutable directory under `/var/www/fangzhen-releases` and carries forward the retained releases' manifest-listed hashed assets for in-flight lazy imports.
6. Installs the nginx configuration and runs `nginx -t` before activation.
7. Fast-forwards the live checkout.
8. Atomically switches `/var/www/fangzhen-current` to the new release and reloads nginx.
9. Verifies `/release.json` through nginx and retains the five newest releases.

The nginx document root is the stable `/var/www/fangzhen-current` symlink. HTML and `/release.json` are served with revalidation while content-hashed assets receive a long cache lifetime. Each build records only its own asset manifest, so compatibility assets remain bounded by release retention rather than accumulating forever. The legacy `/var/www/fangzhen` directory is not modified and may be retained as a first-deployment fallback until the new flow has been verified.

The tracked server block listens on plain HTTP for the classroom network, so it intentionally does not emit HSTS (browsers only honor HSTS received over HTTPS). If TLS is terminated on this host or an upstream proxy, configure `Strict-Transport-Security` on that HTTPS boundary after confirming all traffic is permanently HTTPS. nginx overwrites `X-Real-IP` and `X-Forwarded-For`; do not replace those directives with client-appending forwarding headers because backend authentication throttles trust nginx's `X-Real-IP`.

If configuration installation, nginx reload, or the health check fails, the script restores the previous release link, nginx configuration, and Git commit. A failed staging build never changes the active site.

## Optional settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `E2E_BACKEND_DIR` | `../fzbe` | Backend checkout used to verify fixture and API contracts |
| `FZFE_NGINX_SERVICE` | `nginx` | systemd service name |
| `FZFE_NGINX_CONFIG_PATH` | auto-detected | Installed server-block path |
| `FZFE_RELEASES_ROOT` | `/var/www/fangzhen-releases` | Immutable release directory |
| `FZFE_RELEASES_TO_KEEP` | `5` | Number of releases retained |
| `FZFE_HEALTH_URL` | `http://127.0.0.1/release.json` | Local post-reload health URL |

`FZFE_RELEASES_ROOT` must be an absolute, dedicated directory. Broad paths such as `/`, `/var`, and `/var/www` are rejected because retention cleanup removes old child directories.

## Validation without deployment

```bash
bash -n update.sh actions.sh
API_BACKEND_DIR=../fzbe bun run api:check
bun test src/config/deploymentSafety.test.ts --isolate
bun run test:check
bun run build
bun audit
```
