import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { Button } from "./components/ui/button";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "./components/ui/field";

type GroupChoices = {
  readonly groupIds: ReadonlySet<Id<"groups">>;
  readonly unassigned: boolean;
};

export function WorkspaceGroupFilters({
  groups, available, selected, onChange, disabled,
}: {
  groups: readonly Doc<"groups">[];
  available: GroupChoices;
  selected: GroupChoices;
  onChange: (selection: GroupChoices) => void;
  disabled: boolean;
}) {
  const activeCount = selected.groupIds.size + Number(selected.unassigned);
  const represented = groups.filter((group) => available.groupIds.has(group._id));

  function toggleGroup(id: Id<"groups">) {
    const groupIds = new Set(selected.groupIds);
    if (groupIds.has(id)) groupIds.delete(id);
    else groupIds.add(id);
    onChange({ ...selected, groupIds });
  }

  return (
    <div className="workspace-group-filters">
      <FieldSet className="gap-2">
        <FieldLegend variant="label">Show groups</FieldLegend>
        <FieldGroup className="gap-2">
          {represented.map((group) => (
            <Field key={group._id} orientation="horizontal">
              <FieldLabel>
                <input type="checkbox" checked={selected.groupIds.has(group._id)}
                  disabled={disabled} onChange={() => toggleGroup(group._id)} />
                {group.name}
              </FieldLabel>
            </Field>
          ))}
          {available.unassigned ? (
            <Field orientation="horizontal">
              <FieldLabel>
                <input type="checkbox" checked={selected.unassigned}
                  disabled={disabled}
                  onChange={(event) => onChange({ ...selected, unassigned: event.target.checked })} />
                Unassigned
              </FieldLabel>
            </Field>
          ) : null}
        </FieldGroup>
      </FieldSet>
      {represented.length === 0 && !available.unassigned ? (
        <p className="muted">No groups are represented in this timeline.</p>
      ) : null}
      <Button type="button" variant="ghost" size="sm"
        disabled={disabled || activeCount === 0}
        onClick={() => onChange({ groupIds: new Set(), unassigned: false })}>
        Clear filters
      </Button>
    </div>
  );
}
