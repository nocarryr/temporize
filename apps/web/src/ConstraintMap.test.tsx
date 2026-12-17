import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { ConstraintMap } from "./ConstraintMap";
import { EditRelationshipLink } from "./relationshipNavigation";

const moment = (id: string, specifications: unknown[] = []) => ({
  _id: id, entityId: id, name: id.toUpperCase(), specifications,
}) as Doc<"moments">;
const order = (subject: string, reference: string) => ({
  _id: "order", subjectEntityId: subject, referenceEntityId: reference, relation: "after",
}) as Doc<"momentConstraints">;
const edge = (id: string, start: string, end: string, duration = "d") => ({
  _id: id, constraintId: id, startEntityId: start, endEntityId: end, durationEntityId: duration,
}) as Doc<"durationConstraints">;
const duration = {
  _id: "d", entityId: "d", name: "Delay", components: [{ unit: "days", value: 1 }],
} as Doc<"durations">;
const reference = (id: string, inclusive: boolean) => ({
  kind: "reference", reference: { kind: "moment", id }, inclusive,
});
const props = () => ({
  moments: [moment("a", [{
    id: "bound", kind: "bounded", provenance: { kind: "authored" },
    range: { minimum: reference("b", false), maximum: reference("c", true) },
  }]), moment("b")],
  orders: [order("a", "b")],
  durations: [duration],
  durationConstraints: [edge("ab", "a", "b")],
  momentStatus: "Exhausted", orderStatus: "Exhausted", durationStatus: "Exhausted",
  durationConstraintStatus: "Exhausted", selectedEntityId: "a", onSelectMoment: vi.fn(),
  selectedRelationship: null, onSelectRelationship: vi.fn(),
});

describe("ConstraintMap", () => {
  it("renders typed directed relations, reference bounds, and missing references", () => {
    const markup = renderToStaticMarkup(<ConstraintMap {...props()} />);
    expect(markup).toContain("Order:");
    expect(markup).toContain(">Highlight</button>");
    expect(markup).toContain('class="map-relation-controls"');
    expect(markup).toContain('aria-label="Edit Duration relationship');
    expect(markup).toContain("is after →");
    expect(markup).toContain("<strong>Duration:</strong>");
    expect(markup).toContain("→ ");
    expect(markup).toContain("Duration: Delay</span>");
    expect(markup).toContain(">A</button>");
    expect(markup).not.toContain(">A (a)</button>");
    expect(markup).toContain('aria-label="Edit Duration Delay"');
    expect(markup).toContain('href="#edit-duration-entity-1-d"');
    expect(markup).toContain("Authored minimum bound:");
    expect(markup).toContain("(exclusive)");
    expect(markup).toContain("Authored maximum bound:");
    expect(markup).toContain("Moment missing (c)");
    expect(markup).toContain("(inclusive)");
    expect(markup).toContain('aria-label="Edit Moment A"');
    expect(markup).toContain('href="#edit-moment-1-a"');
    expect(markup).not.toContain('aria-label="Edit Moment C (c)"');
  });

  it("does not offer an entity editor for missing or invalid Durations", () => {
    const invalid = renderToStaticMarkup(<ConstraintMap {...props()}
      durations={[{ ...duration, unresolved: true }]} />);
    expect(invalid).toContain("Duration: Delay</span>");
    expect(invalid).toContain("(invalid specification)");
    expect(invalid).not.toContain('aria-label="Edit Duration Delay"');
    const missing = renderToStaticMarkup(<ConstraintMap {...props()} durations={[]} />);
    expect(missing).toContain("Duration: missing (d)");
    expect(missing).not.toContain('aria-label="Edit Duration Delay"');
  });

  it("shows identifiers only when loaded entity names collide", () => {
    const input = {
      ...props(),
      moments: [{ ...moment("a"), name: "Same" }, { ...moment("b"), name: "Same" }],
      durations: [duration, { ...duration, _id: "other" as Doc<"durations">["_id"], entityId: "other" }],
    };
    const markup = renderToStaticMarkup(<ConstraintMap {...input} />);
    expect(markup).toContain(">Same (a)</button>");
    expect(markup).toContain(">Same (b)</button>");
    expect(markup).toContain("Duration: Delay (d)");
  });

  it("distinguishes identical relationships without losing their separate targets", () => {
    const input = {
      ...props(),
      durationConstraints: [edge("first", "a", "b"), edge("second", "a", "b")],
    };
    const markup = renderToStaticMarkup(<ConstraintMap {...input} />);
    expect(markup).toContain('aria-label="Select Duration relationship A + Delay = B (first)"');
    expect(markup).toContain('aria-label="Select Duration relationship A + Delay = B (second)"');
    expect(markup).toContain('href="#edit-duration-5-first"');
    expect(markup).toContain('href="#edit-duration-6-second"');
  });

  it("distinguishes incomplete pages from missing references by type", () => {
    const input = {
      ...props(), momentStatus: "LoadingMore", orderStatus: "CanLoadMore",
      durationStatus: "LoadingFirstPage", durationConstraintStatus: "CanLoadMore",
      durationConstraints: [edge("missing", "unknown", "a", "unknown-duration")],
    };
    const markup = renderToStaticMarkup(<ConstraintMap {...input} />);
    expect(markup).toContain("Incomplete pages: Moments, Moment relationships, Durations, Duration relationships");
    expect(markup).toContain("Moment not loaded (or missing) (unknown)");
    expect(markup).toContain("Duration: not loaded (or missing) (unknown-duration)");
    expect(markup).not.toContain("Moment missing (c)");

    const complete = renderToStaticMarkup(<ConstraintMap {...input}
      momentStatus="Exhausted" durationStatus="Exhausted" />);
    expect(complete).toContain("Moment missing (unknown)");
    expect(complete).toContain("Duration: missing (unknown-duration)");
  });

  it("warns about loaded Duration dependency cycles without calling them contradictions", () => {
    const input = { ...props(), moments: [moment("a"), moment("b"), moment("c")],
      durationConstraints: [edge("ab", "a", "b"), edge("ba", "b", "a"), edge("ac", "a", "c")] };
    const markup = renderToStaticMarkup(<ConstraintMap {...input} />);
    expect(markup).toContain("Dependency cycle warning");
    expect(markup).toContain("not necessarily contradictions");
    expect(markup).toContain("Order relationships are not included");
    expect(markup).toContain("Duration relationship A + Delay = B");
    expect(markup).toContain('aria-label="Edit cyclic Duration relationship B + Delay = A"');
    expect(markup).not.toContain('aria-label="Edit cyclic Duration relationship A + Delay = C"');
    expect(renderToStaticMarkup(<ConstraintMap {...props()}
      moments={[moment("a"), moment("b")]} />)).not.toContain("Dependency cycle warning");
    expect(renderToStaticMarkup(<ConstraintMap {...props()}
      durationConstraints={[edge("self", "a", "a")]} />)).toContain("Dependency cycle warning");
  });

  it("finds bound-only and mixed structural cycles, but excludes order relationships", () => {
    const bounded = (referenceId: string) => [{
      id: "bound", kind: "bounded", provenance: { kind: "authored" },
      range: { minimum: reference(referenceId, true) },
    }];
    const common = { ...props(), moments: [moment("a", bounded("b")), moment("b", bounded("a"))],
      durationConstraints: [] };
    const boundCycle = renderToStaticMarkup(<ConstraintMap {...common} />);
    expect(boundCycle).toContain("Dependency cycle warning");
    expect(boundCycle).toContain("structural dependencies, not necessarily");
    expect(boundCycle).toContain('aria-label="Edit cyclic minimum bound for Moment A"');
    expect(boundCycle).toContain('aria-label="Edit cyclic minimum bound for Moment B"');
    const mixed = renderToStaticMarkup(<ConstraintMap {...common}
      moments={[moment("a", bounded("b")), moment("b")]}
      durationConstraints={[edge("ab", "a", "b")]} />);
    expect(mixed).toContain("Dependency cycle warning");
    const orderOnly = renderToStaticMarkup(<ConstraintMap {...common}
      moments={[moment("a", bounded("b")), moment("b")]}
      orders={[order("a", "b"), { ...order("b", "a"), _id: "other" as Doc<"momentConstraints">["_id"] }]} />);
    expect(orderOnly).not.toContain("Dependency cycle warning");
  });

  it("selects relation endpoints and reflects the selection supplied by the workspace", () => {
    const input = props();
    const tree = ConstraintMap(input);
    type ButtonProps = { children?: ReactNode; "aria-label"?: string; onClick?: () => void };
    function buttons(node: ReactNode): ButtonProps[] {
      return Children.toArray(node).flatMap((child) => {
        if (!isValidElement<ButtonProps>(child)) return [];
        return [
          ...(child.type === "button" ? [child.props] : []),
          ...buttons(child.props.children),
        ];
      });
    }
    const endpoint = buttons(tree).find((button) => button["aria-label"] === "Select Moment B");
    expect(endpoint).toBeDefined();
    endpoint?.onClick?.();
    expect(input.onSelectMoment).toHaveBeenCalledWith("b");
    function editLinks(node: ReactNode): { label?: string; onNavigate?: () => void }[] {
      return Children.toArray(node).flatMap((child) => {
        if (!isValidElement<{ children?: ReactNode; label?: string; onNavigate?: () => void }>(child)) return [];
        return [
          ...(child.type === EditRelationshipLink ? [child.props] : []),
          ...editLinks(child.props.children),
        ];
      });
    }
    const edit = editLinks(tree).find((link) => link.label === "Edit Moment B");
    expect(edit).toBeDefined();
    edit?.onNavigate?.();
    expect(input.onSelectMoment).toHaveBeenCalledTimes(2);
    const updated = renderToStaticMarkup(<ConstraintMap {...input} selectedEntityId="b" />);
    expect(updated).toMatch(/aria-pressed="true" aria-label="Select Moment B"/);
    expect(updated).toMatch(/aria-pressed="false" aria-label="Select Moment A"/);
  });

  it("selects typed records independently, including duplicate identifiers, and clears selection", () => {
    const input = {
      ...props(),
      orders: [{ ...order("a", "b"), constraintId: "same" }],
      durationConstraints: [edge("order", "a", "b")],
    };
    type ButtonProps = { children?: ReactNode; "aria-label"?: string; onClick?: () => void };
    function buttons(node: ReactNode): ButtonProps[] {
      return Children.toArray(node).flatMap((child) => {
        if (!isValidElement<ButtonProps>(child)) return [];
        return [...(child.type === "button" ? [child.props] : []), ...buttons(child.props.children)];
      });
    }
    const initial = buttons(ConstraintMap(input));
    initial.find((button) => button["aria-label"] ===
      "Select Moment relationship A is after B")?.onClick?.();
    expect(input.onSelectRelationship).toHaveBeenLastCalledWith({ kind: "order", id: "order" });
    initial.find((button) => button["aria-label"] ===
      "Select Duration relationship A + Delay = B")?.onClick?.();
    expect(input.onSelectRelationship).toHaveBeenLastCalledWith({ kind: "duration", id: "order" });

    const selected = { kind: "duration" as const, id: "order" as Doc<"durationConstraints">["_id"] };
    const markup = renderToStaticMarkup(<ConstraintMap {...input} selectedRelationship={selected} />);
    expect(markup).toMatch(/aria-pressed="true" aria-label="Select Duration relationship A \+ Delay = B/);
    expect(markup).toMatch(/aria-pressed="false" aria-label="Select Moment relationship A is after B/);
    const clear = buttons(ConstraintMap({ ...input, selectedRelationship: selected }))
      .find((button) => button.children === "Clear relationship selection");
    clear?.onClick?.();
    expect(input.onSelectRelationship).toHaveBeenLastCalledWith(null);
  });

  it("selects each reference bound side by owner record and assertion without changing Moment selection", () => {
    const input = props();
    type ButtonProps = { children?: ReactNode; "aria-label"?: string; onClick?: () => void };
    function buttons(node: ReactNode): ButtonProps[] {
      return Children.toArray(node).flatMap((child) => {
        if (!isValidElement<ButtonProps>(child)) return [];
        return [...(child.type === "button" ? [child.props] : []), ...buttons(child.props.children)];
      });
    }
    const choices = buttons(ConstraintMap(input));
    choices.find((button) => button["aria-label"] ===
      "Select minimum bound for Moment A")?.onClick?.();
    expect(input.onSelectRelationship).toHaveBeenLastCalledWith({
      kind: "bound", momentId: "a", assertionId: "bound", side: "minimum",
    });
    choices.find((button) => button["aria-label"] ===
      "Select maximum bound for Moment A")?.onClick?.();
    expect(input.onSelectRelationship).toHaveBeenLastCalledWith({
      kind: "bound", momentId: "a", assertionId: "bound", side: "maximum",
    });
    expect(input.onSelectMoment).not.toHaveBeenCalled();
    const selection = {
      kind: "bound" as const, momentId: "a" as Doc<"moments">["_id"], assertionId: "bound",
      side: "maximum" as const,
    };
    const markup = renderToStaticMarkup(<ConstraintMap {...input} selectedRelationship={selection} />);
    expect(markup).toContain('aria-pressed="false" aria-label="Select minimum bound');
    expect(markup).toContain('aria-pressed="true" aria-label="Select maximum bound');
    expect(markup).toContain('aria-label="Edit maximum bound for Moment A"');
    expect(markup).toContain("Moment missing (c)");
  });
});
