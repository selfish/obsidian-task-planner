import { App, TFile, MarkdownView } from "obsidian";

import { ObsidianFile } from "./file-adapter";
import { isShared, type TaskFormat } from "../core/parsers/task-format";
import { previewNote, restoreNote, writePreparedNote, type NotePreview, type MigrationMode, type Inventory } from "../core/services/task-migration";
import { DEFAULT_SETTINGS, type TaskPlannerSettings } from "../settings/types";

export type Goal = MigrationMode | "restore";
export interface Defaults {
  taskFormat: TaskFormat;
  completedDateAttribute: string;
}
export type SaveDefaults = (from: Defaults, to: Defaults) => Promise<void>;
export function defaults(s: Defaults): Defaults {
  return { taskFormat: s.taskFormat, completedDateAttribute: s.completedDateAttribute };
}
export function same(a: Defaults, b: Defaults): boolean {
  return a.taskFormat === b.taskFormat && a.completedDateAttribute === b.completedDateAttribute;
}
function standard(value: Defaults): boolean {
  return ["emoji", "dataview"].includes(value?.taskFormat) && ["completed", "completion"].includes(value.completedDateAttribute);
}
function keys(s: TaskPlannerSettings) {
  return { dueDateAttribute: s.dueDateAttribute, completedDateAttribute: s.completedDateAttribute, selectedAttribute: s.selectedAttribute };
}
export interface Candidate {
  path: string;
  file: TFile;
  plan: NotePreview;
  backup?: string;
  choices?: Record<number, string>;
}
export interface Scan extends Inventory {
  goal: Goal;
  checked: number;
  excluded: number;
  unreadable: number;
  unmatched: number;
  rows: Candidate[];
  warnings: string[];
  queries: string[];
  from: Defaults;
  to?: Defaults;
  scope: string;
}
function scope(s: TaskPlannerSettings) {
  return JSON.stringify([s.version, s.ignoredFolders, keys(s), s.taskFormat, s.atShortcutSettings, s.quickAdd.taskPattern]);
}
function ignoredText(text: string): boolean {
  // The metadata cache can lag an external edit. Do not back up a newly excluded file.
  if (!/^\uFEFF?---[ \t]*[\r\n]/.test(text)) return false;
  const header = text.replace(/^\uFEFF/, "").split(/^(?:\.{3}|---)[ \t]*$/m);
  return /^\s*['"]?task-planner-ignore['"]?\s*:(?![ \t]*false\b)/im.test(header[1] ?? text);
}
function stats(): Inventory {
  return { tasks: 0, inline: 0, emoji: 0 };
}
function analyzeSettings(result: Scan, s: TaskPlannerSettings) {
  const { goal, warnings } = result;
  if (!standard(s)) warnings.push(`Custom completion key “${s.completedDateAttribute}”. Check reports before switching to completion.`);
  if (s.dueDateAttribute !== "due") warnings.push(`Custom due key “${s.dueDateAttribute}”. Map dates manually before switching to due.`);
  if (isShared(s.selectedAttribute)) warnings.push(`Pinned tasks use the shared key “${s.selectedAttribute}”. Choose a separate key.`);
  if (s.atShortcutSettings.customShortcuts.some((x) => isShared(x.targetAttribute) || ["highest", "critical"].includes(x.keyword.toLowerCase()))) warnings.push("Review custom shortcuts that can write shared fields or replace priority shortcuts.");
  if (/::|📅|✅|❌|🔺|@critical/u.test(s.quickAdd.taskPattern)) warnings.push("Quick add has a custom template. Check its fields against the new format.");
  if (standard(s) && goal !== "restore") {
    const to: Defaults = { taskFormat: goal === "legacy" ? s.taskFormat : goal, completedDateAttribute: "completion" };
    if (!same(s, to)) result.to = to;
  }
}

// One session per open wizard. A cancelled operation must also fail inside the
// atomic callback, not just stop rendering results from an earlier scan.
export class MigrationSession {
  private folder: string;
  private serial = 0;
  private busy = false;
  private latest?: Scan;
  constructor(
    private app: App,
    private settings: TaskPlannerSettings,
    dir: string,
    private save: SaveDefaults
  ) {
    this.folder = `${dir}/migration-backups`;
  }
  cancel(): void {
    this.serial++;
    this.latest = undefined;
  }
  private ignored(file: TFile) {
    const note = new ObsidianFile(this.app, file);
    return note.shouldIgnore() || this.settings.ignoredFolders.some((f) => note.isInFolder(f));
  }
  private checkEditors(row: Candidate, expected: string) {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView && leaf.view.file === row.file && leaf.view.getMode() === "source" && leaf.view.editor.getValue().replace(/\r\n?/g, "\n") !== expected.replace(/\r\n?/g, "\n")) throw new Error("Unsaved note");
    }
  }
  private guard(id: number, scan: Scan, row?: Candidate) {
    if (this.serial !== id || scan.scope !== scope(this.settings)) throw new Error("Review expired");
    if (row && (row.path !== row.file.path || this.app.vault.getAbstractFileByPath(row.path) !== row.file || this.ignored(row.file))) throw new Error("Note moved or excluded");
  }
  resolve(scan: Scan, row: Candidate, line: number, value: string): void {
    if (this.latest !== scan || scan.goal === "restore" || !scan.rows.includes(row)) throw new Error("No active preview");
    const choices = { ...row.choices };
    if (value) choices[line] = value;
    else delete choices[line];
    row.plan = previewNote(row.plan.before, scan.goal, { settings: this.settings, stats: stats(), choices });
    row.choices = choices;
  }
  async scan(goal: Goal, progress: (done: number, total: number) => void): Promise<Scan> {
    if (this.busy) throw new Error("Write in progress");
    this.latest = undefined;
    const id = ++this.serial;
    const { vault } = this.app;
    const result: Scan = { goal, checked: 0, excluded: 0, unreadable: 0, unmatched: 0, rows: [], warnings: [], queries: [], ...stats(), from: defaults(this.settings), scope: scope(this.settings) };
    if (goal === "restore") {
      const { adapter } = vault;
      const paths = (await adapter.exists(this.folder))
        ? (await adapter.list(this.folder)).files
            .filter((p) => p.endsWith(".json"))
            .sort()
            .reverse()
        : [];
      const seen = new Set<string>();
      for (const path of paths) {
        this.guard(id, result);
        progress(++result.checked, paths.length);
        let data: { kind?: string; choices?: Record<number, string>; path: string; mode: MigrationMode; before: string; keys?: ReturnType<typeof keys>; from: Defaults; to: Defaults };
        try {
          data = JSON.parse(await adapter.read(path)) as typeof data;
        } catch {
          result.unreadable++;
          continue;
        }
        if (data?.kind === "safety") {
          result.unmatched++;
          continue;
        }
        if (data?.kind === "defaults" && standard(data.from) && standard(data.to)) {
          if (!result.to && same(this.settings, data.to)) result.to = defaults(data.from);
          continue;
        }
        if (
          data?.kind !== undefined ||
          (data?.choices !== undefined && (!data.keys || !data.choices || typeof data.choices !== "object" || Array.isArray(data.choices) || Object.entries(data.choices).some(([key, val]) => !/^\d+$/.test(key) || typeof val !== "string"))) ||
          typeof data?.path !== "string" ||
          typeof data.before !== "string" ||
          !["emoji", "legacy", "dataview"].includes(data.mode) ||
          (data.keys !== undefined && (!data.keys || Object.keys(keys(DEFAULT_SETTINGS)).some((k) => typeof data.keys?.[k] !== "string")))
        ) {
          result.unreadable++;
          continue;
        }
        const file = vault.getAbstractFileByPath(data.path);
        if (!(file instanceof TFile) || file.extension !== "md" || this.ignored(file) || ignoredText(data.before) || seen.has(data.path)) {
          result.unmatched++;
          continue;
        }
        const plan = previewNote(data.before, data.mode, data.keys ? { stats: stats(), choices: data.choices, settings: { ...DEFAULT_SETTINGS, ...keys({ ...DEFAULT_SETTINGS, ...data.keys }) } } : undefined);
        if (!plan.changes.length || (await vault.read(file)) !== plan.after || ignoredText(plan.after)) {
          result.unmatched++;
          continue;
        }
        seen.add(data.path);
        result.rows.push({ path: data.path, file, plan, backup: path.split("/").pop() });
      }
    } else {
      analyzeSettings(result, this.settings);
      const files = vault.getMarkdownFiles();

      for (const [i, file] of files.entries()) {
        this.guard(id, result);
        if (i % 25 === 0) progress(i, files.length);
        if (this.ignored(file)) {
          result.excluded++;
          continue;
        }
        const path = file.path;
        const text = await vault.read(file);
        if (path !== file.path) throw new Error("Moved during scan");
        if (ignoredText(text)) {
          result.excluded++;
          continue;
        }
        if (/^\s*(?:`{3,}|~{3,})(?:dataview(?:js)?|tasks)\b/im.test(text)) result.queries.push(path);
        const plan = previewNote(text, goal, { settings: this.settings, stats: result });
        result.checked++;
        if (plan.changes.length || plan.skipped.length) result.rows.push({ file, path, plan });
      }
      const queries = result.queries.length;
      if (queries) result.warnings.push(`Check Tasks or Dataview queries in ${queries} ${queries === 1 ? "note" : "notes"}. Queries are never rewritten.`);
    }
    this.guard(id, result);
    this.latest = result;
    return result;
  }
  private async backup(value: object, active: () => void): Promise<() => Promise<void>> {
    const { adapter } = this.app.vault;
    if (!(await adapter.exists(this.folder))) await adapter.mkdir(this.folder);
    const path = `${this.folder}/${Date.now()}-${crypto.randomUUID()}.json`;
    const text = JSON.stringify(value);
    active();
    await adapter.write(path, text);
    const check = async () => {
      if ((await adapter.read(path)) !== text) throw new Error("Backup verification failed");
    };
    await check();
    return check;
  }
  async commit(scan: Scan, selected: Set<Candidate>, update: boolean, progress: (label: string) => void): Promise<{ verified: number; failed?: string; reason?: string; settingsSaved: boolean }> {
    if (this.busy) throw new Error("Write in progress");
    if (scan !== this.latest) throw new Error("Expired preview");
    this.latest = undefined;
    this.busy = true;
    const id = ++this.serial;
    const { vault } = this.app;
    const restoring = scan.goal === "restore";
    const rows = scan.rows.filter((row) => selected.has(row) && row.plan.changes.length);
    const checks = new Map<Candidate, () => Promise<void>>();
    let verifyDefaults: (() => Promise<void>) | undefined;
    let verified = 0;
    let failed = "Preflight";
    try {
      this.guard(id, scan);
      if (rows.length !== selected.size || (update && !scan.to)) throw new Error("Invalid selection");
      // Check the entire selection before creating any backup. Then verify all
      // backups before changing the first file. No cross-file atomicity claim.
      for (const row of rows) {
        failed = row.path;
        this.guard(id, scan, row);
        progress(`Checking ${row.path}`);
        this.checkEditors(row, restoring ? row.plan.after : row.plan.before);
        if ((await vault.read(row.file)) !== (restoring ? row.plan.after : row.plan.before)) throw new Error("Stale preview");
      }
      for (const row of rows) {
        failed = row.path;
        this.guard(id, scan, row);
        progress(`Backing up ${row.path}`);
        const data = restoring ? { kind: "safety", path: row.path, before: row.plan.after } : { path: row.path, mode: scan.goal, before: row.plan.before, choices: row.choices, keys: keys(this.settings) };
        checks.set(row, await this.backup(data, () => this.guard(id, scan, row)));
      }
      if (update) {
        failed = "Planner defaults";
        this.guard(id, scan);
        verifyDefaults = await this.backup({ kind: "defaults", from: scan.from, to: scan.to }, () => this.guard(id, scan));
      }
      for (const row of rows) {
        failed = row.path;
        this.guard(id, scan, row);
        progress(`Verifying ${verified + 1} of ${rows.length} · ${row.path}`);
        const verify = checks.get(row);
        if (!verify) throw new Error("Missing backup");
        await verify();
        this.guard(id, scan, row);
        const process = (fn: (text: string) => string) =>
          vault.process(row.file, (current) => {
            this.guard(id, scan, row);
            this.checkEditors(row, current);
            return fn(current);
          });
        if (restoring) await restoreNote(row.plan, process);
        else await writePreparedNote(row.plan, process);
        this.guard(id, scan, row);
        if ((await vault.read(row.file)) !== (restoring ? row.plan.before : row.plan.after)) throw new Error("Read-back failed");
        verified++;
      }
      failed = "Planner defaults";
      this.guard(id, scan);
      if (update && scan.to && verifyDefaults) {
        await verifyDefaults();
        this.guard(id, scan);
        await this.save(scan.from, scan.to);
      }
      return { verified, settingsSaved: update };
    } catch (error) {
      // Never render adapter errors: they can contain private note text.
      const problem = error instanceof Error ? error.message : "";
      const reason = new Map([
        ["Unsaved note", "Save pending edits and scan again."],
        ["Stale preview", "A note changed after the preview. Scan again to see the new text."],
        ["Note changed since preview", "The note changed during the write. Scan again."],
        ["Note moved or excluded", "The note moved or is now excluded. Check its path and scan again."],
        ["Review expired", "The review closed or settings changed. Start a fresh scan."],
        ["Backup verification failed", "The backup could not be verified. Check free space and sync before retrying."],
        ["Read-back failed", "The saved note differs from the preview. Compare it with the backup before retrying."],
      ]).get(problem);
      return { verified, failed, reason, settingsSaved: false };
    } finally {
      this.busy = false;
    }
  }
}
