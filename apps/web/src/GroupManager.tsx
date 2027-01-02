import { useMutation } from "convex/react";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "./components/ui/field";
import { Input } from "./components/ui/input";
import { useProjectGroups } from "./useProjectGroups";
import "./Group.css";

export type GroupManagerProps = {
  projectId: Id<"projects">;
  headingVisuallyHidden?: boolean;
  onPendingChange?: (pending: boolean) => void;
};

type Group = {
  _id: Id<"groups">;
  name: string;
};

export function GroupManager({ projectId, headingVisuallyHidden = false, onPendingChange }: GroupManagerProps) {
  const [newGroupName, setNewGroupName] = useState("");
  const [groupNames, setGroupNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { results, status } = useProjectGroups(projectId);
  const createGroup = useMutation(api.groups.create);
  const renameGroup = useMutation(api.groups.rename);
  const removeGroup = useMutation(api.groups.remove);

  async function runAction(
    action: () => Promise<unknown>,
    onSuccess?: () => void,
  ): Promise<boolean> {
    setError(null);
    setPending(true);
    onPendingChange?.(true);
    try {
      await action();
      onSuccess?.();
      return true;
    } catch (cause) {
      console.error("Group request failed:", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "We couldn't complete the request. Please try again.",
      );
      return false;
    } finally {
      setPending(false);
      onPendingChange?.(false);
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newGroupName.trim();
    if (name.length === 0) {
      setError("Group name cannot be empty.");
      return;
    }
    await runAction(
      () => createGroup({ projectId, name }),
      () => setNewGroupName(""),
    );
  }

  return (
    <section className="group-manager" aria-labelledby="groups-heading">
      <div className="group-manager-heading">
        <div>
          <h3 id="groups-heading" className={headingVisuallyHidden ? "visually-hidden" : undefined}>
            Project groups
          </h3>
          <p className="muted">
            Reuse groups to organize moments and durations across timelines.
          </p>
        </div>
      </div>
      <form
        onSubmit={(event) => {
          void handleCreate(event);
        }}
      >
        <FieldGroup className="group-create">
          <Field data-disabled={pending}>
            <FieldLabel className="visually-hidden" htmlFor="new-group-name">
              Group name
            </FieldLabel>
            <Input
              id="new-group-name"
              name="groupName"
              type="text"
              value={newGroupName}
              onChange={(event) => setNewGroupName(event.target.value)}
              placeholder="Name a new group"
              maxLength={100}
              required
              disabled={pending}
            />
          </Field>
          <Button
            size="sm"
            type="submit"
            disabled={pending || newGroupName.trim().length === 0}
          >
            <PlusIcon data-icon="inline-start" aria-hidden="true" />
            {pending ? "Working..." : "Create group"}
          </Button>
        </FieldGroup>
      </form>
      {error ? (
        <p className="error-message group-message" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="group-list" aria-live="polite">
        {status === "LoadingFirstPage" ? (
          <li className="empty-state">Loading groups...</li>
        ) : results.length === 0 ? (
          <li className="empty-state">
            No groups yet. Create one when you need to organize project items.
          </li>
        ) : (
          results.map((group: Group) => {
            const groupName = groupNames[group._id] ?? group.name;
            const inputId = `group-name-${group._id}`;
            return (
              <li className="group-item" key={group._id}>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const name = groupName.trim();
                    if (name.length === 0) {
                      setError("Group name cannot be empty.");
                      return;
                    }
                    void runAction(
                      () =>
                        renameGroup({
                          projectId,
                          groupId: group._id,
                          name,
                        }),
                      () =>
                        setGroupNames((current) => {
                          const next = { ...current };
                          delete next[group._id];
                          return next;
                        }),
                    );
                  }}
                >
                  <FieldGroup className="group-row">
                    <Field data-disabled={pending}>
                      <FieldLabel
                        className="visually-hidden"
                        htmlFor={inputId}
                      >
                        Rename {group.name}
                      </FieldLabel>
                      <Input
                        id={inputId}
                        name="groupName"
                        type="text"
                        value={groupName}
                        onChange={(event) =>
                          setGroupNames((current) => ({
                            ...current,
                            [group._id]: event.target.value,
                          }))
                        }
                        maxLength={100}
                        required
                        disabled={pending}
                      />
                    </Field>
                    <Button
                      variant="outline"
                      size="sm"
                      type="submit"
                      aria-label={`Rename ${group.name}`}
                      disabled={pending || groupName.trim().length === 0}
                    >
                      <PencilIcon
                        data-icon="inline-start"
                        aria-hidden="true"
                      />
                      {pending ? "Working..." : "Rename"}
                    </Button>
                    <DeleteGroupDialog
                      group={group}
                      pending={pending}
                      error={error}
                      onOpen={() => setError(null)}
                      onDelete={() =>
                        runAction(() =>
                          removeGroup({
                            projectId,
                            groupId: group._id,
                          }),
                        )
                      }
                    />
                  </FieldGroup>
                </form>
              </li>
            );
          })
        )}
      </ul>
      {status === "LoadingMore" ? (
        <p className="group-loading" aria-live="polite">
          Loading more groups...
        </p>
      ) : null}
    </section>
  );
}

function DeleteGroupDialog({
  group,
  pending,
  error,
  onOpen,
  onDelete,
}: {
  group: Group;
  pending: boolean;
  error: string | null;
  onOpen: () => void;
  onDelete: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!pending) {
          if (nextOpen) onOpen();
          setOpen(nextOpen);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="destructive"
          size="sm"
          type="button"
          aria-label={`Delete ${group.name}`}
          disabled={pending}
        >
          <Trash2Icon data-icon="inline-start" aria-hidden="true" />
          Delete
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete {group.name}?</DialogTitle>
          <DialogDescription>
            This permanently removes the group and clears its assignments.
            Moments and Durations will not be deleted.
          </DialogDescription>
        </DialogHeader>
        {error ? <p className="error-message group-message" role="alert">{error}</p> : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" type="button" disabled={pending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            type="button"
            disabled={pending}
            onClick={() => {
              void onDelete().then((succeeded) => {
                if (succeeded) {
                  setOpen(false);
                }
              });
            }}
          >
            {pending ? "Deleting..." : "Delete group"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
