import { duplicateKeys, isEmoji, isShared, type TaskField } from "./task-format";

import type { TaskItem } from "../../types/task";

export function taskAttention(fields: TaskField[]): TaskItem<unknown>["attention"] {
  if (!fields.length) return undefined;
  const duplicate = fields.length > 1 && duplicateKeys(fields)[0];
  if (duplicate) return { duplicate };
  let inline = false,
    emoji = false;
  for (const { key, match, value } of fields) {
    if (match[0].startsWith("@") || !isShared(key)) continue;
    if (key.toLowerCase() === "completed") return "date";
    if (key.toLowerCase() === "priority" && value === "critical") return "priority";
    if (isEmoji(match[0])) emoji = true;
    else inline = true;
  }
  return inline && emoji ? "mixed" : undefined;
}

export function ignoredText(text: string): boolean {
  // The metadata cache can lag an external edit. Do not back up a newly excluded file.
  if (!/^\uFEFF?---[ \t]*[\r\n]/.test(text)) return false;
  const header = text.replace(/^\uFEFF/, "").split(/^(?:\.{3}|---)[ \t]*$/m);
  return /^\s*['"]?task-planner-ignore['"]?\s*:(?![ \t]*false\b)/im.test(header[1] ?? text);
}

// Feed every line in source order. The board and wizard must agree on examples and comments.
export function visibleMetadata(lines: string[], fenced: Set<number>) {
  let yaml = /^\uFEFF?---\s*$/.test(lines[0]);
  let html = false;
  let comment = false;
  return (text: string, i: number) => {
    if (yaml) {
      if (i > 0 && /^(?:---|\.\.\.)\s*$/.test(text)) yaml = false;
      return false;
    }
    if (fenced.has(i)) return false;
    const hidden = html || comment;
    if (!hidden && !/<!--|--!?>|%%/.test(text)) return true;
    for (const m of text.matchAll(/<!--|--!?>|%%/g)) {
      if (m[0] === "%%") comment = !comment;
      else html = m[0] === "<!--";
    }
    return false;
  };
}
