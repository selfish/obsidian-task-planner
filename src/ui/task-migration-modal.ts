import { App, Modal, Notice, type TFile } from "obsidian";

import { button, check, el, icon } from "./setup-elements";
import { LineParser } from "../core/parsers/line-parser";
import { isEmoji, semanticKey } from "../core/parsers/task-format";
import { MigrationSession, type Candidate, type Defaults, type Goal, type SaveDefaults, type Scan } from "../lib/migration-session";

import type { TaskPlannerSettings } from "../settings/types";

const formats = { resolve: "Resolve conflicts", dataview: "Dataview fields", emoji: "Tasks emoji", legacy: "Keep both formats", restore: "Restore a backup" };
const count = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
const describe = (d: Defaults) => `${formats[d.taskFormat]} · ${d.completedDateAttribute}`;
function totals(scan: Scan) {
  const changes = scan.rows.reduce((n, r) => n + r.plan.changes.length, 0);
  const skipped = scan.goal === "restore" ? 0 : scan.rows.reduce((n, r) => n + r.plan.skipped.length, 0);
  return { changes, skipped };
}

export class TaskMigrationModal extends Modal {
  private readonly session: MigrationSession;
  private generation = 0;
  private chosenNotes = new Set<Candidate>();
  private update = false;
  private goal: Goal = "dataview";
  private repair = false;
  private scan!: Scan;
  private busy = false;
  private body!: HTMLElement;
  private footer!: HTMLElement;
  private status!: HTMLElement;
  private page = 0;
  private query = "";
  private issues = false;
  constructor(
    app: App,
    private settings: TaskPlannerSettings,
    dir: string,
    save: SaveDefaults,
    private readonly affected?: ReadonlySet<TFile>
  ) {
    super(app);
    this.session = new MigrationSession(app, settings, dir, save, affected);
  }
  onOpen(): void {
    this.setTitle("Compatibility center");
    this.contentEl.classList.add("task-planner-migration", "tp-setup");
    if (this.affected) void this.load("resolve", "review");
    else void this.load("dataview", "choose");
  }
  onClose(): void {
    this.generation++;
    this.session.cancel();
    if (this.scan) this.scan.rows = [];
    this.body?.replaceChildren();
    this.footer?.replaceChildren();
    this.chosenNotes.clear();
    this.contentEl.replaceChildren();
    if (this.busy) new Notice("Review stopped. A write may have finished. Scan again before retrying.");
  }
  private screen(step: number, title: string, lead: string) {
    const root = this.contentEl;
    root.replaceChildren();
    root.scrollTop = 0;
    const steps = el(root, "ol", "tp-steps");
    const repair = this.repair;
    const labels = repair ? ["Choose", "Confirm", "Verify"] : ["Setup", "Review", "Confirm", "Verify"];
    if (repair) step = Math.max(0, step - 1);
    labels.forEach((label, i) => {
      const item = el(steps, "li", i < step ? "tp-past" : "");
      if (i === step) item.setAttribute("aria-current", "step");
      el(item, "span", "", i < step ? "✓" : String(i + 1));
      el(item, "b", "", label);
    });
    this.body = el(root, "div", "tp-body");
    const heading = el(this.body, "h2", "", title);
    heading.tabIndex = -1;
    if (lead) el(this.body, "p", "tp-lead", lead);
    this.status = el(this.body, "div", "tp-live");
    this.status.setAttribute("role", "status");
    this.footer = el(root, "div", "tp-footer");
    heading.focus({ preventScroll: true });
  }
  private async load(goal: Goal, stage: "choose" | "review" | "verify", message = "") {
    this.repair = goal === "resolve";
    const id = ++this.generation;
    this.chosenNotes.clear();
    if (this.scan) this.scan.rows = [];
    this.update = false;
    this.query = "";
    this.page = 0;
    this.issues = false;
    this.screen(stage === "verify" ? 3 : stage === "choose" ? 0 : 1, goal === "restore" ? "Checking backups…" : "Checking your notes…", message || "Read only. Nothing is being changed.");
    const meter = el(this.body, "progress");
    meter.setAttribute("aria-label", "Scan progress");
    button(this.footer, "Stop scan", () => this.close());
    try {
      const scan = await this.session.scan(goal, (done, total) => {
        if (id !== this.generation) return;
        meter.max = total;
        meter.value = done;
        this.status.textContent = `${done} of ${total}`;
      });
      if (id !== this.generation) return;
      this.scan = scan;
      if (stage === "choose") {
        this.choose();
      } else if (stage === "verify") this.finish(message);
      else this.review();
    } catch {
      if (id !== this.generation) return;
      this.screen(stage === "verify" ? 3 : 0, "Scan incomplete", `${message} Check vault access and settings. No partial results can be applied.`.trim());
      if (goal !== "restore") button(this.footer, "Restore a backup", () => void this.load("restore", "review"));
      button(this.footer, "Retry scan", () => void this.load(goal, stage, message), "mod-cta");
    }
  }
  private pairing: "" | "dataview" | "emoji" | "solo" = "";
  private mismatch(goal: Goal) {
    return (this.pairing === "emoji" || this.pairing === "dataview") && (goal === "emoji" || goal === "dataview") && goal !== this.pairing;
  }
  private choose() {
    const s = this.scan;
    const { skipped } = totals(s);
    const conflicts = s.rows.reduce((n, row) => n + (row.plan.conflicts?.length ?? 0), 0);
    s.rows = []; // Never reuse the inventory as an approved preview.
    this.screen(0, s.oldDates || s.oldPriorities ? "Some fields may be missing from Tasks" : "One task, two views", "Plan your week here. Let Tasks handle queries and repeating tasks. Match date formats so completed work shows up in reports.");
    const report = el(this.body, "section", "tp-report");
    el(report, "strong", "", `${count(s.tasks, "task")} · ${count(s.checked, "note")} checked`);
    el(report, "span", "tp-hint", `${s.excluded} excluded · Read only`);
    const flags = [
      s.oldDates && count(s.oldDates, "older date field"),
      s.oldPriorities && count(s.oldPriorities, "older priority value"),
      conflicts && count(conflicts, "conflict"),
      skipped > conflicts && `${skipped - conflicts} skipped`,
      s.warnings.length && count(s.warnings.length, "manual check"),
    ].filter(Boolean);
    el(report, "div", "tp-findings", flags.join(" · ") || (!s.tasks ? "No supported tasks found. You can still set defaults." : s.inline && s.emoji ? "Mixed formats. Planner reads both, but Tasks uses one at a time." : "No older names found. Check the format below."));
    const context = el(this.body, "label", "tp-pairing");
    el(context, "strong", "", "Settings → Tasks → Task format");
    const select = el(context, "select", "dropdown");
    select.setAttribute("aria-label", "Current task format");
    for (const [value, text] of [
      ["", "Select to continue…"],
      ["dataview", "Dataview fields"],
      ["emoji", "Tasks emoji"],
      ["solo", "I don’t use Tasks"],
    ])
      el(select, "option", "", text).value = value;
    select.value = this.pairing;
    const group = el(this.body, "fieldset", "tp-choices");
    el(group, "legend", "tp-hint", "Format to preview");
    const explanation = el(this.body, "p", "tp-hint tp-advice");
    explanation.setAttribute("aria-live", "polite");
    button(this.footer, "Restore a backup", () => void this.load("restore", "review"), "tp-plain");
    const preview = button(this.footer, "Preview changes", () => void this.load(this.goal, "review"), "mod-cta");
    const update = () => {
      preview.disabled = !this.pairing;
      const mismatch = this.mismatch(this.goal);
      explanation.classList.toggle("tp-warn", mismatch);
      explanation.textContent = mismatch
        ? `Tasks still uses ${formats[this.pairing as "emoji" | "dataview"]}. Switch its format separately or new dates may not appear in queries.`
        : this.goal === "legacy"
          ? "Only normalize older names. Tasks may still miss fields in the other format."
          : this.goal === "emoji"
            ? "Keep your emoji, or choose Dataview fields in both plugins for plain text."
            : this.pairing === "solo"
              ? "Planner works on its own. No other plugin is required."
              : "We recommend Dataview fields for plain text. No extra plugin needed.";
      for (const radio of Array.from(group.querySelectorAll("input"))) radio.checked = radio.value === this.goal;
    };
    for (const [key, hint, example] of [
      ["dataview", count(s.inline, "inline field"), "[due:: 2027-01-15] [priority:: high]"],
      ["emoji", count(s.emoji, "emoji field"), "📅 2027-01-15 ⏫"],
      ["legacy", "Rename old fields", "completed → completion · critical → highest"],
    ] as const) {
      const option = el(group, "label", "tp-choice");
      const radio = el(option, "input");
      radio.type = "radio";
      radio.name = "tp-format";
      radio.value = key;
      radio.onchange = () => {
        this.goal = key;
        update();
      };
      const copy = el(option, "div");
      const label = el(copy, "div", "tp-choice-title");
      el(label, "strong", "", formats[key]);
      if (key === "dataview") el(label, "small", "tp-tag", "Plain text");
      el(label, "span", "tp-count", hint);
      el(copy, "code", "", example);
    }
    select.onchange = () => {
      const value = select.value;
      this.pairing = value === "emoji" || value === "dataview" || value === "solo" ? value : "";
      this.goal = this.pairing === "emoji" ? "emoji" : this.pairing === "solo" ? this.settings.taskFormat : "dataview";
      update();
    };
    update();
  }
  private tally() {
    const s = this.scan;
    const { skipped, changes } = totals(s);
    const restoring = s.goal === "restore";
    if (s.goal === "resolve") {
      this.status.textContent = [skipped && `${count(skipped, "task")} to review`, changes && count(changes, "proposed change"), s.excluded && `${s.excluded} excluded`].filter(Boolean).join(" · ");
      return;
    }
    this.status.textContent = restoring ? `${count(s.rows.length, "matching note")} · ${s.unmatched} unavailable or older` : `${count(changes, "change")} · ${skipped} skipped · ${count(s.checked, "note")} checked · ${s.excluded} excluded`;
  }
  private summary() {
    const s = this.scan;
    this.tally();
    if (s.unreadable) el(this.body, "p", "tp-warn", `${count(s.unreadable, "unreadable backup")} skipped. Check the backup folder.`);
    if (s.warnings.length) {
      const more = el(this.body, "details", "tp-warn");
      el(more, "summary", "", `${count(s.warnings.length, "manual check")} · settings and queries`);
      for (const text of s.warnings) el(more, "p", "", text);
      for (const path of s.queries) el(more, "bdi", "tp-file", path);
    }
  }
  private review() {
    const s = this.scan;
    const restoring = s.goal === "restore";
    const repair = s.goal === "resolve";
    if (repair) {
      const one = s.rows.length === 1 && s.rows[0].plan.conflicts?.length === 1 && totals(s).changes + totals(s).skipped === 1 ? s.rows[0].plan.conflicts[0].key : undefined;
      const title = one ? `Which ${one === "due" ? "due date" : "priority"} should Planner use?` : "Resolve repeated fields";
      this.screen(
        1,
        s.rows.length ? title : s.excluded ? "Some notes couldn’t be checked" : "No conflicts found in the checked notes",
        s.rows.length ? "Edits are paused to protect your notes. Choose what to keep or open the source. Nothing changes until you confirm." : "The notes may have changed since the board loaded."
      );
    } else
      this.screen(
        1,
        restoring ? "What should we restore?" : `Review · ${formats[s.goal]}`,
        restoring
          ? "Only unchanged matches are available. Compare the original before restoring."
          : s.rows.length
            ? s.rows.length === 1
              ? "Review the changes below. Skipped lines stay untouched."
              : "Open a note to review and include it. Skipped lines stay untouched."
            : s.to
              ? "Review the default for new tasks."
              : "No edits needed for the supported fields."
      );
    this.summary();
    if (this.mismatch(s.goal)) el(this.body, "p", "tp-warn", `You chose ${formats[s.goal]}. Set the same format in Tasks to keep queries working.`);
    if (repair) button(this.footer, "Back to board", () => this.close());
    else button(this.footer, "Back", () => void this.load("dataview", "choose"));
    if (s.rows.length && !repair) button(this.footer, "Rescan", () => void this.load(s.goal, "review"), "tp-plain");
    if (repair && !s.rows.length) return;
    const action = button(this.footer, "Continue", () => this.confirm(), "mod-cta");
    const sync = () => {
      action.disabled = !this.chosenNotes.size && !this.update;
      action.hidden = repair && action.disabled;
      action.textContent = this.chosenNotes.size ? `Review ${count(this.chosenNotes.size, "note")}` : this.update ? "Review defaults" : "Continue";
    };
    if (s.to) {
      const panel = el(this.body, "div", "tp-defaults");
      check(panel, restoring ? "Restore previous Planner defaults" : "Also match new tasks", this.update, (v) => {
        this.update = v;
        sync();
      });
      el(panel, "div", "tp-hint", `${describe(s.from)} → ${describe(s.to)}`);
    }
    sync();
    if (!s.rows.length) {
      el(this.body, "p", "tp-empty", restoring ? "No matching notes. Edited or moved notes need a manual comparison with migration-backups." : s.tasks ? "Check Tasks settings and external queries separately." : "No supported task lines found. Check your excluded folders.");
      if (!s.to) {
        action.remove();
        button(this.footer, "Close", () => this.close(), "mod-cta");
      }
      return;
    }
    if (s.rows.length === 1) {
      this.row(el(this.body, "div", "tp-list"), s.rows[0], restoring, sync).open = true;
      return;
    }
    const bar = el(this.body, "div", "tp-tools");
    const search = el(bar, "input");
    search.type = "search";
    search.placeholder = "Find a note";
    search.value = this.query;
    search.setAttribute("aria-label", "Find a note");
    const list = el(this.body, "div", "tp-list");
    const render = () => {
      list.replaceChildren();
      const rows = s.rows.filter((r) => (!this.issues || r.plan.skipped.length) && r.path.toLowerCase().includes(this.query.toLowerCase()));
      if (!rows.length) el(list, "p", "tp-hint", "No matching notes.");
      const start = this.page * 12;
      for (const row of rows.slice(start, start + 12)) this.row(list, row, restoring, sync);
      if (rows.length > 12) {
        const pager = el(list, "div", "tp-tools");
        const move = (delta: number) => {
          this.page += delta;
          render();
          search.focus();
        };
        button(pager, "Previous", () => move(-1)).disabled = !start;
        el(pager, "span", "tp-hint", `${start + 1}–${Math.min(start + 12, rows.length)} of ${rows.length}`);
        button(pager, "Next", () => move(1)).disabled = start + 12 >= rows.length;
      }
    };
    search.oninput = () => {
      this.query = search.value;
      this.page = 0;
      render();
    };
    if (!repair && totals(s).skipped)
      check(bar, "Skipped only", this.issues, (checked) => {
        this.issues = checked;
        this.page = 0;
        render();
      });
    render();
  }
  private row(list: HTMLElement, row: Candidate, restore: boolean, sync: () => void, expanded = false) {
    const { path, plan } = row;
    const details = el(list, "details", "tp-note");
    const line = el(details, "summary");
    el(line, "bdi", "", path);
    if (!this.repair || this.scan.rows.length > 1) el(line, "span", "tp-count", count(plan.changes.length, "change") + (!restore && plan.skipped.length ? ` · ${plan.skipped.length} ${this.scan.goal === "resolve" ? "unresolved" : "skipped"}` : ""));
    const show = () => details.classList.toggle("tp-selected", this.chosenNotes.has(row));
    show();
    const expand = () => {
      if (!details.open || details.childElementCount > 1) return;
      if (row.backup) el(details, "div", "tp-hint", row.backup);
      const source = plan.before.split(/\r\n?|\n/);
      if (!restore)
        for (const conflict of plan.conflicts ?? []) {
          const current = row.choices?.[conflict.line] ?? "";
          const choose = (value: string, control: HTMLElement) => {
            const selector = this.repair ? ".tp-keep" : "select";
            const index = Array.from(details.querySelectorAll(selector)).indexOf(control);
            this.session.resolve(this.scan, row, conflict.line, value);
            this.chosenNotes.delete(row);
            this.tally();
            sync();
            const fresh = this.row(list, row, restore, sync, true);
            details.replaceWith(fresh);
            (fresh.querySelectorAll<HTMLElement>(selector)[index] ?? fresh.querySelector("summary"))?.focus({ preventScroll: true });
          };
          if (this.repair) {
            const box = el(details, "div", "tp-fix");
            const parser = new LineParser();
            const text = parser.parseLine(conflict.text).line;
            const fields = parser.acceptedAttributes(text);
            const name = parser
              .parseAttributes(text, fields)
              .textWithoutAttributes.replace(/\s*\^[\w-]+$/u, "")
              .trim();
            el(box, "strong", "", name || `Line ${conflict.line}`).dir = "auto";
            const label = `Line ${conflict.line} · Keep ${conflict.key === "due" ? "due date" : "priority"}`;
            el(box, "div", "tp-hint", label);
            const group = el(box, "div", "tp-resolution");
            group.setAttribute("role", "group");
            group.setAttribute("aria-label", label);
            for (const value of conflict.values) {
              const selected = current === value;
              const field = fields.find((f) => semanticKey(f.key) === conflict.key && String(f.value) === value);
              const option = button(group, "", () => choose(selected ? "" : value, option), "tp-keep");
              option.value = value;
              option.setAttribute("aria-pressed", String(selected));
              el(option, "strong", "", selected ? `✓ ${value}` : value).dir = "ltr";
              if (field) el(option, "span", "", isEmoji(field.match[0]) ? "Tasks emoji" : "Dataview field");
            }
            button(box, "Open source", () => void this.openSource(row, conflict.line), "tp-plain");
          } else {
            const warning = el(details, "div", "tp-warn");
            const label = el(warning, "label", "tp-resolution", `Line ${conflict.line} · Duplicate ${conflict.key}. Keep one:`);
            const select = el(label, "select", "dropdown");
            el(select, "option", "", "Leave unchanged").value = "";
            for (const value of conflict.values) el(select, "option", "", value).value = value;
            select.value = current;
            if (!select.value) el(warning, "code", "", conflict.text).dir = "auto";
            select.onchange = () => choose(select.value, select);
          }
        }
      if (!restore)
        for (const { line, reason } of plan.skipped) {
          if (plan.conflicts?.some((c) => c.line === line)) continue;
          const warning = el(details, "div", "tp-warn");
          el(warning, "code", "", source[line - 1]).dir = "auto";
          el(warning, "span", "", `Line ${line}: ${reason.replace(/\.$/u, "")}. `);
          button(warning, "Open source", () => void this.openSource(row, line), "tp-plain");
        }
      for (const { line, from, to } of plan.changes) {
        const diff = el(details, "pre");
        el(diff, "span", "migration-line", `Line ${line}`);
        el(diff, "span", "migration-before", `− ${restore ? to : from}`).dir = "auto";
        el(diff, "span", "migration-after", `+ ${restore ? from : to}`).dir = "auto";
      }
      if (plan.changes.length)
        check(details, restore ? "Restore this note" : "Include this note", this.chosenNotes.has(row), (yes) => {
          if (yes) this.chosenNotes.add(row);
          else this.chosenNotes.delete(row);
          show();
          sync();
        }).setAttribute("aria-label", `${restore ? "Restore" : "Include"} ${path}`);
    };
    if (expanded) {
      details.open = true;
      expand();
    }
    details.ontoggle = () => {
      expand();
      if (details.open && this.scan.rows.length > 1) details.scrollIntoView?.({ block: "nearest" });
    };
    return details;
  }
  private async openSource(row: Candidate, line: number) {
    try {
      if (row.file.path !== row.path || this.app.vault.getAbstractFileByPath(row.path) !== row.file) throw new Error("Moved");
      await this.app.workspace.getLeaf("tab").openFile(row.file, { eState: { line: line - 1 } });
      this.close();
      new Notice(this.scan.goal === "resolve" ? "Save the note to update the board. Selections were cleared." : "After editing, reopen the metadata review. Selections were cleared.");
    } catch {
      new Notice("Could not open that note. Rescan to check its location.");
    }
  }
  private confirm() {
    const s = this.scan;
    const restoring = s.goal === "restore";
    this.screen(2, restoring ? "Restore your selection?" : "Ready to apply?", `${formats[s.goal]} · ${count(this.chosenNotes.size, "note")} selected`);
    for (const row of this.chosenNotes) {
      const item = el(this.body, "div", "tp-record");
      el(item, "bdi", "", row.path);
      el(item, "span", "tp-count", count(row.plan.changes.length, "change"));
    }
    if (this.update && s.to) el(this.body, "p", "tp-defaults", `Planner defaults: ${describe(s.from)} → ${describe(s.to)}`);
    else el(this.body, "p", "tp-hint", "New task defaults won’t change.");
    const decisions = [...this.chosenNotes].reduce((n, r) => n + Object.keys(r.choices ?? {}).length, 0);
    if (decisions) el(this.body, "p", "tp-warn", `${count(decisions, "duplicate field")} will be reduced to your chosen value.`);
    const backup = el(this.body, "div", "tp-backup");
    icon(backup, "shield-check");
    el(backup, "span", "", this.chosenNotes.size ? "Full notes are saved in plain text in migration-backups and may sync. Keep your own copy. If a write fails, previous changes remain." : "Only Planner defaults will change. The previous values are saved in migration-backups.");
    button(this.footer, "Back", () => this.review());
    const submit = button(this.footer, restoring ? "Back up and restore" : "Back up and apply", () => void this.commit(), "mod-cta");
    if (this.mismatch(s.goal)) {
      submit.disabled = true;
      const warn = el(this.body, "div", "tp-warn tp-mismatch");
      el(warn, "p", "", "Planner won’t change Tasks settings. Until both use the same format, dates may be missing from queries.");
      check(warn, `I’ll set Tasks to ${formats[s.goal]} separately`, false, (ok) => {
        submit.disabled = !ok;
      });
    }
  }
  private async commit() {
    if (this.busy) return;
    this.busy = true;
    const id = ++this.generation;
    const s = this.scan;
    this.screen(3, "Checking your selection…", "Stay here while Planner saves and verifies each change.");
    try {
      const result = await this.session.commit(s, this.chosenNotes, this.update, (label) => {
        if (id === this.generation) this.status.textContent = label;
      });
      if (id !== this.generation) return;
      this.busy = false;
      if (result.failed) {
        this.failure(result.failed, result.verified, result.reason);
        return;
      }
      const summary = [result.verified ? `${count(result.verified, "note")} verified.` : "", result.settingsSaved ? "Planner defaults saved." : ""].filter(Boolean).join(" ");
      await this.load(s.goal, "verify", summary);
    } catch {
      if (id === this.generation) this.failure("Review expired", 0);
    } finally {
      this.busy = false;
    }
  }
  private failure(where: string, verified: number, reason = "Check the note, settings and backup before retrying.") {
    this.screen(3, "Stopped · not confirmed", `${count(verified, "note")} verified before stopping at ${where}. ${reason}`);
    button(this.footer, "Restore a backup", () => void this.load("restore", "review"));
    button(this.footer, "Scan again", () => void this.load(this.scan.goal, "review"), "mod-cta");
  }
  private finish(message: string) {
    const s = this.scan;
    const restore = s.goal === "restore";
    const pending = this.mismatch(s.goal) || s.rows.length || s.to || s.warnings.length;
    this.screen(
      3,
      restore
        ? "Restore verified"
        : s.goal === "resolve"
          ? pending || s.excluded
            ? "Some tasks still need review"
            : "No conflicts left in the checked notes"
          : pending
            ? "Some checks remain"
            : !s.tasks
              ? "No supported tasks found"
              : s.goal === "legacy"
                ? "Legacy names checked"
                : "Supported fields match",
      message
    );
    this.summary();
    if (!restore) {
      if (this.mismatch(s.goal)) el(this.body, "p", "tp-warn", `In Settings → Tasks → Task format, choose ${formats[s.goal]}. Then check a real Tasks query.`);
      if (s.to) el(this.body, "p", "tp-warn", `New tasks still use ${describe(s.from)}.`);
      el(this.body, "p", "tp-hint", s.goal === "resolve" ? "Only your chosen duplicates were removed. Formats and defaults were left alone." : "Only supported fields in included notes were checked. In Tasks, check the format and global filter. Test your queries separately.");
      button(this.footer, "Restore a backup", () => void this.load("restore", "review"), "tp-plain");
    }
    if (s.rows.length || s.to || restore) button(this.footer, restore ? "Check formats" : "Review remaining", () => (restore ? void this.load("dataview", "choose") : this.review()));
    button(this.footer, "Done", () => this.close(), "mod-cta");
  }
}
