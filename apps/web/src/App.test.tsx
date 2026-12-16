import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("App", () => {
  it("renders the initial Temporize welcome screen", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("<h1>Temporize</h1>");
    expect(markup).toContain("Convex setup");
  });
});
