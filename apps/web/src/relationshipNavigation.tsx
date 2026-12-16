import { useState, type MouseEvent } from "react";

export function relationshipTarget(kind: "order" | "duration" | "duration-entity" | "bound", ...ids: string[]) {
  return `edit-${kind}-${ids.map((id) => `${id.length}-${encodeURIComponent(id)}`).join("-")}`;
}

export function EditRelationshipLink({ target, label }: { target: string; label: string }) {
  const [unavailable, setUnavailable] = useState(false);

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const form = document.getElementById(target);
    if (!form) {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    const details = form.closest("details");
    if (details) details.open = true;
    form.focus();
    form.scrollIntoView({ block: "center" });
  }

  return <>
    {" "}<a href={`#${encodeURIComponent(target)}`} onClick={navigate} aria-label={label}>Edit</a>
    {unavailable ? <span role="status"> Editing form unavailable; reload the relationship pages.</span> : null}
  </>;
}
