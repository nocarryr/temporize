import { useEffect, useRef } from "react";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { NativeSelect, NativeSelectOption } from "./components/ui/native-select";
import { selectionKey, type WorkspaceItem, type WorkspaceSelection } from "./workspaceModel";

export type WorkspaceSort = "created" | "name" | "type";

export function filterWorkspaceItems(items: readonly WorkspaceItem[], search: string, sort: WorkspaceSort) {
  const query = search.trim().toLocaleLowerCase();
  return items.filter((item) =>
    `${item.name} ${item.typeLabel} ${item.summary}`.toLocaleLowerCase().includes(query),
  ).sort((left, right) => {
    const comparison = sort === "name" ? left.name.localeCompare(right.name)
      : sort === "type" ? left.typeLabel.localeCompare(right.typeLabel)
        : left.createdAt - right.createdAt;
    return comparison || left.key.localeCompare(right.key);
  });
}

export function WorkspaceSidebar({
  items, selected, search, onSearchChange, sort, onSortChange, onSelect, onAdd, complete, pending,
}: {
  items: readonly WorkspaceItem[];
  selected: WorkspaceSelection | null;
  search: string;
  onSearchChange: (value: string) => void;
  sort: WorkspaceSort;
  onSortChange: (value: WorkspaceSort) => void;
  onSelect: (selection: WorkspaceSelection) => void;
  onAdd: () => void;
  complete: boolean;
  pending: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const selectedKey = selected === null ? null : selectionKey(selected);
  const visible = filterWorkspaceItems(items, search, sort);

  useEffect(() => {
    listRef.current?.querySelector('[data-workspace-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedKey, search, sort, items]);

  return (
    <aside className="workspace-sidebar" aria-label="Timeline inventory">
      <header className="workspace-sidebar-header">
        <strong>Items</strong>
        <Button type="button" onClick={onAdd} disabled={pending}>Add item</Button>
      </header>
      <div className="workspace-sidebar-tools">
        <label className="field">
          <span>Search items</span>
          <Input type="search" value={search} onChange={(event) => onSearchChange(event.target.value)} />
        </label>
        <label className="field">
          <span>Sort items</span>
          <NativeSelect className="w-full" value={sort} onChange={(event) => {
            const value = event.target.value;
            if (value === "created" || value === "name" || value === "type") onSortChange(value);
          }}>
            <NativeSelectOption value="created">Creation time</NativeSelectOption>
            <NativeSelectOption value="name">Name</NativeSelectOption>
            <NativeSelectOption value="type">Entity type</NativeSelectOption>
          </NativeSelect>
        </label>
        {!complete ? <p role="status">Loading more items; search and sort cover loaded items only.</p> : null}
      </div>
      <div className="workspace-inventory" ref={listRef}>
        {visible.length === 0 ? (
          <p className="muted">{search.trim() ? "No matching items." : complete ? "No items yet." : "Loading items..."}</p>
        ) : visible.map((item) => (
          <Button type="button" variant="ghost" key={item.key}
            className="workspace-inventory-item"
            data-workspace-selected={item.key === selectedKey}
            aria-pressed={item.key === selectedKey}
            disabled={pending}
            onClick={() => onSelect(item.selection)}>
            <span className="workspace-item-name">{item.name}</span>
            <Badge variant={item.selection.kind === "moment" ? "default"
              : item.selection.kind === "duration" ? "secondary" : "outline"}
              className="workspace-item-type">{item.typeLabel}</Badge>
            {item.selection.kind !== "order" && item.selection.kind !== "duration-relationship" ? (
              <span className="workspace-item-summary">{item.summary}</span>
            ) : null}
          </Button>
        ))}
      </div>
      <p className="workspace-sidebar-note">Reference bounds use their Moment&apos;s creation time for sorting.</p>
    </aside>
  );
}
