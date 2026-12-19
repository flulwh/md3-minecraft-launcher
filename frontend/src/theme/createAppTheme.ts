import { createTheme } from "@mui/material/styles";
import type { Theme, ThemeOptions } from "@mui/material/styles";
import type { Palette } from "@mui/material/styles";
import { FONT_STACK, MONO_STACK, MOTION, RADIUS } from "./tokens";

export const pal = (theme: Theme): Palette => {
  const vars = (theme as Theme & { vars?: { palette: Palette } }).vars;
  return vars?.palette ?? theme.palette;
};

const typography: ThemeOptions["typography"] = {
  fontFamily: FONT_STACK,
  h1: { fontSize: "2rem", fontWeight: 600, lineHeight: 1.2 },
  h2: { fontSize: "1.75rem", fontWeight: 600, lineHeight: 1.25 },
  h3: { fontSize: "1.5rem", fontWeight: 600, lineHeight: 1.3 },
  h4: { fontSize: "1.375rem", fontWeight: 600, lineHeight: 1.3 },
  h5: { fontSize: "1.25rem", fontWeight: 600, lineHeight: 1.35 },
  h6: { fontSize: "1.125rem", fontWeight: 600, lineHeight: 1.4 },
  subtitle1: { fontSize: "0.9375rem", lineHeight: 1.5 },
  subtitle2: { fontSize: "0.875rem", fontWeight: 500, lineHeight: 1.45 },
  body1: { fontSize: "0.9375rem", lineHeight: 1.55 },
  body2: { fontSize: "0.875rem", lineHeight: 1.5 },
  button: { textTransform: "none", fontWeight: 500 },
  caption: { fontSize: "0.8125rem", lineHeight: 1.4 },
  overline: { fontSize: "0.75rem", fontWeight: 500, letterSpacing: "0.08em" },
};

export const createAppTheme = (): Theme =>
  createTheme({
    cssVariables: { colorSchemeSelector: "class" },
    colorSchemes: {
      light: {
        palette: {
          mode: "light",
          primary: {
            main: "#315b9a",
            contrastText: "#ffffff",
            container: "#dbe6f6",
            onContainer: "#172e50",
          },
          secondary: {
            main: "#576273",
            contrastText: "#ffffff",
            container: "#e3e8ef",
            onContainer: "#202c3b",
          },
          tertiary: {
            main: "#00696d",
            contrastText: "#ffffff",
            container: "#9cf1f5",
            onContainer: "#002021",
          },
          error: {
            main: "#ba1a1a",
            contrastText: "#ffffff",
            container: "#ffdad6", onContainer: "#410002",
          },
          success: {
            main: "#386a20",
            contrastText: "#ffffff",
            container: "#c6efa7", onContainer: "#072100",
          },
          warning: {
            main: "#8b5900",
            contrastText: "#ffffff",
            container: "#ffddb3", onContainer: "#2b1700",
          },
          info: { main: "#00696d", contrastText: "#ffffff" },
          background: { default: "#f3f4f6", paper: "#ffffff" },
          surfaceContainerLowest: "#ffffff",
          surfaceContainerLow: "#f5f6f8",
          surfaceContainer: "#eceef1",
          surfaceContainerHigh: "#e4e7eb",
          surfaceContainerHighest: "#e5e7eb",
          outline: "#747c88",
          outlineVariant: "#dce0e5",
          divider: "#e2e5e9",
          text: {
            primary: "#1b2028",
            secondary: "#555f6d",
            disabled: "rgba(26, 28, 22, 0.38)",
          },
        },
      },
      dark: {
        palette: {
          mode: "dark",
          primary: {
            main: "#9bb9eb",
            contrastText: "#142643",
            container: "#283e60",
            onContainer: "#dbe6f6",
          },
          secondary: {
            main: "#bfcbad",
            contrastText: "#2a331f",
            container: "#404a34",
            onContainer: "#e3e8ef",
          },
          tertiary: {
            main: "#80d4d8",
            contrastText: "#003639",
            container: "#1f4f52",
            onContainer: "#9cf1f5",
          },
          error: {
            main: "#ffb4ab",
            contrastText: "#690005",
            container: "#93000a", onContainer: "#ffdad6",
          },
          success: {
            main: "#96d47f",
            contrastText: "#0d3900",
            container: "#1f4907", onContainer: "#c6efa7",
          },
          warning: {
            main: "#ffb951",
            contrastText: "#4b2800",
            container: "#5f4200", onContainer: "#ffddb3",
          },
          info: { main: "#80d4d8", contrastText: "#003639" },
          background: { default: "#13171d", paper: "#1b2028" },
          surfaceContainerLowest: "#101319",
          surfaceContainerLow: "#1b2028",
          surfaceContainer: "#20252d",
          surfaceContainerHigh: "#292f38",
          surfaceContainerHighest: "#343b45",
          outline: "#919aa6",
          outlineVariant: "#555f6d",
          divider: "#555f6d",
          text: {
            primary: "#e5e7eb",
            secondary: "#b7c0cc",
            disabled: "rgba(226, 227, 216, 0.35)",
          },
        },
      },
    },
    typography,
    shape: { borderRadius: RADIUS.md },
    transitions: {
      duration: { short: MOTION.short, standard: MOTION.std, complex: MOTION.long },
      easing: { easeInOut: MOTION.easing, easeOut: MOTION.decel },
    },
    components: {
      MuiButton: {
        styleOverrides: {
          root: {
            borderRadius: RADIUS.sm,
            boxShadow: "none",
            textTransform: "none",
            fontWeight: 500,
          },
          sizeLarge: {
            height: 48,
            fontSize: "0.9375rem",
            paddingInline: 28,
          },
          sizeSmall: { paddingInline: 14 },
        },
      },
      MuiButtonBase: { defaultProps: { disableRipple: true } },
      MuiIconButton: {
        defaultProps: { size: "small" },
      },
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          rounded: ({ theme }) => ({ borderRadius: RADIUS.md }),
        },
      },
      MuiCard: {
        styleOverrides: {
          root: ({ theme }) => ({
            backgroundImage: "none",
            boxShadow: "none",
            border: `1px solid ${pal(theme).outlineVariant}`,
            borderRadius: RADIUS.md,
          }),
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: ({ theme }) => ({
            backgroundImage: "none",
            borderRadius: RADIUS.xl,
            backgroundColor: pal(theme).surfaceContainerHigh,
          }),
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: ({ theme }) => ({
            backgroundImage: "none",
            borderRadius: RADIUS.lg,
            backgroundColor: pal(theme).surfaceContainerHigh,
            minWidth: 180,
          }),
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: { borderRadius: RADIUS.sm },
        },
      },
      MuiLinearProgress: {
        styleOverrides: {
          root: { borderRadius: RADIUS.full, height: 6 },
          bar: { borderRadius: RADIUS.full },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: RADIUS.sm },
          sizeSmall: { height: 22 },
        },
      },
      MuiTab: {
        styleOverrides: { root: { textTransform: "none", minHeight: 40, fontWeight: 600 } },
      },
      MuiTooltip: {
        defaultProps: { arrow: true },
      },
    },
  });

export const theme = createAppTheme();
