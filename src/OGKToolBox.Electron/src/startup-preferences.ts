export const quickEntryStorageKey = "ogk-toolbox.quick-entry.v1";

export function readQuickEntryPreference(storage: Pick<Storage, "getItem"> = localStorage): boolean {
  return storage.getItem(quickEntryStorageKey) === "true";
}
