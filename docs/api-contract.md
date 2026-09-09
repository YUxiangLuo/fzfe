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

For non-success responses, `apiClient` accepts only the backend's documented UUID/32-hex `X-Request-ID` forms, stores the normalized value on `ApiResponseError.requestId`, and appends it as a user-reportable request number. This applies to expired-session `401` responses as well. Malformed correlation headers are ignored rather than displayed.

Migration should be incremental: replace handwritten transport DTOs when their service is modified. The experiment, report-status, guided-training, production-preparation and prediction boundaries now derive their request/response fields from generated component schemas. UI-only view models may remain local and should be produced by an explicit adapter rather than made identical to transport data accidentally.

When compatibility requires accepting an older backend shape, derive the current branch from the generated schema and add the legacy branch explicitly at the transport adapter. Do not broaden the generated current contract to `any`, `Record<string, any>`, or an application-wide permissive DTO.

## Grading-policy writes

`PUT /classes/:classId/grading-policy` requires `expected_weights`: all 13 numeric weights from the last GET or successful PUT response. Keep this baseline separate from edits and default resets. A 409 means another editor changed the policy; block further saves until an explicit reload, rather than replaying the stale form. Discard late save responses after changing class or leaving the page.

Frontend and backend must be released together for this contract change. Older pages without the snapshot receive 400 and must refresh; do not add an unconditional legacy writer. The request is checked against generated `UpdateGradeWeightsRequest` via `satisfies`.
