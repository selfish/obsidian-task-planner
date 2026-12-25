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
    this.contentEl.createEl("p", { text: "Scan Markdown notes without changing them. Review and apply one note at a time. Each write saves a full plain-text copy in the plugin’s migration-backups folder. It may sync with your vault." });
    const select = this.contentEl.createEl("select", { attr: { "aria-label": "Conversion" } });
    for (const [value, text] of Object.entries({ legacy: "Legacy names only", dataview: "Convert to Dataview", emoji: "Convert to Tasks emoji", restore: "Restore a backup" })) select.createEl("option", { text, value });
    const scan = this.contentEl.createEl("button", { text: "Preview" });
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
        .then((count) => {
          if (id === this.generation) status.setText(`${count} notes to review`);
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
  private async scan(choice: MigrationMode | "restore", results: HTMLElement, id: number): Promise<number> {
    const vault = this.app.vault;
    const adapter = vault.adapter;
    let count = 0;
    if (choice === "restore") {
      if (!(await adapter.exists(this.folder))) return 0;
      for (const path of (await adapter.list(this.folder)).files.sort().reverse()) {
        if (id !== this.generation) break;
        if (!path.endsWith(".json")) continue;
        const data = JSON.parse(await adapter.read(path)) as { path: string; mode: MigrationMode; before: string };
        if (typeof data?.path !== "string" || typeof data.before !== "string" || !["legacy", "emoji", "dataview"].includes(data.mode)) continue;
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
    return count;
  }
  private row(parent: HTMLElement, file: TFile, plan: NotePreview, mode: MigrationMode, restore: boolean): void {
    const path = file.path;
    const details = parent.createEl("details");
    details.createEl("summary", { text: `${path} · ${plan.changes.length} changes · ${plan.skipped.length} skipped` });
    for (const { line, reason } of plan.skipped) details.createEl("p", { text: `Line ${line}: ${reason}` });
    for (const { line, from, to } of plan.changes) details.createEl("pre", { text: `Line ${line}\n− ${restore ? to : from}\n+ ${restore ? from : to}` });
    if (!plan.changes.length) return;
    const button = details.createEl("button", { text: restore ? "Restore this note" : "Back up and apply" });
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
        .then(() => button.setText(restore ? "Restored" : "Applied"))
        .catch(() => {
          button.setText("Not confirmed");
          new Notice("Check the note and backup, then preview again. Changed notes are not overwritten.");
        });
    };
  }
}
