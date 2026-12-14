// Person colors from the design board: soft fill, ring, and readable text
export type PersonColor = { bg: string; ring: string; ink: string };

export const PERSON_COLORS: Record<string, PersonColor> = {
  coral: { bg: "#FBE3DD", ring: "#E4614A", ink: "#8A2C1C" },
  rose: { bg: "#F9E0E8", ring: "#D9577E", ink: "#852343" },
  butter: { bg: "#FAEFC9", ring: "#E8B92E", ink: "#6A5100" },
  sage: { bg: "#E2EDD9", ring: "#74B356", ink: "#2F5A2A" },
  teal: { bg: "#DAEEEA", ring: "#3E9C8C", ink: "#1F5A51" },
  lilac: { bg: "#EEE3F7", ring: "#9466BE", ink: "#4C2B6E" },
  apricot: { bg: "#FDE9D3", ring: "#F0913A", ink: "#7A3F08" },
  blue: { bg: "#E1E8F6", ring: "#5B7FCB", ink: "#2C4479" },
  plum: { bg: "#F5E1EE", ring: "#B0508F", ink: "#6E2556" },
  caramel: { bg: "#F6E8D8", ring: "#C98A4B", ink: "#6B4419" },
};

export const COLOR_NAMES = Object.keys(PERSON_COLORS);

export function pc(name?: string | null): PersonColor {
  return PERSON_COLORS[name ?? ""] ?? PERSON_COLORS.sage;
}

// Calendar items are colored by what they are; the owner's avatar keeps the person's color
export type ItemType = "event" | "meal" | "meal_out" | "hold";
export const TYPE_COLORS: Record<ItemType, PersonColor & { label: string }> = {
  event: { bg: "#E1E8F6", ring: "#5B7FCB", ink: "#2C4479", label: "Event" },
  meal: { bg: "#E2EDD9", ring: "#74B356", ink: "#2F5A2A", label: "Meal" },
  meal_out: { bg: "#F9E0E8", ring: "#D9577E", ink: "#852343", label: "Eating out" },
  hold: { bg: "#FAEFC9", ring: "#E8B92E", ink: "#6A5100", label: "Nap or quiet time" },
};
