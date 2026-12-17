import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditRelationshipLink, relationshipTarget } from "./relationshipNavigation";

const state = vi.hoisted(() => ({ value: false }));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useState: () => [state.value, (value: boolean) => { state.value = value; }],
}));

function link(tree: ReactNode): ReactElement<Record<string, unknown>> {
  if (!isValidElement<{ children: ReactNode[] }>(tree)) throw new Error("Missing link container");
  const anchor = tree.props.children.find((child) =>
    isValidElement(child) && child.type === "a");
  if (!isValidElement<Record<string, unknown>>(anchor)) throw new Error("Missing link");
  return anchor;
}

describe("relationship navigation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    state.value = false;
  });

  it("opens all collapsed ancestor editors and moves focus to the form", () => {
    const outer = { open: false, parentElement: null };
    const details = { open: false, parentElement: { closest: vi.fn(() => outer) } };
    const form = { closest: vi.fn(() => details), focus: vi.fn(), scrollIntoView: vi.fn() };
    const getElementById = vi.fn(() => form);
    vi.stubGlobal("document", { getElementById });
    const target = relationshipTarget("bound", "moment", "assertion /1");
    const onNavigate = vi.fn();
    const anchor = link(EditRelationshipLink({ target, label: "Edit bound", onNavigate }));
    expect(anchor.props.href).toBe(`#${encodeURIComponent(target)}`);
    const preventDefault = vi.fn();
    (anchor.props.onClick as (event: unknown) => void)({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(getElementById).toHaveBeenCalledWith(target);
    expect(details.open).toBe(true);
    expect(outer.open).toBe(true);
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(form.focus).toHaveBeenCalled();
    expect(form.scrollIntoView).toHaveBeenCalled();
  });

  it("reports an unavailable form rather than silently navigating", () => {
    vi.stubGlobal("document", { getElementById: () => null });
    const onNavigate = vi.fn();
    const props = { target: "gone", label: "Edit relationship", onNavigate };
    const anchor = link(EditRelationshipLink(props));
    (anchor.props.onClick as (event: unknown) => void)({ preventDefault() {} });
    expect(onNavigate).not.toHaveBeenCalled();
    const tree = EditRelationshipLink(props);
    if (!isValidElement<{ children: ReactNode[] }>(tree)) throw new Error("Missing link container");
    const status = tree.props.children.find((child) =>
      isValidElement<{ role?: string }>(child) && child.props.role === "status");
    expect(status).toBeDefined();
  });
});
