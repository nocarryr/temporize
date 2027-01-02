import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { PlusIcon, SlidersHorizontalIcon } from "lucide-react";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components/ui/collapsible";
import { Field, FieldGroup, FieldLabel } from "./components/ui/field";
import { Input } from "./components/ui/input";
import { NativeSelect, NativeSelectOption } from "./components/ui/native-select";
import { Separator } from "./components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs";
import { selectionKey, type WorkspaceItem, type WorkspaceSelection } from "./workspaceModel";
import { compareSidebarChronological } from "./workspaceOrdering";

export type WorkspaceSort = "created" | "name" | "type" | "chronology";

export function filterWorkspaceItems(items: readonly WorkspaceItem[], search: string, sort: WorkspaceSort) {
  const query = search.trim().toLocaleLowerCase();
  return items.filter((item) =>
    `${item.name} ${item.typeLabel} ${item.summary}`.toLocaleLowerCase().includes(query),
  ).sort((left, right) => {
    const comparison = sort === "chronology" ? compareSidebarChronological(
        left.sidebarChronologicalDate, left.key,
        right.sidebarChronologicalDate, right.key,
      )
      : sort === "name" ? left.name.localeCompare(right.name)
      : sort === "type" ? left.typeLabel.localeCompare(right.typeLabel)
        : left.createdAt - right.createdAt;
    return sort === "chronology" ? comparison : comparison || left.key.localeCompare(right.key);
  });
}

export function WorkspaceSidebar({
  items, selected, search, onSearchChange, sort, onSortChange, onSelect, onAdd, complete, pending,
  groupControls, groupFiltered = false,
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
  groupControls?: ReactNode;
  groupFiltered?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsTab, setToolsTab] = useState("search-sort");
  const selectedKey = selected === null ? null : selectionKey(selected);
  const visible = filterWorkspaceItems(items, search, sort);

  useEffect(() => {
    listRef.current?.querySelector('[data-workspace-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedKey, search, sort, items]);

  return (
    <aside className="workspace-sidebar" aria-label="Timeline inventory">
      <Collapsible open={toolsOpen} onOpenChange={setToolsOpen}>
        <header className="workspace-sidebar-header">
          <strong>Items</strong>
          <div className="workspace-sidebar-actions">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant={toolsOpen || groupFiltered ? "default" : "outline"}
                size="icon"
                aria-label="Search, sort, and filter options"
                aria-description={groupFiltered ? "Group filters active" : undefined}
                aria-expanded={toolsOpen}
              >
                <SlidersHorizontalIcon aria-hidden="true" data-icon="inline-start" />
              </Button>
            </CollapsibleTrigger>
            <Button type="button" onClick={onAdd} disabled={pending}>
              <PlusIcon aria-hidden="true" data-icon="inline-start" />
              Add item
            </Button>
          </div>
        </header>
        <CollapsibleContent>
          <div className="workspace-sidebar-tools">
            <Tabs value={toolsTab} onValueChange={setToolsTab}>
              <TabsList aria-label="Inventory options" className="w-full">
                <TabsTrigger value="search-sort">Search &amp; sort</TabsTrigger>
                {groupControls ? (
                  <TabsTrigger value="groups" aria-label={groupFiltered ? "Groups, filters active" : undefined}>
                    Groups
                    {groupFiltered ? (
                      <span className="size-1.5 rounded-full bg-foreground" aria-hidden="true" />
                    ) : null}
                  </TabsTrigger>
                ) : null}
              </TabsList>
              <TabsContent value="search-sort" className="workspace-search-sort">
                <FieldGroup className="gap-2">
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor="workspace-sidebar-search">Search<span className="sr-only"> items</span></FieldLabel>
                    <Input
                      id="workspace-sidebar-search"
                      type="search"
                      value={search}
                      onChange={(event) => onSearchChange(event.target.value)}
                    />
                  </Field>
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor="workspace-sidebar-sort">Sort<span className="sr-only"> items</span></FieldLabel>
                    <NativeSelect
                      id="workspace-sidebar-sort"
                      className="w-full"
                      value={sort}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === "created" || value === "name" ||
                            value === "type" || value === "chronology") {
                          onSortChange(value);
                        }
                      }}
                    >
                      <NativeSelectOption value="created">Creation time</NativeSelectOption>
                      <NativeSelectOption value="chronology">Chronology</NativeSelectOption>
                      <NativeSelectOption value="name">Name</NativeSelectOption>
                      <NativeSelectOption value="type">Entity type</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                </FieldGroup>
              </TabsContent>
              {groupControls ? <TabsContent value="groups">{groupControls}</TabsContent> : null}
            </Tabs>
          </div>
        </CollapsibleContent>
      </Collapsible>
      {!complete ? (
        <p className="workspace-sidebar-warning" role="status">
          Loading workspace items; results will appear when loading completes.
        </p>
      ) : null}
      <div className="workspace-inventory" ref={listRef}>
        {visible.length === 0 ? (
          <p className="muted">{search.trim() ? "No matching items."
            : !complete ? "Loading items..."
              : groupFiltered ? "No items match the selected groups." : "No items yet."}</p>
        ) : visible.map((item, index) => (
          <Fragment key={item.key}>
            {index > 0 && <Separator />}
            <Button type="button" variant="ghost"
              className="workspace-inventory-item"
              data-workspace-selected={item.key === selectedKey}
              aria-pressed={item.key === selectedKey}
              disabled={pending}
              onClick={() => onSelect(item.selection)}>
              <span className="workspace-item-name">{item.name}</span>
              <Badge variant={item.selection.kind === "moment" ? "moment"
                : item.selection.kind === "duration" ? "duration" : "relationship"}
                className="workspace-item-type">{item.typeLabel}</Badge>
              {item.selection.kind !== "order" && item.selection.kind !== "duration-relationship" ? (
                <span className="workspace-item-summary">{item.summary}</span>
              ) : null}
            </Button>
          </Fragment>
        ))}
      </div>
      {sort === "created" ? (
        <p className="workspace-sidebar-note">
          Reference bounds use their Moment&apos;s creation time for Creation time sorting.
        </p>
      ) : null}
    </aside>
  );
}
