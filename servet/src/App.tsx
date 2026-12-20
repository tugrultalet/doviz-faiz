import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Login } from "@/components/Login";
import { Panel } from "@/components/Panel";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";
import { UploadCard } from "@/features/banks/UploadCard";
import { realDeps } from "@/features/banks/realDeps";
import { demoDeps } from "@/features/banks/demoDeps";
import { useUploads } from "@/features/banks/useUploads";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
  { id: "bankalar", label: "Bankalar", soon: false },
  { id: "gayrimenkul", label: "Gayrimenkul", soon: true },
  { id: "gelir-gider", label: "Gelir/Gider", soon: true },
  { id: "arsiv", label: "Arşiv", soon: true },
];

// Dev-only: ?demo=1 skips login and uses fake deps. `import.meta.env.DEV` is a build-time false, so this is dead code in production.
const DEMO = import.meta.env.DEV && new URLSearchParams(location.search).get("demo") === "1";

export default function App() {
  // undefined: still checking; null: logged out.
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const uploads = useUploads(DEMO ? demoDeps : realDeps);

  if (!supabase && !DEMO) {
    return (
      <div className="mx-auto mt-24 max-w-[480px] px-4">
        <Panel title="Kurulum gerekli">
          <p className="m-0 text-muted-foreground">
            Giriş ayarları eksik. <code>VITE_SUPABASE_URL</code> ve <code>VITE_SUPABASE_ANON_KEY</code> değişkenlerini
            tanımlayıp uygulamayı yeniden derleyin.
          </p>
        </Panel>
      </div>
    );
  }
  if (!DEMO) {
    if (session === undefined) return null;
    if (!session) return <Login />;
  }

  return (
    <div className="mx-auto max-w-[1250px] px-[30px] py-[30px]">
      <header className="mb-4 flex items-start justify-between">
        <div>
          <h1 className="m-0 text-[22px] font-bold tracking-tight">Servet</h1>
          <p className="m-0 mt-1 text-xs text-muted-foreground">Banka, gayrimenkul ve nakit varlıkların tek ekranda</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void supabase?.auth.signOut()}>
          Çıkış
        </Button>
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
          <UploadCard uploads={uploads} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
