// 演示版登录配置。
//
// 仅当 `bun run build:demo`（vite build --mode demo，加载 .env.demo）构建时，
// VITE_DEMO_LOGIN=true 才会编译进产物并启用登录页自动填号。
// 默认的开发/生产构建中 DEMO_LOGIN_ENABLED 静态恒为 false，
// 依赖它的分支会被打包器死代码消除，演示凭据不会进入正式产物。

export interface DemoLoginCredential {
  username: string;
  password: string;
}

export type DemoLoginRole = "student" | "teacher" | "assistant" | "admin";

const DEMO_LOGIN_ROLE_IDS: readonly DemoLoginRole[] = [
  "student",
  "teacher",
  "assistant",
  "admin",
];

// 默认值与 fzbe/sql/seed.sql 的演示数据保持一致：
// 学生密码即学号，教师/助教密码为 111111，管理员密码为 password123。
// 与部署库不一致时，在 .env.demo 中用 VITE_DEMO_<角色>_* 覆盖，不要改默认值。
const DEMO_LOGIN_DEFAULTS: Record<DemoLoginRole, DemoLoginCredential> = {
  student: { username: "20240001", password: "20240001" },
  teacher: { username: "teacher1", password: "111111" },
  assistant: { username: "assistant1", password: "111111" },
  admin: { username: "admin", password: "password123" },
};

type DemoLoginEnv = Record<string, string | undefined>;

const isTruthyFlag = (value: string | undefined): boolean => {
  const normalized = value?.trim().toLowerCase();
  return normalized === "true" || normalized === "1";
};

/** 纯函数：判断给定环境是否启用演示版登录，便于单测与构建期复用。 */
export const isDemoLoginEnabled = (env: DemoLoginEnv): boolean =>
  isTruthyFlag(env.VITE_DEMO_LOGIN);

/** 纯函数：解析四个角色的演示凭据，环境变量覆盖优先，留空回退默认值。 */
export const resolveDemoLoginCredentials = (
  env: DemoLoginEnv,
): Record<DemoLoginRole, DemoLoginCredential> => {
  const resolved = {} as Record<DemoLoginRole, DemoLoginCredential>;
  for (const role of DEMO_LOGIN_ROLE_IDS) {
    const prefix = `VITE_DEMO_${role.toUpperCase()}_`;
    const defaults = DEMO_LOGIN_DEFAULTS[role];
    resolved[role] = {
      username: env[`${prefix}USERNAME`]?.trim() || defaults.username,
      password: env[`${prefix}PASSWORD`]?.trim() || defaults.password,
    };
  }
  return resolved;
};

// 非演示版产物中内嵌的占位凭据，不含任何真实值。
const EMPTY_DEMO_LOGIN_CREDENTIALS: Record<DemoLoginRole, DemoLoginCredential> = {
  student: { username: "", password: "" },
  teacher: { username: "", password: "" },
  assistant: { username: "", password: "" },
  admin: { username: "", password: "" },
};

/**
 * 编译期常量：当前产物是否为演示版。
 *
 * 必须保持为可被打包器静态折叠的直接属性访问表达式（Vite 会把
 * `import.meta.env.VITE_DEMO_LOGIN` 替换为字面量）。不要改写成
 * `isDemoLoginEnabled(import.meta.env)`：整体传递 env 对象会阻止静态折叠，
 * 导致演示凭据无法被死代码消除而泄入正式产物。
 */
export const DEMO_LOGIN_ENABLED = import.meta.env.VITE_DEMO_LOGIN === "true";

/**
 * 编译期常量：当前产物内置的演示凭据。
 *
 * 非演示版构建中 DEMO_LOGIN_ENABLED 静态折叠为 false，true 分支（含全部
 * 真实凭据）被 Rollup 死代码消除，产物只保留 EMPTY 占位。
 */
export const DEMO_LOGIN_CREDENTIALS: Record<DemoLoginRole, DemoLoginCredential> =
  DEMO_LOGIN_ENABLED
    ? resolveDemoLoginCredentials(import.meta.env)
    : EMPTY_DEMO_LOGIN_CREDENTIALS;

/**
 * 查询指定角色的演示凭据。
 * 非演示版或未知角色一律返回 null，调用方按“无自动填号”处理。
 */
export const getDemoLoginCredential = (
  role: string,
): DemoLoginCredential | null => {
  if (!DEMO_LOGIN_ENABLED) {
    return null;
  }
  return (
    (DEMO_LOGIN_CREDENTIALS as Record<string, DemoLoginCredential>)[role] ?? null
  );
};
