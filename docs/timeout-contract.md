# Model HTTP timeout generation

The canonical static timeout policy lives in the matching backend checkout at `fzbe/contracts/model-http-timeouts.json`. This frontend commits generated outputs so ordinary standalone builds do not need a backend checkout:

- `src/generated/model-http-timeouts.ts` supplies browser model metadata, execution, prediction, and ADF request budgets.
- The two uniquely marked `proxy_read_timeout` directives in `nginx-fangzhen` supply the model route-family and exact ADF upstream-read budgets.

Generate or verify them with:

```bash
TIMEOUT_BACKEND_DIR=../fzbe bun run timeout:generate
TIMEOUT_BACKEND_DIR=../fzbe bun run timeout:check
```

The generator falls back from `TIMEOUT_BACKEND_DIR` to `E2E_BACKEND_DIR`, then to sibling `../fzbe`. It validates the contract independently, rejects stale generated files, and requires nginx milliseconds to convert to whole seconds. Do not edit generated browser values or marked nginx directives manually.

Local CI runs `timeout:check` against `E2E_BACKEND_DIR` or the sibling backend checkout. Production staging runs the same check against the clean backend checkout already selected by `update.sh` before installing nginx or activating assets.

Rollout order is directional and intentionally two-phase:

- **Increase:** use a clean checkout of the future backend contract revision to generate and deploy the compatible browser/nginx ceilings first, then deploy that backend revision. The checkout supplied to frontend deployment is a contract input and is not asserted to be the currently live backend.
- **Decrease:** deploy the backend with the shorter deadline first while the older generous transport ceilings remain compatible, then generate and deploy the reduced browser/nginx ceilings.

Backend environment overrides may only shorten effective operation deadlines; they do not change committed browser or nginx ceilings. Previously opened browser bundles can retain their old request budget during the release-retention window. See [deployment.md](./deployment.md#timeout-contract-rollout-order) for the complete operational sequence.
