import { Panel } from "@/components/Panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
  { id: "bankalar", label: "Bankalar", soon: false },
  { id: "gayrimenkul", label: "Gayrimenkul", soon: true },
  { id: "gelir-gider", label: "Gelir/Gider", soon: true },
  { id: "arsiv", label: "Arşiv", soon: true },
];

export default function App() {
  return (
    <div className="mx-auto max-w-[1250px] px-[30px] py-[30px]">
      <header className="mb-4">
        <h1 className="m-0 text-[22px] font-bold tracking-tight">Servet</h1>
        <p className="m-0 mt-1 text-xs text-muted-foreground">Banka, gayrimenkul ve nakit varlıkların tek ekranda</p>
      </header>
      <Tabs defaultValue="bankalar">
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id} disabled={t.soon}>
              {t.label}
              {t.soon && <span className="ml-1.5 text-[10px] text-muted-foreground">yakında</span>}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="bankalar" className="mt-2">
          <Panel title="Bankalar">
            <p className="m-0 text-muted-foreground">Banka dökümlerini yüklemek için hazır.</p>
          </Panel>
        </TabsContent>
      </Tabs>
    </div>
  );
}
