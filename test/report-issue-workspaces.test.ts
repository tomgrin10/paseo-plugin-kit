import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReportSessions, agentTitleFor, reportPrompt, reportsFileSchema, type ReportQuestion, type ReportSessionOptions, type ReportStore } from "../report-issue/session.ts";
import { ABOUT_LINE, placeLine, reportSubject, reportWorkspaceTitle } from "../report-issue-sheet/index.ts";

/**
 * Report sessions (report-issue/session.ts): Send always opens a workspace of its own for the report, in the project of
 * the workspace the sheet was opened from, with one agent that does the work; that workspace is the report's subject
 * (structure only), never its recipient. The agent asks through the plugin's question tool, files only after a yes,
 * and when it files, cancels or fails the workspace is archived once its turn ends, with the outcome kept.
 */
const NAMES = { name: "Example", toolName: "example_report_issue", askTool: "example_ask_question", subject: { param: "workspace_id", noun: "workspace" } };
const PROJECTS: Record<string, { projectId: string; path: string }> = { "ws-1": { projectId: "p1", path: "/home/user/app" } };

async function world(over: Partial<ReportSessionOptions> = {}) {
  const dir = await mkdtemp(join(tmpdir(), "report-ws-"));
  const log: string[] = [];
  const archived: string[] = [];
  let n = 0;
  const options: ReportSessionOptions = {
    name: NAMES.name, dataDir: dir, askTool: NAMES.askTool, title: reportWorkspaceTitle,
    prompt: (kind, text, error, subjectId) => reportPrompt(NAMES, kind, text, error, subjectId, { session: true }),
    project: async id => (id && PROJECTS[id]) || null,
    multiplicity: async () => true, provider: async () => ({ provider: "claude" }),
    track: async id => { log.push(`track ${id}`); },
    paseo: async () => ({
      workspaces: {
        create: async (o: { title?: string; source: unknown }) => { const id = `ws-new-${++n}`; log.push(`workspace ${o.title} ${JSON.stringify(o.source)}`); return { id, agents: { create: async (a: { title?: string; prompt?: string }) => { log.push(`agent ${a.title}: ${a.prompt?.split("\n")[0]}`); return { id: `agent-${n}` }; } } }; },
        archive: async (id: string) => { archived.push(id); return {}; },
      },
    }),
    now: () => Date.parse("2026-12-05T10:00:00Z"),
    ...over,
  };
  const w = new ReportSessions(options);
  return { w, dir, log, archived, options, close: async () => { await w.flush(); await rm(dir, { recursive: true, force: true }); } };
}

test("the subject is the workspace the sheet was opened from (a bug only, until removed), never the recipient", () => {
  assert.equal(reportSubject({ workspaceId: "ws-1" }, "bug", false), "ws-1");
  assert.equal(reportSubject({ about: "ws-2", workspaceId: "ws-1" }, "bug", false), "ws-2", "the row menu names it");
  assert.equal(reportSubject({ workspaceId: "ws-1" }, "feature", false), null);
  assert.equal(reportSubject({ workspaceId: "ws-1" }, "bug", true), null);
  assert.equal(reportSubject({}, "bug", false), null);
});

test("the workspace title is the kind and the report's first words, at most 60 characters, cut at a word", () => {
  assert.equal(reportWorkspaceTitle("bug", "Send to list won't scroll on my phone. It stops at six."), "Bug: Send to list won't scroll on my phone");
  assert.equal(reportWorkspaceTitle("feedback", "", "Error: boom"), "Feedback: Error: boom");
  assert.equal(reportWorkspaceTitle("feature", ""), "Idea report");
  const long = reportWorkspaceTitle("bug", "word ".repeat(40));
  assert.ok(long.length <= 60 && long.endsWith("…"));
});

test("the sheet's lines and the agent's title carry the plugin's own words", () => {
  assert.equal(placeLine("example/app", "in the inbox"), "Opens a report workspace in example/app. Its agent drops private names, asks you in the inbox and posts only after your yes.");
  assert.match(ABOUT_LINE, /never titles or text/);
  assert.deepEqual((["bug", "feature", "feedback"] as const).map(k => agentTitleFor("Example", k)), ["Report a Example bug", "Example feature request", "Example feedback"]);
});

test("the prompt names the tool, the subject by id only when the plugin has one, and the question tool in a session", () => {
  const p = reportPrompt(NAMES, "bug", "Send fails", "GitHub HTTP 502", "ws-1", { session: true });
  assert.match(p, /^Report a bug about Example for me: Send fails/);
  assert.match(p, /The error I saw: GitHub HTTP 502/);
  assert.match(p, /It's about the Example workspace ws-1\. Pass workspace_id="ws-1" on every example_report_issue call/);
  assert.match(p, /kind="bug", workspace_id="ws-1"/);
  assert.match(p, /ask me anything with example_ask_question/);
  const plain = reportPrompt({ name: "Example", toolName: "example_report_issue" }, "feature", "", null, "ws-1");
  assert.match(plain, /^Report a feature request about Example for me: \(I'll describe it/);
  assert.ok(!plain.includes("workspace_id"), "no subject parameter: the id isn't passed");
  assert.match(plain, /show me the exact issue before filing it/);
});

test("Send opens a workspace for the report, starts its agent with the prompt, tracks it and records it in the data dir", async () => {
  const { w, dir, log, close } = await world();
  try {
    const out = await w.start({ kind: "bug", text: "Send stays queued after a reload.", fromWorkspaceId: "ws-1", subjectId: "ws-1" });
    assert.deepEqual({ ...out, reportId: typeof out.reportId }, { agentId: "agent-1", workspaceId: "ws-new-1", title: "Bug: Send stays queued after a reload", reportId: "string" });
    assert.deepEqual(log, [
      `workspace Bug: Send stays queued after a reload {"kind":"directory","path":"/home/user/app","projectId":"p1"}`,
      "agent Report a Example bug: Report a bug about Example for me: Send stays queued after a reload.",
      "track ws-new-1",
    ]);
    assert.deepEqual(await w.sessionOf("agent-1"), { askTool: "example_ask_question" }, "its agent is in a report session");
    assert.equal(await w.sessionOf("agent-9"), null);
    await w.flush();
    const file = reportsFileSchema.parse(JSON.parse(await readFile(join(dir, "reports.json"), "utf8")));
    assert.deepEqual(file.reports.map(r => [r.agentId, r.state, r.subjectId]), [["agent-1", "open", "ws-1"]]);
  } finally { await close(); }
});

test("Send refuses up front when there is no project or the host can't share a root, and leaves nothing behind", async () => {
  const a = await world();
  try { await assert.rejects(a.w.start({ kind: "bug", text: "x", fromWorkspaceId: "ws-2" }), /no project/i); assert.deepEqual(a.log, []); } finally { await a.close(); }
  const b = await world({ multiplicity: async () => false });
  try { await assert.rejects(b.w.start({ kind: "bug", text: "x", fromWorkspaceId: "ws-1" }), /can't start another workspace/); } finally { await b.close(); }
  const c = await world({ paseo: async () => null });
  try { await assert.rejects(c.w.start({ kind: "bug", text: "x", fromWorkspaceId: "ws-1" }), /isn't reachable/); } finally { await c.close(); }
});

test("an agent that can't start, or a workspace the plugin can't follow, is archived again: a retry never piles up workspaces", async () => {
  const archivedA: string[] = [];
  const a = await world({ paseo: async () => ({ workspaces: { create: async () => ({ id: "ws-new", agents: { create: async () => { throw new Error("Provider 'claude' is disabled"); } } }), archive: async (id: string) => { archivedA.push(id); return {}; } } }) });
  try { await assert.rejects(a.w.start({ kind: "bug", text: "x", fromWorkspaceId: "ws-1" }), /disabled/); assert.deepEqual(archivedA, ["ws-new"]); } finally { await a.close(); }
  const b = await world({ track: async () => { throw new Error("This workspace has no available main agent"); } });
  try { await assert.rejects(b.w.start({ kind: "bug", text: "x", fromWorkspaceId: "ws-1" }), /main agent/); assert.deepEqual(b.archived, ["ws-new-1"]); } finally { await b.close(); }
});

test("filed, cancelled or failed: the outcome is kept and the workspace is archived once the agent's turn ends, only once", async () => {
  const { w, archived, close } = await world();
  try {
    const one = await w.start({ kind: "bug", text: "one", fromWorkspaceId: "ws-1" });
    const two = await w.start({ kind: "feature", text: "two", fromWorkspaceId: "ws-1" });
    await w.end(one.agentId, { state: "filed", url: "https://github.com/example/app/issues/501", title: "One" });
    assert.deepEqual(archived, [], "not mid-turn: the agent still has to read the reply");
    await w.turnEnded(two.agentId);
    assert.deepEqual(archived, [], "an open report's turn end archives nothing");
    await w.turnEnded(one.agentId); await w.turnEnded(one.agentId);
    assert.deepEqual(archived, [one.workspaceId], "once");
    assert.equal(await w.sessionOf(one.agentId), null, "an ended report is no session any more");
    await w.end(two.agentId, { state: "cancelled" });
    const outcomes = await w.outcomes();
    assert.deepEqual(outcomes.map(o => [o.state, o.url ?? null]), [["filed", "https://github.com/example/app/issues/501"], ["cancelled", null]]);
    assert.equal(await w.openCount(), 0);
    await w.seen([outcomes[0].id]);
    assert.deepEqual((await w.outcomes()).map(o => o.state), ["cancelled"], "a shown outcome isn't shown again");
  } finally { await close(); }
});

test("a worker that stopped between the end and the turn end archives what's left at start, and only that", async () => {
  const a = await world();
  try {
    const one = await a.w.start({ kind: "bug", text: "one", fromWorkspaceId: "ws-1" });
    await a.w.start({ kind: "bug", text: "two", fromWorkspaceId: "ws-1" });
    await a.w.end(one.agentId, { state: "failed", reason: "GitHub refused it." });
    await a.w.flush();
    const again = new ReportSessions(a.options);
    await again.sweep();
    await again.flush();
    assert.deepEqual(a.archived, [one.workspaceId]);
  } finally { await a.close(); }
});

test("a dismissed report question counts as Don't file it: cancelled once and archived, after Undo's window", async () => {
  let t = Date.parse("2026-12-05T10:00:00Z");
  const { w, archived, close } = await world({ now: () => t });
  const waits: number[] = [];
  w.later = ms => { waits.push(ms); };
  try {
    const one = await w.start({ kind: "bug", text: "one", fromWorkspaceId: "ws-1" });
    const at = (ms: number) => new Date(ms).toISOString();
    const ws = (q: Partial<ReportQuestion>) => [{ id: one.workspaceId, questions: [{ askedBy: one.agentId, open: false, dismissed: false, closedAt: null, ...q }] }];
    await w.questionsChanged(ws({ dismissed: true, closedAt: at(t) }));
    assert.deepEqual(archived, [], "not inside Undo's window");
    assert.deepEqual(waits, [10_000], "it looks again once the window has passed");
    t += 3_000;
    await w.questionsChanged(ws({ open: true }));
    t += 20_000;
    await w.questionsChanged(ws({ open: true }));
    assert.deepEqual(archived, [], "undone: the question is open again");
    await w.questionsChanged(ws({ dismissed: true, closedAt: at(t - 20_000) }));
    assert.deepEqual(archived, [one.workspaceId], "the agent doesn't need to hear: the plugin archives it");
    assert.deepEqual((await w.outcomes()).map(o => o.state), ["cancelled"]);
    assert.equal(await w.sessionOf(one.agentId), null);
    await w.questionsChanged(ws({ dismissed: true, closedAt: at(t - 20_000) }));
    await w.turnEnded(one.agentId);
    assert.deepEqual(archived, [one.workspaceId], "once");
    const answered = await w.start({ kind: "bug", text: "two", fromWorkspaceId: "ws-1" });
    await w.questionsChanged([{ id: answered.workspaceId, questions: [{ askedBy: answered.agentId, open: false, dismissed: false, closedAt: at(t - 60_000) }] }]);
    assert.deepEqual(archived, [one.workspaceId], "an answered question is no dismissal");
    await w.questionsChanged([{ id: answered.workspaceId, questions: [
      { askedBy: answered.agentId, open: false, dismissed: true, closedAt: at(t - 90_000) },
      { askedBy: answered.agentId, open: false, dismissed: false, closedAt: at(t - 60_000) },
    ] }]);
    assert.deepEqual(archived, [one.workspaceId], "an older dismissal the developer answered past doesn't cancel");
  } finally { await close(); }
});

test("report-issue-sheet imports nothing, so a plugin can vendor it beside its client code", async () => {
  const src = await readFile(new URL("../report-issue-sheet/index.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /^\s*import\s/m);
});

test("a plugin can keep the records in its own store", async () => {
  let file = { reports: [] } as ReturnType<typeof reportsFileSchema.parse>;
  const store: ReportStore = { read: async () => file, mutate: async fn => { const draft = structuredClone(file); const out = fn(draft); file = reportsFileSchema.parse(draft); return out; } };
  const { w, dir, close } = await world({ store });
  try {
    await w.start({ kind: "feedback", text: "Nice", fromWorkspaceId: "ws-1" });
    assert.equal(file.reports.length, 1);
    await assert.rejects(readFile(join(dir, "reports.json"), "utf8"), /ENOENT/, "nothing in the default file");
  } finally { await close(); }
});

test("a plugin's own question shape is read through `question`", async () => {
  type Mine = { by: string | null; state: "open" | "answered" | "dismissed"; at?: string };
  const t = Date.parse("2026-12-05T10:00:00Z");
  const dir = await mkdtemp(join(tmpdir(), "report-ws-"));
  const archived: string[] = [];
  const w = new ReportSessions<Mine>({
    name: "Example", dataDir: dir, askTool: "example_ask_question", title: reportWorkspaceTitle, prompt: () => "go",
    project: async () => ({ projectId: "p1", path: "/home/user/app" }), multiplicity: async () => true, provider: async () => ({}), track: async () => undefined,
    paseo: async () => ({ workspaces: { create: async () => ({ id: "ws-r", agents: { create: async () => ({ id: "agent-r" }) } }), archive: async (id: string) => { archived.push(id); return {}; } } }),
    question: q => ({ askedBy: q.by, open: q.state === "open", dismissed: q.state === "dismissed", closedAt: q.at ?? null }),
    now: () => t,
  });
  try {
    await w.start({ kind: "bug", text: "x", fromWorkspaceId: "ws-1" });
    await w.questionsChanged([{ id: "ws-r", questions: [{ by: null, state: "dismissed", at: new Date(t - 60_000).toISOString() }] }]);
    assert.deepEqual(archived, [], "someone else's question");
    await w.questionsChanged([{ id: "ws-r", questions: [{ by: "agent-r", state: "dismissed", at: new Date(t - 60_000).toISOString() }] }]);
    assert.deepEqual(archived, ["ws-r"]);
  } finally { await w.flush(); await rm(dir, { recursive: true, force: true }); }
});

test("report-goes-local-when-set: a delivered report is kept with where it went, and a local prompt asks for no yes", async () => {
  const { w, archived, close } = await world();
  try {
    const one = await w.start({ kind: "bug", text: "one", fromWorkspaceId: "ws-1" });
    await w.end(one.agentId, { state: "delivered", where: "the workspace \"plugin dev\"", title: "One" });
    await w.turnEnded(one.agentId);
    assert.deepEqual(archived, [one.workspaceId]);
    assert.deepEqual((await w.outcomes()).map(o => [o.state, o.where, o.issueTitle, o.url]), [["delivered", "the workspace \"plugin dev\"", "One", null]]);
  } finally { await close(); }
  const p = reportPrompt(NAMES, "bug", "Send fails", null, null, { session: true, local: true });
  assert.match(p, /not GitHub/);
  assert.doesNotMatch(p, /only after my yes|exact issue/);
  assert.match(reportPrompt(NAMES, "bug", "x", null, null, { local: true }), /not GitHub/);
  const old = reportsFileSchema.parse({ reports: [{ id: "r", kind: "bug", title: "t", workspaceId: "w", agentId: "a", subjectId: null, state: "filed", startedAt: "2026-12-01T00:00:00Z" }] });
  assert.equal(old.reports[0].where, null, "records written before this read as before");
});
