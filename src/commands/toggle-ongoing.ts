import { Command, Editor, MarkdownFileInfo, MarkdownView } from "obsidian";

import { StatusOperations } from "../core";
import { showErrorNotice } from "../lib/user-notice";
import { TaskStatus } from "../types";

export class ToggleOngoingTaskCommand implements Command {
  id = "toggle-ongoing-task";
  name = "Mark task as ongoing / unchecked";
  icon = "clock";

  constructor(private lineOperations: StatusOperations) {}

  editorCallback(editor: Editor, _ctx: MarkdownView | MarkdownFileInfo): void {
    const lineNumber = editor.getCursor("from").line;
    let line = editor.getLine(lineNumber);
    const task = this.lineOperations.toTask(line, lineNumber);

    if (task.isTask && task.task) {
      const newCheckmark = task.task.status === TaskStatus.InProgress ? " " : ">";
      try {
        line = this.lineOperations.setCheckmark(line, newCheckmark);
      } catch {
        showErrorNotice("Check conflicting dates or duplicate fields before changing status.");
        return;
      }
      editor.setLine(lineNumber, line);
    }
  }
}
