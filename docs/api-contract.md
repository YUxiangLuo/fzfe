# Backend API contract

`src/generated/api-schema.ts` is generated from `fzbe/docs/openapi.yaml` with `openapi-typescript`. It is committed so ordinary frontend builds do not depend on a live backend checkout, but it must never be edited manually.

Generate after a backend contract change:

```bash
API_BACKEND_DIR=../fzbe bun run api:generate
```

Verify without rewriting:

```bash
API_BACKEND_DIR=../fzbe bun run api:check
```

Frontend CI checks out the matching backend branch (falling back to backend `main`) and runs `api:check` before TypeScript compilation. Production deployment performs the same check against `E2E_BACKEND_DIR`/the sibling backend checkout before building a release.

Use generated component schemas for request and response types when touching an API call, for example:

```ts
import type { components } from "@/generated/api-schema";

type ClientConfig = components["schemas"]["ClientConfigResponse"]["data"];
```

The shared `apiClient` unwraps responses shaped exactly as `{ data: ... }`, so callers normally use the generated response schema's `data` member rather than the full envelope. Endpoints that also return pagination retain their full envelope.

Migration should be incremental: replace handwritten transport DTOs when their service is modified. UI-only view models may remain local and should be produced by an explicit adapter rather than made identical to transport data accidentally.
