import { setIcon, type TFile } from "obsidian";

import * as React from "react";

import type { TaskItem } from "../types/task";

interface Props {
  initialLoadComplete: boolean;
  tasks: TaskItem<TFile>[];
  ignoredFolders: string[];
  onResolve: (files: ReadonlySet<TFile>, automatic: boolean) => void;
  onReview: () => void;
}

// Count the original tree once, independent of searches, promoted children and hidden columns.
function inspect(tasks: Props["tasks"], ignoredFolders: string[]) {
  const affected = new Set<TFile>();
  const keys = new Set<string>();
  const hints = new Set<string>();
  let paused = 0,
    warnings = 0;
  function visit(items: Props["tasks"]) {
    for (const { file, attention, subtasks } of items) {
      if (subtasks) visit(subtasks);
      if (!attention || file.shouldIgnore?.() || ignoredFolders.some((folder) => file.isInFolder(folder))) continue;
      if (typeof attention === "object") {
        paused++;
        keys.add(attention.duplicate);
        affected.add(file.file);
      } else {
        warnings++;
        hints.add(attention);
      }
    }
  }
  visit(tasks);
  const field = keys.size === 1 && keys.has("due") ? "due date" : keys.size === 1 && keys.has("priority") ? "priority" : "field";
  const risk = hints.size === 1 && hints.has("date") ? "older completion dates" : hints.size === 1 && hints.has("priority") ? "older priority values" : "some fields";
  return { paused, warnings, affected, field, risk };
}

export function PlannerAttention({ initialLoadComplete, tasks, ignoredFolders, onResolve, onReview }: Props) {
  const { paused, warnings, affected, field, risk } = React.useMemo(() => inspect(tasks, ignoredFolders), [tasks, ignoredFolders]);
  const enteredRef = React.useRef(false);
  React.useEffect(() => {
    // Never open over an in-progress session because of typing, sync or a restore.
    if (enteredRef.current || !initialLoadComplete) return;
    enteredRef.current = true;
    if (affected.size) onResolve(affected, true);
  }, [initialLoadComplete, affected, onResolve]);
  const n = paused || warnings;
  if (!n) return null;
  const count = `${n} task${n === 1 ? "" : "s"}`;
  return (
    <div className={`tp-attention ${paused ? "tp-blocker" : "tp-advice"}`}>
      <span
        aria-hidden="true"
        ref={(node) => {
          if (node) setIcon(node, paused ? "lock-keyhole" : "info");
        }}
      />
      <div role="status">
        <strong>{paused ? `Edits paused on ${count}` : `Tasks may miss ${risk} on ${count}`}</strong>
        {paused ? <div>Choose which {field} to keep. Other tasks still work.</div> : null}
      </div>
      <button type="button" className={paused ? "mod-cta" : ""} onClick={() => (paused ? onResolve(affected, false) : onReview())}>
        {paused ? `Resolve ${paused === 1 ? "conflict" : "conflicts"}` : "Review fields"}
      </button>
    </div>
  );
}
