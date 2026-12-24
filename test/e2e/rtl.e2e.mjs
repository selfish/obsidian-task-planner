import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { browser, captureFailure, obsidianPage, startObsidian, stopObsidian } from "./cdp-harness.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");

const appVersion = process.env.OBSIDIAN_VERSION ?? "1.16.2";
const workspaces = [{ language: "he", name: "Hebrew", artifact: "rtl" }];
if (appVersion === "1.16.2") workspaces.push({ language: "ar", digits: "native", name: "Arabic digits", artifact: "rtl-arabic" });

for (const { language, digits, name, artifact } of workspaces) describe(`${name} workspace compatibility`, function () {
  before(() => startObsidian({ language, digits }));
  afterEach(async function () {
    if (this.currentTest?.state === "failed") await captureFailure();
  });
  after(stopObsidian);

  it("scrolls the RTL board and round-trips a Hebrew task through drag/drop and undo", async function () {
    const file = "עברית.md";
    const fixture = "- [ ] משימה בעברית [due:: 2099-01-01] [unknown:: keep-me]\r\nUntouched text\r\n";
    await browser.waitUntil(() => browser.execute(() => Boolean(document.querySelector(".onboarding-secondary-btn"))));
    await browser.execute(() => document.querySelector(".onboarding-secondary-btn").click());
    await browser.sendCommand("Emulation.setDeviceMetricsOverride", { width: 1024, height: 700, deviceScaleFactor: 1, mobile: false });
    await browser.executeObsidian(async ({ app, plugins }, file, contents) => {
      plugins.taskPlanner.settings.maxHorizonsPerColumn = 1;
      await plugins.taskPlanner.saveSettings();
      await app.vault.create(file, contents);
      await app.workspace.getLeaf("tab").setViewState({ type: "task-planner.planning" });
    }, file, fixture);
    await browser.waitUntil(() => browser.execute(() => Boolean(document.querySelector('[aria-label="Task: משימה בעברית"]'))));
    await browser.execute(() => {
      const hide = document.querySelector('[aria-label="Hide empty horizons"]');
      if (hide.classList.contains("active")) hide.click();
    });
    await browser.waitUntil(() => browser.execute(() => document.querySelectorAll(".future-section > .column").length > 6));

    const geometry = await browser.execute(async () => {
      const section = document.querySelector(".future-section");
      const direction = getComputedStyle(section).direction;
      const bounds = section.getBoundingClientRect();
      const visible = () => [...section.querySelectorAll(":scope > .column")].filter(column => {
        const rect = column.getBoundingClientRect();
        return rect.left < bounds.right && rect.right > bounds.left;
      }).map(column => column.querySelector(".title")?.textContent);
      section.scrollLeft = 0;
      await new Promise(requestAnimationFrame);
      const initial = visible();
      section.scrollLeft = (direction === "rtl" ? -1 : 1) * section.scrollWidth;
      await new Promise(requestAnimationFrame);
      section.focus();
      return {
        language: localStorage.getItem("language"),
        workspaceDirection: getComputedStyle(document.querySelector(".workspace")).direction,
        direction,
        scrollLeft: section.scrollLeft,
        overflow: section.scrollWidth > section.clientWidth,
        initial, final: visible(),
        focused: document.activeElement === section,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.equal(geometry.language, language);
    // Whole-workspace RTL was introduced in the 1.14 lane; the
    // retained 1.13.4 floor deliberately keeps its historical LTR workspace.
    assert.equal(geometry.workspaceDirection, appVersion === "1.13.4" ? "ltr" : "rtl");
    assert.ok(geometry.overflow);
    assert.notEqual(geometry.scrollLeft, 0);
    assert.ok(geometry.initial.length && geometry.final.length);
    assert.notDeepEqual(geometry.initial, geometry.final);
    assert.equal(geometry.focused, true);
    assert.ok(geometry.pageOverflow <= 1);
    assert.equal(await obsidianPage.read(file), fixture, "Scrolling must not write Markdown");

    // Moment can localize digits. Derive the storage expectation from local calendar fields instead.
    const { today, display, selectedDigits } = await browser.executeObsidian(({ obsidian }) => {
      const now = new Date();
      const pad = (value) => String(value).padStart(2, "0");
      return {
        today: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
        display: obsidian.moment(now).format("YYYY-MM-DD"),
        selectedDigits: localStorage.getItem("digits"),
      };
    });
    assert.match(today, /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
    if (digits) {
      assert.equal(selectedDigits, digits);
      assert.match(display, /^[٠-٩]{4}-[٠-٩]{2}-[٠-٩]{2}$/);
    }
    const payload = await browser.execute(() => {
      const card = document.querySelector('[aria-label="Task: משימה בעברית"]');
      const target = [...document.querySelectorAll(".today-section .column")].find(column => column.querySelector(".title")?.textContent === "Todo").querySelector(":scope > .content");
      const dataTransfer = new DataTransfer();
      card.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
      for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      return dataTransfer.getData("application/x-task-id");
    });
    assert.notEqual(payload, "");
    const expected = fixture.replace("2099-01-01", today);
    await browser.waitUntil(async () => (await obsidianPage.read(file)) !== fixture, { timeoutMsg: "RTL drop did not update the task" });
    await browser.waitUntil(() => browser.execute(() => Boolean(document.querySelector(".th-undo-toast-button"))));
    // Capture the persisted write first, but always exercise undo before comparing its digits.
    const written = await obsidianPage.read(file);
    await browser.execute(() => document.querySelector(".th-undo-toast-button").click());
    await browser.waitUntil(async () => (await obsidianPage.read(file)) === fixture, { timeoutMsg: "RTL undo did not restore exact CRLF fixture bytes" });

    const artifactDir = path.join(ROOT, `artifacts/calendar-${appVersion}`);
    fs.mkdirSync(artifactDir, { recursive: true });
    const revision = process.env.REVIEWED_SHA ?? "local-uncommitted";
    const evidence = { revision, geometry, selectedDigits, display, today, drag: "synthetic DOM DragEvents", undoRestoredExactBytes: true, fixture, expected, written };
    fs.writeFileSync(path.join(artifactDir, `${artifact}-evidence.json`), `${JSON.stringify(evidence, null, 2)}\n`);
    await browser.saveScreenshot(path.join(artifactDir, `${artifact}-board.png`));
    assert.equal(written, expected, "RTL drop must store the local date as ASCII and preserve all other bytes");
  });
});

if (appVersion === "1.16.2") describe("Native-digit group drops", function () {
  before(() => startObsidian({ language: "ar", digits: "native" }));
  afterEach(async function () {
    if (this.currentTest?.state === "failed") await captureFailure();
  });
  after(stopObsidian);

  it("keeps a tagged group's due dates readable after reopening in English", async function () {
    const file = "Group.md";
    const fixture = "- [ ] Alpha [due:: 2099-01-01] [unknown:: ١٢]\r\n- [ ] Beta (due:: 2099-01-01)\r\nUntouched ٢٠٢٦\r\n";
    const expected = "- [ ] Alpha #trip [due:: 2096-02-29] [unknown:: ١٢]\r\n- [ ] Beta #trip (due:: 2096-02-29)\r\nUntouched ٢٠٢٦\r\n";
    await browser.waitUntil(() => browser.execute(() => Boolean(document.querySelector(".onboarding-secondary-btn"))));
    await browser.execute(() => document.querySelector(".onboarding-secondary-btn").click());
    const display = await browser.executeObsidian(async ({ app, plugins, obsidian }, file, fixture) => {
      plugins.taskPlanner.settings.customHorizons = [{ label: "Trip", date: "2096-02-29", tag: "trip", position: "end" }];
      await plugins.taskPlanner.saveSettings();
      app.saveLocalStorage("TaskPlanner.PlanningSettings", JSON.stringify({ hideEmpty: false }));
      await app.vault.create(file, fixture);
      await app.workspace.getLeaf("tab").setViewState({ type: "task-planner.planning" });
      return obsidian.moment("2096-02-29").format("YYYY-MM-DD");
    }, file, fixture);
    assert.equal(display, "٢٠٩٦-٠٢-٢٩");
    await browser.waitUntil(() => browser.execute(() => document.querySelector('[aria-label="Task: Alpha"]')?.closest(".group").querySelector('[aria-label="Task: Beta"]') != null));
    const payload = await browser.execute(() => {
      const header = document.querySelector('[aria-label="Task: Alpha"]').closest(".group").querySelector(":scope > .header");
      const target = [...document.querySelectorAll(".column")].find(column => column.querySelector(".title")?.textContent === "Trip").querySelector(":scope > .content");
      const dataTransfer = new DataTransfer();
      header.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
      for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      return dataTransfer.getData("application/x-task-group-ids");
    });
    assert.notEqual(payload, "");
    await browser.waitUntil(() => browser.execute(() => Boolean(document.querySelector(".th-undo-toast-button"))));
    const written = await obsidianPage.read(file);
    assert.equal(written, expected);

    // Reload the same disposable vault so neither the prior index nor the Arabic parser can mask a bad write.
    await browser.execute(() => {
      localStorage.setItem("language", "en");
      localStorage.removeItem("digits");
    });
    await browser.sendCommand("Page.reload", {});
    await browser.waitUntil(() => browser.executeObsidian(({ obsidian, plugins }) => obsidian.moment.locale() === "en" && Boolean(plugins.taskPlanner?.taskIndex)));
    await browser.executeObsidian(({ app }) => new Promise(resolve => app.workspace.onLayoutReady(resolve)));
    await browser.executeObsidianCommand("task-planner:open-planning");
    await browser.waitUntil(() => browser.execute(() => {
      const trip = [...document.querySelectorAll(".column")].find(column => column.querySelector(".title")?.textContent === "Trip");
      return ["Alpha", "Beta"].every(name => trip?.querySelector(`[aria-label^="Task: ${name}"]`));
    }), { timeoutMsg: "The English board did not recover both tasks in the dated, tagged horizon" });
    const indexedDates = await browser.executeObsidian(({ plugins }, file) => plugins.taskPlanner.taskIndex.tasks
      .filter(task => task.file.path === file).map(task => task.attributes.due), file);
    assert.deepEqual(indexedDates, ["2096-02-29", "2096-02-29"]);
    const reopened = await obsidianPage.read(file);
    assert.equal(reopened, expected);
    const evidence = { revision: process.env.REVIEWED_SHA ?? "local-uncommitted", display, fixture, expected, written, indexedDates, reopened };
    const artifactDir = path.join(ROOT, `artifacts/calendar-${appVersion}`);
    fs.mkdirSync(artifactDir, { recursive: true });
    fs.writeFileSync(path.join(artifactDir, "rtl-group-reopen.json"), `${JSON.stringify(evidence, null, 2)}\n`);
  });
});
