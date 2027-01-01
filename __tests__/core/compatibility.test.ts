import { FileTaskParser } from "../../src/core/parsers/file-task-parser";
import { previewNote } from "../../src/core/services/task-migration";
import { DEFAULT_SETTINGS } from "../../src/settings/types";
const conflict = "- [ ] Bus [due:: 2026-12-28] 📅 2026-12-29";
const settings = { ...DEFAULT_SETTINGS, completedDateAttribute: "completed" };
const parse = (text: string) => new FileTaskParser(settings).parseMdFile({ file: {}, name: "Day.md", id: "Day", path: "Day.md", getContent: async () => text, setContent: jest.fn(), isInFolder: () => false });
const resolve = (text: string, choices = {}) => previewNote(text, "resolve", { settings, choices, stats: { tasks: 0, inline: 0, emoji: 0 } });
it("identifies repeated semantic fields, including nested, mixed syntax and legacy aliases", async () => {
  const tasks = await parse([conflict, "  - [x] Trip ✅ 2026-11-23 [completed:: 2026-11-22]", "- [ ] Bus 🔺 [priority:: high]"].join("\n"));
  expect(tasks.map((x) => x.attention)).toEqual([{ duplicate: "due" }, { duplicate: "priority" }]);
  expect(tasks[0].subtasks?.[0].attention).toEqual({ duplicate: "completion" });
});
it.each([
  ["[completed:: 2026-12-12]", "date"],
  ["[priority:: critical]", "priority"],
  ["📅 2026-11-01 [priority:: low]", "mixed"],
  ["[completion:: 2026-12-12]", undefined],
  ["📅 2026-12-20 🔺", undefined],
  ["[due:: 2026-11-01] `📅 2026-12-01`", undefined],
  ["[[[completed:: 2026-12-12]]]", undefined],
  ["@critical", undefined],
  ["", undefined],
])("distinguishes report risks from preferences: %s", async (text, hint) => {
  expect((await parse(`- [x] Trip ${text}`))[0].attention).toEqual(hint);
});
it.each([`---\n${conflict}\n---`, `---\ntask-planner-ignore: true\n---\n${conflict}`, `<!--\n${conflict}\n-->`, `%%\n${conflict}\n%%`, `~~~\n${conflict}\n~~~`, conflict + " [ignore:: true]"])("never prompts for or auto-repairs excluded content: %s", async (text) => {
  expect((await parse(text)).some((x) => x.attention)).toBe(false);
  expect(resolve(text).skipped).toEqual([]);
});
it("resumes conflict detection after either HTML comment terminator", async () => {
  const text = ["<!--", conflict, "--!>", conflict, "<!--", conflict, "-->", conflict].join("\n");
  expect((await parse(text)).filter((x) => x.attention)).toHaveLength(2);
  expect(resolve(text).skipped.map((x) => x.line)).toEqual([4, 8]);
});
it("keeps other fields and never offers an edit on unsafe lines or fabricated choices", () => {
  const text = ["- [ ] Trip [priority:: critical] 🔽", "- [x] Rail [completed:: 2026-10-03]", "    " + conflict, "- [ ] No [due:: 2026-02-31] 📅 2026-04-01"].join("\r\n");
  const plan = resolve(text, { 1: "critical", 3: "2026-12-28", 4: "2026-04-01" });
  expect(plan.after).toBe(text.replace(" 🔽", ""));
  expect(plan.skipped.map((x) => x.line)).toEqual([3, 4]);
  expect(resolve(text, { 1: "high" }).after).toBe(text);
});
