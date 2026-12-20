// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { Alert } from "../src/ui";
import { darkTheme, lightTheme } from "../src/theme/createAppTheme";

afterEach(() => { cleanup(); delete document.documentElement.dataset.theme; });

describe("Fabric theme runtime compatibility", () => {
  it("keeps concrete intent colors in the pure Fabric theme data", () => {
    for (const theme of [lightTheme, darkTheme]) {
      expect(theme.palette.primary.main).not.toMatch(/^var\(/);
      expect(theme.palette.primary.light).not.toMatch(/^var\(/);
      expect(theme.palette.error.main).not.toMatch(/^var\(/);
      expect(theme.palette.error.dark).not.toMatch(/^var\(/);
    }
    expect(lightTheme.palette.warning.main).toBe("#b7791f");
    expect(darkTheme.palette.warning.main).toBe("#f5b942");
  });

  it("mounts Fabric Alert under each document theme mode", () => {
    document.documentElement.dataset.theme = "light";
    const view = render(() => <Alert severity="error">light fabric theme</Alert>);
    expect(screen.getByText("light fabric theme")).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("light");
    view.unmount();
    document.documentElement.dataset.theme = "dark";
    render(() => <Alert severity="error">dark fabric theme</Alert>);
    expect(screen.getByText("dark fabric theme")).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});