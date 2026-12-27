import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { browser, startObsidian, stopObsidian, obsidianPage } from "./cdp-harness.mjs";
import { ROOT, digest, verifiedAsset, prepareSiblingPlugins } from "./sibling-plugins.mjs";

// Official 2.2.2 release asset digests, not a build from the old tag.
const legacy = path.join(ROOT, "artifacts/upgrade/task-planner");
const pins = { "main.js": "4449fab4b7cfab08fc8f7e6bc84ebc414382e663da441eb7a79df3edcb181ede", "manifest.json": "4c02d8f262268d79fd32e307fb464d59e5bbd42fed61de8dfe0327dc6e1b1398", "styles.css": "f21afbb0f0917ca7fd8263256c6f3f4577b4846337d339ce123315cb6580a9ae" };
async function prepareLegacy() {
  for (const [name, sha] of Object.entries(pins)) await verifiedAsset(path.join(legacy, name), `https://github.com/selfish/obsidian-task-planner/releases/download/2.2.2/${name}`, sha);
  return legacy;
}
for (const sibling of ["dataview", "obsidian-tasks-plugin"])
  describe(`Planner with ${sibling} only`, function () {
    before(async () => startObsidian({ planner: await prepareLegacy(), plugins: (await prepareSiblingPlugins()).filter((dir) => path.basename(dir) === sibling) }));
    after(() => stopObsidian());
    it("upgrades the released 2.2.2 plugin, previews, applies and restores without touching conflicting dates", async () => {
      const file = "Migration.md";
      const original = "- [x] #task Review [completed:: 2026-10-01] [priority:: critical] ^ref\r\n- [ ] #task Conflict [due:: 2026-02-12] 📅 2026-04-01\r\n";
      const initial = await browser.executeObsidian(
        async ({ app, plugins }, file, original) => {
          const p = plugins.taskPlanner;
          await p.saveData({ ...p.settings, hasSeenOnboarding: true, extra: "keep" });
          await app.vault.create(file, original);
          await app.plugins.unloadPlugin("task-planner");
          return [p.manifest.version, p.settings.completedDateAttribute];
        },
        file,
        original
      );
      assert.deepEqual(initial, ["2.2.2", "completed"]);
      const installed = path.join(obsidianPage.getVaultPath(), ".obsidian/plugins/task-planner");
      const settings = await fs.readFile(path.join(installed, "data.json"));
      for (const [name, sha] of Object.entries(pins)) {
        const target = path.join(installed, name);
        assert.equal(digest(await fs.readFile(target)), sha);
        const next = await fs.readFile(path.join(ROOT, name));
        await fs.writeFile(target + ".next", next, { flag: "wx" });
        await fs.rename(target + ".next", target);
        assert.equal(digest(await fs.readFile(target)), digest(next));
      }
      const result = await browser.executeObsidian(async ({ app }) => {
        await app.plugins.loadManifests();
        await app.plugins.loadPlugin("task-planner");
        const loaded = app.plugins.plugins["task-planner"];
        return { version: loaded.manifest.version, extra: loaded.settings.extra, key: loaded.settings.completedDateAttribute, format: loaded.settings.taskFormat, siblings: ["dataview", "obsidian-tasks-plugin"].filter((id) => Boolean(app.plugins.plugins[id])) };
      });
      assert.deepEqual(await fs.readFile(path.join(installed, "data.json")), settings);
      const version = JSON.parse(await fs.readFile(path.join(ROOT, "manifest.json"), "utf8")).version;
      assert.deepEqual(result, { version, extra: "keep", key: "completed", format: "dataview", siblings: [sibling] });
      assert.equal(await obsidianPage.read(file), original);
      await browser.waitUntil(() => browser.execute(() => !!document.querySelector(".tp-upgrade button")), { timeout: 10000, timeoutMsg: "Missing one-time v3 check" });
      await browser.execute(() => document.querySelector(".tp-upgrade button").click());
      const press = async (text) => {
        await browser.waitUntil(
          () =>
            browser.execute((text) => {
              const button = [...document.querySelectorAll(".task-planner-migration button")].find((el) => el.textContent === text && !el.disabled);
              if (!button) return false;
              button.click();
              return true;
            }, text),
          { timeout: 10000, timeoutMsg: `Missing wizard action: ${text}` }
        );
      };
      const waitFor = async (selector) => browser.waitUntil(() => browser.execute((selector) => !!document.querySelector(`.task-planner-migration ${selector}`), selector), { timeout: 10000, timeoutMsg: `Missing wizard control: ${selector}` });
      const expand = async () => {
        await waitFor(".tp-note");
        await browser.execute(() => {
          const row = [...document.querySelectorAll(".tp-note")].find((el) => el.querySelector("bdi")?.textContent === "Migration.md");
          if (!row) throw Error("Missing migration note");
          row.open = true;
        });
        await waitFor(".tp-note[open] input[type=checkbox]");
      };
      const chooseNote = async () => {
        await browser.execute(() => document.querySelector(".tp-note[open] input").click());
        await press("Review 1 note");
      };
      await waitFor('input[value="emoji"]');
      assert.equal(await browser.execute(() => document.querySelector(".task-planner-migration .mod-cta").disabled), true);
      for (const width of [320, 390, 1260]) {
        await browser.sendCommand("Emulation.setDeviceMetricsOverride", { width, height: 720, deviceScaleFactor: 1, mobile: false });
        const fits = await browser.execute(async () => {
          await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const control = document.querySelector(".tp-pairing select");
          control.scrollIntoView({ block: "center" });
          const r = control.getBoundingClientRect();
          return (
            control.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) &&
            [".tp-body", ".tp-choices", ".tp-pairing", ".tp-footer"].every((sel) => {
              const box = document.querySelector(sel);
              return box.clientWidth > 0 && box.scrollWidth <= box.clientWidth + 1;
            })
          );
        });
        assert.ok(fits, `Setup clipped at ${width}`);
      }
      await browser.execute(
        (mode) => {
          const pick = document.querySelector(".tp-pairing select");
          pick.value = mode;
          pick.dispatchEvent(new Event("change"));
        },
        sibling === "dataview" ? "solo" : "dataview"
      );
      assert.equal(await browser.execute(() => document.querySelector(".tp-choices input:checked").value), "dataview");
      await browser.execute(() => document.querySelector(".task-planner-migration input[value=emoji]").click());
      await press("Preview changes");
      await expand();
      assert.deepEqual(await browser.execute(() => [document.querySelector(".tp-defaults input").checked, document.querySelector(".tp-note[open] select").value, document.querySelector(".task-planner-migration .mod-cta").disabled]), [false, "", true]);
      // Measure the real diff, not just its container: Obsidian can clip the
      // very metadata the user needs to inspect on the right of a long line.
      for (const width of [320, 390, 1260]) {
        await browser.sendCommand("Emulation.setDeviceMetricsOverride", { width, height: 720, deviceScaleFactor: 1, mobile: false });
        const review = await browser.execute(async () => {
          const row = [...document.querySelectorAll(".modal details")].find((el) => el.textContent.includes("Migration.md"));
          row.open = true;
          await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const container = row.closest(".modal-content");
          const diff = row.querySelector("pre");
          const button = row.querySelector("input");
          button.scrollIntoView({ block: "center" });
          const rect = button.getBoundingClientRect();
          return {
            fits: [container, row, diff, row.closest(".tp-body"), container.querySelector(".tp-footer")].every((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1),
            readable: diff.innerText.includes("[completed:: 2026-10-01]") && diff.innerText.includes("✅ 2026-10-01"),
            reachable: button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
          };
        });
        assert.deepEqual(review, { fits: true, readable: true, reachable: true }, `Review at ${width}px: ${JSON.stringify(review)}`);
      }
      await browser.sendCommand("Emulation.clearDeviceMetricsOverride", {});
      assert.equal(await obsidianPage.read(file), original);
      await chooseNote();
      assert.equal(await obsidianPage.read(file), original);
      await press("Back");
      await press("Review 1 note");
      if (sibling !== "dataview") {
        assert.equal(await browser.execute(() => document.querySelector(".task-planner-migration .mod-cta").disabled), true);
        await browser.execute(() => document.querySelector(".tp-mismatch input").click());
      }
      await press("Back up and apply");
      const converted = original.replace("[completed:: 2026-10-01] [priority:: critical]", "✅ 2026-10-01 🔺");
      await browser.waitUntil(async () => (await obsidianPage.read(file)) === converted, { timeout: 8000, timeoutMsg: "Conversion did not match" });
      await press("Restore a backup");
      await expand();
      await chooseNote();
      await press("Back up and restore");
      await browser.waitUntil(async () => (await obsidianPage.read(file)) === original, { timeout: 8000, timeoutMsg: "Rollback did not match" });

      await press("Done");
      // Exercise a second pass with an explicit per-line decision, new-task defaults,
      // and a fresh dialog (no in-memory undo history).
      if (sibling === "dataview") {
        await browser.executeObsidianCommand("task-planner:review-task-metadata");
        await waitFor('input[value="emoji"]');
        await browser.execute(
          (mode) => {
            const pick = document.querySelector(".tp-pairing select");
            pick.value = mode;
            pick.dispatchEvent(new Event("change"));
          },
          sibling === "dataview" ? "solo" : "dataview"
        );
        await browser.execute(() => document.querySelector(".task-planner-migration input[value=emoji]").click());
        await press("Preview changes");
        await expand();
        await browser.execute(() => {
          const picker = document.querySelector(".tp-note[open] select");
          picker.value = "2026-04-01";
          picker.dispatchEvent(new Event("change"));
          document.querySelector(".tp-defaults input").click();
        });
        await waitFor(".tp-note[open] input");
        await chooseNote();
        await press("Back up and apply");
        await press("Done");
        assert.equal(await obsidianPage.read(file), converted.replace("[due:: 2026-02-12] 📅", "📅"));
        const saved = JSON.parse(await fs.readFile(path.join(installed, "data.json"), "utf8"));
        assert.deepEqual(saved, { ...JSON.parse(settings.toString()), taskFormat: "emoji", completedDateAttribute: "completion" });
        await browser.executeObsidianCommand("task-planner:review-task-metadata");
        await press("Restore a backup");
        await expand();
        await browser.execute(() => document.querySelector(".tp-defaults input").click());
        await chooseNote();
        await press("Back up and restore");
        await press("Done");
        assert.equal(await obsidianPage.read(file), original);
        assert.deepEqual(JSON.parse(await fs.readFile(path.join(installed, "data.json"), "utf8")), { ...JSON.parse(settings.toString()), taskFormat: "dataview" });
      }
      // Restoring Markdown is not the same as successfully downgrading the plugin.
      await browser.executeObsidian(async ({ app }) => app.plugins.unloadPlugin("task-planner"));
      for (const [name, sha] of Object.entries(pins)) {
        const asset = await fs.readFile(path.join(legacy, name));
        assert.equal(digest(asset), sha);
        await fs.writeFile(path.join(installed, name), asset);
      }
      const downgraded = await browser.executeObsidian(async ({ app }) => {
        await app.plugins.loadManifests();
        await app.plugins.loadPlugin("task-planner");
        const plugin = app.plugins.plugins["task-planner"];
        return [plugin.manifest.version, plugin.settings.completedDateAttribute];
      });
      assert.deepEqual(downgraded, ["2.2.2", "completed"]);
      if (sibling !== "dataview") assert.deepEqual(await fs.readFile(path.join(installed, "data.json")), settings);
      assert.equal(await obsidianPage.read(file), original);
    });
  });
describe("First run and board entry", function () {
  before(async () => startObsidian());
  after(() => stopObsidian());
  it("moves a demo card without adding notes, opens the board and starts a read-only review from its menu", async () => {
    const waitFor = async (selector) => browser.waitUntil(() => browser.execute((selector) => Boolean(document.querySelector(selector)), selector), { timeout: 12000, timeoutMsg: selector });
    const click = async (selector) => browser.execute((selector) => document.querySelector(selector).click(), selector);
    await waitFor(".onboarding-modal .tp-card");
    const paths = () =>
      browser.executeObsidian(({ app }) =>
        app.vault
          .getMarkdownFiles()
          .map((f) => f.path)
          .sort()
      );
    const before = await paths();
    const demo = await browser.execute(() => {
      const read = () => document.querySelector(".tp-demo code").textContent;
      const today = read();
      const btn = document.querySelector(".tp-demo button");
      btn.focus();
      btn.click();
      const moved = Boolean(document.querySelector(".tp-lane:last-child .tp-card")) && read() !== today;
      btn.click();
      return [moved, read() === today, document.activeElement === btn, document.querySelector(".onboarding-modal input").checked];
    });
    assert.deepEqual(demo, [true, true, true, false]);
    await click(".onboarding-modal .mod-cta");
    const menu = '.workspace-leaf-content[data-type="task-planner.planning"] .view-action[aria-label="More options"]';
    await waitFor(menu);
    await click(menu);
    await waitFor(".menu .menu-item");
    assert.equal(
      await browser.execute(() => {
        const item = [...document.querySelectorAll(".menu .menu-item")].find((e) => e.textContent.includes("Compatibility center"));
        item?.click();
        return Boolean(item);
      }),
      true
    );
    await waitFor(".tp-choices");
    assert.deepEqual(await paths(), before);
  });
});
