# P6 回归与验收清单

> 对应方案第 7 节的「最终验收清单」。状态：✅ 通过 / ⏳ 待环境 / ⚠️ 偏差
> 表格记录 2026-11-12 的阶段验收。第三节用于验证当前检出版本。

## 一、最终验收清单

| #   | 验收项                                                                                                  | 状态    | 证据 / 说明                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 同一份 `.env.local` + 同一 PostgreSQL 库，新服务能读旧数据登录（密码、user_id、预算、历史会话全部可用） | ⏳      | 旧库用户的资料、预算、会话和流水已通过签发兼容 token 检查，旧密码哈希也可被 bcrypt 解析。缺少已知明文密码，旧账号的正确密码登录仍待验证。 |
| 2   | 五类输入行为一致：记账、查预算、查账单、闲聊、设分类预算                                                | ✅      | `packages/agent/src/pipeline.test.ts` 15 个用例（5 类意图 × 正常/超支/校验失败 + 解析失败 + 回复失败）                                    |
| 3   | 超支走建议分支，`graph_path` 与旧实现完全相同                                                           | ✅      | 单测断言 `parse_intent→write_transaction→check_budget→advice`；另有真实 DeepSeek 冒烟                                                     |
| 4   | 预算超总额时返回 422 / Agent 回退文案，不写库                                                           | ✅      | API 集成用例 + Agent 的 `write_budget(validation_failed)` 用例                                                                            |
| 5   | MCP 四个工具在 Inspector 中可调用，知识库检索返回排序合理                                               | ✅ / ⏳ | BMI、长任务（进度通知）、Tavily 搜索已用 JSON-RPC 实测；`knowledge_search` 为 **P4b 占位**，检索质量待 P4b                                |
| 6   | 前端四个页面功能齐全，`localStorage` 登录态在刷新后保留                                                 | ✅ / ⏳ | React 版已实现四页 + 三弹窗 + `cb_token` 持久化；构建与静态托管实测 200。浏览器点击级回归需人工过一遍                                     |
| 7   | `README.md` 重写为新项目的启动方式                                                                      | ✅      | 见仓库根 `README.md`                                                                                                                      |

## 二、P6 清理项

| 项                         | 状态 | 说明                                                                                                         |
| -------------------------- | ---- | ------------------------------------------------------------------------------------------------------------ |
| `docker-compose.yaml` 更新 | ✅   | 去掉过时的 `version: "3.5"`；Attu 宿主端口 8000 → **3100**，不再与 API 冲突                                  |
| 过期 TODO                  | ✅   | 清理了 `schemas/common.ts` 中 6.1 的待确认注释（已由 P1 结论取代）                                           |
| 临时文件/缓存              | ✅   | 无 `.cache`、`.tmp-npm`、`node_modules/.pnpm-store` 残留；`.gitignore` 覆盖 `dist/`、`.env.local`、`.cache/` |
| 文档                       | ✅   | 根 README + `packages/db/README.md` + 本清单                                                                 |
| 构建 / lint / 格式         | ✅   | `pnpm build`、`pnpm lint`、`format:check` 全部通过                                                           |
| 全量测试                   | ✅   | 2026-11-12 在临时库上跑通：**13 个文件 / 139 个用例全过**（含新增的交易 update/delete 5 个用例）             |
| 工作区外残留               | ⚠️   | `D:\PROJECT\e-diot-acl-recovery\`（会话初期修复目录权限的报告与回滚脚本）可手动删除                          |

## 三、复跑命令

在仓库根目录的 Bash 中执行。示例使用 Compose 配置的本地 PostgreSQL。迁移命令读取 `DATABASE_URL`，测试读取 `TEST_DATABASE_URL`，两条命令都指向同一座新建临时库。

```bash
set -e
pnpm install --frozen-lockfile
pnpm --filter @cyberbudget/shared build
docker compose up -d --wait postgres
test_db="cyber_budget_it_$(date +%Y%m%d%H%M%S)_$$"
docker compose exec -T postgres createdb -U postgres "$test_db"
test_url="postgresql://postgres:postgrespassword@localhost:5432/$test_db"
DATABASE_URL="$test_url" pnpm db:migrate
TEST_DATABASE_URL="$test_url" pnpm check
docker compose exec -T postgres dropdb -U postgres "$test_db"
```

验收旧库时，在配置好旧库连接和原 `JWT_SECRET_KEY` 的终端运行 `pnpm start`。需要验证 MCP 时在另一终端运行 `pnpm mcp:start`。

验收项 1 的具体做法：用旧库已有用户的 `user_id` 签发一个 access token（payload 与旧版一致：
`sub/username/phone_num/email`，HS256，同一个 `JWT_SECRET_KEY`），然后调用
`GET /api/v1/users/me`、`/chat/dashboard`、`/chat/sessions`、`/chat/transactions`，
确认能读到旧预算、历史流水与会话；再用旧哈希 + 已知密码验证 bcrypt 兼容性。

## 四、已知偏差（需在 PR/交接里注明）

1. **`chat` 端点不检查 `is_active` 的旧问题已修正**（方案 6.5），现在统一返回 403。
2. **MCP `knowledge_search` 暂为占位**，P4b 接入 Milvus 后替换，工具签名不变。
3. **前端页面常驻**（切 Tab 用 `display` 隐藏）而非卸载重建，与旧版 DOM 缓存行为一致。
4. **金额用 BigInt「分」** 而非 decimal.js（方案里允许字符串或 decimal，此为实现选择）。

## 五、2026-12-01 前端与产品汇报复验

- 在全新的 PostgreSQL 16 临时库执行全部迁移后运行 `pnpm check`。格式、离线汇报同步、构建、类型检查和 ESLint 全部通过。Vitest 的 27 个测试文件、247 个用例全部通过，包含数据库集成测试。
- Edge 实测覆盖 1366 × 850 桌面和 375 × 640 手机视口。弹窗支持双向 Tab 循环、Esc 关闭和焦点返回。模拟保存失败后，表单保留输入并显示具体错误，可以重试。680 × 320 横屏可滚动到登录按钮。
- 浏览器实测在线和离线汇报均可翻页。390 × 700 视口可查看封面截图并滚动读完第七页，打印得到 9 张 A4 横向页面。
