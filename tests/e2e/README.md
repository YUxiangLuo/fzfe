# E2E 测试指南

## 快速开始

CI 的浏览器任务会先解析配套后端版本：手动触发时严格使用 `backend_ref`；
push、PR 和定时任务会优先使用与前端同名的远端 `fzbe` 分支，仅在该分支不存在时明确回退到
`fzbe/main`。跨仓库功能应先把同名后端分支推送到远端，避免契约校验运行在旧后端上。

所有非 `--dry-run` 的 E2E 都会写入数据库，部分套件还会清空数据库和测试
uploads。先配置一次性数据库并显式授权；开发库名称会被入口 guard 拒绝：

```bash
RUN_ID="$(date -u +%Y%m%d%H%M%S)"
export DB_DATABASE="fz_e2e_${RUN_ID}"
export E2E_ALLOW_DB_RESET=1
```

闸门默认只允许 `localhost`、`127.0.0.1` 和 `::1`，并拒绝
`NODE_ENV=production` 或 `BUN_ENV=production`。确需对远程一次性测试库或 production-mode
进程运行时，必须分别显式设置 `DB_RESET_ALLOW_REMOTE=1` 或
`DB_RESET_ALLOW_PROD=1`；两种条件同时存在时两个开关都必需。
`DB_SETUP_ALLOW_REMOTE`/`DB_SETUP_ALLOW_PROD` 仅为兼容旧入口保留。

数据库不需要事先建好：Playwright 先启动 `webServer`、后执行 `globalSetup`，
因此 E2E 后端在启动前会自行创建空库（见 `${E2E_BACKEND_DIR:-../fzbe}/scripts/ensure-e2e-database.ts`），
表结构和种子数据仍由 `globalSetup` 的 `db:reset` 负责。库已存在时不会触发建库，
所以 `DB_USER` 只有在需要新建一次性库时才要求 `CREATE` 权限。
受 runner 管理的前后端服务一律由 Playwright 本轮新建；端口已被其他服务占用时
测试会直接失败，不会复用来源或版本不明的旧进程。

### 运行主线回归

```bash
bun run test:e2e:main
```

### 运行 smoke 测试

```bash
bun run test:e2e:smoke
bun run e2e:teacher:smoke
bun run e2e:assistant:smoke
bun run e2e:admin:smoke
bun run e2e:shiyan:smoke
```

### 运行特定测试套件

```bash
bun run tests/e2e/run.ts teacher
bun run tests/e2e/run.ts auth
bun run tests/e2e/run.ts runtime-cleanup
bun run tests/e2e/run.ts assistant
bun run tests/e2e/run.ts admin
bun run tests/e2e/run.ts shiyan
bun run tests/e2e/run.ts session
bun run tests/e2e/run.ts quiz
bun run tests/e2e/run.ts teacher-multiclass
```

### 运行特定测试用例

```bash
# 使用 --grep 过滤
bun run tests/e2e/run.ts teacher --grep "班级管理"
bun run tests/e2e/run.ts assistant --grep "实验报告"
```

### 校验命令矩阵而不运行服务

```bash
bun run tests/e2e/run.ts full --dry-run
```

`--dry-run` 只打印将执行的 fixture 与 Playwright 命令，不启动服务、浏览器，也不会触发各套件的数据库重置。

## 可用命令

| 命令 | 说明 |
|------|------|
| `bun run test:e2e:list` | 列出统一 runner 的 profile、suite 和配置 |
| `bun run test:e2e:smoke` | 运行教师/助教/管理员/学生 smoke 测试 |
| `bun run test:e2e:main` | 运行 auth/runtime-cleanup/teacher/assistant/admin/shiyan/session |
| `bun run test:e2e:full` | 运行 CI 浏览器全矩阵 |
| `bun run test:e2e:concurrency` | 运行模型/PDF 拒绝协议及 50 人创建/预览回归 |
| `bun run test:e2e:concurrency:classroom` | 50 人真实创建、提交测验、使用页面取数函数预览 |
| `bun run test:e2e:concurrency:ui` | 运行真实浏览器并发错误与重试回归 |
| `bun run e2e:gen` | 生成 fixtures（前后端同步） |
| `bun run e2e:smoke` | 运行教师/助教/管理员/学生 smoke 测试 |
| `bun run e2e:teacher:smoke` | 教师端 smoke 测试 |
| `bun run e2e:teacher` | 运行教师端测试 |
| `bun run e2e:teacher:headed` | 教师端测试（带浏览器界面） |
| `bun run e2e:auth` | 认证与可观测性回归：登录/注册限流、请求 ID 规范化、CORS 暴露和请求指标 |
| `bun run e2e:runtime-cleanup` | 运行时磁盘清理回归：启动清理导出、临时上传、guided training 和模型产物 |
| `bun run e2e:assistant:smoke` | 助教端 smoke 测试 |
| `bun run e2e:assistant` | 运行助教端测试 |
| `bun run e2e:assistant:headed` | 助教端测试（带浏览器界面） |
| `bun run e2e:admin:smoke` | 管理员端 smoke 测试 |
| `bun run e2e:admin` | 运行管理员端测试 |
| `bun run e2e:admin:headed` | 管理员端测试（带浏览器界面） |
| `bun run e2e:shiyan:smoke` | 学生端 smoke 测试 |
| `bun run e2e:shiyan` | 运行学生端测试 |
| `bun run e2e:shiyan:headed` | 学生端测试（带浏览器界面） |
| `bun run test:e2e:concurrency:model` | 只运行模型并发控制回归 |
| `bun run test:e2e:concurrency:pdf` | 只运行 PDF 队列 `503` 与重试回归 |
| `bun run test:e2e:concurrency:mixed` | Linux 工作站真实 MA/LSTM、预测、PDF 分组/混合负载对照与资源采样（opt-in） |
| `bun run test:e2e:concurrency:server` | 64 核服务器 opt-in 压力档：50 学生模型/PDF 并发 |
| `bun run e2e:session` | 运行学生会话恢复测试 |
| `bun run e2e:quiz` | 运行题库相关测试 |
| `bun run e2e:all` | 运行主线 E2E 套件（auth/runtime-cleanup/teacher/assistant/admin/shiyan/session） |

## Smoke 与全量套件

- `smoke` 覆盖教师、助教、管理员、学生四个角色的核心入口链路，适合快速判断系统主流程是否可用。
- `smoke` 脚本会先执行一次 `bun run e2e:gen`，确保在干净环境里也能拿到 `tests/e2e/fixtures.ts` 这份生成常量。
- `smoke` 会按 `E2E_BACKEND_DIR` 定位后端；未配置时默认识别同级 `../fzbe`，并通过 Playwright `globalSetup` 重置数据库。
- 全量套件继续覆盖 CRUD、导出、分页和复杂边缘场景，适合在完整环境下回归。
- 教师套件还验证同一评阅 revision 的评分/驳回竞争只能有一个赢家，并用独立数据库 oracle 检查报告与 `experiment_grade` 原子一致。
- 报告文件测试通过真实浏览器 Range 请求校验 206 body/header 一致性、请求关联、匿名拒绝和 416 越界响应。
- 常规 Playwright 配置会把认证限流阈值抬高，避免长套件中的重复登录误伤；`e2e:auth` 会单独压低阈值来验证限流本身，并检查请求 ID 与 runtime metrics。
- `e2e:runtime-cleanup` 会用专门启动脚本先写入磁盘清理夹具，再启动真实后端验证 startup cleanup；不要和其他套件并行运行。
- 各 Playwright 配置都会执行各自的数据库重置流程，不要手动并行启动多个套件；仓库内脚本默认按顺序执行。

## Shiyan 并发控制回归

并发回归入口位于 `tests/e2e/api-concurrency/run.ts`，是 API 级 e2e，不启动前端浏览器。它会使用单个真实后端进程、进程内模型 admission/execution mutex、真实 Python 模型调用和真实 Chromium/Puppeteer PDF 生成，并通过环境变量把并发上限压到小值，让本机和 64 核服务器都能跑出稳定结果。容量占用通过受保护的 E2E HTTP hold 请求完成，不再由外部进程操作数据库锁。

默认启动一个受控后端：

- 后端端口：`24108`（刻意避开 Linux 默认临时客户端端口范围）
- `MAX_CONCURRENT_MODEL_JOBS=2`
- `MAX_CONCURRENT_PDF_JOBS=1`
- `PDF_QUEUE_TIMEOUT_MS=1`
- `DB_CONNECTION_LIMIT=48`

默认会自动准备并发测试数据库数据；如需复用已有后端，可设置 `E2E_CONCURRENCY_AUTO_START_BACKEND=0`，但已有后端必须暴露相同的并发配置。

### 并发协议与课堂回归

脚本：`bun run test:e2e:concurrency`

覆盖：

- 模型请求在配置容量内不会返回 `429`
- 训练接口在进程内模型容量被占满时返回 `429`
- 生产准备接口在进程内模型容量被占满时返回 `429`
- 生产预测接口在进程内模型容量被占满时返回 `429`
- 同一实验同一模型被进程内 execution mutex 占用时返回 `409`
- 已完成的基础模型 production session 只返回版本化元数据，即使模型容量已满也可安全复用
- 融合模型 production prepare 仍受进程内模型容量保护
- PDF 报告提交在队列超时时返回 `503`
- PDF `503` 后对失败学生顺序重试可以成功生成报告
- 50 个新学生首轮创建成功，提交的两项测验证据在预览中完整读取
- 同一学生 50 个创建请求只有 1 个成功，其余 49 个返回冲突

原 `all` 模式已更名为 `protocols`。默认命令依次运行 `protocols` 与 `classroom`；真实混合负载 `mixed` 仍需单独执行。PDF 成功验收可设 `E2E_CONCURRENCY_EXPECT_PDF_503=0`，要求首轮全部成功，不能通过后续重试掩盖拒绝。

输出：

- `test-results/shiyan-concurrency/protocols-summary.json`
- `test-results/shiyan-concurrency/classroom-summary.json`

### 只测模型并发

脚本：`bun run test:e2e:concurrency:model`

输出：

- `test-results/shiyan-concurrency/model-summary.json`

### 只测 PDF 队列

脚本：`bun run test:e2e:concurrency:pdf`

输出：

- `test-results/shiyan-concurrency/pdf-summary.json`

### 真实浏览器 UI 并发回归

脚本：`bun run test:e2e:concurrency:ui`

覆盖：

- 真实后端进程内模型容量被占满时，生产预测页面显示 `模型服务当前繁忙`，且按钮恢复可点击
- 真实后端 PDF 队列返回 `503` 时，报告页面显示 `PDF 生成服务当前繁忙`，按钮恢复可点击，等待槽位释放后再次提交成功

该套件使用独立端口：

- 后端 `24118`
- 前端 `25118`

这些固定端口低于 Linux 默认临时客户端端口范围，避免长套件与本地浏览器连接偶发争用同一端口。
- `MAX_CONCURRENT_MODEL_JOBS=2`
- `MAX_CONCURRENT_PDF_JOBS=1`
- `PDF_QUEUE_TIMEOUT_MS=1`

### 64 核服务器压力档

脚本：`bun run test:e2e:concurrency:server`

该命令是 opt-in，不属于本机默认验证。它发起 100 个模型容量请求，并使用
50 名学生执行 PDF 压力场景：

- `E2E_CONCURRENCY_MODEL_JOBS=50`
- `E2E_CONCURRENCY_MODEL_CAPACITY_REQUESTS=100`
- `E2E_CONCURRENCY_PDF_JOBS=12`
- `E2E_CONCURRENCY_PDF_STUDENTS=50`
- `E2E_CONCURRENCY_PDF_QUEUE_TIMEOUT_MS=60000`
- `E2E_CONCURRENCY_EXPECT_PDF_503=0`
- `DB_CONNECTION_LIMIT=64`

其中 `E2E_CONCURRENCY_EXPECT_PDF_503=0` 要求 50 个 PDF 请求首轮全部成功，出现任何 `503` 即失败。模型容量请求使用受控 hold，不代表 50 人真实训练吞吐。

运行前确认 MariaDB/MySQL `max_connections >= 64`，建议至少保留额外运维连接余量。

常用环境变量：

```bash
RUN_ID="$(date -u +%Y%m%d%H%M%S)"
E2E_ALLOW_DB_RESET=1
DB_DATABASE="fz_e2e_${RUN_ID}"
E2E_CONCURRENCY_MODEL_JOBS=2
E2E_CONCURRENCY_MODEL_CAPACITY_REQUESTS=2
E2E_CONCURRENCY_PDF_JOBS=1
E2E_CONCURRENCY_PDF_STUDENTS=4
E2E_CONCURRENCY_PDF_QUEUE_TIMEOUT_MS=1
E2E_CONCURRENCY_EXPECT_PDF_503=1
E2E_CONCURRENCY_BACKEND_PORT=24108
E2E_CONCURRENCY_AUTO_PREPARE=1
E2E_CONCURRENCY_AUTO_START_BACKEND=1
```

## 测试配置

### 配置文件

| 配置文件 | 后端端口 | 前端端口 |
|---------|:-------:|:-------:|
| `config/playwright.admin.config.ts` | 54101 | 55101 |
| `config/playwright.teacher.config.ts` | 54102 | 55102 |
| `config/playwright.assistant.config.ts` | 54103 | 55103 |
| `config/playwright.shiyan.config.ts` | 54104 | 55104 |
| `config/playwright.session.config.ts` | 54105 | 55105 |
| `config/playwright.teacher.multiclass.config.ts` | 54106 | 55106 |
| `config/playwright.shiyan-concurrency-ui.config.ts` | 24118 | 25118 |
| `config/playwright.quiz.config.ts` | 54126 | 55126 |

各角色使用独立端口，互不冲突。

### 测试数据

- `tests/e2e/fixtures.ts` - 自动生成的共享常量（`bun run e2e:gen`）
- `tests/e2e/helpers/` - 工具函数和选择器
- `tests/e2e/fixtures/` - Playwright fixtures 封装（portal 与 shiyan 分开）
- `tests/e2e/factories/StudentFactory.ts` - 基于种子数据的学生查询工厂
- `tests/e2e/setup/` - 各角色 `globalSetup` 与数据库/种子工具
- `${E2E_BACKEND_DIR:-../fzbe}/scripts/e2e-seed-*.ts` - 后端数据种子脚本

### 环境变量

```bash
# 后端路径（可选；相对路径按前端仓库根目录解析，未配置时自动识别 ../fzbe）
E2E_BACKEND_DIR=../fzbe

# 数据库配置：必须使用专用、可丢弃的 E2E 数据库
RUN_ID="$(date -u +%Y%m%d%H%M%S)"
DB_HOST=127.0.0.1
DB_USER=<local-e2e-user>
DB_PASSWORD=<read-from-local-secret-store>
DB_DATABASE="fz_e2e_${RUN_ID}"

# 所有会重置数据库的入口还要求显式确认；普通开发库名称会被拒绝
E2E_ALLOW_DB_RESET=1

# 测试账户（可覆盖）
E2E_TEACHER_USERNAME=teacher1
E2E_TEACHER_PASSWORD=TeacherE2E!234
E2E_ASSISTANT_USERNAME=assistant2
E2E_ASSISTANT_PASSWORD=AssistantE2E!234
```

## 目录结构

```text
tests/e2e/
├── api-concurrency/
│   └── run.ts              # API 级并发回归入口
├── run.ts                  # profile/suite 统一入口
├── manifest.ts             # suite/profile/config 唯一清单
├── generate-fixtures.ts    # 调用后端生成前端共享 fixture
├── config/                 # Playwright 套件配置
├── fixtures.ts             # e2e:gen 生成的共享常量（被 .gitignore 忽略）
├── generated/              # 生成的 JSON 调试产物
├── fixtures/               # Playwright fixtures（base.ts / shiyan.ts / index.ts）
├── helpers/                # 通用 helper、选择器、API 辅助
├── factories/              # 面向种子数据的数据工厂
├── setup/                  # globalSetup 与数据库/种子初始化
├── teacher/ assistant/     # 各角色 portal E2E 与 smoke
├── admin/ shiyan/          # 管理员与学生端 E2E 与 smoke
└── shiyan-concurrency-ui/  # 真实浏览器并发回归
```

## 编写新测试

- 教师、助教、管理员端优先复用 `tests/e2e/helpers` 里的导航、登录、表格和 modal helper，不要在 spec 里重新拼 DOM 流程。
- 学生端优先复用 `tests/e2e/shiyan/fixtures.ts` 暴露的 `studentApi`、`studentApp` 等 fixture。
- 需要读取种子学生或按状态/标签取样时，使用 `StudentFactory`；需要通过 API 快速准备数据时，优先用 `helpers/api-helpers.ts` 或 `helpers/index.ts` 的重导出。
- 变更后端 E2E 种子后，先运行 `bun run e2e:gen`，再跑对应角色套件，确保 `tests/e2e/fixtures.ts` 与后端数据同步。

示例：

```typescript
import { expect, test, loginAs, tableRowByText, StudentFactory } from "../helpers";

test("教师可以查看待评阅学生", async ({ page }) => {
  await loginAs(page, { username: "teacher1", password: "TeacherE2E!234", role: "teacher" });
  const studentId = StudentFactory.byStatus("pending_review")[0];
  await expect(tableRowByText(page, studentId)).toBeVisible();
});
```

## 调试测试

### 查看测试报告

```bash
bunx playwright show-report playwright-report/teacher
bunx playwright show-report playwright-report/admin
```

### 交互式调试

```bash
# headed 模式
bun run e2e:teacher:headed

# 单步调试
bunx playwright test --config=tests/e2e/config/playwright.teacher.config.ts --debug
```

### 查看 Trace

```bash
bunx playwright show-trace test-results/teacher/<test-name>/trace.zip
```

## 常见问题

### 端口冲突

各角色使用独立端口，一般不会冲突。如果手动杀进程：

```bash
# 查找占用端口的进程
lsof -i :54101
# 杀掉进程
kill <PID>
```

### 数据库连接失败

```bash
cd "${E2E_BACKEND_DIR:-../fzbe}"
bun run db:reset --force
```

混合负载入口与采样口径见 [api-concurrency/README.md](./api-concurrency/README.md)。
