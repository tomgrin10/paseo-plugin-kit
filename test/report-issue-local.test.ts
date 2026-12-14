import test from "node:test";
import assert from "node:assert/strict";
import { Reporter, reportInputSchema, reportToolDescription, reportToolProperties, type LocalReport, type ReportOutcome, type ReportPluginConfig } from "../report-issue/index.ts";

/**
 * A local destination (2026-12-14, the developer: reports from their own agents should land in their own dev
 * workspace, not on GitHub). The plugin says where (`local.target`, read on every call) and delivers (`local.deliver`);
 * the kit knows nothing about workspaces. With a target set, the report keeps its interview but skips everything that
 * exists only because GitHub is public: no redaction, no dry run, no confirm, no screenshot consent. Nothing leaves the
 * machine. `destination: "github"` still files on GitHub as before.
 */
const REPO = "example/app";
function github() {
  const calls: string[] = [];
  return { calls, request: async (method: string, path: string) => {
    calls.push(`${method} ${path}`);
    if (path === "user") return { status: 200, data: { login: "reporter" } };
    if (path.startsWith("search/issues")) return { status: 200, data: { items: [] } };
    if (path.startsWith(`repos/${REPO}/issues?`)) return { status: 200, data: [] };
    if (method === "POST" && path === `repos/${REPO}/issues`) return { status: 201, data: { number: 77, html_url: `https://github.com/${REPO}/issues/77` } };
    return { status: 404, data: {} };
  } };
}

function reporter(o: { target?: { label: string } | null; sessionAgents?: string[] } = {}) {
  const delivered: LocalReport[] = [];
  const ended: [string, ReportOutcome][] = [];
  const gh = github();
  let target = o.target === undefined ? { label: "the workspace \"plugin dev\"" } : o.target;
  const config: ReportPluginConfig = {
    name: "Example", repo: REPO, toolName: "example_report_issue", assetsFolder: "example", github: gh as never,
    diagnostics: async () => ({ sections: [{ title: "Versions and install", level: "versions", rows: [["Example", "3.1.0"]] }, { title: "State", level: "state", rows: [["Data", "/home/user/.paseo/plugin-data/example"]] }], logs: ["09:12:40 warn  send  push failed for acme/orders#31"] }),
    redaction: async () => ({ privateRepos: ["acme/orders"], privateTitles: ["Ship the invoice export"] }),
    subject: { param: "workspace_id", read: async id => id === "ws-7" ? { local: { title: "Ship the invoice export" }, section: { title: "This workspace", level: "state", rows: [["Status", "working"]] } } : null },
    session: { of: async caller => (o.sessionAgents ?? []).includes(caller) ? { askTool: "example_ask_question" } : null, end: async (caller, outcome) => { ended.push([caller, outcome]); } },
    local: {
      target: async () => target,
      deliver: async report => { delivered.push(report); const repeat = delivered.filter(d => d.fingerprint === report.fingerprint).length > 1; return { where: target!.label, id: "task-1", repeat, occurrences: delivered.filter(d => d.fingerprint === report.fingerprint).length }; },
    },
    now: () => Date.parse("2026-12-14T09:00:00Z"),
  };
  return { r: new Reporter(config), delivered, ended, gh, setTarget: (t: { label: string } | null) => { target = t; } };
}
const fields = { title: "Send stays queued for acme/orders after a reload", what_happened: "Send on \"Ship the invoice export\" did nothing.", steps: ["Reload the plugin", "Press Send"], expected: "It sends.", actual: "It stays queued." };

test("report-goes-local-when-set: the procedure says where it goes, with no dry run, confirm or GitHub steps", async () => {
  const { r, gh } = reporter();
  const p = await r.run("agent-1", { kind: "bug", summary: "Send stays queued" }) as Record<string, unknown>;
  const text = (p.procedure as string[]).join("\n");
  assert.equal(p.destination, "local");
  assert.match(text, /plugin dev/);
  assert.doesNotMatch(text, /dry run|confirm=true|screenshot_consent|explicit yes/i);
  assert.match(text, /destination="github"/, "GitHub stays one argument away, only when the developer asks");
  assert.equal(gh.calls.length, 0);
});

test("report-goes-local-when-set: the fields call delivers the full local record at once and touches GitHub never", async () => {
  const { r, delivered, gh } = reporter();
  const out = await r.run("agent-1", { kind: "bug", workspace_id: "ws-7", fields: { ...fields, screenshots: [{ path: "/tmp/does-not-matter.png", description: "the toast" }] } }) as Record<string, unknown>;
  assert.equal(out.delivered, true);
  assert.equal(out.id, "task-1");
  assert.equal(delivered.length, 1);
  const d = delivered[0];
  assert.equal(d.caller, "agent-1");
  assert.equal(d.kind, "bug");
  assert.equal(d.title, fields.title, "no redaction: the private repo and title stay");
  assert.equal(d.fields.what_happened, fields.what_happened);
  assert.deepEqual(d.subject?.local, { title: "Ship the invoice export" }, "the subject's local part travels with it");
  assert.equal(d.diagnostics.logs?.[0], "09:12:40 warn  send  push failed for acme/orders#31", "diagnostics as gathered, unredacted");
  assert.equal(d.screenshots[0].path, "/tmp/does-not-matter.png");
  assert.match(d.fingerprint, /^[0-9a-f]{12}$/);
  assert.equal(gh.calls.length, 0, "nothing leaves the machine");
});

test("report-goes-local-when-set: missing required fields are still refused, and nothing is delivered", async () => {
  const { r, delivered } = reporter();
  const out = await r.run("agent-1", { kind: "bug", fields: { title: "Only a title" } }) as Record<string, unknown>;
  assert.equal(out.stage, "missing");
  assert.equal(delivered.length, 0);
});

test("report-goes-local-when-set: the same bug twice has the same fingerprint, so the plugin adds an occurrence", async () => {
  const { r } = reporter();
  const a = await r.run("agent-1", { kind: "bug", fields }) as Record<string, unknown>;
  const b = await r.run("agent-2", { kind: "bug", fields: { ...fields, title: `  ${fields.title.toUpperCase()} `, actual: "Still queued." } }) as Record<string, unknown>;
  assert.equal(a.repeat, false);
  assert.equal(b.repeat, true);
  assert.match(String(b.next), /occurrence|already/i);
});

test("destination=\"github\" files on GitHub as before, with the dry run and confirm", async () => {
  const { r, delivered, gh } = reporter();
  const d = await r.run("agent-1", { kind: "bug", destination: "github", fields }) as Record<string, unknown>;
  assert.equal(d.stage, "dry_run");
  assert.doesNotMatch(String(d.title), /acme\/orders/, "the GitHub path still redacts");
  const out = await r.run("agent-1", { confirm: true, planId: d.planId }) as Record<string, unknown>;
  assert.equal(out.filed, true);
  assert.equal(delivered.length, 0);
  assert.ok(gh.calls.includes(`POST repos/${REPO}/issues`));
  const p = await r.run("agent-1", { kind: "bug", destination: "github" }) as Record<string, unknown>;
  assert.match((p.procedure as string[]).join("\n"), /explicit yes/, "the GitHub procedure, unchanged");
});

test("no target set: everything is as before, and destination=\"local\" is refused with why", async () => {
  const { r, delivered } = reporter({ target: null });
  const p = await r.run("agent-1", { kind: "bug" }) as Record<string, unknown>;
  assert.match((p.procedure as string[]).join("\n"), /explicit yes/);
  const d = await r.run("agent-1", { kind: "bug", fields }) as Record<string, unknown>;
  assert.equal(d.stage, "dry_run");
  await assert.rejects(r.run("agent-1", { kind: "bug", destination: "local", fields }), /no local destination/i);
  assert.equal(delivered.length, 0);
});

test("the target is read on every call: setting it later takes effect without a restart", async () => {
  const { r, delivered, setTarget } = reporter({ target: null });
  setTarget({ label: "the workspace \"plugin dev\"" });
  const out = await r.run("agent-1", { kind: "bug", fields }) as Record<string, unknown>;
  assert.equal(out.delivered, true);
  assert.equal(delivered.length, 1);
});

test("in a report session a delivery ends the session once, with where it went", async () => {
  const { r, ended } = reporter({ sessionAgents: ["report-agent"] });
  const p = await r.run("report-agent", { kind: "bug" }) as Record<string, unknown>;
  assert.match((p.procedure as string[]).join("\n"), /example_ask_question/);
  const out = await r.run("report-agent", { kind: "bug", fields }) as Record<string, unknown>;
  assert.deepEqual(ended, [["report-agent", { state: "delivered", where: "the workspace \"plugin dev\"", title: fields.title }]]);
  assert.match(String(out.next), /archives this workspace/);
});

test("a delivery that fails says so and delivers nothing twice", async () => {
  const { r } = reporter();
  (r as unknown as { c: ReportPluginConfig }).c.local!.deliver = async () => { throw new Error("the workspace was archived"); };
  await assert.rejects(r.run("agent-1", { kind: "bug", fields }), /the workspace was archived.*destination="github"/s);
});

test("report-issue-costs-no-standing-context: the description stays one short line and names no destination", () => {
  const d = reportToolDescription("Smart Session Guard");
  assert.ok(d.length <= 150 && !d.includes("\n"));
  assert.doesNotMatch(reportToolDescription("Example"), /GitHub/, "it may not go to GitHub, so the line doesn't promise it");
  assert.deepEqual(Object.keys(reportToolProperties).sort(), Object.keys(reportInputSchema.shape).sort());
  assert.ok(reportInputSchema.safeParse({ destination: "github" }).success);
  assert.ok(!reportInputSchema.safeParse({ destination: "slack" }).success);
});
