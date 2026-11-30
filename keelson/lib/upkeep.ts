// Everything on a small commercial vessel that expires or comes due, beyond the
// SMS itself. Each item says where its interval comes from, so a skipper can
// tell a legal rule from a maker's interval or plain good practice. Dates are
// always the operator's own: Keelson never guesses a due date.

import type { ActivityKey } from "./library";

export type UpkeepCategory = "document" | "equipment" | "machinery";
export type UpkeepBasis = "law" | "maker" | "document" | "practice";

export interface UpkeepTemplate {
  key: string;
  title: string;
  category: UpkeepCategory;
  repeatMonths: number; // suggested; 0 = set from the date on the item
  basis: UpkeepBasis;
  hint: string;
  core?: boolean; // added for every vessel at setup
  when?: ActivityKey[];
  onlyIf?: "class4" | "inspected";
}

export interface UpkeepItem {
  id: string;
  key?: string;
  title: string;
  category: UpkeepCategory;
  due: string; // ISO date, or "" until the operator sets it
  repeatMonths: number;
  basis: UpkeepBasis;
  hint: string;
  lastDone?: string;
}

export const basisLabel: Record<UpkeepBasis, string> = {
  law: "Required by law",
  maker: "Maker's interval",
  document: "Date on the document",
  practice: "Good practice",
};

export const categoryLabel: Record<UpkeepCategory, string> = {
  document: "Documents",
  equipment: "Safety equipment",
  machinery: "Machinery",
};

export const repeatOptions: { value: number; label: string }[] = [
  { value: 0, label: "Doesn’t repeat" },
  { value: 1, label: "Every month" },
  { value: 3, label: "Every 3 months" },
  { value: 6, label: "Every 6 months" },
  { value: 12, label: "Every year" },
  { value: 24, label: "Every 2 years" },
  { value: 36, label: "Every 3 years" },
  { value: 48, label: "Every 4 years" },
  { value: 60, label: "Every 5 years" },
];

export const upkeepLibrary: UpkeepTemplate[] = [
  // Documents
  {
    key: "registration",
    title: "Vessel registration renewal",
    category: "document",
    repeatMonths: 0,
    basis: "document",
    hint: "Use the expiry date on your Small Vessel Register certificate. Renew with Transport Canada before it lapses, then enter the new expiry date.",
    core: true,
  },
  {
    key: "insurance",
    title: "Insurance renewal",
    category: "document",
    repeatMonths: 12,
    basis: "document",
    hint: "Renewal date on your hull and liability policy.",
    core: true,
  },
  {
    key: "survey",
    title: "Insurance condition survey",
    category: "document",
    repeatMonths: 0,
    basis: "document",
    hint: "Only if your insurer asks for one. Use the date they gave you.",
  },
  {
    key: "inspection",
    title: "Transport Canada inspection certificate",
    category: "document",
    repeatMonths: 0,
    basis: "document",
    hint: "Expiry on your safety inspection certificate. Book the inspection well ahead.",
    onlyIf: "inspected",
  },
  {
    key: "class4docs",
    title: "Class 4 SMS compliance documents",
    category: "document",
    repeatMonths: 0,
    basis: "document",
    hint: "Validity dates on your Transport Canada SMS documents.",
    onlyIf: "class4",
  },
  {
    key: "permits",
    title: "Business licences and permits",
    category: "document",
    repeatMonths: 12,
    basis: "document",
    hint: "Aquaculture, park, harbour or tour operator permits. Add one item for each, with its renewal date.",
  },
  {
    key: "beacon",
    title: "Beacon registration check (EPIRB or PLB)",
    category: "document",
    repeatMonths: 12,
    basis: "practice",
    hint: "The Canadian Beacon Registry must be updated within 30 days of any change of owner, vessel or contacts. A yearly check catches what was missed.",
  },
  // Safety equipment
  {
    key: "flares",
    title: "Flares expire",
    category: "equipment",
    repeatMonths: 0,
    basis: "law",
    hint: "Flares expire 4 years after the manufacture date printed on them, not the date you bought them (Small Vessel Regulations, s. 20). Enter the earliest expiry on board, and update it when you replace them.",
    core: true,
  },
  {
    key: "extCheck",
    title: "Fire extinguishers: monthly check",
    category: "equipment",
    repeatMonths: 1,
    basis: "practice",
    hint: "Gauge in the green, pin and seal in place, no damage, mounted where it belongs.",
    core: true,
  },
  {
    key: "extService",
    title: "Fire extinguishers: yearly service",
    category: "equipment",
    repeatMonths: 12,
    basis: "maker",
    hint: "By a qualified service company. The date is on the service tag.",
    core: true,
  },
  {
    key: "pfd",
    title: "Inflatable lifejackets: service",
    category: "equipment",
    repeatMonths: 12,
    basis: "maker",
    hint: "Follow the maker's interval. Check the cylinder and replace used rearming kits.",
    core: true,
  },
  {
    key: "firstaid",
    title: "First-aid kit check",
    category: "equipment",
    repeatMonths: 6,
    basis: "practice",
    hint: "Restock what was used and replace anything past its expiry date.",
    core: true,
  },
  {
    key: "coAlarm",
    title: "Carbon monoxide alarm test",
    category: "equipment",
    repeatMonths: 1,
    basis: "practice",
    hint: "Press the test button. Replace the alarm by the date on its label.",
    core: true,
  },
  {
    key: "liferaft",
    title: "Liferaft service",
    category: "equipment",
    repeatMonths: 12,
    basis: "maker",
    hint: "If carried. Use the due date on the raft's service label.",
  },
  {
    key: "hru",
    title: "Hydrostatic release replacement",
    category: "equipment",
    repeatMonths: 0,
    basis: "maker",
    hint: "If fitted. Use the expiry date printed on the unit.",
  },
  {
    key: "epirbBattery",
    title: "EPIRB battery",
    category: "equipment",
    repeatMonths: 0,
    basis: "maker",
    hint: "If carried. Use the battery expiry date on the beacon label.",
  },
  {
    key: "suits",
    title: "Immersion suits: inspection",
    category: "equipment",
    repeatMonths: 12,
    basis: "maker",
    hint: "If carried. Check zips, seams and lights, following the maker's instructions.",
    when: ["cold", "remote"],
  },
  // Machinery
  {
    key: "engine",
    title: "Engine service",
    category: "machinery",
    repeatMonths: 12,
    basis: "maker",
    hint: "Or by engine hours, whichever the manufacturer says comes first.",
    core: true,
  },
  {
    key: "steering",
    title: "Steering and controls inspection",
    category: "machinery",
    repeatMonths: 12,
    basis: "practice",
    hint: "Cables, hydraulics, linkages and emergency steering.",
  },
  {
    key: "towgear",
    title: "Towline and quick release inspection",
    category: "machinery",
    repeatMonths: 6,
    basis: "practice",
    hint: "Check the towline for wear and test the quick release.",
    when: ["towing"],
  },
  {
    key: "lifting",
    title: "Crane, davit and lifting gear inspection",
    category: "machinery",
    repeatMonths: 12,
    basis: "practice",
    hint: "Your provincial workplace safety rules may set their own inspection interval for lifting equipment.",
    when: ["aquaculture", "cargo", "survey"],
  },
  {
    key: "dive",
    title: "Dive support equipment check",
    category: "equipment",
    repeatMonths: 6,
    basis: "practice",
    hint: "Oxygen kit, diver recovery ladder and dive flag.",
    when: ["diving"],
  },
];

export interface UpkeepContext {
  activities: ActivityKey[];
  isClass4: boolean;
  inspected: boolean; // over 15 GT, or carrying more than 12 passengers
}

export function suggestionsFor(ctx: UpkeepContext): UpkeepTemplate[] {
  return upkeepLibrary.filter((t) => {
    if (t.onlyIf === "class4" && !ctx.isClass4) return false;
    if (t.onlyIf === "inspected" && !ctx.inspected) return false;
    if (t.when && !t.when.some((w) => ctx.activities.includes(w))) return false;
    return true;
  });
}

export function itemFromTemplate(t: UpkeepTemplate, id: string, due = ""): UpkeepItem {
  return { id, key: t.key, title: t.title, category: t.category, due, repeatMonths: t.repeatMonths, basis: t.basis, hint: t.hint };
}

export function coreItems(ctx: UpkeepContext, makeId: () => string): UpkeepItem[] {
  return suggestionsFor(ctx)
    .filter((t) => t.core || t.onlyIf)
    .map((t) => itemFromTemplate(t, makeId()));
}
