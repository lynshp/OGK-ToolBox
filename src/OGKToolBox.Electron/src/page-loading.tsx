import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

type LoadingActivity = { pages: Record<string, boolean>; report(page: string, pending: boolean): void };
const Context = createContext<LoadingActivity | null>(null);

/** Page-owned reads report their activity without coupling the sidebar to their data. */
export function PageLoadingProvider({ children }: { children: ReactNode }) {
  const [pages, setPages] = useState<Record<string, boolean>>({});
  const report = useCallback((page: string, pending: boolean) => {
    setPages(current => current[page] === pending ? current : { ...current, [page]: pending });
  }, []);
  const value = useMemo(() => ({ pages, report }), [pages, report]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function usePageLoading(page: string, pending: boolean) {
  const report = useContext(Context)?.report;
  useEffect(() => {
    report?.(page, pending);
    return () => report?.(page, false);
  }, [page, pending, report]);
}

export function useLoadingPages() {
  return useContext(Context)?.pages ?? {};
}
