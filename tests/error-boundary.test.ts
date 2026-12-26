import { createElement } from "react";
import { expect, it } from "vitest";
import { decodeStatuses } from "../src/backend/api";
import { ErrorBoundary } from "../src/core/ErrorBoundary";
import { messageOf } from "../src/core/error";

it("keeps showing a failure until its parent renders other children", () => {
  const children = createElement("p");
  const props = { children, fallback: messageOf };
  const boundary = new ErrorBoundary(props);
  expect(boundary.render()).toBe(children);
  boundary.state = {
    ...boundary.state,
    ...ErrorBoundary.getDerivedStateFromError(new Error("Example failure")),
  };
  expect(ErrorBoundary.getDerivedStateFromProps(props, boundary.state)).toBeNull();
  expect(boundary.render()).toBe("Example failure");
  const retried = { ...props, children: createElement("p") };
  expect(ErrorBoundary.getDerivedStateFromProps(retried, boundary.state)).toEqual({
    children: retried.children,
    failure: undefined,
  });
});

it("accepts only a configuration status it can show", () => {
  const differences = [{ what: "alice, group", kept: "admin", now: "owner" }];
  const copy = { version: "0123", keptAt: 1, reason: "Example reason", differences };
  const status = {
    status: "conflict",
    conflicts: [copy, { ...copy, differences: undefined }],
    notExported: ["Example: option"],
    error: "Example failure",
  };
  expect(decodeStatuses({ environment: status })).toEqual({ environment: status });
  for (const value of [
    null,
    [],
    { a: null },
    { a: { ...status, status: "new" } },
    { a: { status: "modified" } },
    { a: { ...status, conflicts: ["0123"] } },
  ])
    expect(() => decodeStatuses(value)).toThrow("Invalid configuration status.");
});
