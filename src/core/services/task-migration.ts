import { isValidDueDate } from "../../editor/due-date-edit";
import { fencedCodeBlockLines } from "../parsers/code-block";
import { ignoredText, visibleMetadata } from "../parsers/compatibility";
import { LineParser } from "../parsers/line-parser";
import { asEmoji, duplicateKeys, isEmoji, isShared, semanticKey, type TaskFormat } from "../parsers/task-format";

import type { TaskPlannerSettings } from "../../settings/types";
import type { TaskField } from "../parsers/task-format";

export type MigrationMode = "legacy" | "resolve" | TaskFormat;
export interface NotePreview {
  before: string;
  after: string;
  changes: { line: number; from: string; to: string }[];
  skipped: { line: number; reason: string }[];
  conflicts?: { line: number; key: string; values: string[]; text: string }[];
}
export interface Inventory {
  tasks: number;
  inline: number;
  emoji: number;
  oldDates?: number;
  oldPriorities?: number;
}

// Old backups reconstruct their exact after-image with the original projection.
// The wizard has stricter eligibility. Never infer that unparsed text is safe.
function holdReason(text: string, fields: TaskField[], mode: MigrationMode, settings: TaskPlannerSettings): string | undefined {
  const mark = /^\s*(?:[-*]|\d+\.)\s+\[(.)\]/.exec(text)?.[1]?.toLowerCase() ?? "?";
  const has = (key: string) => fields.some((field) => field.key.toLowerCase() === key);
  const custom = [settings.dueDateAttribute, settings.completedDateAttribute, settings.selectedAttribute];
  if (custom.some((key, i) => isShared(key) && semanticKey(key) !== ["due", "completion", "selected"][i] && fields.some((f) => semanticKey(f.key) === semanticKey(key)))) return "Shared name used for a custom setting. Check Task attributes.";
  if ((settings.dueDateAttribute !== "due" && has(settings.dueDateAttribute.toLowerCase())) || (!["completed", "completion"].includes(settings.completedDateAttribute) && has(settings.completedDateAttribute.toLowerCase()))) return "Custom date field. Decide which key to keep.";
  if (has("importance")) return "Check importance against priority.";
  if (fields.some(({ match }) => match[0].startsWith("@"))) return "Expand or remove shortcuts before converting.";
  const shared = fields.filter((f) => isShared(f.key));
  let remaining = text;
  for (const { match } of [...shared].reverse()) remaining = remaining.slice(0, match.index) + remaining.slice(match.index + match[0].length);
  if (/(?:📅|➕|🛫|⏳|✅|❌|🔺|⏫|🔼|🔽|⏬|🆔|⛔|🏁|🔁|[[(]\s*(?:due|start|scheduled|created|completion|completed|cancelled|canceled|priority|id|dependson|repeat|oncompletion)\s*:)/iu.test(remaining)) return "Unrecognized or protected field. Check the syntax.";
  if (!shared.length) return undefined;
  if (!" xcd!->".includes(mark)) return "Custom status. Check it in the plugin that owns it.";
  const canceled = mark === "-" || mark === "c";
  if ((has("cancelled") && !canceled) || (has("completion") && mark !== "x") || (has("completed") && mark !== "x" && !canceled)) return "The checkbox and date disagree. Check the status.";
  // Emoji repeat rules can swallow ordinary words or stop before an ISO date.
  if (shared.some((f) => semanticKey(f.key) === "repeat" && !/^every (?:\d+ )?(?:days?|weeks?|months?|years?|weekdays?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(String(f.value)))) return "Complex recurrence. Review the rule in Tasks.";
  if (mode !== "legacy") {
    const first = shared[0].match.index;
    const tail = remaining.slice(first).replace(/\s+\^[\w-]+\s*$/u, "");
    if (tail.trim() || shared.some(({ match }) => match.index > 0 && !/\s/.test(text[match.index - 1]))) return "Put shared fields last, separated by spaces, so Tasks can read them.";
  }
  return undefined;
}

const parser = new LineParser();
// Project only known tokens. A changed line must still parse as the same fields.
function project(text: string, mode: MigrationMode, audit?: { settings: TaskPlannerSettings; stats: Inventory }): { result: string } | { reason: string } {
  const all = parser.acceptedAttributes(text);
  if (audit) {
    audit.stats.tasks++;
    for (const { key, match, value } of all) {
      if (!isShared(key) || match[0].startsWith("@")) continue;
      audit.stats[isEmoji(match[0]) ? "emoji" : "inline"]++;
      if (key.toLowerCase() === "completed") audit.stats.oldDates = (audit.stats.oldDates ?? 0) + 1;
      if (key.toLowerCase() === "priority" && value === "critical") audit.stats.oldPriorities = (audit.stats.oldPriorities ?? 0) + 1;
    }
  }
  const duplicates = duplicateKeys(all);
  if (duplicates.length) return { reason: `Duplicate ${duplicates.join(", ")}` };
  const fields = all.filter((f) => isShared(f.key) && !f.match[0].startsWith("@"));
  const keys = fields.map((f) => semanticKey(f.key));
  if (keys.includes("completion") && keys.includes("cancelled")) return { reason: "Both completion and cancellation dates" };
  if (audit) {
    const reason = holdReason(text, all, mode, audit.settings);
    if (reason) return { reason };
  }
  const cancelled = /^\s*(?:[-*]|\d+\.)\s+\[[-cC]\]/.test(text);
  let result = text;
  const expected: string[] = [];
  for (const { match, key, value } of fields.reverse()) {
    const raw = match[0];
    const name = semanticKey(key);
    const canonical = name === "dependson" ? "dependsOn" : name === "oncompletion" ? "onCompletion" : cancelled && key.toLowerCase() === "completed" ? "cancelled" : name;
    const normalized = name === "priority" && value === "critical" ? "highest" : value;
    const symbol = asEmoji(canonical, normalized);
    if (!symbol || (["due", "completion", "cancelled", "scheduled", "created", "start"].includes(name) && !isValidDueDate(String(value)))) return { reason: `Unsupported ${key}` };
    expected.unshift(symbol);
    let replacement = raw;
    if (mode === "resolve") continue;
    if (mode === "emoji" && !isEmoji(raw)) replacement = symbol;
    else if (mode === "dataview" && (isEmoji(raw) || (audit && !raw.startsWith(`[${canonical}::`)))) replacement = `[${canonical}:: ${normalized}]`;
    else if (key.toLowerCase() === "completed") replacement = raw.replace(/completed/i, canonical);
    else if (normalized !== value) replacement = raw.replace("critical", "highest");
    result = result.slice(0, match.index) + replacement + result.slice(match.index + raw.length);
  }
  if (result !== text) {
    const actual = parser
      .acceptedAttributes(result)
      .filter((f) => isShared(f.key) && !f.match[0].startsWith("@"))
      .map((f) => asEmoji(f.key, f.value));
    if (actual.length !== expected.length || actual.some((v, i) => v !== expected[i]) || parser.parseAttributes(text).textWithoutAttributes !== parser.parseAttributes(result).textWithoutAttributes) return { reason: "Conversion would change task text" };
  }
  return { result };
}
// Offer only actual, representable values for one duplicated due date or priority.
// The user must choose. Rebuild from the original on every choice and on restore.
function alternatives(text: string, mode: MigrationMode, settings: TaskPlannerSettings) {
  const fields = parser.acceptedAttributes(text);
  const duplicates = duplicateKeys(fields);
  const key = duplicates[0];
  if (duplicates.length !== 1 || !["due", "priority"].includes(key) || holdReason(text, fields, mode, settings)) return undefined;
  const repeated = fields.filter((f) => semanticKey(f.key) === key);
  if (repeated.length > 8) return undefined;
  const choices = new Map<string, string>();
  for (const item of repeated) {
    const value = String(item.value);
    if (key === "due" ? !isValidDueDate(value) : !asEmoji(key, value)) return undefined;
    if (choices.has(value)) continue;
    let line = text;
    for (const { match } of [...repeated].reverse()) {
      if (match === item.match) continue;
      const start = match.index - (text[match.index - 1] === " " ? 1 : 0);
      line = line.slice(0, start) + line.slice(match.index + match[0].length);
    }
    const next = project(line, mode, { settings, stats: { tasks: 0, inline: 0, emoji: 0 } });
    if ("reason" in next || parser.parseAttributes(text).textWithoutAttributes !== parser.parseAttributes(next.result).textWithoutAttributes) return undefined;
    choices.set(value, next.result);
  }
  return { key, choices };
}
export function previewNote(before: string, mode: MigrationMode, audit?: { settings: TaskPlannerSettings; stats: Inventory; choices?: Record<number, string> }): NotePreview {
  const parts = before.split(/(\r\n|\r|\n)/);
  const lines = parts.filter((_, i) => i % 2 === 0);
  const fenced = fencedCodeBlockLines(lines);
  const preview: NotePreview = { before, after: before, changes: [], skipped: [] };
  if (mode === "resolve" && ignoredText(before)) return preview;
  const visible = visibleMetadata(lines, fenced);
  lines.forEach((text, i) => {
    if (!visible(text, i)) return;
    if (mode === "resolve") {
      // Never normalize anything else during a repair, even in the same task.
      const parsed = parser.parseLine(text);
      if (!parsed.checkbox) return;
      const fields = parser.acceptedAttributes(parsed.line);
      if (!duplicateKeys(fields).length || String(parser.parseAttributes(parsed.line, fields).attributes["ignore"]) === "true") return;
      if (!/^\s*(?:[-*]|\d+\.)\s+\[.\]\s+/.test(text)) {
        preview.skipped.push({ line: i + 1, reason: "Remove the repeated field in the original note." });
        return;
      }
    }
    // Do not reinterpret indented code, block quotes or alternative Markdown
    // list markers as Planner tasks. Surface them instead of claiming a clean scan.
    if (audit && /^(?: {4}|[ \t]*\t|\s*>|\s*\+|\s*\d+\))/.test(text) && /^[> \t]*(?:[-*+]|\d+[.)])\s+\[.\]\s+/.test(text)) {
      preview.skipped.push({ line: i + 1, reason: "Check the indentation or list marker. This may be an example, not a task." });
      return;
    }
    if (!/^\s*(?:[-*]|\d+\.)\s+\[.\]\s+/.test(text)) return;
    let change = project(text, mode, audit);
    if (audit && "reason" in change && change.reason.startsWith("Duplicate")) {
      const options = alternatives(text, mode, audit.settings);
      if (options) {
        (preview.conflicts ??= []).push({ line: i + 1, key: options.key, values: [...options.choices.keys()], text });
        const selected = audit.choices?.[i + 1];
        const resolved = selected ? options.choices.get(selected) : undefined;
        if (resolved !== undefined) change = { result: resolved };
      }
    }
    if ("reason" in change) preview.skipped.push({ line: i + 1, reason: change.reason });
    else if (change.result !== text) {
      preview.changes.push({ line: i + 1, from: text, to: change.result });
      parts[2 * i] = change.result;
    }
  });
  preview.after = parts.join("");
  return preview;
}

type Process = (transform: (current: string) => string) => Promise<unknown>;
async function swap(expected: string, next: string, process: Process): Promise<void> {
  await process((current) => {
    if (current !== expected) throw new Error("Note changed since preview");
    return next;
  });
}
export async function applyNote(plan: NotePreview, backup: (text: string) => Promise<string>, process: Process): Promise<void> {
  if (!plan.changes.length) return;
  if ((await backup(plan.before)) !== plan.before) throw new Error("Backup verification failed");
  await writePreparedNote(plan, process);
}
// For a session that has already verified every selected backup.
export async function writePreparedNote(plan: NotePreview, process: Process): Promise<void> {
  await swap(plan.before, plan.after, process);
}
export async function restoreNote(plan: NotePreview, process: Process): Promise<void> {
  await swap(plan.after, plan.before, process);
}
