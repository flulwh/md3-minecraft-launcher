// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { MemoryRouter, Route } from "@solidjs/router";
import { deferred } from "../src/lib/deferred";
import { OfficialMore } from "../src/features/OfficialGroup";

afterEach(cleanup);

describe("deferred UI", () => {
  it("loads on first use and stays mounted afterwards", async () => {
    const load = vi.fn(async () => (props: { label: string }) => <p>{props.label}</p>);
    const Lazy = deferred(load);
    const [open, setOpen] = createSignal(false);
    render(() => <Lazy when={open()} label="ready" />);
    expect(load).not.toHaveBeenCalled();
    setOpen(true);
    await screen.findByText("ready");
    setOpen(false);
    expect(screen.getByText("ready")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("mounts the feature catalog only when the fold opens", async () => {
    const { container } = render(() => (
      <MemoryRouter><Route path="*" component={() => <OfficialMore page="home" label="工具" />} /></MemoryRouter>
    ));
    expect(container.querySelector(".official-chip")).toBeNull();
    screen.getByRole("button", { name: /工具/ }).click();
    await vi.waitFor(() => expect(container.querySelector(".official-chip")).not.toBeNull(), { timeout: 20000 });
  }, 30000);
});
