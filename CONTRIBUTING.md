# Revive 协作流程

每个独立任务使用一个分支和一个 Pull Request（PR）。`main` 保留已审查的版本。

## 开始工作

在仓库的干净克隆中，从最新的远端主分支创建任务分支。以下示例使用 `feat/order-filter`，实际操作时替换为当前任务名。

```sh
git fetch origin
git switch -c feat/order-filter origin/main
```

功能、修复和维护任务可分别用 `feat/`、`fix/`、`chore/` 前缀。多位开发者或 AI 同时工作时，各自使用独立分支和工作目录。相互依赖的改动按合并顺序衔接。

## 提交前验证

在仓库根目录使用 Node.js 24 执行以下命令。GitHub Actions 在面向 `main` 的 PR 上执行同一组检查。

```sh
node --check Citadel_Workbench/live/app.js
node --check Revive_Defense/console/app.js
node --test "Citadel_Workbench/live/*.test.mjs" "Revive_Defense/*.test.mjs" "Revive_Defense/standalone/*.test.mjs"
```

- 页面改动还需按 [工作台说明](Citadel_Workbench/live/README.md) 运行相关 Edge 测试，核对桌面和窄屏布局。独立控制台参见[控制台说明](Revive_Defense/console/README.md)。
- 账号、商城、AI 或防护改动需说明权限边界与异常处理。使用临时库、虚构数据和模拟模型响应。
- 按文件暂存并检查 `git diff --cached`。排除密钥、初始化码、会话、真实数据库和生产备份。截图也要检查敏感信息。

## 发起和合并 PR

提交到任务分支后运行 `git push -u origin HEAD`，在 GitHub 上选择 `main` 为目标并填写 PR 模板。修复审查意见时继续推送到原分支。

合并前核对最新提交的差异和测试结果，处理未解决的审查意见，说明跳过的检查。由仓库负责人确认后再合并。当前私有仓库未强制拦截直推，请所有协作者遵循本流程。

合并后按需单独安排部署。已合并的改动若需撤回，从最新 `main` 创建修复分支，通过新的 PR 回退，保留原有提交历史。
