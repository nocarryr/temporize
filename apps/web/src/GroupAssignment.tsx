import { useMutation } from "convex/react";
import { useEffect, useId, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Field, FieldLabel } from "./components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "./components/ui/native-select";
import { useProjectGroups } from "./useProjectGroups";
import "./Group.css";

export type GroupAssignmentSelection =
  | { kind: "moment"; id: Id<"moments"> }
  | { kind: "duration"; id: Id<"durations"> };

export type GroupAssignmentProps = {
  projectId: Id<"projects">;
  selection: GroupAssignmentSelection;
  currentGroupId?: Id<"groups"> | undefined;
  onPendingChange?: (pending: boolean) => void;
};

export function GroupAssignment({
  projectId,
  selection,
  currentGroupId,
  onPendingChange,
}: GroupAssignmentProps) {
  const fieldId = useId();
  const [selectedGroupId, setSelectedGroupId] = useState<Id<"groups"> | null>(
    currentGroupId ?? null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { results, status } = useProjectGroups(projectId);
  const assignMoment = useMutation(api.groups.assignMoment);
  const assignDuration = useMutation(api.groups.assignDuration);

  useEffect(() => {
    setSelectedGroupId(currentGroupId ?? null);
  }, [currentGroupId, selection.id, selection.kind]);

  async function assign(groupId: Id<"groups"> | null) {
    setError(null);
    setPending(true);
    onPendingChange?.(true);
    try {
      if (selection.kind === "moment") {
        await assignMoment({
          projectId,
          momentId: selection.id,
          groupId,
        });
      } else {
        await assignDuration({
          projectId,
          durationId: selection.id,
          groupId,
        });
      }
      setSelectedGroupId(groupId);
    } catch (cause) {
      console.error("Group assignment failed:", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "We couldn't update the group assignment. Please try again.",
      );
    } finally {
      setPending(false);
      onPendingChange?.(false);
    }
  }

  const currentGroupUnavailable =
    selectedGroupId !== null &&
    !results.some((group) => group._id === selectedGroupId);

  return (
    <div className="group-assignment">
      <Field data-disabled={pending}>
        <FieldLabel htmlFor={fieldId}>
          Group for {selection.kind}
        </FieldLabel>
        <NativeSelect
          id={fieldId}
          value={selectedGroupId ?? ""}
          disabled={
            pending ||
            status === "LoadingFirstPage" ||
            (results.length === 0 && selectedGroupId === null)
          }
          onChange={(event) => {
            const value = event.target.value;
            if (value === "") {
              void assign(null);
              return;
            }
            const group = results.find((item) => item._id === value);
            if (group !== undefined) {
              void assign(group._id);
            }
          }}
        >
          <NativeSelectOption value="">Unassigned</NativeSelectOption>
          {currentGroupUnavailable ? (
            <NativeSelectOption value={selectedGroupId ?? ""}>
              Current group
            </NativeSelectOption>
          ) : null}
          {results.map((group) => (
            <NativeSelectOption key={group._id} value={group._id}>
              {group.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <div className="group-assignment-status" aria-live="polite">
        {status === "LoadingFirstPage" ? (
          <span>Loading groups...</span>
        ) : pending ? (
          <span>Updating group...</span>
        ) : null}
      </div>
      {error ? (
        <p className="error-message group-message" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
