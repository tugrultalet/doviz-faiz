import { useRef, useState, type DragEvent } from "react";
import { FileText, Image as ImageIcon, UploadCloud } from "lucide-react";
import { Panel } from "@/components/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { UploadStatus } from "./runUploads";
import type { UploadFile, useUploads } from "./useUploads";

const LABEL: Record<UploadStatus, string> = {
  waiting: "Bekliyor",
  uploading: "Yükleniyor",
  reading: "Okunuyor",
  done: "Okundu",
  error: "Hata",
};
const VARIANT: Record<UploadStatus, "secondary" | "outline" | "default" | "destructive"> = {
  waiting: "secondary",
  uploading: "outline",
  reading: "outline",
  done: "default",
  error: "destructive",
};

function Chip({ file }: { file: UploadFile }) {
  const Icon = /\.pdf$/i.test(file.name) ? FileText : ImageIcon;
  const busy = file.status === "uploading" || file.status === "reading";
  return (
    <li
      className={cn(
        "flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs",
        file.status === "error" ? "border-destructive/50 bg-destructive/10" : "border-border bg-secondary",
      )}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate" title={file.name}>
        {file.name}
      </span>
      {file.error && <span className="max-w-[55%] truncate text-destructive" title={file.error}>{file.error}</span>}
      <Badge variant={VARIANT[file.status]} className={cn(busy && "animate-pulse")}>
        {LABEL[file.status]}
      </Badge>
    </li>
  );
}

export function UploadCard({ uploads }: { uploads: ReturnType<typeof useUploads> }) {
  const { files, add, start, reset, running, canStart, results } = uploads;
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!running) add([...e.dataTransfer.files]);
  };

  return (
    <Panel title="Dökümleri yükle">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center gap-1.5 rounded-md border border-dashed px-4 py-6 text-center",
          over ? "border-primary bg-primary/5" : "border-border",
        )}
      >
        <UploadCloud className="size-6 text-muted-foreground" aria-hidden />
        <p className="m-0 text-[13px]">PDF dökümlerini ve uygulama ekran görüntülerini buraya bırak</p>
        <p className="m-0 text-[11px] text-muted-foreground">PDF, PNG, JPEG, WebP veya GIF · dosya başına en fazla 10 MB</p>
        <Button variant="outline" size="sm" className="mt-1" disabled={running} onClick={() => input.current?.click()}>
          Dosya seç
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept="application/pdf,image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>

      {files.length > 0 && (
        <ul className="m-0 mt-3 flex list-none flex-col gap-1.5 p-0" aria-label="Seçilen dosyalar">
          {files.map((f) => (
            <Chip key={f.id} file={f} />
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" disabled={!canStart} onClick={() => void start()}>
          {running ? "Okunuyor…" : "Okumayı başlat"}
        </Button>
        {files.length > 0 && (
          <Button variant="ghost" size="sm" disabled={running} onClick={reset}>
            Temizle
          </Button>
        )}
        {results.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">{results.length} satır okundu</span>
        )}
      </div>
    </Panel>
  );
}
