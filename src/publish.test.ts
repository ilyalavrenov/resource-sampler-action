import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Must be set before index.js is imported.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "resource-sampler-test-"));
process.env.TMPDIR = dir;
const summary = path.join(dir, "summary.md");
Object.assign(process.env, {
  GITHUB_STEP_SUMMARY: summary,
  GITHUB_REPOSITORY: "octocat/hello-world",
  GITHUB_RUN_ID: "42",
  GITHUB_RUN_ATTEMPT: "1",
  RUNNER_NAME: "mine",
  STATE_token: "t",
  STATE_otlpEndpoint: "https://otlp.example.com/otlp",
  STATE_otlpAuth: "Basic x",
});
test.after(() => fs.rmSync(dir, { recursive: true }));

test("a job with no samples still gets its waterfall, trace and duration", async (t) => {
  const { publish } = await import("./index.js");
  const job = {
    id: 1,
    name: "quick",
    runner_name: "mine",
    started_at: "2025-01-01T00:00:00Z",
    steps: [
      {
        name: "echo",
        conclusion: "success",
        started_at: "2025-01-01T00:00:00Z",
        completed_at: "2025-01-01T00:00:02Z",
      },
    ],
  };
  const pushed: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "api.github.com") return Response.json({ jobs: [job] });
    pushed.push(`${pathname} ${String(init?.body).includes("ci.runner.job.duration")}`);
    return new Response();
  });

  await publish();

  assert.deepEqual(pushed.sort(), ["/otlp/v1/metrics true", "/otlp/v1/traces false"]);
  assert.match(fs.readFileSync(summary, "utf8"), /echo \(2s\)/);
});

test("fetchJob gives up on a 4xx instead of retrying", async (t) => {
  const { fetchJob } = await import("./index.js");
  const mock = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 403 }));
  await fetchJob();
  assert.equal(mock.mock.callCount(), 1);
});
