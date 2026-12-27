import { App, PluginManifest } from "obsidian";

import TaskPlannerPlugin from "../src/main";
import { DEFAULT_SETTINGS } from "../src/settings";

const manifest: PluginManifest = {
  id: "task-planner",
  name: "Task Planner",
  version: "2.0.4",
  minAppVersion: "1.8.7",
  description: "test",
  author: "Selfish",
};

describe("TaskPlannerPlugin settings persistence", () => {
  it("does not overwrite settings created by a newer schema", async () => {
    const futureData = {
      version: DEFAULT_SETTINGS.version + 1,
      quickAdd: { destination: "project", futureDestinationOption: true },
      futureRootOption: { retained: true },
    };
    const untouchedFutureData = JSON.parse(JSON.stringify(futureData)) as typeof futureData;
    const plugin = new TaskPlannerPlugin(new App(), manifest);
    const warnSpy = jest.spyOn(plugin.logger, "warn");
    plugin.loadData = jest.fn().mockResolvedValue(futureData);
    plugin.saveData = jest.fn().mockResolvedValue(undefined);

    await plugin.loadSettings();
    expect(plugin.settings.quickAdd.destination).toBe(DEFAULT_SETTINGS.quickAdd.destination);
    plugin.settings.quickAdd.inboxFilePath = "Changed in the older runtime.md";

    await plugin.saveSettings();
    await plugin.saveSettings();

    expect(plugin.saveData).not.toHaveBeenCalled();
    expect(futureData).toEqual(untouchedFutureData);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("continues to save settings at the supported schema version", async () => {
    const plugin = new TaskPlannerPlugin(new App(), manifest);
    plugin.loadData = jest.fn().mockResolvedValue({ version: DEFAULT_SETTINGS.version, ignoredFolders: ["Archive"] });
    plugin.saveData = jest.fn().mockResolvedValue(undefined);

    await plugin.loadSettings();
    plugin.settings.ignoredFolders.push("Templates");
    await plugin.saveSettings();

    expect(plugin.saveData).toHaveBeenCalledWith(expect.objectContaining({ version: DEFAULT_SETTINGS.version, ignoredFolders: ["Archive", "Templates"] }));
  });
});
describe("approved migration defaults", () => {
  const from = { taskFormat: "dataview", completedDateAttribute: "completed" } as const;
  const to = { taskFormat: "emoji", completedDateAttribute: "completion" } as const;
  const original = { ...from, hidden: { option: 4 }, ignoredFolders: ["Archive"] };
  async function prepare() {
    const plugin = new TaskPlannerPlugin(new App(), manifest);
    const load = jest.fn().mockResolvedValue(original);
    plugin.loadData = load;
    plugin.saveData = jest.fn().mockResolvedValue(undefined);
    plugin.refreshPlanningViews = jest.fn();
    await plugin.loadSettings();
    const dialog = { containerEl: document.createElement("div") } as NonNullable<(typeof plugin)["wizard"]>;
    document.body.replaceChildren(dialog.containerEl);
    plugin["wizard"] = dialog;
    return { plugin, load, dialog, apply: () => plugin["changeDefaults"](dialog, from, to) };
  }
  it("writes just the reviewed pair and keeps the live settings object", async () => {
    const { plugin, load, apply } = await prepare();
    const live = plugin.settings;
    const stored = { ...original, ...to };
    load.mockResolvedValueOnce(original).mockResolvedValueOnce(stored);
    await apply();
    expect(plugin.saveData).toHaveBeenCalledWith(stored);
    expect(plugin.settings).toBe(live);
    expect(live).toMatchObject(stored);
    expect(plugin.refreshPlanningViews).toHaveBeenCalledTimes(1);
  });
  it.each(["closed", "newer", "malformed", "disk", "memory", "unload"])("rejects %s previews before saving", async (kind) => {
    const { plugin, load, dialog, apply } = await prepare();
    if (kind === "closed") dialog.containerEl.remove();
    if (kind === "newer") load.mockResolvedValue({ ...original, version: DEFAULT_SETTINGS.version + 1 });
    if (kind === "malformed") load.mockResolvedValue([]);
    if (kind === "disk") load.mockResolvedValue(to);
    if (kind === "memory") plugin.settings.completedDateAttribute = "done";
    if (kind === "unload") plugin["wizard"] = undefined;
    await expect(apply()).rejects.toThrow("Settings changed");
    expect(plugin.saveData).not.toHaveBeenCalled();
  });
  it("does not claim success or update active preferences if read-back differs", async () => {
    const { plugin, apply } = await prepare();
    await expect(apply()).rejects.toThrow("Unverified defaults");
    expect(plugin.settings).toMatchObject(from);
    expect(plugin.refreshPlanningViews).not.toHaveBeenCalled();
  });
});
