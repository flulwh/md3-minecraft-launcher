// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { createResource, type Component } from "solid-js";
import { pageSource, StablePage } from "../src/motion/StablePage";

afterEach(cleanup);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Page() {
  const [data] = createResource(() => new Promise<string>(() => undefined));
  return <main>shell {data() ?? "local"}</main>;
}

describe("stable page loading", () => {
  it("keeps the page mounted while a query inside it is pending", async () => {
    const source = pageSource(async () => Page);
    render(() => <StablePage source={source} fallback={() => <p>pending</p>} error={() => null} />);
    expect(screen.queryByText("pending")).toBeNull();
    await screen.findByText(/shell local/);
    await wait(200);
    expect(screen.queryByText("pending")).toBeNull();
  });

  it("shows the placeholder only for slow loads and offers retry", async () => {
    let fail!: (e: Error) => void;
    let attempt = 0;
    const source = pageSource(() => (attempt++ ? Promise.resolve<Component>(Page) : new Promise<Component>((_, reject) => { fail = reject; })));
    render(() => <StablePage source={source} fallback={() => <p>pending</p>} error={(_, retry) => <button onClick={retry}>retry</button>} />);
    await screen.findByText("pending");
    fail(new Error("offline"));
    (await screen.findByText("retry")).click();
    await screen.findByText(/shell local/);
  });
});
