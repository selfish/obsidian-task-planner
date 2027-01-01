import * as React from "react";
import { fireEvent, render } from "@testing-library/react";
import type { TFile } from "obsidian";
import type { TaskItem } from "../../src/types/task";
import { PlannerAttention } from "../../src/ui/planner-attention";
const note = { path: "Trip.md" } as TFile;
const make = (attention?: TaskItem<TFile>["attention"], subtasks?: TaskItem<TFile>[]) => ({ attention, subtasks, file: { file: note, isInFolder: () => false } }) as TaskItem<TFile>;
const conflict = make({ duplicate: "due" });
function setup(tasks: TaskItem<TFile>[], loaded = tasks.length > 0) {
  const resolve = jest.fn(),
    review = jest.fn();
  const draw = (items: TaskItem<TFile>[], initialLoadComplete = true) => <PlannerAttention initialLoadComplete={initialLoadComplete} tasks={items} ignoredFolders={["Archive"]} onResolve={resolve} onReview={review} />;
  const view = render(draw(tasks, loaded));
  return { resolve, review, root: view.container, rerender: (items: TaskItem<TFile>[]) => view.rerender(draw(items)) };
}
it("shows the initial guide once, persists after dismissal, then clears on actual repair", () => {
  const s = setup([]);
  expect(s.root.firstChild).toBeNull();
  s.rerender([make(undefined, [conflict]), conflict, make("date")]);
  expect(s.resolve).toHaveBeenCalledWith(new Set([note]), true);
  expect(s.root.textContent).toContain("2 tasks");
  s.rerender([conflict, make("date")]);
  expect(s.resolve).toHaveBeenCalledTimes(1);
  expect(s.root.textContent).toContain("due date");
  fireEvent.click(s.root.querySelector("button")!);
  expect(s.resolve).toHaveBeenLastCalledWith(new Set([note]), false);
  s.rerender([make("date")]);
  expect(s.root.textContent).toContain("completion");
  fireEvent.click(s.root.querySelector("button")!);
  expect(s.review).toHaveBeenCalledTimes(1);
  s.rerender([make()]);
  expect(s.root.firstChild).toBeNull();
});
it("keeps new conflicts visible without stealing focus mid-session", () => {
  const s = setup([make()]);
  s.rerender([conflict, make({ duplicate: "id" })]);
  expect(s.root.textContent).toContain("2 tasks");
  expect(s.resolve).not.toHaveBeenCalled();
});
it("excludes ignored folders and notes, even when displayed", () => {
  const s = setup([
    { ...conflict, file: { ...conflict.file, shouldIgnore: () => true } },
    { ...conflict, file: { ...conflict.file, isInFolder: () => true } },
  ]);
  expect(s.root.firstChild).toBeNull();
  expect(s.resolve).not.toHaveBeenCalled();
});
it.each(["mixed", "priority", "date"] as const)("keeps %s warnings advisory", (kind) => {
  const s = setup([make(kind)]);
  expect(s.root.textContent).toContain("Tasks may miss");
  expect(s.resolve).not.toHaveBeenCalled();
});
it("does not interrupt an empty vault when sync brings its first task", () => {
  const s = setup([], true);
  s.rerender([conflict]);
  expect(s.root.querySelector(".tp-blocker")).not.toBeNull();
  expect(s.resolve).not.toHaveBeenCalled();
});
