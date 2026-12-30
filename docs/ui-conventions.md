# UI conventions

Use the shared components in `apps/web/src/components/ui` for recurring controls.
These are local shadcn/Radix components; adapt existing primitives rather than
creating parallel button or input styles.

## Actions

- Use `Button`'s `default` variant for primary actions, `outline` or `ghost`
  for secondary actions, and `destructive` for destructive actions.
- Use the existing `size` variants for compact controls and `icon` sizes for
  icon-only buttons. Keep visible action labels where they help recognition.
  Icon-only controls must have an accessible name that identifies their action
  and, when needed, the affected item.
- Use `lucide-react` for meaningful action icons. Set `aria-hidden="true"` on
  decorative icons and `data-icon="inline-start"` or `"inline-end"` for icons in
  text buttons. Let `Button` provide icon sizing and spacing.
- Use the `moment`, `duration`, and `relationship` badge variants for workspace
  entity types. Moments have the strongest visual emphasis, followed by
  Durations; relationships and reference bounds are quieter. Graph node borders
  use stronger duration and relationship accents for visibility, adjusted for
  contrast in dark mode, without changing badge colors.
- Preserve visible keyboard focus and disabled states. Pending actions must not
  be submitted repeatedly.

## Forms and surfaces

- Compose labels and controls with `FieldGroup`, `Field`, `FieldLabel`, `Input`,
  and `NativeSelect` where practical. Associate every control with a label,
  including controls whose label is visually hidden. Use `aria-invalid` and
  `FieldError` for field-specific validation when applicable.
- Reuse semantic color tokens in `apps/web/src/styles/ui.css` for text, surfaces,
  borders, and interaction states. Check light and dark modes together.
- Keep workspace controls compact. The shell can use more generous spacing
  without adopting a separate visual language. Specialized graph and editor
  controls can retain layouts suited to their purpose.
- In workspace editors, keep fields at readable widths and group related inputs.
  Put the primary save or create action first, Cancel next, and destructive
  actions apart from them. Identify saved summaries when editing a draft.
- Present ordered duration values as compact value/unit rows. Number multiple
  steps and make their application order clear; do not offer removal of the
  sole remaining step.
