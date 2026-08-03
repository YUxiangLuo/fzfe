import type { FullConfig } from "@playwright/test";
import {
  assertE2EBackendIdentity,
  assertSafeE2EDatabaseMutation,
} from "../helpers/database-safety";

export default async function globalSetup(_: FullConfig) {
  assertSafeE2EDatabaseMutation();
  await assertE2EBackendIdentity();
}
