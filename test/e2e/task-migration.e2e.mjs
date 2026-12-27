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
          await p.saveData({ ...p.settings, extra: "keep" });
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
      await browser.executeObsidianCommand("task-planner:review-task-metadata");
      const preview = async (mode) => {
        await browser.execute((mode) => {
          const select = document.querySelector('select[aria-label="Conversion"]');
          select.value = mode;
          select.dispatchEvent(new Event("change"));
          select.nextElementSibling.click();
        }, mode);
        await browser.waitUntil(() => browser.execute(() => [...document.querySelectorAll(".modal details")].some((el) => el.textContent.includes("Migration.md") && el.querySelector("button"))), { timeout: 10000, timeoutMsg: "Missing migration preview" });
      };
      const apply = () =>
        browser.execute(() => {
          const row = [...document.querySelectorAll(".modal details")].find((el) => el.textContent.includes("Migration.md"));
          row.open = true;
          row.querySelector("button").click();
        });
      await preview("emoji");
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
          const button = row.querySelector("button");
          button.scrollIntoView({ block: "center" });
          const rect = button.getBoundingClientRect();
          return {
            fits: [container, row, diff].every((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1),
            readable: diff.innerText.includes("[completed:: 2026-10-01]") && diff.innerText.includes("✅ 2026-10-01"),
            reachable: button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
          };
        });
        assert.deepEqual(review, { fits: true, readable: true, reachable: true }, `Review at ${width}px: ${JSON.stringify(review)}`);
      }
      await browser.sendCommand("Emulation.clearDeviceMetricsOverride", {});
      assert.equal(await obsidianPage.read(file), original);
      await apply();
      const converted = original.replace("[completed:: 2026-10-01] [priority:: critical]", "✅ 2026-10-01 🔺");
      await browser.waitUntil(async () => (await obsidianPage.read(file)) === converted, { timeout: 8000, timeoutMsg: "Conversion did not match" });
      await preview("restore");
      await apply();
      await browser.waitUntil(async () => (await obsidianPage.read(file)) === original, { timeout: 8000, timeoutMsg: "Rollback did not match" });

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
      assert.deepEqual(await fs.readFile(path.join(installed, "data.json")), settings);
      assert.equal(await obsidianPage.read(file), original);
    });
  });
