// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { ConfirmDialog } from "../src/design-system/ConfirmDialog";

afterEach(cleanup);

describe("Aether confirm dialog", () => {
  it("focuses cancel for destructive actions and closes on Escape", async () => {
    const onClose = vi.fn();
    render(() => <ConfirmDialog open danger title="删除实例？" message="此操作不可恢复" onConfirm={vi.fn()} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "删除实例？", description: "此操作不可恢复" })).toBeTruthy();
    await Promise.resolve();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "取消" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("does not dismiss or submit again while loading", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(() => <ConfirmDialog open loading title="正在删除" onConfirm={onConfirm} onClose={onClose} />);
    expect(screen.getByRole("button", { name: "确认" }).hasAttribute("disabled")).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("leaves controlled closure to the owner after confirmation", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(() => <ConfirmDialog open title="复制实例？" onConfirm={onConfirm} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });
});
