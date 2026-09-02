# 仿真教学系统前端

基于 React、TypeScript、Vite、Ant Design 与 Tailwind CSS 的多入口前端，包含登录端、学生实验端、教师/助教端和管理员端。

## 运行

```bash
bun install --frozen-lockfile
bun run dev
```

## 演示版构建

演示版登录页会按所选角色自动填入演示账号密码（学生/教师/助教/管理员联动），并显示“演示版”标识。每次进入学生身份时，会从后端 seed 中已有班级选课记录的学生池随机选择一个账号：

```bash
bun run build:demo   # 输出到 dist-demo/，与正式产物 dist/ 隔离
```

- 只有 `build:demo`（`vite build --mode demo`，加载 `.env.demo`）会编译出演示行为；默认 dev/build 中演示代码被静态消除，凭据不进入正式产物。
- 默认演示账号与 `fzbe/sql/seed.sql` 对齐（随机学生的密码即学号，教师/助教为 `111111`，管理员为 `password123`）。`build:demo` 会先校验生成的学生池与 seed 中的用户、选课记录和 bcrypt 密码一致；seed 变化后运行 `bun run demo:students:generate` 并提交生成文件。与部署库不一致时，可在 `.env.demo` 中用 `VITE_DEMO_<角色>_USERNAME/PASSWORD` 覆盖；设置学生覆盖会关闭随机选择并使用固定学生。
- 演示版不得用于生产部署。

常用校验命令：

```bash
bun run typecheck
bun run test:check
bun run build
# 有匹配的后端检出时，校验生成的跨仓超时契约：
TIMEOUT_BACKEND_DIR=../fzbe bun run timeout:check
```

## 平台支持：仅桌面端

本项目**仅支持桌面浏览器**，设计和测试基线为不小于 **1280 × 720** 的浏览器视口。

- 不支持手机、Pad 或其他触屏小屏设备。
- 不提供响应式断点布局、移动导航、抽屉导航或窄屏组件变体。
- 登录端、学生端、教师/助教端、管理员端及随附操作手册均使用固定桌面布局。
- 各入口根节点设置了 `1280px` 最小宽度；在更窄的窗口中出现横向滚动或内容超出视口属于预期行为，不应通过新增移动端适配来规避。
- 图表可以在桌面内容区域内填充父容器，但不会根据手机或 Pad 视口切换结构。

新增或修改界面时，请直接实现桌面布局，不要加入 Tailwind 响应式前缀、CSS 宽度媒体查询、Ant Design 响应式栅格、视口宽度分支或移动设备识别逻辑。
