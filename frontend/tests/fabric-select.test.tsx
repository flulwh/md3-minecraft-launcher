// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MenuItem, Select } from "../src/ui/fabric-select";

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Fabric Select compatibility wrapper", () => {
  it("opens on mousedown and returns the original numeric value", async () => {
    const onChange = vi.fn();
    render(() => (
      <Select value={1} onChange={onChange} inputProps={{ "aria-label": "Numeric choice" }}>
        <MenuItem value={1}>One</MenuItem>
        <MenuItem value={2} disabled>Unavailable</MenuItem>
        <MenuItem value={3}>Three</MenuItem>
      </Select>
    ));

    const trigger = screen.getByRole("combobox", { name: "Numeric choice" });
    fireEvent.mouseDown(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await Promise.resolve();
    expect(document.body.querySelector("[data-portal]")).toBeTruthy();

    const disabled = screen.getByRole("option", { name: "Unavailable" });
    expect(disabled.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(disabled);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("option", { name: "Three" }));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0][0].target.value).toBe(3);
    expect(onChange.mock.calls[0][1]).toBe(3);
  });

  it("keeps MenuItem as a clickable menuitem outside Select", () => {
    const onClick = vi.fn();
    render(() => <div role="menu"><MenuItem onClick={onClick}>Run action</MenuItem></div>);
    fireEvent.click(screen.getByRole("menuitem", { name: "Run action" }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
