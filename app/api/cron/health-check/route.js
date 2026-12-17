// app/api/cron/health-check/route.js  ->  GET /api/cron/health-check
//
// Runs on Vercel cron (see vercel.json), not GitHub Actions — GitHub
// auto-disables `schedule:`-triggered workflows after 60 days of repo
// inactivity, which is exactly what was silently killing the old
// .github/workflows/health-check.yml. This replaces it: polls /api/health
// and opens/updates/closes a GitHub issue (which emails the repo owner)
// exactly like that workflow did.

import { USER } from "@/app/lib/github";

export const dynamic = "force-dynamic";

const REPO = "website";
const LABEL = "health-check";
const TITLE = "⚠ immu10.com health check failed";

function ghHeaders() {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    Authorization: `Bearer ${process.env.GH_AUTOMATION_TOKEN}`,
  };
}

async function findOpenIssue() {
  const res = await fetch(
    `https://api.github.com/repos/${USER}/${REPO}/issues?state=open&labels=${LABEL}`,
    { headers: ghHeaders(), cache: "no-store" }
  );
  if (!res.ok) throw new Error(`list issues failed: ${res.status}`);
  const issues = await res.json();
  return issues[0] || null;
}

async function comment(issueNumber, body) {
  await fetch(
    `https://api.github.com/repos/${USER}/${REPO}/issues/${issueNumber}/comments`,
    { method: "POST", headers: ghHeaders(), body: JSON.stringify({ body }) }
  );
}

async function closeIssue(issueNumber) {
  await fetch(`https://api.github.com/repos/${USER}/${REPO}/issues/${issueNumber}`, {
    method: "PATCH",
    headers: ghHeaders(),
    body: JSON.stringify({ state: "closed" }),
  });
}

async function openIssue(body) {
  await fetch(`https://api.github.com/repos/${USER}/${REPO}/issues`, {
    method: "POST",
    headers: ghHeaders(),
    body: JSON.stringify({ title: TITLE, body, labels: [LABEL] }),
  });
}

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const origin = new URL(request.url).origin;
  let data;
  try {
    const res = await fetch(`${origin}/api/health`, {
      headers: { "x-health-secret": process.env.HEALTH_CHECK_SECRET },
      cache: "no-store",
    });
    data = await res.json();
  } catch {
    data = { ok: false, checks: { fetch: { ok: false, error: true, note: "health endpoint itself did not respond" } } };
  }

  const existing = await findOpenIssue();

  if (data.ok) {
    if (existing) {
      await comment(existing.number, "All checks are passing again — closing.");
      await closeIssue(existing.number);
    }
    return Response.json({ ok: true });
  }

  const failing = Object.entries(data.checks || {})
    .filter(([, v]) => !v.ok)
    .map(([k, v]) => `- **${k}**: \`${JSON.stringify(v)}\``)
    .join("\n");

  const body = [
    "Automated health check against `immu10.com` found a problem.",
    "",
    failing,
    "",
    "Full response:",
    "```json",
    JSON.stringify(data, null, 2),
    "```",
  ].join("\n");

  if (existing) {
    await comment(existing.number, body);
  } else {
    await openIssue(body);
  }

  return Response.json({ ok: false, reported: true });
}
