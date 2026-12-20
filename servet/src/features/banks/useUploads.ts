import { useCallback, useRef, useState } from "react";
import type { MatchedRow } from "@server/match";
import { mergeFiles, runUploads, type PerFile, type UploadDeps, type UploadStatus } from "./runUploads";

export type UploadFile = { id: number; name: string; status: UploadStatus; error?: string };

export function useUploads(deps: UploadDeps<File>) {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [results, setResults] = useState<MatchedRow[]>([]);
  const [running, setRunning] = useState(false);
  const pending = useRef(new Map<number, File>());
  const finished = useRef<PerFile[]>([]);
  const nextId = useRef(0);

  const add = useCallback((added: File[]) => {
    setFiles((cur) => [
      ...cur,
      ...added.map((f) => {
        const id = nextId.current++;
        pending.current.set(id, f);
        return { id, name: f.name, status: "waiting" as const };
      }),
    ]);
  }, []);

  const start = useCallback(async () => {
    const ids = [...pending.current.keys()];
    if (ids.length === 0) return;
    const batch = ids.map((id) => pending.current.get(id)!);
    pending.current.clear();
    setRunning(true);
    const patch = (id: number, status: UploadStatus, error?: string) =>
      setFiles((cur) => cur.map((f) => (f.id === id ? { ...f, status, error } : f)));
    try {
      const out = await runUploads(batch, deps, { onStatus: (i, s, e) => patch(ids[i], s, e) });
      finished.current = [...finished.current, ...out.perFile];
      setResults(mergeFiles(finished.current));
    } finally {
      setRunning(false);
    }
  }, [deps]);

  const reset = useCallback(() => {
    pending.current.clear();
    finished.current = [];
    setFiles([]);
    setResults([]);
  }, []);

  return { files, add, start, results, reset, running, canStart: !running && files.some((f) => f.status === "waiting") };
}
