export type CalendarDurationUnit = "years" | "months" | "weeks" | "days";

export interface CalendarDurationComponent {
  readonly unit: CalendarDurationUnit;
  readonly value: number;
}

export interface CalendarDurationExpression {
  readonly components: readonly CalendarDurationComponent[];
}
