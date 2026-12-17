// app/api/cron/dispatch-snapshot/route.js  ->  GET /api/cron/dispatch-snapshot
//
// Runs on Vercel cron (see vercel.json). The actual snapshot refresh still
// has to happen inside a GitHub Actions runner (it needs git commit/push,
// which Vercel can't do), so this route just triggers that workflow via
// GitHub's workflow-dispatch API instead of the workflow's own `schedule:` —
// GitHub auto-disables `schedule:`-triggered workflows after 60 days of repo
// inactivity, which is exactly what was silently killing it before.

export const dynamic = "force-dynamic";

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const res = await fetch(
    "https://api.github.com/repos/immu10/website/actions/workflows/refresh-projects-snapshot.yml/dispatches",
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: `Bearer ${process.env.GH_AUTOMATION_TOKEN}`,
      },
      body: JSON.stringify({ ref: "master" }),
    }
  );

  if (!res.ok) {
    return Response.json({ ok: false, status: res.status }, { status: 502 });
  }

  return Response.json({ ok: true });
}
