# 前端测试结构

前端单测采用“与源码共置”，E2E 和测试基础设施集中在 `tests/`。共置可以让组件、hook 或工具的测试跟随源码一起移动；它不是遗漏，`bun run test:unit` 会发现整个 `src/`，而不再只运行实验端。

| 层级 | 位置 | 作用 | 统一入口 |
| --- | --- | --- | --- |
| Bun 单元/组件 | `src/**/*.test.ts(x)` | 配置、hook、工具、门户和实验端组件/状态/服务 | `bun run test:unit` |
| 单测环境 | `tests/unit/setup.ts` | happy-dom、jest-dom、cleanup 与浏览器 polyfill | `bunfig.toml` 自动 preload |
| Playwright E2E | `tests/e2e/<suite>/*.spec.ts` | 真实前后端、数据库和浏览器链路 | `bun run test:e2e:*` |
| API 并发 E2E | `tests/e2e/api-concurrency/` | 模型槽位、执行锁和 PDF 队列的真实服务矩阵 | `bun run test:e2e:concurrency` |
| Playwright 配置 | `tests/e2e/config/` | 套件端口、global setup、web server 和产物目录 | `tests/e2e/run.ts` 统一选择 |

## 日常命令

```bash
# 检查全部测试是否位于已分类位置
bun run test:list

# 单元测试
bun run test:unit
bun run test:unit:core       # config/hooks/utils
bun run test:unit:portals    # admin/login/teacher
bun run test:unit:shiyan
bun run test:check           # typecheck + inventory + 全部单测

# 浏览器测试
bun run test:e2e:list
bun run test:e2e:smoke       # 四个角色核心链路
bun run test:e2e:main        # 常规主线回归
bun run test:e2e:full        # 完整浏览器矩阵
bun run test:e2e:concurrency # API 级并发矩阵（会准备测试数据库）
bun run tests/e2e/run.ts full --dry-run  # 仅检查完整命令矩阵，不启动服务或重置数据库
bun run tests/e2e/run.ts teacher --headed
bun run tests/e2e/run.ts shiyan --grep "模型训练"

# 本地完整回归（单测 + 浏览器矩阵 + API 并发）；会重置配置的测试数据库
bun run test:full

# 原远端门禁的本地替代
bun run ci:verify            # 契约、单测、生产/demo 构建、审计
bun run ci                   # ci:verify + browser smoke
bun run ci:full              # ci:verify + 完整浏览器/API 并发矩阵
```

`tests/e2e/run.ts` 只生成一次共享 fixture，再按顺序执行所选配置，失败即停止。可选 profile 为 `smoke`、`main`、`full`，也可直接传 `admin`、`assistant`、`auth`、`quiz`、`runtime-cleanup`、`session`、`shiyan`、`shiyan-concurrency-ui`、`teacher` 或 `teacher-multiclass`。`--dry-run` 会打印同一套 fixture 与 Playwright 命令，但不会启动服务、浏览器或数据库重置。

原有 `e2e:*` 命令保留为兼容别名；新增自动化和本地 CI 应使用 `test:e2e:*`。

`bun run ci*` 默认使用同级 `../fzbe`，也可通过 `E2E_BACKEND_DIR` 指向配套的
本地后端 checkout。browser 档会按 lock 准备前后端依赖、后端 Python 环境和
Playwright Chromium，并从当前 shell 读取数据库配置。必须使用本机可丢弃测试库，
显式设置 `E2E_ALLOW_DB_RESET=1`；绝不能指向业务库。

## 新增测试的边界

- 纯函数、组件、hook、store 和 API adapter 测试与源码共置，命名 `*.test.ts(x)`。
- 只有需要真实浏览器、真实后端或跨角色数据库状态的链路才进入 `tests/e2e/<suite>/`，命名 `*.spec.ts`。
- 不需要 Playwright test runner 的真实服务并发矩阵进入 `tests/e2e/api-concurrency/`。
- 新 E2E suite 必须登记到 `tests/e2e/manifest.ts`，并在 `tests/e2e/config/` 添加配置；inventory 会核对两者。
- 不在 `package.json` 或本地 CI 中复制长 Playwright 命令；统一通过 runner 选择 suite/profile。
- 提交前至少运行 `bun run test:list` 和受影响的最小套件。
