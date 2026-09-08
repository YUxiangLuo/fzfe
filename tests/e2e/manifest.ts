export type SuiteName =
  | "admin"
  | "assistant"
  | "auth"
  | "quiz"
  | "runtime-cleanup"
  | "session"
  | "shiyan"
  | "shiyan-concurrency-ui"
  | "teacher"
  | "teacher-multiclass";

export interface SuiteDefinition {
  config: string;
  requiresFixtures: boolean;
  specDirectory: string;
}

export interface Invocation {
  suite: SuiteName;
  grep?: string;
}

export interface ApiRunnerDefinition {
  command: string;
  description: string;
  entry: string;
}

export const SUITES: Record<SuiteName, SuiteDefinition> = {
  admin: {
    config: "playwright.admin.config.ts",
    requiresFixtures: true,
    specDirectory: "admin",
  },
  assistant: {
    config: "playwright.assistant.config.ts",
    requiresFixtures: true,
    specDirectory: "assistant",
  },
  auth: {
    config: "playwright.auth.config.ts",
    requiresFixtures: true,
    specDirectory: "auth",
  },
  quiz: {
    config: "playwright.quiz.config.ts",
    requiresFixtures: true,
    specDirectory: "quiz",
  },
  "runtime-cleanup": {
    config: "playwright.runtime-cleanup.config.ts",
    requiresFixtures: false,
    specDirectory: "runtime-cleanup",
  },
  session: {
    config: "playwright.session.config.ts",
    requiresFixtures: true,
    specDirectory: "session",
  },
  shiyan: {
    config: "playwright.shiyan.config.ts",
    requiresFixtures: true,
    specDirectory: "shiyan",
  },
  "shiyan-concurrency-ui": {
    config: "playwright.shiyan-concurrency-ui.config.ts",
    requiresFixtures: false,
    specDirectory: "shiyan-concurrency-ui",
  },
  teacher: {
    config: "playwright.teacher.config.ts",
    requiresFixtures: true,
    specDirectory: "teacher",
  },
  "teacher-multiclass": {
    config: "playwright.teacher.multiclass.config.ts",
    requiresFixtures: true,
    specDirectory: "teacher",
  },
};

export const PROFILES: Record<string, Invocation[]> = {
  smoke: [
    { suite: "teacher", grep: "@smoke" },
    { suite: "assistant", grep: "@smoke" },
    { suite: "admin", grep: "@smoke" },
    { suite: "shiyan", grep: "@smoke" },
  ],
  main: [
    { suite: "auth" },
    { suite: "runtime-cleanup" },
    { suite: "teacher" },
    { suite: "assistant" },
    { suite: "admin" },
    { suite: "shiyan" },
    { suite: "session" },
  ],
  full: [
    { suite: "auth" },
    { suite: "runtime-cleanup" },
    { suite: "teacher" },
    { suite: "assistant" },
    { suite: "admin" },
    { suite: "shiyan" },
    { suite: "session" },
    { suite: "quiz" },
    { suite: "teacher-multiclass" },
    { suite: "shiyan-concurrency-ui" },
  ],
};

export const API_RUNNERS: Record<string, ApiRunnerDefinition> = {
  concurrency: {
    command: "bun run test:e2e:concurrency",
    description: "model/PDF rejection protocols and 50-student real creation/preview regression",
    entry: "api-concurrency/run.ts",
  },
};
