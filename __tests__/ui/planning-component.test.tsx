import * as React from "react";
import { fireEvent, render } from "@testing-library/react";
import { App, TFile } from "obsidian";
import moment from "moment";

import { TaskIndex } from "../../src/core";
import { UndoManager } from "../../src/core/operations/undo-manager";
import { UndoableFileOperations } from "../../src/core/operations/undoable-file-ops";
import { CustomHorizon, DEFAULT_SETTINGS } from "../../src/settings/types";
import { Consts } from "../../src/types/constants";
import { PlanningComponent, matchesPriority, matchesPriorityTree } from "../../src/ui/planning-component";
import { TodoSubtasksContainer } from "../../src/ui/task-subtasks-container";
import { TaskItem, TaskStatus, getTaskId } from "../../src/types/task";

jest.mock("../../src/ui/markdown-text", () => ({ MarkdownText: ({ text }: { text: string }) => <span>{text}</span> }));

const task = (priority?: string) =>
  ({
    status: TaskStatus.Todo,
    text: "Task",
    file: { id: "tasks" },
    attributes: priority ? { priority } : {},
  }) as TaskItem<TFile>;

describe("priority filtering", () => {
  it("shows every task when the filter is reset", () => {
    expect(matchesPriority(task("high"), "all")).toBe(true);
    expect(matchesPriority(task(), "all")).toBe(true);
  });

  it("matches priority and legacy importance fields case-insensitively", () => {
    expect(matchesPriority(task("HIGH"), "high")).toBe(true);
    expect(matchesPriority({ ...task(), attributes: { importance: "HIGH" } }, "high")).toBe(true);
    expect(matchesPriority(task("medium"), "high")).toBe(false);
  });

  it("includes the canonical Tasks highest value in the critical filter", () => {
    expect(matchesPriority(task("highest"), "critical")).toBe(true);
    expect(matchesPriority(task("critical"), "critical")).toBe(true);
  });

  it("hides unprioritized tasks when a priority is selected", () => {
    expect(matchesPriority(task(), "low")).toBe(false);
  });

  it("keeps the ancestor path to a matching nested task", () => {
    const parent = { ...task("low"), subtasks: [{ ...task("medium"), subtasks: [task("high")] }] };

    expect(matchesPriorityTree(parent, "high")).toBe(true);
    expect(matchesPriorityTree(parent, "critical")).toBe(false);
  });

  it("does not retain a parent for a matching child promoted to its own horizon", () => {
    const child = { ...task("high"), text: "Dated child", line: 1 };
    const parent = { ...task("low"), text: "Parent", line: 0, subtasks: [child] };

    expect(matchesPriorityTree(parent, "high", new Set([getTaskId(child)]))).toBe(false);
    expect(matchesPriorityTree(child, "high", new Set([getTaskId(child)]))).toBe(true);
  });

  it("removes nonmatching nested tasks while retaining a matching descendant path", () => {
    const nested = { ...task("low"), subtasks: [task("high")] };
    const { container } = render(
      <TodoSubtasksContainer
        subtasks={[task("low"), nested]}
        deps={{
          app: {} as App,
          settings: DEFAULT_SETTINGS,
          logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
          taskFilter: (item) => matchesPriorityTree(item, "high"),
        }}
      />
    );

    expect(container.querySelector(".count")).toHaveTextContent("0/1");
  });
});

function renderPlanner(tasks: TaskItem<TFile>[] = [], customHorizons: CustomHorizon[] = []) {
  const frame = document.createElement("iframe");
  document.body.appendChild(frame);
  const ownerDocument = frame.contentDocument!;
  const ownerWindow = frame.contentWindow!;
  const taskIndex = {
    tasks,
    onUpdateEvent: { listen: jest.fn(() => jest.fn()) },
  } as unknown as TaskIndex<TFile>;
  const undoManager = {
    canUndo: jest.fn(() => true),
    popForUndo: jest.fn(() => null),
  } as unknown as UndoManager;
  const app = {
    metadataCache: { getFileCache: jest.fn(), on: jest.fn(), offref: jest.fn() },
    loadLocalStorage: jest.fn(() => null),
    saveLocalStorage: jest.fn(),
  } as unknown as App;
  const settings = {
    ...DEFAULT_SETTINGS,
    customHorizons,
    undo: { ...DEFAULT_SETTINGS.undo, showUndoToast: false },
  };

  const result = render(
    <PlanningComponent
      deps={{
        logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
        taskIndex,
        undoManager,
      }}
      settings={settings}
      app={app}
    />,
    { container: ownerDocument.body }
  );

  return { ...result, frame, ownerDocument, ownerWindow, undoManager, app };
}

describe("board due dates", () => {
  const originalLocale = moment.locale();
  afterEach(() => {
    moment.locale(originalLocale);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([Consts.TaskItemDragType, Consts.TaskGroupDragType])("passes ASCII local dates to the writer for %s", (type) => {
    jest.useFakeTimers().setSystemTime(new Date(2028, 0, 7, 12));
    moment.locale("ar");
    expect(moment().format("YYYY-MM-DD")).toBe("٢٠٢٨-٠١-٠٧");
    const move = jest.spyOn(UndoableFileOperations.prototype, "combinedMoveWithUndo").mockResolvedValue(undefined);
    const item = { ...task(), file: { id: "test.md", file: new TFile() } } as TaskItem<TFile>;
    const { container } = renderPlanner(
      [item],
      [
        { label: "Plain", date: "2028-02-01", position: "end" },
        { label: "Tagged", date: "2028-02-29", position: "end", tag: "trip" },
      ]
    );
    fireEvent.click(container.querySelector('[aria-label="Hide empty horizons"]')!);
    const dataTransfer = { getData: (key: string) => (key === type ? getTaskId(item) : "") };
    for (const title of ["Todo", "Plain", "Tagged"]) {
      const column = Array.from(container.querySelectorAll(".column")).find((c) => c.querySelector(".title")?.textContent === title);
      fireEvent.drop(column!.querySelector(":scope > .content")!, { dataTransfer });
    }
    expect(move.mock.calls.map(([, key, value, tag]) => [key, value, tag])).toEqual([
      ["due", "2028-01-07", undefined],
      ["due", "2028-02-01", undefined],
      ["due", "2028-02-29", "trip"],
    ]);
    expect(moment().format("YYYY-MM-DD")).toBe("٢٠٢٨-٠١-٠٧");
  });
});

describe("PlanningComponent priority control", () => {
  it("persists the selected priority and can reset to all", () => {
    const { container, app } = renderPlanner();
    const select = container.querySelector('select[aria-label="Filter by priority"]')!;

    fireEvent.change(select, { target: { value: "high" } });
    expect(select).toHaveValue("high");
    expect(app.saveLocalStorage).toHaveBeenLastCalledWith("TaskPlanner.PlanningSettings", expect.stringContaining('"priorityFilter":"high"'));

    fireEvent.change(select, { target: { value: "all" } });
    expect(select).toHaveValue("all");
  });
});

describe("PlanningComponent window ownership", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("scopes undo to key events inside the popped-out board", () => {
    const { container, ownerDocument, undoManager } = renderPlanner();
    const board = container.querySelector(".board")!;

    fireEvent.keyDown(ownerDocument.body, { key: "z", ctrlKey: true });
    expect(undoManager.canUndo).not.toHaveBeenCalled();

    const event = new ownerDocument.defaultView!.KeyboardEvent("keydown", {
      key: "z",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    board.dispatchEvent(event);

    expect(undoManager.canUndo).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("uses the live future section and its owning window after mode transitions", () => {
    const { container, ownerWindow } = renderPlanner();
    const initialFutureSection = container.querySelector(".future-section")!;
    const setIntervalSpy = jest.spyOn(ownerWindow, "setInterval").mockReturnValue(123);
    const clearIntervalSpy = jest.spyOn(ownerWindow, "clearInterval").mockImplementation(() => undefined);
    const mainWindowSetIntervalSpy = jest.spyOn(window, "setInterval");

    fireEvent.click(container.querySelector('button[aria-label="Today focus"]')!);
    expect(container.querySelector(".future-section")).toBeNull();
    fireEvent.click(container.querySelector('button[aria-label="Today focus"]')!);

    const currentFutureSection = container.querySelector(".future-section") as HTMLDivElement;
    expect(currentFutureSection).not.toBe(initialFutureSection);
    jest.spyOn(currentFutureSection, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 1000,
      top: 0,
      bottom: 100,
      width: 1000,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    currentFutureSection.dispatchEvent(new MouseEvent("dragover", { clientX: 10, bubbles: true }));
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(mainWindowSetIntervalSpy).not.toHaveBeenCalled();

    fireEvent.drop(currentFutureSection);
    expect(clearIntervalSpy).toHaveBeenCalledWith(123);
  });
});
