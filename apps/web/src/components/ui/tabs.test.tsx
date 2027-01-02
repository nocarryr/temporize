// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

afterEach(cleanup);

it("forwards vertical orientation to the accessible tab list", () => {
  render(
    <Tabs orientation="vertical" defaultValue="one">
      <TabsList>
        <TabsTrigger value="one">One</TabsTrigger>
        <TabsTrigger value="two">Two</TabsTrigger>
      </TabsList>
    </Tabs>,
  );
  expect(screen.getByRole("tablist").getAttribute("aria-orientation")).toBe("vertical");
});
