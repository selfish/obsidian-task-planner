import { App } from "obsidian";
import { OnboardingModal } from "../../src/ui/onboarding-modal";
import { DEFAULT_SETTINGS } from "../../src/settings/types";
import { moment, taskDate } from "../../src/utils/moment";
function setup(overrides = {}) {
  const vault = { getAbstractFileByPath: jest.fn(), create: jest.fn().mockResolvedValue({}) };
  const finish = jest.fn();
  const modal = new OnboardingModal({ vault } as unknown as App, { ...DEFAULT_SETTINGS, ...overrides }, finish);
  modal.close = jest.fn(() => modal.onClose());
  modal.onOpen();
  const root = modal.contentEl;
  document.body.replaceChildren(root);
  const click = (selector: string) => root.querySelector<HTMLElement>(selector)!.click();
  return { vault, finish, modal, root, click };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
it("teaches scheduling in a reversible sandbox on one screen", () => {
  const s = setup({ dueDateAttribute: "deadline" });
  expect(s.root.textContent).not.toMatch(/check compatibility/i);
  const read = () => s.root.querySelector("code")!.textContent;
  expect(s.root.querySelector("input")!.checked).toBe(false);
  expect(read()).toContain(`[deadline:: ${taskDate(moment())}]`);
  s.click(".tp-tools button");
  expect(read()).toContain(taskDate(moment().add(1, "day")));
  expect(s.root.querySelector(".tp-lane:last-child .tp-card")).toBeTruthy();
  s.click(".tp-tools button");
  expect(read()).toContain(taskDate(moment()));
  expect(s.vault.create).not.toHaveBeenCalled();
  expect(s.finish).not.toHaveBeenCalled();
});
it.each([
  [".onboarding-secondary-btn", "skip"],
  [".mod-cta", "board"],
])("direct path %s never creates files", (control, action) => {
  const s = setup();
  const button = s.root.querySelector<HTMLElement>(control)!;
  button.click();
  button.click();
  expect(s.finish).toHaveBeenCalledWith(action);
  expect(s.finish).toHaveBeenCalledTimes(1);
  expect(s.modal.close).toHaveBeenCalledTimes(1);
  expect(s.vault.create).not.toHaveBeenCalled();
});
it.each(["dataview", "emoji"])("writes samples once with the selected %s format only after opt-in", async (taskFormat) => {
  const s = setup({ taskFormat });
  s.click("input");
  s.click("input");
  expect(s.root.textContent).toContain("Open planning board");
  s.click("input");
  expect(s.vault.create).not.toHaveBeenCalled();
  s.click(".mod-cta");
  s.click(".mod-cta");
  s.click(".onboarding-secondary-btn");
  await flush();
  expect(s.vault.create).toHaveBeenCalledTimes(1);
  const [path, text] = s.vault.create.mock.calls[0];
  expect(path).toBe("Task Planner Examples.md");
  expect(text.match(/- \[ \]/g)).toHaveLength(4);
  expect(text).toContain(taskDate(moment()));
  expect(text).toContain(taskDate(moment().add(1, "day")));
  expect(text).toContain(taskFormat === "emoji" ? "⏫" : "[priority:: high]");
  expect(s.finish).toHaveBeenCalledWith("board");
});
it.each(["existing", "failed"])("leaves an %s sample note alone and allows recovery", async (cause) => {
  const s = setup();
  if (cause === "existing") s.vault.getAbstractFileByPath.mockReturnValue({});
  else s.vault.create.mockRejectedValue(new Error());
  s.click("input");
  s.click(".mod-cta");
  await flush();
  expect(s.vault.create).toHaveBeenCalledTimes(cause === "existing" ? 0 : 1);
  expect(s.finish).not.toHaveBeenCalled();
  expect(s.root.querySelector("[role=alert]")!.textContent).toContain("Could not");
  s.click("input");
  s.click(".mod-cta");
  expect(s.finish).toHaveBeenCalledWith("board");
});
it("does not reopen the board if dismissed during creation", async () => {
  const s = setup();
  s.click("input");
  s.click(".mod-cta");
  s.modal.onClose();
  await flush();
  expect(s.finish).not.toHaveBeenCalled();
});
it("accepts only local demo drags and mirrors the real scheduling result without writing", () => {
  const s = setup();
  const tomorrow = s.root.querySelector(".tp-lane:last-child")!;
  const drop = () => tomorrow.dispatchEvent(new Event("drop", { cancelable: true }));
  expect(drop()).toBe(true);
  const card = s.root.querySelector(".tp-card")!;
  card.dispatchEvent(new Event("dragstart"));
  expect(tomorrow.dispatchEvent(new Event("dragover", { cancelable: true }))).toBe(false);
  expect(drop()).toBe(false);
  card.dispatchEvent(new Event("dragend"));
  expect(tomorrow.contains(card)).toBe(true);
  expect(s.root.querySelector("code")?.textContent).toContain(taskDate(moment().add(1, "day")));
  expect(s.vault.create).not.toHaveBeenCalled();
});
