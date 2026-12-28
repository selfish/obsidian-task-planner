import { FileAdapter } from "./file-adapter";

export enum TaskStatus {
  AttentionRequired = 0,
  Todo = 1,
  InProgress = 2,
  Delegated = 3,
  Complete = 4,
  Canceled = 5,
}

export interface TaskItem<TFile> {
  status: TaskStatus;
  text: string;
  file: FileAdapter<TFile>;
  folderType?: string;
  attributes?: Record<string, string | boolean>;
  tags?: string[];
  line?: number;
  /** Derived from recognized fields, before collapsing duplicate keys. Never persisted. */
  attention?: { duplicate: string } | "date" | "priority" | "mixed";
  sourceLine?: string;
  sourceLineCount?: number;
  subtasks?: TaskItem<TFile>[];
}

export function editsPaused(task: TaskItem<unknown>): boolean {
  return typeof task.attention === "object";
}

export function getTaskId<T>(task: TaskItem<T>): string {
  const stableText = task.text
    .replace(/#(?!\d+\b)[\p{L}\p{N}_/-]+/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return `${task.file.id}-${task.line ?? 0}-${stableText}`;
}
