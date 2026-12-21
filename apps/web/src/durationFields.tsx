import type { CalendarDurationComponent, CalendarDurationUnit } from "@temporize/core";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { NativeSelect, NativeSelectOption } from "./components/ui/native-select";

export const durationUnits: readonly CalendarDurationUnit[] = ["years", "months", "weeks", "days"];
export type BoundDraft = { expression: { components: CalendarDurationComponent[] }; inclusive: boolean };
export type BoundsDraft = { minimum?: BoundDraft; maximum?: BoundDraft };
export type DurationDraft = {
  kind: "none" | "exact" | "bounded" | "unresolved";
  components: CalendarDurationComponent[];
  bounds: BoundsDraft;
};

export function BoundsFields({
  bounds,
  onChange,
  disabled,
  suffix = "",
  requireEntry = false,
}: {
  bounds: BoundsDraft;
  onChange: (bounds: BoundsDraft) => void;
  disabled: boolean;
  suffix?: string;
  requireEntry?: boolean;
}) {
  return (
    <fieldset className="duration-bounds" disabled={disabled}>
      <legend>Duration bounds{suffix}</legend>
      {(["minimum", "maximum"] as const).map((key) => {
        const label = key === "minimum" ? "Minimum" : "Maximum";
        const bound = bounds[key];
        const setBound = (next: BoundDraft | undefined) => {
          const updated = { ...bounds };
          if (next) updated[key] = next;
          else delete updated[key];
          onChange(updated);
        };
        return (
          <div key={key}>
            <label>
              <Input
                className="h-4 w-4 min-h-0 shrink-0 p-0"
                type="checkbox"
                checked={bound !== undefined}
                onChange={(event) => setBound(event.target.checked ? {
                  expression: {
                    components: [{ unit: "days", value: requireEntry ? NaN : 1 }],
                  },
                  inclusive: true,
                } : undefined)}
              />
              {label} bound{suffix}
            </label>
            {bound ? (
              <fieldset>
                <legend>{label} components{suffix}</legend>
                {bound.expression.components.map((component, index) => (
                  <div className="duration-component" key={index}>
                    <label className="field">
                      <span>{label} component {index + 1} value{suffix}</span>
                      <Input
                        type="number"
                        step="1"
                        required
                        value={Number.isNaN(component.value) ? "" : component.value}
                        onChange={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          setBound({
                            ...bound,
                            expression: {
                              components: bound.expression.components.map(
                                (item, position) =>
                                  position === index ? { ...item, value } : item,
                              ),
                            },
                          });
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>{label} component {index + 1} unit{suffix}</span>
                      <NativeSelect
                        className="w-full"
                        value={component.unit}
                        onChange={(event) => {
                          const unit = durationUnits.find(
                            (item) => item === event.target.value,
                          );
                          if (unit) setBound({
                            ...bound,
                            expression: {
                              components: bound.expression.components.map(
                                (item, position) =>
                                  position === index ? { ...item, unit } : item,
                              ),
                            },
                          });
                        }}
                      >
                        {durationUnits.map((unit) => (
                          <NativeSelectOption key={unit} value={unit}>
                            {unit}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={bound.expression.components.length === 1}
                      aria-label={`Remove ${key} component ${index + 1}${suffix}`}
                      onClick={() => setBound({
                        ...bound,
                        expression: {
                          components: bound.expression.components.filter(
                            (_, position) => position !== index,
                          ),
                        },
                      })}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  aria-label={`Add ${key} component${suffix}`}
                  onClick={() => setBound({
                    ...bound,
                    expression: {
                      components: [
                        ...bound.expression.components,
                        { unit: "days", value: requireEntry ? NaN : 1 },
                      ],
                    },
                  })}
                >
                  Add component
                </Button>
                <label className="field">
                  <span>{label} boundary{suffix}</span>
                  <NativeSelect
                    className="w-full"
                    value={bound.inclusive ? "inclusive" : "exclusive"}
                    onChange={(event) => setBound({
                      ...bound,
                      inclusive: event.target.value === "inclusive",
                    })}
                  >
                    <NativeSelectOption value="inclusive">Inclusive</NativeSelectOption>
                    <NativeSelectOption value="exclusive">Exclusive</NativeSelectOption>
                  </NativeSelect>
                </label>
              </fieldset>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}

export function ComponentFields({
  components,
  onChange,
  disabled,
}: {
  components: CalendarDurationComponent[];
  onChange: (components: CalendarDurationComponent[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="duration-components">
      {components.map((component, index) => (
        <div className="duration-component" key={index}>
          <label className="field">
            <span>Component {index + 1} value</span>
            <Input
              type="number"
              step="1"
              required
              disabled={disabled}
              value={Number.isNaN(component.value) ? "" : component.value}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                onChange(components.map((item, position) =>
                  position === index ? { ...item, value } : item));
              }}
            />
          </label>
          <label className="field">
            <span>Component {index + 1} unit</span>
            <NativeSelect
              className="w-full"
              value={component.unit}
              disabled={disabled}
              onChange={(event) => {
                const unit = durationUnits.find((item) => item === event.target.value);
                if (unit) onChange(components.map((item, position) =>
                  position === index ? { ...item, unit } : item));
              }}
            >
              {durationUnits.map((unit) => (
                <NativeSelectOption key={unit} value={unit}>{unit}</NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || components.length === 1}
            aria-label={`Remove component ${index + 1}`}
            onClick={() => onChange(
              components.filter((_, position) => position !== index),
            )}
          >
            Remove
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => onChange([...components, { unit: "days", value: 1 }])}
      >
        Add component
      </Button>
    </div>
  );
}

