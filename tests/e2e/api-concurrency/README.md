默认 `bun run test:e2e:concurrency` 依次运行 `protocols` 和 `classroom`。原 `all` 已更名为 `protocols`，验证模型准入、同模型互斥、产物复用和 PDF 排队；它不是整班容量验收。`mixed` 是另行选择的真实混合工作负载测量。

`classroom` 使用 50 个没有预建实验的学生，经真实 HTTP 同时创建实验、提交两项测验，再复用报告页面的 `loadReportPreviewEvidence()` 读取证据。断言 50 人首轮创建成功、150 次证据读取全部成功、每份预览包含两项已提交测验；模型观测的降级也算失败。额外以同一学生发起 50 个创建请求，要求 1 个 201、49 个 409 和唯一实验记录。此测试使用默认 DB 池 40，但不包含 Python、PDF 或 50 个浏览器页面。

`classroom` 的请求复用 `apiClient` 的端点超时预算：创建、登录、提交测验及证据读取为 10 秒，预览的模型观测保留页面显式配置的 5 秒；预算覆盖读取响应体。`E2E_CONCURRENCY_REQUEST_TIMEOUT_MS` 只用于其他模式的长请求默认预算，不能放宽课堂成功验收。

`E2E_CONCURRENCY_EXPECT_PDF_503=0` 现在要求 PDF 首轮全部成功；任何 503 都立即判失败。默认拒绝协议模式仍验证 503 和恢复，不能用其最终成功数代替首轮成功率。

```bash
bun run test:e2e:concurrency:protocols
bun run test:e2e:concurrency:classroom
```

```bash
bun run test:e2e:concurrency:mixed
```

需要 Linux、Bun 项目指定版本、后端 Python 环境、Chromium，以及已配置的本地测试数据库账号。使用独立后端 checkout 配合 `E2E_BACKEND_DIR` 隔离模型文件；数据库必须设置 `E2E_ALLOW_DB_RESET=1` 并采用 `fz_test_*` 等允许名称。该命令会播种/重建测试数据，不能使用业务库。结束后 runner 会关闭它启动的后端；测试库和产物由调用者在检查日志后清理。

示例配置（DB_USER/DB_PASSWORD/JWT_SECRET 等沿用本地测试环境配置）：

```bash
export E2E_BACKEND_DIR=/path/to/disposable/fzbe
export DB_DATABASE=fz_test_classroom_unique
export E2E_ALLOW_DB_RESET=1
export CHROMIUM_PATH=/usr/bin/chromium
export E2E_CONCURRENCY_ARTIFACTS_DIR=/tmp/fz-classroom-run
bun run test:e2e:concurrency:mixed
```

| 配置 | mixed 默认值 | 说明 |
| --- | --- | --- |
| E2E_CONCURRENCY_MODEL_JOBS | 6 | 模型资源槽位 |
| E2E_CONCURRENCY_PDF_JOBS | 2 | PDF 并行生成数 |
| E2E_CONCURRENCY_PDF_QUEUE_TIMEOUT_MS | 60000 | PDF 等待预算 |
| DB_CONNECTION_LIMIT | 40 | 与生产默认一致的数据库池连接上限 |
| E2E_CLASSROOM_TRAINING_STUDENTS | 4 | MA/LSTM 交替，最多 20 人 |
| E2E_CLASSROOM_PREDICTION_STUDENTS | 2 | 使用提前准备的 MA 生产模型，最多 20 人 |
| E2E_CONCURRENCY_PDF_STUDENTS | 4 | 最多 10 人，与训练、预测账号不重叠 |
| E2E_CLASSROOM_ALLOW_REJECTIONS | 未启用 | 默认所有工作流都须成功；有意研究过载时才设置 1，仍拒绝意外错误与互斥冲突 |

每次执行包含两个阶段，阶段间重新播种：先并行运行训练组、再预测组、最后 PDF 组；第二阶段把三组混合发出。不会把第二阶段的训练复用当作加速。登录、播种及生产预测产物准备均在测量区间之外；训练测量覆盖完整引导训练工作流，预测与 PDF 覆盖其单次 API 调用。当前模型材料为内置 48 个月产品样本，训练 36 点、评估 6 点。

产物：`classroom-isolated-cohorts.json`、`classroom-mixed.json` 和 `mixed-summary.json`。每个阶段记录工作流结果、逐 HTTP 请求耗时、成功与拒绝的独立延迟统计，以及约 250ms 一次的资源/运行时样本。成功样本的 median/p95 使用 nearest-rank 口径；样本数很少时 p95 基本等于最大值，不代表稳定的线上 P95。采样也有耗时，实际间隔为 250ms 加采样时间。

资源口径：

- `treeRssMiB` 为后端 Bun 与可观察子孙进程的 RSS 总和，共享页可能重复计数，不是 PSS/实际独占物理内存。
- `cpuCores` 按 /proc CPU ticks 的采样差分计算，进程在两个样本间完成时可能漏计，属于观察值。
- `hostAvailableMiB` 是整机可用内存，受其他应用影响。
- 数据库连接数、活跃连接数和包含 lock 的线程状态按测试库过滤，并排除采样连接；线程状态不是完整的 InnoDB 行锁等待时间统计。
- 记录模型与 PDF 同时活跃的样本数，mixed 至少必须观察到一次真实重叠。结束前要求模型准入、执行锁、PDF 活跃和等待数归零。
- 不以容量拒绝的低延迟稀释成功任务耗时，也不把小样本结果当作 100 人课堂容量结论。

工作负载测量时不要同时运行构建、单测或其他压测。脚本不会修改生产默认并发设置；应依据目标机器、数据集大小和重复测量结果另行决定容量。
