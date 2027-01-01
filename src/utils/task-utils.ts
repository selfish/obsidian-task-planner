import { TaskItem, TaskStatus } from "../types";
import { moment, Moment } from "./moment";

export function findTaskDate<T>(task: TaskItem<T>, attribute: string): Moment | null {
  if (!task.attributes) {
    return null;
  }
  const key = attribute.toLowerCase();
  const completion = key === "completed" || key === "completion";
  const fields = Object.entries(task.attributes);
  const read = (name: string) => fields.find(([k]) => k.toLowerCase() === name)?.[1];
  const attr = (completion && task.status === TaskStatus.Canceled ? read("cancelled") : undefined) ?? read(key) ?? (completion ? read(key === "completed" ? "completion" : "completed") : undefined);
  if (attr) {
    const d = moment(`${attr}`);
    return d.isValid() ? d : null;
  }
  return null;
}
