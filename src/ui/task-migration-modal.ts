import { App, Modal, Notice, TFile } from "obsidian";

import { applyNote, previewNote, restoreNote, type MigrationMode, type NotePreview } from "../core/services/task-migration";
import { ObsidianFile } from "../lib/file-adapter";

import type { TaskPlannerSettings } from "../settings/types";

export class TaskMigrationModal extends Modal {
  private generation = 0;
  private folder: string;
  constructor(
    app: App,
    private settings: TaskPlannerSettings,
    dir: string
  ) {
    super(app);
    this.folder = `${dir}/migration-backups`;
  }
  onClose(): void {
    this.generation++;
    this.contentEl.empty();
  }
  onOpen(): void {
    this.setTitle("Review task metadata");
    this.contentEl.addClass("task-planner-migration");
    this.contentEl.createEl("p", { text: "Preview changes without editing your notes. Apply them one note at a time." });
    this.contentEl.createEl("p", { cls: "migration-backup", text: "Before conversion, the plugin saves a plain-text copy of the full note in migration-backups. Backups may sync with your vault." });
    const controls = this.contentEl.createDiv({ cls: "migration-controls" });
    const select = controls.createEl("select", { cls: "dropdown", attr: { "aria-label": "Conversion" } });
    for (const [value, text] of Object.entries({ legacy: "Legacy names only", dataview: "Convert to Dataview", emoji: "Convert to Tasks emoji", restore: "Restore a backup" })) select.createEl("option", { text, value });
    const scan = controls.createEl("button", { cls: "mod-cta", text: "Preview" });
    const status = this.contentEl.createEl("p", { attr: { role: "status" } });
    const results = this.contentEl.createDiv();
    select.onchange = () => {
      this.generation++;
      results.empty();
      status.empty();
    };
    scan.onclick = () => {
      results.empty();
      status.setText("Scanning…");
      const id = ++this.generation;
      void this.scan(select.value as MigrationMode | "restore", results, id)
        .then(({ count, unreadable }) => {
          if (id !== this.generation) return;
          const warning = unreadable ? ` · ${unreadable} unreadable backup${unreadable === 1 ? "" : "s"} skipped` : "";
          status.setText(`${count} ${count === 1 ? "note" : "notes"} to review${warning}`);
        })
        .catch(() => {
          if (id === this.generation) status.setText("Scan incomplete. Check vault access and try again.");
        });
    };
  }
  private ignored(file: TFile): boolean {
    const note = new ObsidianFile(this.app, file);
    return note.shouldIgnore() || this.settings.ignoredFolders.some((f) => note.isInFolder(f));
  }
  private async scan(choice: MigrationMode | "restore", results: HTMLElement, id: number): Promise<{ count: number; unreadable: number }> {
    const vault = this.app.vault;
    const adapter = vault.adapter;
    let count = 0;
    let unreadable = 0;
    if (choice === "restore") {
      if (!(await adapter.exists(this.folder))) return { count, unreadable };
      for (const path of (await adapter.list(this.folder)).files.sort().reverse()) {
        if (id !== this.generation) break;
        if (!path.endsWith(".json")) continue;
        let data: { path: string; mode: MigrationMode; before: string };
        try {
          data = JSON.parse(await adapter.read(path)) as typeof data;
        } catch {
          unreadable++;
          continue;
        }
        if (typeof data?.path !== "string" || typeof data.before !== "string" || !["legacy", "emoji", "dataview"].includes(data.mode)) {
          unreadable++;
          continue;
        }
        const file = vault.getAbstractFileByPath(data.path);
        if (!(file instanceof TFile) || file.extension !== "md" || this.ignored(file)) continue;
        const plan = previewNote(data.before, data.mode);
        if (plan.changes.length && (await vault.read(file)) === plan.after && id === this.generation) {
          this.row(results, file, plan, data.mode, true);
          count++;
        }
      }
    } else {
      for (const file of vault.getMarkdownFiles()) {
        if (id !== this.generation) break;
        if (this.ignored(file)) continue;
        const plan = previewNote(await vault.read(file), choice);
        if (id === this.generation && (plan.changes.length || plan.skipped.length)) {
          this.row(results, file, plan, choice, false);
          count++;
        }
      }
    }
    return { count, unreadable };
  }
  private row(parent: HTMLElement, file: TFile, plan: NotePreview, mode: MigrationMode, restore: boolean): void {
    const path = file.path;
    const details = parent.createEl("details");
    const summary = details.createEl("summary");
    summary.createEl("bdi", { text: path });
    const changes = `${plan.changes.length} ${plan.changes.length === 1 ? "change" : "changes"}`;
    summary.createSpan({ text: plan.skipped.length ? `${changes} · ${plan.skipped.length} skipped` : changes });
    for (const { line, reason } of plan.skipped) details.createEl("p", { cls: "migration-skip", text: `Line ${line} skipped: ${reason}` });
    for (const { line, from, to } of plan.changes) {
      const diff = details.createEl("pre");
      diff.createSpan({ cls: "migration-line", text: `Line ${line}` });
      diff.createSpan({ cls: "migration-before", text: `− ${restore ? to : from}`, attr: { dir: "auto" } });
      diff.createSpan({ cls: "migration-after", text: `+ ${restore ? from : to}`, attr: { dir: "auto" } });
    }
    if (!plan.changes.length) return;
    const action = restore ? "Restore this note" : "Back up and apply";
    const button = details.createEl("button", { text: action, attr: { "aria-label": `${action}: ${path}` } });
    const result = (label: string) => {
      button.setText(label);
      button.setAttribute("aria-label", `${label}: ${path}`);
    };
    const process = (fn: (text: string) => string) =>
      this.app.vault.process(file, (current) => {
        if (file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file || this.ignored(file)) throw new Error("Note moved or excluded");
        return fn(current);
      });
    button.onclick = () => {
      button.disabled = true;
      const write = restore
        ? restoreNote(plan, process)
        : applyNote(
            plan,
            async (before) => {
              const adapter = this.app.vault.adapter;
              if (!(await adapter.exists(this.folder))) await adapter.mkdir(this.folder);
              const name = `${this.folder}/${Date.now()}-${crypto.randomUUID()}.json`;
              const data = JSON.stringify({ path, mode, before });
              await adapter.write(name, data);
              if ((await adapter.read(name)) !== data) throw new Error("Backup could not be verified");
              return before;
            },
            process
          );
      void write
        .then(() => result(restore ? "Restored" : "Applied"))
        .catch(() => {
          result("Not confirmed");
          new Notice("Check the note and backup, then preview again. Changed notes are not overwritten.");
        });
    };
  }
}
