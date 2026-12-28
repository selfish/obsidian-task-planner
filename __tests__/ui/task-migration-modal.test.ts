import { App, TFile, MarkdownView } from "obsidian";
import { TaskMigrationModal } from "../../src/ui/task-migration-modal";
import { DEFAULT_SETTINGS } from "../../src/settings/types";
import { randomUUID } from "node:crypto";
const original = "- [x] Keep [owner:: Bob] [completed:: 2026-12-22]\r\n";
const conflict = "- [ ] Check [due:: 2026-12-22] 📅 2026-12-23";
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
beforeAll(() => {
  Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true });
});
function setup(notes: Record<string, string> = { "Tasks.md": original }, overrides = {}, resolve = false) {
  const settings = { ...DEFAULT_SETTINGS, ignoredFolders: ["Private"], ...overrides };
  const files = [...Object.keys(notes), "Private/X.md"].map((path) => Object.assign(new TFile(), { path, extension: "md" }));
  const backups = new Map<string, string>();
  const adapter = {
    exists: jest.fn(async () => backups.size > 0),
    list: async () => ({ files: [...backups.keys()] }),
    read: jest.fn(async (path: string) => backups.get(path)),
    write: jest.fn(async (path: string, value: string) => {
      backups.set(path, value);
    }),
    mkdir: jest.fn(),
  };
  const vault = {
    adapter,
    getMarkdownFiles: () => files,
    read: jest.fn(async (f: TFile) => notes[f.path]),
    getAbstractFileByPath: (path: string) => files.find((f) => f.path === path),
    process: jest.fn(async (f: TFile, fn: (text: string) => string) => {
      notes[f.path] = fn(notes[f.path]);
    }),
  };
  const openFile = jest.fn();
  const app = { vault, metadataCache: { getFileCache: () => null }, workspace: { getLeavesOfType: () => [], getLeaf: () => ({ openFile }) } } as unknown as App;
  const save = jest.fn(async (_from, to) => {
    Object.assign(settings, to);
  });
  const modal = new TaskMigrationModal(app, settings, "plugins/planner", save, resolve ? new Set([files[0]]) : undefined);
  modal.close = jest.fn(() => modal.onClose());
  const root = modal.contentEl;
  document.body.replaceChildren(root);
  const get = (selector: string) => root.querySelector<HTMLInputElement>(selector)!;
  const click = (selector: string) => get(selector).click();
  const press = async (text: string) => {
    const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent === text);
    if (!btn) throw new Error(`Missing ${text}: ${root.textContent}`);
    expect(btn.disabled).toBe(false);
    btn!.click();
    await flush();
  };
  const preview = async (mode = "legacy") => {
    await flush();
    if (mode === "restore") await press("Restore a backup");
    else {
      const setup = get(".tp-pairing select");
      setup.value = "solo";
      setup.dispatchEvent(new Event("change"));
      click(`input[value=${mode}]`);
      await press("Preview changes");
    }
  };
  const expand = (i = 0) => {
    const row = root.querySelectorAll("details.tp-note")[i];
    (row as HTMLDetailsElement).open = true;
    row.dispatchEvent(new Event("toggle"));
    return row;
  };
  const include = (i = 0) => expand(i).querySelector<HTMLInputElement>("input")!.click();
  const apply = async (restore = false, n = 1) => {
    await press(n ? `Review ${n} note${n === 1 ? "" : "s"}` : "Review defaults");
    await press(restore ? "Back up and restore" : "Back up and apply");
  };
  return { modal, app, root, notes, settings, save, backups, adapter, files, vault, get, click, press, preview, expand, include, apply, openFile };
}
function start(...args: Parameters<typeof setup>) {
  const s = setup(...args);
  s.modal.onOpen();
  return s;
}
it("does not assume the dominant syntax is the Tasks setting, explicitly confirms a subset, verifies, resumes and restores", async () => {
  const s = start({ "Tasks.md": original, "Later.md": "- [ ] Book 📅 2026-12-22 ⏫" });
  await flush();
  expect(s.get(".mod-cta").disabled).toBe(true);
  expect(s.root.textContent).toContain("1 excluded");
  await s.preview("emoji");
  expect(s.get(".mod-cta").disabled).toBe(true);
  const row = s.expand();
  expect(row.querySelector("pre")?.textContent).toContain("✅ 2026-12-22");
  s.include();
  s.include();
  s.include();
  await s.press("Review 1 note");
  expect(s.root.textContent).toContain("plain text");
  expect(s.adapter.write).not.toHaveBeenCalled();
  await s.press("Back");
  await s.apply();
  expect(s.notes["Tasks.md"]).toBe(original.replace("[completed:: 2026-12-22]", "✅ 2026-12-22"));
  expect(s.root.textContent).toContain("Some checks remain");
  expect(s.save).not.toHaveBeenCalled();
  expect(s.adapter.mkdir).toHaveBeenCalledTimes(1);
  expect(JSON.parse([...s.backups.values()][0])).toMatchObject({ path: "Tasks.md", before: original, mode: "emoji" });
  for (const [k, v] of Object.entries({ "x.txt": "ignore", "a.json": "{", "b.json": "{}", "c.json": JSON.stringify({ mode: "legacy", path: "Gone.md", before: original }), "d.json": JSON.stringify({ mode: "emoji", path: "Tasks.md", before: original, keys: {} }) })) s.backups.set(k, v);
  await s.preview("restore");
  expect(s.root.textContent).toContain("3 unreadable backups");
  s.include();
  await s.apply(true);
  expect(s.notes["Tasks.md"]).toBe(original);
  expect(s.root.textContent).toContain("Restore verified");
  await s.press("Check formats");
  expect(s.root.textContent).toContain("Some fields may be missing from Tasks");
  s.modal.onClose();
  expect(s.root.childElementCount).toBe(0);
});
it("keeps literal previews, offers real choices for conflicts and invalidates prior approval on every change", async () => {
  const input = original.replace("Keep", "<mark>Keep</mark>") + conflict;
  const s = start({ "Trip.md": input });
  await s.preview("emoji");
  s.include();
  expect(s.get("mark")).toBeNull();
  expect(s.root.textContent).toContain("Duplicate due");
  expect(s.get("select").value).toBe("");
  const choose = async (value: string) => {
    const field = s.get("select");
    field.value = value;
    field.dispatchEvent(new Event("change"));
    await flush();
    s.expand();
  };
  await choose("2026-12-23");
  expect(s.get(".mod-cta").disabled).toBe(true);
  expect(s.root.textContent).toContain("0 skipped");
  await choose("");
  expect(s.root.textContent).toContain("1 skipped");
  await choose("2026-12-22");
  s.include();
  s.click(".tp-defaults input");
  await s.apply();
  expect(s.notes["Trip.md"]).toBe(input.split("\r\n")[0].replace("[completed:: 2026-12-22]", "✅ 2026-12-22") + "\r\n- [ ] Check 📅 2026-12-22");
  expect(s.root.textContent).toContain("Supported fields match");
  await s.preview("restore");
  s.include();
  s.click(".tp-defaults input");
  await s.apply(true);
  expect(s.notes["Trip.md"]).toBe(input);
  expect(s.settings.taskFormat).toBe("dataview");
});
it("never chooses a date by itself and restores previous preview backups", async () => {
  const s = start({ "Tasks.md": conflict });
  await s.preview();
  expect(s.expand().querySelector("input")).toBeNull();
  expect(s.get(".mod-cta").disabled).toBe(true);
  await s.press("Back");
  s.notes["Tasks.md"] = original.replace("completed", "completion");
  s.backups.set("old.json", JSON.stringify({ path: "Tasks.md", before: original, mode: "legacy" }));
  await s.preview("restore");
  s.include();
  await s.apply(true);
  expect(s.notes["Tasks.md"]).toBe(original);
});
it("allows settings-only alignment on an empty vault with no Markdown writes", async () => {
  const s = start({}, { completedDateAttribute: "completed" });
  await s.preview("emoji");
  s.click(".tp-defaults input");
  await s.apply(false, 0);
  expect(s.save).toHaveBeenCalledTimes(1);
  expect(s.settings.completedDateAttribute).toBe("completion");
  expect(s.settings.taskFormat).toBe("emoji");
  expect(s.vault.process).not.toHaveBeenCalled();
  await s.press("Done");
  expect(s.modal.close).toHaveBeenCalled();
});
it("leaves unrelated files and new edits out of restore", async () => {
  const s = start();
  await s.preview();
  s.include();
  await s.apply();
  expect(s.root.textContent).toContain("Legacy names checked");
  s.notes["Tasks.md"] += "new";
  await s.preview("restore");
  expect(s.get(".tp-note")).toBeNull();
  expect(s.root.textContent).toContain("No matching notes");
  await s.press("Close");
});
it.each(["rename", "edit", "corrupt backup", "changed settings", "lost write", "write race"])("fails closed on %s", async (cause) => {
  const s = start();
  await s.preview();
  s.include();
  if (cause === "rename") s.files[0].path = "Elsewhere.md";
  if (cause === "edit") s.notes["Tasks.md"] = "new";
  if (cause === "changed settings") s.settings.ignoredFolders.push("extra");
  if (cause === "corrupt backup") s.adapter.read.mockResolvedValueOnce("bad");
  if (cause === "lost write") s.vault.process.mockImplementationOnce(async () => {});
  if (cause === "write race")
    s.vault.process.mockImplementationOnce(async (_f, fn) => {
      s.notes["Tasks.md"] = "new";
      fn("new");
    });
  await s.apply();
  expect(s.root.textContent).toContain("not confirmed");
  expect(s.notes["Tasks.md"]).toBe(["edit", "write race"].includes(cause) ? "new" : original);
  await s.press("Scan again");
  expect(s.get(".tp-record")).toBeNull();
});
it("prepares ALL backups first, stops on later failure, and lets a fresh review restore only committed files", async () => {
  const s = start({ "A.md": original, "B.md": original, "C.md": original });
  await s.preview();
  s.include(0);
  s.include(1);
  s.include(2);
  s.vault.process
    .mockImplementationOnce(async (f, fn) => {
      expect(s.backups.size).toBe(3);
      s.notes[f.path] = fn(s.notes[f.path]);
    })
    .mockRejectedValueOnce(new Error("stop"));
  await s.apply(false, 3);
  expect(s.root.textContent).toContain("1 note verified before stopping at B.md");
  expect(s.vault.process).toHaveBeenCalledTimes(2);
  expect(s.notes["C.md"]).toBe(original);
  await s.preview("restore");
  expect(s.root.querySelectorAll(".tp-note")).toHaveLength(1);
  s.include();
  await s.apply(true);
  expect(s.notes["A.md"]).toBe(original);
});
it("does not write even the first note if the second backup fails", async () => {
  const s = start({ "A.md": original, "B.md": original });
  await s.preview();
  s.include();
  s.include(1);
  s.adapter.write
    .mockImplementationOnce(async (k, v) => {
      s.backups.set(k, v);
    })
    .mockRejectedValueOnce(new Error("disk full"));
  await s.apply(false, 2);
  expect(s.vault.process).not.toHaveBeenCalled();
  expect(s.root.textContent).toContain("0 notes verified");
});
it("filters and pages without silently approving hidden notes; flags settings and query hazards", async () => {
  const s = start(
    { ...Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`${i}.md`, original])), "Custom.md": "- [ ] Check [finished:: 2026-12-21]\n```dataview\nTASK\n```", "Excluded.md": "---\ntask-planner-ignore: true\n---\n" + original },
    { completedDateAttribute: "finished", dueDateAttribute: "deadline", selectedAttribute: "priority", quickAdd: { taskPattern: "[completed:: hi]" }, atShortcutSettings: { customShortcuts: [{ keyword: "highest", targetAttribute: "rating", value: "top" }] } }
  );
  await s.preview("emoji");
  expect(s.root.textContent).toContain("6 manual checks");
  expect(s.root.textContent).toContain("2 excluded");
  expect(s.get(".tp-defaults")).toBeNull();
  expect(s.root.querySelectorAll(".tp-note")).toHaveLength(12);
  s.include();
  await s.press("Next");
  await s.press("Previous");
  const search = s.get("input[type=search]");
  search.value = "zzz";
  search.dispatchEvent(new Event("input"));
  expect(s.root.textContent).toContain("No matching");
  search.value = "";
  search.dispatchEvent(new Event("input"));
  s.click(".tp-tools input[type=checkbox]");
  expect(s.root.querySelectorAll(".tp-note")).toHaveLength(1);
  s.expand();
  expect(s.root.textContent).toContain("Custom date field");
  await s.press("Rescan");
  expect(s.get(".mod-cta").disabled).toBe(true);
  s.click(".tp-tools input[type=checkbox]");
  s.expand();
  await s.press("Open source");
  expect(s.openFile).toHaveBeenCalledWith(expect.objectContaining({ path: "Custom.md" }), { eState: { line: 0 } });
});
it("clears partial scan results on a read failure and cancels delayed scans on close", async () => {
  const s = start({ "1.md": original, "2.md": original });
  await flush();
  s.vault.read.mockResolvedValueOnce(original).mockRejectedValueOnce(new Error());
  await s.preview();
  expect(s.root.textContent).toContain("Scan incomplete");
  expect(s.get(".tp-note")).toBeNull();
  await s.press("Retry scan");
  expect(s.get(".tp-note")).toBeTruthy();
  s.click(".tp-footer .tp-plain");
  s.modal.onClose();
  await flush();
  expect(s.root.childElementCount).toBe(0);
  expect(s.adapter.write).not.toHaveBeenCalled();
});
it("cancels between backup and atomic callback and ignores repeated submission", async () => {
  const s = start();
  await s.preview();
  s.include();
  await s.press("Review 1 note");
  s.vault.process.mockImplementationOnce(async (_f, fn) => {
    s.modal.onClose();
    fn(original);
  });
  const apply = s.get(".mod-cta");
  apply.click();
  apply.click();
  await flush();
  expect(s.vault.process).toHaveBeenCalledTimes(1);
  expect(s.notes["Tasks.md"]).toBe(original);
  expect(s.root.childElementCount).toBe(0);
});
it("blocks a dirty open editor before making backups and identifies the fix", async () => {
  const s = start();
  const view = Object.assign(Object.create(MarkdownView.prototype), { file: s.files[0], getMode: () => "source", editor: { getValue: () => "Uncommitted change" } });
  s.app.workspace.getLeavesOfType = jest.fn().mockReturnValue([{ view }]);
  await s.preview();
  s.include();
  await s.apply();
  expect(s.adapter.write).not.toHaveBeenCalled();
  expect(s.root.textContent).toContain("Save pending edits");
});
it("stops if a backup changed between prepare and write", async () => {
  const s = start();
  await s.preview();
  s.include();
  s.adapter.read.mockImplementationOnce(async (path) => s.backups.get(path)).mockResolvedValueOnce("tampered");
  await s.apply();
  expect(s.vault.process).not.toHaveBeenCalled();
  expect(s.root.textContent).toContain("backup could not be verified");
});
it("retains recoverable notes on failure saving defaults and never echoes raw errors", async () => {
  const s = start();
  await s.preview("emoji");
  s.include();
  s.click(".tp-defaults input");
  s.save.mockRejectedValueOnce(new Error("sensitive"));
  await s.apply();
  expect(s.root.textContent).toContain("1 note verified before stopping at Planner defaults");
  expect(s.root.textContent).not.toContain("sensitive");
  await s.press("Restore a backup");
  s.include();
  await s.apply(true);
  expect(s.notes["Tasks.md"]).toBe(original);
  expect(s.settings.taskFormat).toBe("dataview");
});
it.each(["dataview", "emoji", "solo"])("matches the declared setup %s without changing any settings", async (mode) => {
  const s = start({ "Inbox.md": "- [x] Go [completed:: 2027-01-01] [priority:: critical]\n- [ ] Map 📅 2027-03-08" });
  await flush();
  expect(s.root.textContent).toContain("1 older date field");
  expect(s.root.textContent).toContain("1 older priority value");
  const setup = s.get(".tp-pairing select");
  expect(setup.value).toBe("");
  setup.value = mode;
  setup.dispatchEvent(new Event("change"));
  expect(s.get(".tp-choices input:checked").value).toBe(mode === "emoji" ? "emoji" : "dataview");
  expect(s.get(".mod-cta").disabled).toBe(false);
  expect(s.save).not.toHaveBeenCalled();
  expect(s.vault.process).not.toHaveBeenCalled();
});
it("requires fresh acknowledgement when deliberately switching away from Tasks emoji", async () => {
  const s = start();
  await flush();
  const select = s.get(".tp-pairing select");
  select.value = "emoji";
  select.dispatchEvent(new Event("change"));
  s.click("input[value=dataview]");
  expect(s.root.textContent).toContain("Tasks still uses Tasks emoji");
  await s.press("Preview changes");
  s.include();
  await s.press("Review 1 note");
  expect(s.get(".mod-cta").disabled).toBe(true);
  s.click(".tp-mismatch input");
  await s.press("Back");
  await s.press("Review 1 note");
  expect(s.get(".mod-cta").disabled).toBe(true);
  s.click(".tp-mismatch input");
  await s.press("Back up and apply");
  expect(s.root.textContent).toContain("Some checks remain");
  expect(s.root.textContent).toContain("choose Dataview fields");
});
it("doesn’t propose a rewrite for matching text dates", async () => {
  const s = start({ "One.md": "- [x] Trip [completion:: 2027-01-01]" });
  await s.preview("dataview");
  expect(s.root.textContent).toContain("No edits needed");
  expect(s.root.querySelector(".tp-note")).toBeNull();
  await s.press("Close");
  expect(s.vault.process).not.toHaveBeenCalled();
});
it("goes straight to the affected note and repairs only the chosen duplicate, including on restore", async () => {
  const initial = original + conflict + " [priority:: critical] ^ref\r\n";
  const s = start({ "Trip.md": initial, "Other.md": conflict }, { completedDateAttribute: "completed" }, true);
  await flush();
  expect(s.vault.read).toHaveBeenCalledTimes(1);
  expect(s.get(".tp-pairing")).toBeNull();
  expect(s.get(".tp-defaults")).toBeNull();
  expect(s.root.textContent).not.toContain("Keep [owner");
  s.expand();
  expect(s.get("select")).toBeNull();
  expect(Array.from(s.root.querySelectorAll<HTMLButtonElement>(".tp-keep"), (b) => b.value)).toEqual(["2026-12-22", "2026-12-23"]);
  expect(s.get('.tp-keep[aria-pressed="true"]')).toBeNull();
  expect(s.get(".tp-resolution").textContent).toContain("Tasks emoji");
  expect(s.get(".tp-resolution").textContent).toContain("Dataview");
  expect(s.vault.process).not.toHaveBeenCalled();
  s.click('.tp-keep[value="2026-12-23"]');
  await flush();
  s.include();
  await s.apply();
  expect(s.notes["Trip.md"]).toBe(initial.replace(" [due:: 2026-12-22]", ""));
  expect(s.notes["Other.md"]).toBe(conflict);
  expect(s.save).not.toHaveBeenCalled();
  expect(s.root.textContent).toContain("No conflicts left");
  await s.press("Restore a backup");
  s.include();
  await s.apply(true);
  expect(s.notes["Trip.md"]).toBe(initial);
});
it("offers a source action, never a guessed fix for unsupported duplicate combinations", async () => {
  const s = start({ "Trip.md": conflict + " [priority:: high] 🔽" }, {}, true);
  await flush();
  s.expand();
  expect(s.get("select")).toBeNull();
  expect(s.get(".tp-note input")).toBeNull();
  await s.press("Open source");
  expect(s.openFile).toHaveBeenCalled();
  expect(s.vault.process).not.toHaveBeenCalled();
});
it("lets users change or withdraw a priority choice and invalidates the note approval", async () => {
  const s = start({ "Trip.md": "- [ ] Plan 🔽 [priority:: high]" }, {}, true);
  await flush();
  s.expand();
  expect(s.get('.tp-keep[value="low"]')).not.toBeNull();
  s.click('.tp-keep[value="low"]');
  s.include();
  expect(s.get(".mod-cta").disabled).toBe(false);
  s.click('.tp-keep[value="high"]');
  expect(s.get(".tp-note input").checked).toBe(false);
  expect(s.get('.tp-keep[aria-pressed="true"]').value).toBe("high");
  expect(document.activeElement).toBe(s.get('.tp-keep[value="high"]'));
  s.click('.tp-keep[value="high"]');
  expect(s.get(".tp-note input")).toBeNull();
  expect(s.get(".mod-cta").hidden).toBe(true);
  expect(s.vault.process).not.toHaveBeenCalled();
});
it("reports a replaced file as excluded instead of passing an empty repair scan", async () => {
  const s = setup({ "Trip.md": conflict }, {}, true);
  s.files.shift();
  s.modal.onOpen();
  await flush();
  expect(s.root.textContent).toContain("1 excluded");
  expect(s.root.textContent).not.toContain("No conflicts found");
  expect(s.vault.read).not.toHaveBeenCalled();
});
