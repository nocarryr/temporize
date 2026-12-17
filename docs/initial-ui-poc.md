# Temporize — Primary Workspace UI

## POC Design and Interaction Specification

### 1. Overall layout

The primary workspace consists of three regions:

1. Entity sidebar: Full-height vertical navigation panel.
2. Detail editor: Upper portion of the main workspace.
3. Dependency graph: Lower portion of the main workspace.

The sidebar occupies the full viewport height. The editor and graph occupy the same horizontal width and are stacked vertically using a flexible column layout.

Both splitters must be resizable:

- Sidebar/main workspace: horizontal resizing.
- Detail editor/dependency graph: vertical resizing.

Initial proportions should be sensible defaults, not fixed dimensions.

See [initial-ui-poc-mockup.html](initial-ui-poc-mockup.html) for a prototype.  It is purely illustrative at this stage; its layout and relationship rendering are not intended to establish the final result.

### 2. Entity sidebar

The sidebar contains one unified list of all existing entities, regardless of type.

Requirements:

- Default sorting is by creation time.
- Additional sorting options may include name and entity type.
- Each entry displays its name, entity type, and useful secondary information.
- Entity types must be visually distinguishable.
- Selecting an entry updates the global selection.
- Selection should scroll the selected entity into view.
- Include search/filter functionality.
- Include an Add Item action.

There must not be separate lists or tabs for different entity types.

### 3. Detail editor

The detail editor displays the currently selected entity.

Its content and controls are determined automatically by the selected entity's type.

Requirements:

- Moment selection displays the Moment editor.
- Duration selection displays the Duration editor.
- Relationship selection displays the Relationship editor.
- Changing the selected entity updates the editor.
- No manual entity-type switching is available when editing an existing entity.

When no entity is selected, the editor displays the appropriate empty/create state.

### 4. Add-item workflow

The Add Item action initiates entity creation.

1. User selects Add Item.
2. User chooses an entity type.
3. The detail editor transitions to the corresponding creation form.
4. User supplies the entity's properties.
5. The new entity is created and becomes the active selection.

Entity type selection is only required during creation.

### 5. Dependency graph

The lower workspace region visualizes the temporal dependency graph.

Requirements:

- Display relevant entities and their relationships.
- Distinguish entity types visually.
- Selecting a graph node updates global selection.
- The corresponding sidebar entry scrolls into view and becomes selected.
- The detail editor updates to the selected entity.
- The selected graph node receives a clear visual highlight.

The graph is a visualization of the underlying dependency model, not an independent source of entity state.

### 6. Shared selection state

Selection must be owned by the primary workspace's parent component or an appropriate shared context provider.

Conceptual state:

- "selectedEntityId"

Both sidebar and graph receive selection state and selection callbacks.

Neither component should maintain an independent authoritative selection state.

The detail editor derives its displayed entity from the shared selection.

This ensures that selection behavior remains consistent regardless of the interaction origin.

### 7. Resizing and responsive behavior

The initial desktop implementation must support independent resizing of:

- Sidebar width.
- Detail editor height.
- Dependency graph height (implicitly adjusted by the editor splitter).

Respect sensible minimum dimensions to prevent either workspace region from becoming unusable.

Mobile behavior can adapt these concepts to a different arrangement later. Desktop is the initial design target.

### 8. Architectural considerations

Keep the following responsibilities distinct:

- Entity inventory and navigation.
- Entity-specific editing.
- Dependency graph visualization.
- Shared workspace selection state.
- Entity creation workflow.

The UI should consume the temporal model rather than implement its own interpretation of temporal relationships.

The graph should eventually support the full range of temporal primitives and constraints, including derived durations, fuzzy bounds, and relationships between moments and durations.

### 9. POC scope

The purpose of this prototype is to validate:

- Workspace layout.
- Entity navigation.
- Shared selection behavior.
- Entity-specific editor presentation.
- Entity creation flow.
- Resizable workspace regions.

It is not intended to establish final graph layout algorithms, temporal constraint solving, or production persistence behavior.
