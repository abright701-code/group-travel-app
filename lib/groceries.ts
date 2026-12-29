import { dayShort } from "./dates.ts";
import { MEAL_NAMES, type MealRow } from "./meals.ts";

export type Ingredient = { id: string; meal_id: string; name: string; amount: number | null; unit: string | null; form: string | null };
export type ExtraItem = { id: string; trip_id: string; name: string; amount: number | null; unit: string | null; added_by: string | null; created_at: string };
export type GroceryState = { trip_id: string; item_key: string; checked: boolean; merged_into: string | null; category: string | null; checked_by: string | null; checked_at: string | null };

export type Amount = { qty: number | null; unit: string; count: number };   // qty null = "some" with no amount given
export type Source = { kind: "meal"; mealId: string; label: string } | { kind: "extra"; itemId: string; personId: string | null };
export type GroceryLine = {
  key: string;            // the line's own key (the root after merges)
  name: string;
  amounts: Amount[];      // one per unit and form
  sources: Source[];
  mergedKeys: string[];   // other keys folded into this line by hand
  names: string[];        // the different names that ended up here
  category: string;
  checked: boolean;
  checkedBy: string | null;
};

export const CATEGORIES = ["Produce", "Dairy and eggs", "Meat and seafood", "Bakery", "Pantry", "Frozen", "Drinks", "Snacks", "Household", "Other"] as const;

// Exact-name matching, ignoring case and extra spaces
export function itemKey(name: string) { return name.trim().toLowerCase().replace(/\s+/g, " "); }

const UNIT_ALIASES: Record<string, string> = {
  cups: "cup", c: "cup", ounces: "oz", ounce: "oz", pounds: "lb", pound: "lb", lbs: "lb",
  tablespoons: "tbsp", tablespoon: "tbsp", tbsps: "tbsp", teaspoons: "tsp", teaspoon: "tsp", tsps: "tsp",
  grams: "g", gram: "g", kilograms: "kg", kilogram: "kg", gallons: "gal", gallon: "gal",
  dozens: "dozen", cans: "can", bags: "bag", pints: "pint", jars: "jar", boxes: "box", bottles: "bottle", packs: "pack", packages: "pack", package: "pack",
  bunches: "bunch", heads: "head", cloves: "clove", loaves: "loaf", slices: "slice", sticks: "stick", liters: "l", liter: "l",
};
const PLURAL: Record<string, string> = { cup: "cups", can: "cans", bag: "bags", pint: "pints", jar: "jars", box: "boxes", bottle: "bottles", pack: "packs", bunch: "bunches", head: "heads", clove: "cloves", loaf: "loaves", slice: "slices", stick: "sticks", dozen: "dozen" };
export function normUnit(u: string | null | undefined) {
  const x = (u ?? "").trim().toLowerCase().replace(/\.$/, "");
  return UNIT_ALIASES[x] ?? x;
}

const fmtQty = (n: number) => {
  const r = Math.round(n * 100) / 100;
  const whole = Math.floor(r), frac = r - whole;
  const nice: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾", "0.33": "⅓", "0.67": "⅔" };
  const f = nice[frac.toFixed(2).replace(/0$/, "")] ?? nice[frac.toFixed(2)];
  if (f) return whole ? `${whole}${f}` : f;
  return String(r);
};
export function fmtAmount(a: Amount): string {
  if (a.qty === null) return a.unit ? `some (${a.unit})` : a.count > 1 ? `needed ×${a.count}` : "needed";
  const unit = a.unit && a.qty > 1 && PLURAL[a.unit.split(" ")[0]] ? a.unit.replace(/^\S+/, PLURAL[a.unit.split(" ")[0]]) : a.unit;
  return unit ? `${fmtQty(a.qty)} ${unit}` : fmtQty(a.qty);
}

const GUESS: [string, RegExp][] = [
  ["Produce", /\b(apple|avocado|banana|berr|lemon|lime|orange|onion|garlic|tomato|lettuce|spinach|kale|pepper|carrot|celery|potato|cilantro|parsley|basil|herb|cucumber|zucchini|mushroom|corn|fruit|grape|melon|peach|salad|scallion|ginger|jalape|broccoli|cabbage|squash|bean sprout)/],
  ["Dairy and eggs", /\b(milk|cheese|cheddar|mozzarella|parmesan|butter|yogurt|cream|egg|sour cream|half and half|feta|ricotta)/],
  ["Meat and seafood", /\b(chicken|beef|pork|bacon|sausage|turkey|ham|steak|ground|salmon|shrimp|fish|tuna|hot dog|brat)/],
  ["Bakery", /\b(bread|bun|roll|tortilla|bagel|muffin|croissant|pita|naan)/],
  ["Frozen", /\b(frozen|ice cream|ice\b|popsicle)/],
  ["Drinks", /\b(coffee|tea\b|juice|soda|water|beer|wine|seltzer|lemonade|la croix|kombucha)/],
  ["Snacks", /\b(chip|cracker|cookie|pretzel|popcorn|granola|candy|chocolate|nut|trail mix|salsa|hummus)/],
  ["Household", /\b(paper towel|napkin|plate|cup\b|foil|wrap|trash bag|soap|detergent|sunscreen|bug spray|toilet paper|wipes|diaper)/],
  ["Pantry", /\b(rice|pasta|noodle|flour|sugar|salt|oil|vinegar|sauce|spice|syrup|honey|peanut butter|jam|cereal|oat|bean|can\b|broth|stock|mix|seasoning|ketchup|mustard|mayo)/],
];
export function guessCategory(name: string): string {
  const n = name.toLowerCase();
  for (const [c, re] of GUESS) if (re.test(n)) return c;
  return "Other";
}

export function mealLabel(m: Pick<MealRow, "title" | "meal_type" | "day" | "label">) {
  return `${m.title || m.label || MEAL_NAMES[m.meal_type]} · ${dayShort(m.day)}`;
}

// Which meals feed the list: cooked meals that are still on
export function mealsForList(meals: MealRow[]) {
  return meals.filter((m) => m.enabled !== false && (m.mode === "cook" || m.mode === null));
}

function root(key: string, merged: Map<string, string>) {
  const seen = new Set<string>();
  let k = key;
  while (merged.has(k) && !seen.has(k)) { seen.add(k); k = merged.get(k)!; }
  return k;
}

export function buildList(meals: MealRow[], ingredients: Ingredient[], extras: ExtraItem[], state: GroceryState[]): GroceryLine[] {
  const live = new Map(mealsForList(meals).map((m) => [m.id, m]));
  const st = new Map(state.map((s) => [s.item_key, s]));
  const merged = new Map(state.filter((s) => s.merged_into).map((s) => [s.item_key, s.merged_into!]));
  const lines = new Map<string, GroceryLine & { _amt: Map<string, Amount> }>();

  const add = (name: string, amount: number | null, unit: string | null, form: string | null, src: Source) => {
    const own = itemKey(name);
    if (!own) return;
    const key = root(own, merged);
    let line = lines.get(key);
    if (!line) {
      const s = st.get(key);
      line = { key, name: name.trim(), amounts: [], sources: [], mergedKeys: [], names: [], category: s?.category || guessCategory(name),
        checked: !!s?.checked, checkedBy: s?.checked_by ?? null, _amt: new Map() };
      lines.set(key, line);
    }
    if (own === key) line.name = line.names.length && itemKey(line.name) === key ? line.name : name.trim();
    if (own !== key && !line.mergedKeys.includes(own)) line.mergedKeys.push(own);
    if (!line.names.some((n) => itemKey(n) === own)) line.names.push(name.trim());
    const u = [normUnit(unit), (form ?? "").trim().toLowerCase(), own !== key ? name.trim().toLowerCase() : ""].filter(Boolean).join(" ");
    const a = line._amt.get(u) ?? { qty: null, unit: u, count: 0 };
    if (amount !== null && amount !== undefined && !Number.isNaN(Number(amount))) a.qty = (a.qty ?? 0) + Number(amount);
    a.count += 1;
    line._amt.set(u, a);
    if (src.kind === "meal" ? !line.sources.some((x) => x.kind === "meal" && x.mealId === src.mealId) : true) line.sources.push(src);
  };

  for (const i of ingredients) {
    const m = live.get(i.meal_id);
    if (m) add(i.name, i.amount, i.unit, i.form, { kind: "meal", mealId: m.id, label: mealLabel(m) });
  }
  for (const e of extras) add(e.name, e.amount, e.unit, null, { kind: "extra", itemId: e.id, personId: e.added_by });

  return [...lines.values()].map(({ _amt, ...l }) => {
    // A line with amounts in some units drops the empty "needed" entry for the same unit
    const amounts = [..._amt.values()];
    return { ...l, amounts };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export function groupByCategory(lines: GroceryLine[]) {
  const order = new Map(CATEGORIES.map((c, i) => [c as string, i]));
  const groups = new Map<string, GroceryLine[]>();
  for (const l of lines) groups.set(l.category, [...(groups.get(l.category) ?? []), l]);
  return [...groups.entries()].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99)).map(([category, items]) => ({ category, items }));
}
