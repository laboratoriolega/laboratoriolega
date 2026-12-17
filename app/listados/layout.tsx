import ListadosNav from "@/components/ListadosNav";
import { getSession } from "@/lib/auth";

export default async function ListadosLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession() as any;

  return (
    <div style={{ padding: "1rem" }}>
      <header style={{ marginBottom: "2rem" }}>
        <h1 className="navidad-module-title" style={{ fontSize: "2rem", fontWeight: 700, margin: 0 }}>
          <span className="navidad-title-text">Listados</span>
        </h1>
        <p style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>Gestión de pendientes, códigos y precios.</p>
      </header>

      <ListadosNav customPermissions={session?.custom_permissions} role={session?.role} />

      <main>
        {children}
      </main>
    </div>
  );
}
