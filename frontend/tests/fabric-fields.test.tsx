// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { InputAdornment, InputBase, TextField } from "../src/ui/fabric-fields";

vi.mock("../src/ui/fabric-select", () => ({
  Select: (props: any) => <select id={props.id} value={props.value} {...props.inputProps} onChange={(event) => props.onChange?.(event, event.currentTarget.value)}>{props.children}</select>,
}));
afterEach(cleanup);

describe("Fabric input compatibility", () => {
  it("forwards real input events and values on every keystroke", () => {
    const changed = vi.fn();
    let native: HTMLInputElement | undefined;
    render(() => <InputBase inputRef={(element: HTMLInputElement) => { native = element; }} onChange={changed}
      inputProps={{ "aria-label": "命令搜索", role: "combobox", "aria-controls": "results" }} />);
    const input = screen.getByRole("combobox", { name: "命令搜索" });
    expect(native).toBe(input);
    fireEvent.input(input, { target: { value: "hello" } });
    expect(changed).toHaveBeenCalledOnce();
    expect(changed.mock.calls[0][0].target).toBe(input);
    expect(changed.mock.calls[0][1]).toBe("hello");
    expect(input.getAttribute("aria-controls")).toBe("results");
  });

  it("keeps controlled values, label, validation and row count reactive", () => {
    const [value, setValue] = createSignal("first");
    const [error, setError] = createSignal(false);
    render(() => <TextField label="参数" multiline rows={4} value={value()} onChange={(_event: Event, next: string) => setValue(next)}
      error={error()} helperText="每行一条" inputProps={{ maxLength: 32 }} />);
    const input = screen.getByRole("textbox", { name: "参数" }) as HTMLTextAreaElement;
    expect(input.tagName).toBe("TEXTAREA");
    expect(input.rows).toBe(4);
    expect(input.value).toBe("first");
    setValue("external");
    expect(input.value).toBe("external");
    fireEvent.input(input, { target: { value: "typed" } });
    expect(value()).toBe("typed");
    setError(true);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const helper = screen.getByText("每行一条");
    expect(input.getAttribute("aria-describedby")).toBe(helper.id);
    expect(helper.classList.contains("field__error")).toBe(true);
    expect(input.maxLength).toBe(32);
  });

  it("supports autofocus, defaultValue and reactive adornments", () => {
    const [show, setShow] = createSignal(false);
    render(() => <TextField label="市场" autoFocus defaultValue="fabric" InputProps={{
      startAdornment: <InputAdornment position="start">搜索</InputAdornment>,
      get endAdornment() { return show() ? <InputAdornment position="end">前往</InputAdornment> : undefined; },
    }} />);
    const input = screen.getByRole("textbox", { name: "市场" }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("fabric");
    expect(screen.getByText("搜索")).toBeTruthy();
    expect(screen.queryByText("前往")).toBeNull();
    setShow(true);
    expect(screen.getByText("前往")).toBeTruthy();
  });

  it("delegates select fields without consuming their option children", () => {
    const changed = vi.fn();
    render(() => <TextField select label="排序" value="first" onChange={changed}>
      <option value="first">第一个</option><option value="second">第二个</option>
    </TextField>);
    const select = screen.getByRole("combobox", { name: "排序" });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.change(select, { target: { value: "second" } });
    expect(changed.mock.calls[0][1]).toBe("second");
  });
});
