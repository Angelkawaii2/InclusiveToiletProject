# 免 GitHub 账号数据贡献 PR 中转 Worker（可选）

本目录提供一个零数据库、可部署在 Cloudflare Workers 免费额度的轻量中转函数，接收前端提交的 `itp-delta-v1` 增量包，自动在仓库创建分支并提交 Pull Request。

## 部署步骤

```bash
cd workers/contribution-pr-worker
npx wrangler secret put GITHUB_TOKEN   # 仅需授予目标仓库 Contents + Pull Requests 写权限的 Fine-grained PAT
npx wrangler deploy
```

部署完成后，将获得的 Worker URL 填入应用「设置 → 常规 → 社区贡献中转地址」即可启用一键免账号直提 PR。
