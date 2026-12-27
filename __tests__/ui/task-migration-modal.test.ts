import { App, TFile } from "obsidian";
import { TaskMigrationModal } from "../../src/ui/task-migration-modal";
import { DEFAULT_SETTINGS } from "../../src/settings/types";
import { randomUUID } from "node:crypto";

function hostElement<T extends HTMLElement>(element: T): T {
  Object.assign(element, {
    addClass: (name: string) => element.classList.add(name),
    empty: () => element.replaceChildren(),
    createEl: (tag: string, options: any = {}) => {
      const child = hostElement(document.createElement(tag));
      if (options.text) child.textContent = options.text;
      if (options.cls) child.className = options.cls;
      if (options.value) child.setAttribute("value", options.value);
      if (options.type) child.setAttribute("type", options.type);
      for (const [name, value] of Object.entries(options.attr ?? {})) child.setAttribute(name, String(value));
      element.appendChild(child);
      return child;
    },
    createSpan: (options: any) => (element as any).createEl("span", options),
    createDiv: (options: any) => (element as any).createEl("div", options),
  });
  return element;
}

const original = "- [x] Keep [owner:: Bob] [completed:: 2026-12-22]\r\n";
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
beforeAll(() => {
  Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true });
});
function setup() {
  const note = Object.assign(new TFile(), { path: "Tasks.md", extension: "md" });
  const ignored = Object.assign(new TFile(), { path: "Private/ignore.md" });
  const backups = new Map<string, string>();
  let text = original;
  const adapter = { exists: jest.fn(async () => backups.size > 0), list: async () => ({ files: [...backups.keys()] }), read: jest.fn(async (path: string) => backups.get(path)), write: jest.fn(async (path: string, value: string) => backups.set(path, value)), mkdir: jest.fn() };
  const vault = {
    adapter,
    getMarkdownFiles: () => [ignored, note],
    read: jest.fn(async () => text),
    getAbstractFileByPath: (path: string) => (path === note.path ? note : null),
    process: jest.fn(async (_: TFile, fn: (s: string) => string) => {
      text = fn(text);
    }),
  };
  const app = { vault, metadataCache: { getFileCache: () => null } } as unknown as App;
  const modal = new TaskMigrationModal(app, { ...DEFAULT_SETTINGS, ignoredFolders: ["Private"] }, "plugins/planner");
  const el = hostElement(modal.contentEl);
  modal.onOpen();
  const preview = async (mode = "legacy") => {
    const select = el.querySelector("select")!;
    select.value = mode;
    select.dispatchEvent(new Event("change"));
    el.querySelector("button")!.click();
    await flush();
  };
  const apply = async () => {
    const btn = el.querySelector<HTMLButtonElement>("details button")!;
    btn.click();
    expect(btn.disabled).toBe(true);
    await flush();
    return btn.textContent;
  };
  return {
    adapter,
    vault,
    modal,
    el,
    note,
    backups,
    preview,
    apply,
    read: () => text,
    edit: (value: string) => {
      text = value;
    },
  };
}
it("renders the diff without writing, verifies a backup and restores the exact original", async () => {
  const s = setup();
  await s.preview("restore");
  expect(s.el.textContent).toContain("0 notes");
  await s.preview("emoji");
  expect(s.el.querySelector("pre")?.textContent).toContain("✅ 2026-12-22");
  expect(s.vault.read).toHaveBeenCalledTimes(1);
  expect(s.vault.process).not.toHaveBeenCalled();
  expect(s.adapter.write).not.toHaveBeenCalled();
  expect(await s.apply()).toBe("Applied");
  expect(s.read()).toBe(original.replace("[completed:: 2026-12-22]", "✅ 2026-12-22"));
  expect(s.adapter.mkdir).toHaveBeenCalledTimes(1);
  expect(JSON.parse([...s.backups.values()][0])).toEqual({ path: "Tasks.md", mode: "emoji", before: original });
  for (const [key, val] of Object.entries({ "other.txt": "ignore", "invalid.json": "{}", "mode.json": JSON.stringify({ path: "Tasks.md", mode: "unsafe", before: original }), "gone.json": JSON.stringify({ path: "Gone.md", mode: "legacy", before: original }) })) s.backups.set(key, val);
  await s.preview("restore");
  expect(s.el.querySelectorAll("details")).toHaveLength(1);
  expect(await s.apply()).toBe("Restored");
  expect(s.read()).toBe(original);
  await s.preview("restore");
  expect(s.el.querySelector("details")).toBeNull();
  s.modal.onClose();
  expect(s.el.childElementCount).toBe(0);
});
it("distinguishes one change from a skipped line and keeps the diff literal", async () => {
  const s = setup();
  s.edit(original.replace("Keep", "<mark>Keep</mark>") + "- [ ] Review [due:: 2026-12-22] 📅 2026-12-23");
  await s.preview("emoji");
  expect(s.el.querySelector('[role="status"]')?.textContent).toBe("1 note to review");
  expect(s.el.querySelector("summary")?.textContent).toContain("1 change · 1 skipped");
  expect(s.el.querySelector("pre")?.textContent).toContain("<mark>Keep</mark>");
  expect(s.el.querySelector("mark")).toBeNull();
  expect(s.el.querySelector("details button")?.getAttribute("aria-label")).toContain("Tasks.md");
  expect(s.adapter.write).not.toHaveBeenCalled();
});

it("keeps valid restores available if an unrelated backup is malformed", async () => {
  const s = setup();
  await s.preview();
  await s.apply();
  s.backups.set("zz.json", "{");
  await s.preview("restore");
  expect(s.el.querySelector('[role="status"]')?.textContent).toContain("1 unreadable backup");
  expect(s.el.querySelector("details button")?.textContent).toBe("Restore this note");
  expect(await s.apply()).toBe("Restored");
  expect(s.read()).toBe(original);
});

it("reports skipped lines and does not offer to apply a conflict", async () => {
  const s = setup();
  s.edit("- [ ] Review [due:: 2026-12-22] 📅 2026-12-23");
  await s.preview();
  expect(s.el.textContent).toContain("Duplicate due");
  expect(s.el.querySelector("details button")).toBeNull();
  s.edit("plain");
  await s.preview();
  expect(s.el.textContent).toContain("0 notes");
});
it.each(["rename", "edit", "corrupt backup"])("refuses %s between preview and apply", async (reason) => {
  const s = setup();
  await s.preview();
  if (reason === "rename") s.note.path = "Elsewhere.md";
  if (reason === "edit") s.edit("new text");
  if (reason === "corrupt backup") s.adapter.read.mockResolvedValueOnce("bad");
  expect(await s.apply()).toBe("Not confirmed");
  expect(s.read()).toBe(reason === "edit" ? "new text" : original);
});
it("reports failed reads, suppresses stale results and invalidates scans on close", async () => {
  const s = setup();
  s.vault.read.mockRejectedValueOnce(new Error("unavailable"));
  await s.preview();
  expect(s.el.textContent).toContain("Scan incomplete");
  const running = s.preview();
  s.modal.onClose();
  await running;
  expect(s.el.childElementCount).toBe(0);
  expect(s.adapter.write).not.toHaveBeenCalled();
});
