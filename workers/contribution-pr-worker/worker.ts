/**
 * Optional zero-backend Cloudflare Worker relay for anonymous / no-GitHub-account
 * data contributions. Receives an `itp-delta-v1` JSON payload and opens a GitHub PR
 * under `contributions/delta-<timestamp>.json`.
 */

interface Env {
    GITHUB_TOKEN: string;
    GITHUB_REPO: string; // e.g. "Angelkawaii2/InclusiveToiletProject"
    BASE_BRANCH?: string; // e.g. "dev"
    ALLOWED_ORIGIN?: string; // e.g. "*"
}

interface DeltaPayload {
    format?: string;
    summary?: {
        total?: number;
        created?: number;
        updated?: number;
        verified?: number;
        deprecated?: number;
        cities?: string[];
    };
    changes?: unknown[];
    contributor?: { name?: string; note?: string };
}

function corsHeaders(origin: string): Record<string, string> {
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
    };
}

function jsonResponse(body: unknown, status: number, origin: string) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {"Content-Type": "application/json", ...corsHeaders(origin)},
    });
}

async function ghFetch(env: Env, path: string, init: RequestInit = {}) {
    return fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
        ...init,
        headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "itp-contribution-worker",
            "Content-Type": "application/json",
            ...(init.headers || {}),
        },
    });
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const origin = env.ALLOWED_ORIGIN || "*";
        if (request.method === "OPTIONS") {
            return new Response(null, {status: 204, headers: corsHeaders(origin)});
        }
        if (request.method !== "POST") {
            return jsonResponse({error: "Method not allowed"}, 405, origin);
        }

        const rawText = await request.text();
        if (rawText.length > 2 * 1024 * 1024) {
            return jsonResponse({error: "Payload too large (max 2MB)"}, 413, origin);
        }

        let payload: DeltaPayload;
        try {
            payload = JSON.parse(rawText) as DeltaPayload;
        } catch {
            return jsonResponse({error: "Invalid JSON payload"}, 400, origin);
        }

        if (payload.format !== "itp-delta-v1" || !Array.isArray(payload.changes) || payload.changes.length === 0) {
            return jsonResponse({error: "Expected non-empty itp-delta-v1 bundle"}, 400, origin);
        }

        const baseBranch = env.BASE_BRANCH || "dev";
        const refRes = await ghFetch(env, `/git/ref/heads/${baseBranch}`);
        if (!refRes.ok) {
            return jsonResponse({error: "Failed to read base branch ref"}, 502, origin);
        }
        const refData = (await refRes.json()) as { object: { sha: string } };

        const stamp = Date.now();
        const branchName = `contrib/delta-${stamp}`;
        const createBranchRes = await ghFetch(env, "/git/refs", {
            method: "POST",
            body: JSON.stringify({ref: `refs/heads/${branchName}`, sha: refData.object.sha}),
        });
        if (!createBranchRes.ok) {
            return jsonResponse({error: "Failed to create contribution branch"}, 502, origin);
        }

        const filePath = `contributions/delta-${stamp}.json`;
        const contentBase64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload, null, 2))));
        const putRes = await ghFetch(env, `/contents/${filePath}`, {
            method: "PUT",
            body: JSON.stringify({
                message: `data(contrib): submit ${payload.changes.length} toilet changes`,
                content: contentBase64,
                branch: branchName,
            }),
        });
        if (!putRes.ok) {
            return jsonResponse({error: "Failed to commit contribution file"}, 502, origin);
        }

        const s = payload.summary || {};
        const cities = (s.cities || []).join("、") || "未指定";
        const prRes = await ghFetch(env, "/pulls", {
            method: "POST",
            body: JSON.stringify({
                title: `[社区贡献] ${cities} 共 ${payload.changes.length} 条卫生间数据变更`,
                head: branchName,
                base: baseBranch,
                body: [
                    `由前端一键免账号提交的 \`itp-delta-v1\` 增量包：\`${filePath}\``,
                    `- 总条数：${payload.changes.length}（新增 ${s.created ?? 0} / 修改 ${s.updated ?? 0} / 核验 ${s.verified ?? 0} / 停用 ${s.deprecated ?? 0}）`,
                    `- 涉及城市：${cities}`,
                    payload.contributor?.name ? `- 贡献者：${payload.contributor.name}` : "",
                    payload.contributor?.note ? `- 说明：${payload.contributor.note}` : "",
                ].filter(Boolean).join("\n"),
            }),
        });
        if (!prRes.ok) {
            return jsonResponse({error: "Failed to open pull request"}, 502, origin);
        }
        const prData = (await prRes.json()) as { html_url: string; number: number };
        return jsonResponse({ok: true, prUrl: prData.html_url, prNumber: prData.number}, 200, origin);
    },
};
