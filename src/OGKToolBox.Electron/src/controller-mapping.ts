import type { ControllerSnapshot } from "./controller-models";

/** Physical firmware slots, not the Segatools keyboard-only bindings. Slot 10 is preserved by the host. */
export const mappingSlots = ["L_A", "L_B", "L_C", "L_Side", "L_Menu", "R_A", "R_B", "R_C", "R_Side", "R_Menu"] as const;
export const mappingPhysicalLabel = (slot: number) => {
  const key = mappingSlots[slot];
  return key ? `${key.startsWith("L_") ? "左" : "右"} ${key.slice(2).replace("Side", "SIDE").replace("Menu", "MENU")}` : "等待物理按键";
};
export const mappingActive = (snapshot: ControllerSnapshot) => !!snapshot.keyMapping && snapshot.keyMapping.phase !== "Idle";
export const mappingAvailable = (snapshot: ControllerSnapshot) => snapshot.state === "Ready" &&
  snapshot.identity.kind !== "Unknown" && snapshot.deviceConfig.isKmMode &&
  snapshot.capabilities.keyMapping === true && snapshot.keyMapping?.valid === true;

const namedCodes: Readonly<Record<string, number>> = {
  Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c,
  Minus: 0x2d, Equal: 0x2e, BracketLeft: 0x2f, BracketRight: 0x30, Backslash: 0x31,
  IntlHash: 0x32, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35, Comma: 0x36, Period: 0x37, Slash: 0x38,
  CapsLock: 0x39, PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48, Insert: 0x49, Home: 0x4a,
  PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e, ArrowRight: 0x4f, ArrowLeft: 0x50,
  ArrowDown: 0x51, ArrowUp: 0x52, NumLock: 0x53, NumpadDivide: 0x54, NumpadMultiply: 0x55,
  NumpadSubtract: 0x56, NumpadAdd: 0x57, NumpadEnter: 0x58, NumpadDecimal: 0x63,
  IntlBackslash: 0x64, ContextMenu: 0x65, Power: 0x66, NumpadEqual: 0x67,
  ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3,
  ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7
};
/** USB keyboard usage from physical code; never layout-dependent event.key / keyCode. */
export function keyboardHidUsage(code: string): number | null {
  if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3) - 65 + 4;
  if (/^Digit[0-9]$/.test(code)) return code === "Digit0" ? 0x27 : Number(code[5]) + 0x1d;
  const f = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code);
  if (f) return Number(f[1]) <= 12 ? 0x39 + Number(f[1]) : 0x68 + Number(f[1]) - 13;
  if (/^Numpad[0-9]$/.test(code)) return code === "Numpad0" ? 0x62 : 0x58 + Number(code[6]);
  return namedCodes[code] ?? null;
}
export const mouseHidUsage = (button: number): number | null => [0xf0, 0xf2, 0xf1, 0xf3, 0xf4][button] ?? null;
const usageNames: Record<number, string> = {
  0: "未分配", 0x28: "ENTER", 0x29: "ESC", 0x2a: "BACKSPACE", 0x2b: "TAB", 0x2c: "SPACE",
  0x2d: "−", 0x2e: "=", 0x2f: "[", 0x30: "]", 0x31: "\\", 0x32: "#", 0x33: ";", 0x34: "'", 0x35: "`", 0x36: ",", 0x37: ".", 0x38: "/",
  0x39: "CAPS", 0x46: "PRTSC", 0x47: "SCROLL", 0x48: "PAUSE", 0x49: "INSERT", 0x4a: "HOME", 0x4b: "PGUP",
  0x4c: "DELETE", 0x4d: "END", 0x4e: "PGDN", 0x4f: "→", 0x50: "←", 0x51: "↓", 0x52: "↑", 0x53: "NUMLOCK",
  0x54: "NUM /", 0x55: "NUM *", 0x56: "NUM −", 0x57: "NUM +", 0x58: "NUM ENTER", 0x63: "NUM .",
  0x64: "INTL BACKSLASH", 0x65: "MENU", 0x66: "POWER", 0x67: "NUM =",
  0xe0: "L CTRL", 0xe1: "L SHIFT", 0xe2: "L ALT", 0xe3: "L WIN",
  0xe4: "R CTRL", 0xe5: "R SHIFT", 0xe6: "R ALT", 0xe7: "R WIN",
  0xf0: "L-CLK", 0xf1: "R-CLK", 0xf2: "M-CLK", 0xf3: "BACK", 0xf4: "FORWARD"
};
export function hidUsageLabel(usage: number): string {
  if (usage >= 4 && usage <= 0x1d) return String.fromCharCode(usage - 4 + 65);
  if (usage >= 0x1e && usage <= 0x27) return String((usage - 0x1d) % 10);
  if (usage >= 0x3a && usage <= 0x45) return `F${usage - 0x39}`;
  if (usage >= 0x68 && usage <= 0x73) return `F${usage - 0x68 + 13}`;
  if (usage >= 0x59 && usage <= 0x62) return `NUM ${(usage - 0x58) % 10}`;
  return usageNames[usage] ?? `HID ${usage.toString(16).toUpperCase().padStart(2, "0")}`;
}
export function mappingButtonLabel(snapshot: ControllerSnapshot, key: string, fallback: string): string {
  if (!snapshot.deviceConfig.isKmMode || !snapshot.keyMapping?.valid) return fallback;
  const slot = mappingSlots.indexOf(key as typeof mappingSlots[number]);
  const map = mappingActive(snapshot) ? snapshot.keyMapping.draft : snapshot.keyMapping.values;
  return slot >= 0 && map.length === 11 ? hidUsageLabel(map[slot]) : fallback;
}
export function readerStatusLabel(card: ControllerSnapshot["card"]): string {
  if (!card.readerStatusValid) return "未知（固件未提供）";
  return ["离线", "初始化中", "就绪", `通信异常${card.readerError ? ` · ${card.readerError}` : ""}`][card.readerState ?? -1] ?? "未知状态";
}

/** Installs only during Editing. Physical key selection/release ordering belongs to raw-report capture in the host. */
export function bindMappingTargets(target: Window, send: (usage: number, pressed: boolean) => void, allowTabNavigation: () => boolean = () => false, accepts: (event: Event) => boolean = () => true): () => void {
  const held = new Set<number>();
  const controls = (event: Event) => (event.target as Element | null)?.closest?.("[data-mapping-controls]");
  const block = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  const down = (event: KeyboardEvent | MouseEvent, usage: number | null) => {
    if (!event.isTrusted || usage === null || controls(event) || !accepts(event)) return;
    block(event);
    if (("repeat" in event && event.repeat) || held.has(usage)) return;
    held.add(usage); send(usage, true);
  };
  const up = (event: KeyboardEvent | MouseEvent, usage: number | null) => {
    if (!event.isTrusted || usage === null || !held.delete(usage)) return;
    block(event); send(usage, false);
  };
  const keyDown = (event: KeyboardEvent) => { if (event.code === "Tab" && allowTabNavigation()) return; down(event, keyboardHidUsage(event.code)); };
  const keyUp = (event: KeyboardEvent) => up(event, keyboardHidUsage(event.code));
  const mouseDown = (event: MouseEvent) => down(event, mouseHidUsage(event.button));
  const mouseUp = (event: MouseEvent) => up(event, mouseHidUsage(event.button));
  const context = (event: Event) => { if (accepts(event) && !controls(event)) block(event); };
  target.addEventListener("keydown", keyDown, true); target.addEventListener("keyup", keyUp, true);
  target.addEventListener("mousedown", mouseDown, true); target.addEventListener("mouseup", mouseUp, true);
  target.addEventListener("contextmenu", context, true); target.addEventListener("auxclick", context, true);
  return () => {
    target.removeEventListener("keydown", keyDown, true); target.removeEventListener("keyup", keyUp, true);
    target.removeEventListener("mousedown", mouseDown, true); target.removeEventListener("mouseup", mouseUp, true);
    target.removeEventListener("contextmenu", context, true); target.removeEventListener("auxclick", context, true);
    // Cancel/finish stops backend capture and releases tracked targets; never send late ups into another session.
    held.clear();
  };
}
