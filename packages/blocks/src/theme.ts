import type { Palette, Theme, ThemeColors } from "./types";

export const PALETTES: Record<Palette, ThemeColors> = {
  "fresh-green": {
    primary: "#0B6B4F",
    accent: "#F59E0B",
    background: "#FFFBF5",
    text: "#1F1A17",
    soft: "#F0F7F4",
    onPrimary: "#FFFFFF",
    muted: "#5C544E",
    border: "#E5DDD3",
  },
  ocean: {
    primary: "#0369A1",
    accent: "#06B6D4",
    background: "#F8FAFC",
    text: "#0F172A",
    soft: "#E0F2FE",
    onPrimary: "#FFFFFF",
    muted: "#475569",
    border: "#CBD5E1",
  },
  berry: {
    primary: "#9D174D",
    accent: "#F43F5E",
    background: "#FFF9FB",
    text: "#27141D",
    soft: "#FCE7F3",
    onPrimary: "#FFFFFF",
    muted: "#6B4354",
    border: "#F3D5E2",
  },
  sunset: {
    primary: "#C2410C",
    accent: "#F59E0B",
    background: "#FFFBF7",
    text: "#291810",
    soft: "#FFEDD5",
    onPrimary: "#FFFFFF",
    muted: "#6E4A36",
    border: "#F1D9C5",
  },
  midnight: {
    primary: "#1E3A8A",
    accent: "#38BDF8",
    background: "#F8FAFC",
    text: "#0F172A",
    soft: "#DBEAFE",
    onPrimary: "#FFFFFF",
    muted: "#475569",
    border: "#CBD5E1",
  },
  charcoal: {
    primary: "#1F2937",
    accent: "#10B981",
    background: "#FAFAFA",
    text: "#111827",
    soft: "#F3F4F6",
    onPrimary: "#FFFFFF",
    muted: "#4B5563",
    border: "#E5E7EB",
  },
  frame: {
    primary: "#111111",
    accent: "#B5A58A",
    background: "#F5F4F0",
    text: "#111111",
    soft: "#ECEAE3",
    onPrimary: "#F5F4F0",
    muted: "#59564E",
    border: "#D8D4C9",
  },
  meridian: {
    primary: "#0F1F3D",
    accent: "#B08D57",
    background: "#FAF8F3",
    text: "#0F1F3D",
    soft: "#EFECE3",
    onPrimary: "#FAF8F3",
    muted: "#3A4252",
    border: "#DCD5C5",
  },
  ember: {
    primary: "#B2462E",
    accent: "#C8553D",
    background: "#1E1A18",
    text: "#F6EBDD",
    soft: "#2A2421",
    onPrimary: "#FFF8F0",
    muted: "#D4C6B6",
    border: "#443A34",
  },
  concrete: {
    primary: "#0A0A0A",
    accent: "#FF4F00",
    background: "#D9D9D6",
    text: "#0A0A0A",
    soft: "#E7E7E4",
    onPrimary: "#FFFFFF",
    muted: "#333330",
    border: "#8F8F8A",
  },
  willow: {
    primary: "#2F3E36",
    accent: "#A8B5A0",
    background: "#EFE6DA",
    text: "#2F3E36",
    soft: "#E8CFC4",
    onPrimary: "#EFE6DA",
    muted: "#495A51",
    border: "#D6C9B8",
  },
  pulse: {
    primary: "#6847F5",
    accent: "#22D3EE",
    background: "#0B0D17",
    text: "#F5F7FF",
    soft: "#14182D",
    onPrimary: "#FFFFFF",
    muted: "#A1A7BC",
    border: "#262C4A",
  },
  clearview: {
    primary: "#1F8582",
    accent: "#2BA8A4",
    background: "#FFFFFF",
    text: "#1D3557",
    soft: "#E6F6F4",
    onPrimary: "#FFFFFF",
    muted: "#3D5575",
    border: "#CBE7E3",
  },
  bloom: {
    primary: "#9F2D3A",
    accent: "#D97706",
    background: "#FFFDF8",
    text: "#1E1716",
    soft: "#FAEDE8",
    onPrimary: "#FFFFFF",
    muted: "#5E4E4B",
    border: "#E8D8D1",
  },
  sprout: {
    primary: "#1F6E4D",
    accent: "#F59E0B",
    background: "#FFFCF3",
    text: "#1A2E23",
    soft: "#E7F5ED",
    onPrimary: "#FFFFFF",
    muted: "#425B4D",
    border: "#CFE4D8",
  },
};

export const HERO_LAYOUTS = [
  { id: "split", label: "Split", description: "Headline left, image right" },
  { id: "centered", label: "Centered", description: "Centered copy above visual" },
  { id: "fullbleed", label: "Full bleed", description: "Full-width image backdrop" },
  { id: "editorial", label: "Editorial", description: "Magazine headline focus" },
  { id: "minimal", label: "Minimal", description: "Clean typographic intro" },
  { id: "product-shot", label: "Product shot", description: "Showcase UI or product card" },
  { id: "arch", label: "Arch frame", description: "Classic arched portrait frame" },
  { id: "offset-frame", label: "Offset frame", description: "Layered offset image frame" },
  { id: "card-over-image", label: "Card over image", description: "Floating card over hero image" },
  { id: "statement", label: "Statement", description: "Full-width deep contrast statement block" },
  { id: "diagonal", label: "Diagonal", description: "Angled split visual banner" },
] as const;

export const DESIGN_OPTIONS = {
  density: [
    { id: "compact", label: "Compact" },
    { id: "comfortable", label: "Comfortable" },
    { id: "airy", label: "Airy" },
  ],
  corners: [
    { id: "sharp", label: "Sharp" },
    { id: "soft", label: "Soft" },
    { id: "round", label: "Round" },
  ],
  buttons: [
    { id: "square", label: "Square" },
    { id: "soft", label: "Soft" },
    { id: "round", label: "Round" },
    { id: "pill", label: "Pill" },
  ],
  rhythm: [
    { id: "even", label: "Even" },
    { id: "alternate", label: "Alternate" },
    { id: "tinted", label: "Tinted" },
    { id: "bold", label: "Bold" },
  ],
} as const;

export const THEME_TOKENS = [
  "primary",
  "accent",
  "bg",
  "text",
  "soft",
  "on-primary",
  "muted",
  "border",
] as const;

export const GOOGLE_FONT_CATALOG: Array<{
  id: string;
  category: "sans" | "serif" | "display" | "mono";
  spec: string;
}> = [
  // Clean & Modern Sans
  { id: "Plus Jakarta Sans", category: "sans", spec: "Plus+Jakarta+Sans:wght@400;500;600;700;800" },
  { id: "Inter", category: "sans", spec: "Inter:wght@400;500;600;700" },
  { id: "Figtree", category: "sans", spec: "Figtree:wght@400;500;600;700" },
  { id: "DM Sans", category: "sans", spec: "DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400" },
  { id: "Manrope", category: "sans", spec: "Manrope:wght@400;500;600;700;800" },
  { id: "Work Sans", category: "sans", spec: "Work+Sans:wght@400;500;600;700" },
  { id: "Outfit", category: "sans", spec: "Outfit:wght@400;500;600;700" },
  { id: "Sora", category: "sans", spec: "Sora:wght@400;500;600;700" },
  { id: "Urbanist", category: "sans", spec: "Urbanist:wght@400;500;600;700" },
  { id: "Onest", category: "sans", spec: "Onest:wght@400;500;600;700" },
  { id: "Instrument Sans", category: "sans", spec: "Instrument+Sans:wght@400;500;600;700" },
  { id: "Public Sans", category: "sans", spec: "Public+Sans:wght@400;500;600;700" },
  { id: "Archivo", category: "sans", spec: "Archivo:wght@400;500;600;700" },
  { id: "Barlow", category: "sans", spec: "Barlow:wght@400;500;600;700" },
  { id: "Rubik", category: "sans", spec: "Rubik:wght@400;500;600;700" },
  { id: "Poppins", category: "sans", spec: "Poppins:wght@400;500;600;700" },
  { id: "Montserrat", category: "sans", spec: "Montserrat:wght@400;500;600;700" },
  { id: "Raleway", category: "sans", spec: "Raleway:wght@400;500;600;700" },
  { id: "Nunito", category: "sans", spec: "Nunito:wght@400;600;700" },
  { id: "Nunito Sans", category: "sans", spec: "Nunito+Sans:wght@400;600;700" },
  { id: "Source Sans 3", category: "sans", spec: "Source+Sans+3:wght@400;500;600;700" },
  { id: "Karla", category: "sans", spec: "Karla:wght@400;500;600;700" },
  { id: "Mulish", category: "sans", spec: "Mulish:wght@400;500;600;700" },
  { id: "Quicksand", category: "sans", spec: "Quicksand:wght@500;600;700" },
  { id: "Space Grotesk", category: "sans", spec: "Space+Grotesk:wght@400;500;600;700" },
  { id: "Lato", category: "sans", spec: "Lato:wght@400;700" },
  { id: "Open Sans", category: "sans", spec: "Open+Sans:wght@400;500;600;700" },
  // Display & Expressive
  { id: "Bricolage Grotesque", category: "display", spec: "Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700" },
  { id: "Syne", category: "display", spec: "Syne:wght@500;600;700;800" },
  { id: "Oswald", category: "display", spec: "Oswald:wght@500;600;700" },
  { id: "Anton", category: "display", spec: "Anton:wght@400" },
  { id: "Bebas Neue", category: "display", spec: "Bebas+Neue:wght@400" },
  { id: "Baloo 2", category: "display", spec: "Baloo+2:wght@500;600;700" },
  { id: "Cabinet Grotesk", category: "display", spec: "Space+Grotesk:wght@500;700" },
  { id: "Righteous", category: "display", spec: "Righteous:wght@400" },
  // Editorial & Classic Serif
  { id: "Playfair Display", category: "serif", spec: "Playfair+Display:ital,wght@0,500;0,600;0,700;1,500" },
  { id: "Fraunces", category: "serif", spec: "Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700" },
  { id: "Cormorant Garamond", category: "serif", spec: "Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400" },
  { id: "DM Serif Display", category: "serif", spec: "DM+Serif+Display:ital@0;1" },
  { id: "Instrument Serif", category: "serif", spec: "Instrument+Serif:ital@0;1" },
  { id: "Newsreader", category: "serif", spec: "Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400" },
  { id: "Lora", category: "serif", spec: "Lora:ital,wght@0,400;0,600;0,700;1,400" },
  { id: "Merriweather", category: "serif", spec: "Merriweather:wght@400;700" },
  { id: "Libre Baskerville", category: "serif", spec: "Libre+Baskerville:wght@400;700" },
  { id: "Libre Caslon Text", category: "serif", spec: "Libre+Caslon+Text:ital,wght@0,400;0,700;1,400" },
  { id: "Bodoni Moda", category: "serif", spec: "Bodoni+Moda:ital,opsz,wght@0,6..96,500;0,6..96,700;1,6..96,500" },
  { id: "Crimson Pro", category: "serif", spec: "Crimson+Pro:ital,wght@0,400;0,600;0,700;1,400" },
  { id: "Source Serif 4", category: "serif", spec: "Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700" },
  { id: "EB Garamond", category: "serif", spec: "EB+Garamond:ital,wght@0,400;0,600;0,700;1,400" },
  { id: "Spectral", category: "serif", spec: "Spectral:ital,wght@0,400;0,600;0,700;1,400" },
  { id: "Bitter", category: "serif", spec: "Bitter:wght@400;500;600;700" },
  { id: "Vollkorn", category: "serif", spec: "Vollkorn:wght@400;600;700" },
  // Monospace
  { id: "JetBrains Mono", category: "mono", spec: "JetBrains+Mono:wght@400;500;600;700" },
  { id: "IBM Plex Mono", category: "mono", spec: "IBM+Plex+Mono:wght@400;500;600" },
  { id: "Fira Code", category: "mono", spec: "Fira+Code:wght@400;500;600" },
  { id: "Space Mono", category: "mono", spec: "Space+Mono:wght@400;700" },
  { id: "Roboto Mono", category: "mono", spec: "Roboto+Mono:wght@400;500;700" },
];

export const GOOGLE_FONT_SPECS: Record<string, string> = Object.fromEntries(
  GOOGLE_FONT_CATALOG.map((item) => [item.id, item.spec]),
);

export function themeGoogleFontsUrl(theme?: Theme | null): string | null {
  const headingId =
    typeof theme?.fonts?.heading?.id === "string" && theme.fonts.heading.id.trim().length > 0
      ? theme.fonts.heading.id.trim()
      : "Plus Jakarta Sans";
  const bodyId =
    typeof theme?.fonts?.body?.id === "string" && theme.fonts.body.id.trim().length > 0
      ? theme.fonts.body.id.trim()
      : "Figtree";
  const specs = Array.from(
    new Set(
      [headingId, bodyId]
        .map((id) => GOOGLE_FONT_SPECS[id])
        .filter((spec): spec is string => Boolean(spec)),
    ),
  );
  if (specs.length === 0) return null;
  return `https://fonts.googleapis.com/css2?${specs.map((spec) => `family=${spec}`).join("&")}&display=swap`;
}

export function resolveThemeColors(theme?: Theme | null): ThemeColors {
  const paletteKey = (theme?.palette && theme.palette in PALETTES
    ? theme.palette
    : "fresh-green") as Palette;
  const base = PALETTES[paletteKey];
  const custom = theme?.colors ?? {};
  return {
    primary: custom.primary || base.primary,
    accent: custom.accent || base.accent,
    background: custom.background || base.background,
    text: custom.text || base.text,
    soft: custom.soft || base.soft,
    onPrimary: custom.onPrimary || base.onPrimary || "#FFFFFF",
    muted: custom.muted || base.muted || "#5C544E",
    border: custom.border || base.border || "#E5DDD3",
  };
}

export function themeTokens(theme?: Theme | null): Record<string, string> {
  const colors = resolveThemeColors(theme);
  const corners = theme?.corners ?? "soft";
  const radius = corners === "sharp" ? "0px" : corners === "round" ? "18px" : "8px";
  const buttonRadius =
    theme?.design?.buttonShape === "pill"
      ? "9999px"
      : theme?.design?.buttonShape === "square"
        ? "0px"
        : theme?.design?.buttonShape === "round"
          ? "12px"
          : radius;
  const headingFont = theme?.fonts?.heading?.id
    ? `'${theme.fonts.heading.id}', system-ui, sans-serif`
    : `'Plus Jakarta Sans', system-ui, sans-serif`;
  const bodyFont = theme?.fonts?.body?.id
    ? `'${theme.fonts.body.id}', system-ui, sans-serif`
    : `'Figtree', system-ui, sans-serif`;
  const density = theme?.density ?? "comfortable";
  const sectionPad = density === "compact" ? "44px" : density === "airy" ? "88px" : "64px";

  return {
    "--s-primary": colors.primary,
    "--s-accent": colors.accent,
    "--s-bg": colors.background,
    "--s-text": colors.text,
    "--s-soft": colors.soft,
    "--s-on-primary": colors.onPrimary ?? "#FFFFFF",
    "--s-muted": colors.muted ?? "#5C544E",
    "--s-border": colors.border ?? "#E5DDD3",
    "--s-radius": radius,
    "--s-btn-radius": buttonRadius,
    "--s-font-heading": headingFont,
    "--s-font-body": bodyFont,
    "--s-section-pad": sectionPad,
  };
}
