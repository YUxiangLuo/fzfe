import { test as base, expect } from "@playwright/test";
import {
  createStudentApiClient,
  loginStudentViaApi,
  type StudentApiClient,
} from "./support/backend";
import { resetStudentExperimentsForE2E } from "./support/experiment-isolation";
import { StudentApp } from "./support/student-app";

type Fixtures = {
  experimentIsolation: void;
  studentApi: StudentApiClient;
  studentApp: StudentApp;
  studentToken: string;
};

export const test = base.extend<Fixtures>({
  experimentIsolation: [async ({}, use) => {
    await resetStudentExperimentsForE2E();
    try {
      await use();
    } finally {
      // Clean reports and model artifacts while their DB references still
      // exist, including when this is the last selected test in a run.
      await resetStudentExperimentsForE2E();
    }
  }, { auto: true }],

  studentToken: async ({ experimentIsolation: _experimentIsolation }, use) => {
    const token = await loginStudentViaApi();
    await use(token);
  },

  studentApi: async ({ studentToken }, use) => {
    await use(createStudentApiClient(studentToken));
  },

  studentApp: async ({ page, studentToken }, use) => {
    await use(new StudentApp(page, studentToken));
  },
});

export { expect };
