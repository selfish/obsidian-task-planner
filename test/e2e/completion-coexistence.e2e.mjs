import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { browser, captureFailure, obsidianPage, startObsidian, stopObsidian } from "./cdp-harness.mjs";
import { ROOT, digest, prepareSiblingPlugins, siblingLock } from "./sibling-plugins.mjs";

const fixtures = JSON.parse(await fs.readFile(new URL("./completion-fixtures.json", import.meta.url), "utf8"));
const fixturePath = "Completion coexistence.md";
const contents = fixtures.map(({ line }) => line).join("\n") + "\n";
const evidence = {};

async function snapshot() {
  return browser.executeObsidian(({ plugins }, file) => {
    const page = plugins.dataview.api.page(file);
    const tasks = plugins.obsidianTasksPlugin.getTasks().filter((task) => task.path === file);
    return {
      dataview: page?.file.tasks.array().map((task) => ({ completed: task.completed, completion: task.completion?.toISODate() ?? null })) ?? [],
      tasks: tasks.map((task) => ({ completed: task.status.symbol === "x", completion: task.doneDate?.format("YYYY-MM-DD") ?? null, serialized: task.toFileLineString() })),
      planner: plugins.taskPlanner.taskIndex.tasks.filter((task) => task.file.path === file).map((task) => ({ status: task.status, attributes: task.attributes, sourceLine: task.sourceLine })),
    };
  }, fixturePath);
}

async function waitForIndexes() {
  await browser.waitUntil(
    async () => {
      const actual = await snapshot();
      return [actual.dataview, actual.tasks, actual.planner].every((list) => list.length === fixtures.length);
    },
    { timeout: 30000, timeoutMsg: "Sibling plugins did not index completion fixtures" }
  );
}

describe("released sibling completion-field coexistence", function () {
  before(async () => {
    await startObsidian({ plugins: await prepareSiblingPlugins() });
    await browser.waitUntil(() => browser.executeObsidian(({ plugins }) => Boolean(plugins.dataview?.api && plugins.obsidianTasksPlugin)), { timeout: 15000 });
    await browser.executeObsidian(
      async ({ app }, file, text) => {
        await app.vault.create(file, text);
      },
      fixturePath,
      contents
    );
    try {
      await waitForIndexes();
    } catch (error) {
      console.log(JSON.stringify(await snapshot(), null, 2));
      await captureFailure();
      throw error;
    }
  });
  afterEach(async function () {
    if (this.currentTest?.state === "failed") await captureFailure();
  });
  after(() => stopObsidian());

  it("loads the digest-pinned official assets alongside the exact Task Planner build", async () => {
    for (const [id, lock] of Object.entries(siblingLock)) {
      for (const [name, expected] of Object.entries(lock.assets)) {
        assert.equal(digest(await fs.readFile(path.join(obsidianPage.getVaultPath(), ".obsidian/plugins", id, name))), expected);
      }
      assert.equal(await browser.executeObsidian(({ app }, pluginId) => app.plugins.plugins[pluginId].manifest.version, id), lock.manifestVersion);
    }
    evidence.bundleSha256 = {};
    for (const name of ["main.js", "manifest.json", "styles.css"]) {
      const sha256 = digest(await fs.readFile(path.join(ROOT, name)));
      assert.equal(digest(await fs.readFile(path.join(obsidianPage.getVaultPath(), ".obsidian/plugins/task-planner", name))), sha256);
      evidence.bundleSha256[name] = sha256;
    }
    evidence.runtime = {
      ...(await browser.executeObsidian(({ obsidian }) => ({ app: obsidian.apiVersion, electron: process.versions.electron }))),
      selectedInstaller: process.env.OBSIDIAN_INSTALLER_VERSION ?? "1.16.2",
    };
    assert.equal(evidence.runtime.app, process.env.OBSIDIAN_VERSION ?? "1.16.2");
    assert.equal(await browser.executeObsidian(({ plugins }) => plugins.taskPlanner.settings.completedDateAttribute), "completion");
    evidence.tasksSettings = await browser.executeObsidian(({ plugins }) => plugins.obsidianTasksPlugin.loadData());
    assert.equal(evidence.tasksSettings.taskFormat, "dataview");
    assert.equal(evidence.tasksSettings.globalFilter, "#task");
    assert.equal(evidence.tasksSettings.setDoneDate, true);
    // The harness stages local plugin directories. This proves settings load
    // here, not community installation or Obsidian's data.json.bak behavior.
  });

  it("records Boolean completion and actual selected dates for both field orders and syntaxes", async () => {
    const actual = await snapshot();
    assert.deepEqual(
      actual.dataview,
      fixtures.map((f) => ({ completed: f.completed, completion: f.dataviewDate }))
    );
    assert.deepEqual(
      actual.tasks.map(({ completed, completion }) => ({ completed, completion })),
      fixtures.map((f) => ({ completed: f.completed, completion: f.tasksDate }))
    );
    // The unchanged legacy field blocks Tasks' end-to-start serializer when last.
    for (const [index, fixture] of fixtures.entries()) {
      assert.equal(actual.planner[index].sourceLine, fixture.line);
      assert.equal(actual.planner[index].attributes.unknown, "keep");
      if (fixture.id.includes("first")) {
        assert.equal(actual.planner[index].attributes.completed, "2026-10-08");
        assert.equal(actual.planner[index].attributes.completion, "2026-10-09");
        assert.ok(actual.tasks[index].serialized.includes(fixture.line.includes("(completed") ? "(completed:: 2026-10-08)" : "[completed:: 2026-10-08]"));
      }
    }
    assert.equal(await obsidianPage.read(fixturePath), contents);
    evidence.dataviewFormat = actual;
  });

  it("compares Add Due date: Today across both due and unknown field orders", async () => {
    const file = "Due field order.md";
    const leap = "2096-02-29";
    const first = `- [ ] #task Due first [due:: ${leap}] [unknown:: ١٢]`;
    const last = `- [ ] #task Due last [unknown:: ١٢] [due:: ${leap}]`;
    const original = `${first}\n${last}\n`;
    const indexed = () =>
      browser.executeObsidian(({ plugins }, file) => {
        const date = (v) => (Array.isArray(v) ? v.map(date) : (v?.toISODate?.() ?? v ?? null));
        return {
          tasks: plugins.obsidianTasksPlugin
            .getTasks()
            .filter((t) => t.path === file)
            .map((t) => t.dueDate?.format("YYYY-MM-DD") ?? null),
          dataview:
            plugins.dataview.api
              .page(file)
              ?.file.tasks.array()
              .map((t) => date(t.due)) ?? [],
          dataviewText:
            plugins.dataview.api
              .page(file)
              ?.file.tasks.array()
              .map((t) => t.text) ?? [],
          planner: plugins.taskPlanner.taskIndex.tasks.filter((t) => t.file.path === file).map((t) => t.attributes.due),
        };
      }, file);
    await browser.executeObsidian(
      async ({ app }, file, original) => {
        const note = await app.vault.create(file, original);
        const leaf = app.workspace.getLeaf("tab");
        await leaf.openFile(note, { state: { mode: "source" } });
        leaf.view.editor.focus();
        leaf.view.editor.setSelection({ line: 0, ch: 0 }, { line: 1, ch: leaf.view.editor.getLine(1).length });
      },
      file,
      original
    );
    await browser.waitUntil(async () => Object.values(await indexed()).every((a) => a.length === 2));
    const capture = async () => {
      const markdown = await obsidianPage.read(file);
      return {
        markdown,
        counts: markdown
          .trimEnd()
          .split("\n")
          .map((line) => line.match(/\[due::/g)?.length ?? 0),
        ...(await indexed()),
      };
    };
    const before = await capture();
    assert.equal(before.markdown, original);
    assert.deepEqual(before.counts, [1, 1]);
    assert.deepEqual(before.planner, [leap, leap]);
    assert.deepEqual(before.dataview, [leap, leap]);
    assert.deepEqual(before.tasks, [null, leap]);
    const today = await browser.executeObsidian(({ app }) => {
      if (app.workspace.activeEditor.editor.getSelection().split("\n").length !== 2) throw Error("Missing two-line selection");
      const now = new Date();
      return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    });
    await browser.executeObsidianCommand("obsidian-tasks-plugin:add-due-date-today");
    await browser.waitUntil(async () => (await obsidianPage.read(file)) !== original, { timeout: 5000 });
    await browser.waitUntil(
      async () => {
        const state = await indexed();
        return state.tasks[0] === today && state.planner[0] === today && state.dataviewText[0]?.includes(today);
      },
      { timeout: 10000 }
    );
    const after = await capture();

    await browser.executeObsidian(({ app }) => {
      app.workspace.activeEditor.editor.undo();
    });
    await browser.waitUntil(async () => (await obsidianPage.read(file)) === original, { timeout: 5000 });
    await browser.waitUntil(async () => JSON.stringify(await capture()) === JSON.stringify(before), { timeout: 5000 });
    const undone = await capture();
    assert.deepEqual(undone, before);
    evidence.dueFieldOrder = { before, today, after, undone };
    // Characterize Tasks 8.8.0's edit on this input, not a desired Planner write.
    assert.deepEqual(after.counts, [2, 1]);
    assert.equal(after.markdown, `${first}  [due:: ${today}]\n${last.replace(" [due::", "  [due::")}\n`);
    assert.deepEqual(after.tasks, [today, leap]);
    assert.deepEqual(after.planner, [today, leap]);
    assert.deepEqual(after.dataview, [leap, leap]);
    assert.deepEqual(
      after.dataviewText,
      after.markdown
        .trimEnd()
        .split("\n")
        .map((line) => line.slice(6))
    );
  });

  it("keeps Tasks emoji format separate and serializes canonical done dates only in the selected format", async () => {
    const canonical = fixtures.findIndex((f) => f.id === "canonical");
    assert.match(evidence.dataviewFormat.tasks[canonical].serialized, /\[completion:: 2026-10-09\]/);
    const emoji = fixtures.findIndex((f) => f.id === "emoji");
    await browser.executeObsidian(({ app, plugins }) => {
      window.tasksBeforeSwitch = plugins.obsidianTasksPlugin;
      app.setting.open();
      app.setting.openTabById("obsidian-tasks-plugin");
    });
    const selectFormat = (apply) =>
      browser.executeObsidian(({ app }, apply) => {
        const page = app.setting.getCurrentPageEl();
        const select = [...page.querySelectorAll("select")].find((s) => s.querySelector('option[value="tasksPluginEmoji"]'));
        if (!select || select.value !== "dataview") return false;
        if (apply) {
          select.value = "tasksPluginEmoji";
          select.dispatchEvent(new page.win.Event("change", { bubbles: true }));
        }
        return true;
      }, apply);
    await browser.waitUntil(() => selectFormat(false), { timeout: 5000, timeoutMsg: "Tasks dropdown unavailable" });
    assert.ok(await selectFormat(true));
    await browser.waitUntil(() => browser.executeObsidian(async ({ plugins }) => (await plugins.obsidianTasksPlugin.loadData()).taskFormat === "tasksPluginEmoji"));
    await browser.executeObsidian(({ app }) => {
      app.setting.close();
    });
    await browser.waitUntil(async () => {
      const { tasks } = await snapshot();
      return tasks.length === fixtures.length && tasks[emoji].completion === "2026-10-10" && tasks[emoji].serialized.includes("✅ 2026-10-10") && tasks[canonical].completion === null;
    });
    assert.ok(await browser.executeObsidian(({ plugins }) => window.tasksBeforeSwitch === plugins.obsidianTasksPlugin));
    const actual = await snapshot();
    assert.deepEqual(actual.planner, evidence.dataviewFormat.planner);
    assert.deepEqual(
      actual.tasks.map((t) => t.completed),
      fixtures.map((f) => f.completed)
    );
    assert.equal(actual.planner[emoji].attributes.completion, "2026-10-10");
    assert.equal(actual.tasks[emoji].completion, "2026-10-10");
    assert.equal(actual.tasks[emoji].completed, true);
    assert.match(actual.tasks[emoji].serialized, /✅ 2026-10-10/);
    assert.equal(actual.tasks[canonical].completion, null);
    assert.deepEqual(actual.dataview, evidence.dataviewFormat.dataview);
    assert.equal(await obsidianPage.read(fixturePath), contents);
    evidence.emojiFormat = actual;
    const directory = path.join(ROOT, `artifacts/calendar-${process.env.OBSIDIAN_VERSION ?? "1.16.2"}`);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, "completion-coexistence.json"), JSON.stringify({ reviewedSha: process.env.REVIEWED_SHA ?? null, siblingLock, fixtures, ...evidence }, null, 2) + "\n");
  });
});
