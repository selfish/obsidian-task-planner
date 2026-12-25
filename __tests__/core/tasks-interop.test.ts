import { ToggleTaskCommand } from "../../src/commands/toggle-task";
import { ToggleOngoingTaskCommand } from "../../src/commands/toggle-ongoing";
import { TaskStatus } from "../../src/types/task";
import { DATE_OPTIONS_WEEK } from "../../src/utils/date-utils";
import type { Editor, MarkdownView } from "obsidian";
import { LineParser } from "../../src/core/parsers/line-parser";
import { StatusOperations } from "../../src/core/operations/status-operations";
import { DEFAULT_SETTINGS, parseTaskPlannerSettings } from "../../src/settings/types";
import { currentDueDate, editDueDate } from "../../src/editor/due-date-edit";
import { findTaskDate } from "../../src/utils/task-utils";

const emoji = { ...DEFAULT_SETTINGS, taskFormat: "emoji" as const };
const parser = new LineParser(emoji);
const ops = new StatusOperations(emoji);
const due = "2028-02-29";
it("edits the real symbol, not protected examples, and keeps the block reference last", () => {
  const prefix = "Task `📅 2020-01-01` [[Page|⏫]] [owner:: 📅 2025-02-01] \\📅 2020-01-01";
  const line = `${prefix} 📅  2026-01-30 ^note`;
  expect(currentDueDate(line, emoji)).toBe("2026-01-30");
  expect(editDueDate(line, due, emoji)).toBe(`${prefix} 📅  ${due} ^note`);
  expect(parser.updateAttribute(line, "priority", "highest")).toBe(`${prefix} 📅  2026-01-30 🔺 ^note`);
  expect(parser.updateAttribute(line, "due", undefined)).toBe(`${prefix} ^note`);
});
it("reads all shared field types and converts shortcuts without touching native metadata", () => {
  const line = "- [ ] Item 🆔 abc123 ⛔ def456,ghi789 🔺 🔁 every day 🏁 delete ➕ 2026-07-20 🛫 2026-07-21 ⏳ 2026-07-22 📅 2026-07-23 ❌ 2026-07-24 ✅ 2026-07-25";
  expect(ops.toTask(line, 0).task?.attributes).toEqual({
    id: "abc123",
    dependsOn: "def456,ghi789",
    priority: "highest",
    repeat: "every day",
    onCompletion: "delete",
    created: "2026-07-20",
    start: "2026-07-21",
    scheduled: "2026-07-22",
    due: "2026-07-23",
    cancelled: "2026-07-24",
    completion: "2026-07-25",
  });
  expect(ops.convertAttributes(line)).toBe(line);
  expect(ops.convertAttributes("Buy @critical")).toBe("Buy 🔺");
  expect(ops.convertAttributes("Buy @highest")).toBe("Buy 🔺");
  expect(ops.convertAttributes("Buy (due:: 2028-02-29) @high")).toBe("Buy (due:: 2028-02-29) [priority:: high]");
  expect(ops.convertAttributes("Buy ⏫ @low")).toBe("Buy 🔽");
});
it("supports legacy and custom settings without load-time mutation", () => {
  const old = { version: 4, completedDateAttribute: "completed", extension: true };
  const settings = parseTaskPlannerSettings(old);
  expect(settings).toMatchObject({ completedDateAttribute: "completed", extension: true, taskFormat: "dataview" });
  expect(parseTaskPlannerSettings(settings)).toEqual(settings);
  expect(old).not.toHaveProperty("taskFormat");
  expect(parseTaskPlannerSettings({ completedDateAttribute: "finished" }).completedDateAttribute).toBe("finished");
  expect(DEFAULT_SETTINGS.completedDateAttribute).toBe("completion");
  for (const field of ["(completed:: 2028-02-29)", "[completion:: 2028-02-29]", "✅ 2028-02-29"]) {
    const task = ops.toTask(`- [x] Buy ${field}`, 0).task!;
    expect(findTaskDate(task, "completion")?.format("YYYY-MM-DD")).toBe(due);
    expect(findTaskDate(task, "completed")?.format("YYYY-MM-DD")).toBe(due);
  }
});

it("aligns editor checkmarks, reopening and cancellation without invoking recurrence", () => {
  const original = "- [ ] Buy 🆔 ab12 🔁 every day ⏫ ^note";
  const completed = ops.setCheckmark(original, "x");
  expect(completed).toMatch(/⏫ ✅ \d{4}-\d\d-\d\d \^note$/);
  expect(ops.setCheckmark(completed, " ")).toBe(original);
  expect(ops.setCheckmark(completed, "-")).toBe(completed.replace("[x]", "[-]").replace("✅", "❌"));
  expect(ops.setCheckmark("- [x] Task (completed:: 2026-08-12)", "-")).toContain("(cancelled::");
  expect(() => ops.setCheckmark("- [ ] Task 📅 2026-08-12 [due:: 2026-08-13]", "x")).toThrow();
});

it("does not introduce a parallel custom completion field, and rejects conflicts", () => {
  const original = "Task [completion:: 2024-01-01]";
  expect(ops.statusDate(original, TaskStatus.Complete, "finished", due)).toBe(`Task [completion:: ${due}]`);
  expect(ops.statusDate("Task [cancelled:: 2024-01-01]", TaskStatus.Complete, "completion", due)).toBe(`Task [completion:: ${due}]`);
  expect(() => ops.statusDate(original + " [finished:: 2024-02-02]", TaskStatus.Complete, "finished", due)).toThrow();
  expect(() => ops.statusDate(original + " ❌ 2026-04-01", TaskStatus.Todo, "completion", undefined)).toThrow();
  const cancelled = ops.toTask("- [-] Buy ❌ " + due, 0).task!;
  expect(findTaskDate(cancelled, "completion")?.format("YYYY-MM-DD")).toBe(due);
});
it("refuses ambiguous editor toggles and emits ASCII menu dates", () => {
  const editor = { getCursor: () => ({ line: 0 }), getLine: () => "- [ ] Task [due:: 2026-04-01] 📅 2026-04-02", setLine: jest.fn() };
  for (const command of [new ToggleTaskCommand(ops), new ToggleOngoingTaskCommand(ops)]) command.editorCallback(editor as unknown as Editor, {} as MarkdownView);
  expect(editor.setLine).not.toHaveBeenCalled();
  expect(DATE_OPTIONS_WEEK[1].getDate(1)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
