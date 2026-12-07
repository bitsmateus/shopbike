import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { areas } from "@/ui/painel/navegacao";
import { CHAVES, PERFIL_ADMIN, PERFIS_PADRAO, permissaoDaRota, permissoesEfetivas, pode } from "./permissoes";

describe("permissões por tela", () => {
  it("telas abertas a todos", () => {
    for (const t of ["/admin", "/admin/conta", "/admin/mapa", "/admin/sem-permissao"]) expect(permissaoDaRota(t)).toBeNull();
  });

  it("subtelas herdam a permissão da área e a busca na URL não muda nada", () => {
    expect(permissaoDaRota("/admin/clientes/c1")).toBe("clientes");
    expect(permissaoDaRota("/admin/relatorios/curva-abc-valor/exportar")).toBe("relatorios");
    expect(permissaoDaRota("/admin/pedidos?pedido=48212")).toBe("pedidos.ver");
  });

  it("não confunde prefixos parecidos", () => {
    expect(permissaoDaRota("/admin/linksx")).toBeNull();
    expect(permissaoDaRota("/admin/usuarios-velho")).toBeNull();
  });

  it("todas as telas do menu do painel têm dono (menos as abertas a todos)", () => {
    const abertas = new Set(["/admin", "/admin/conta", "/admin/mapa"]);
    const telas = areas.flatMap((a) => (a.subs ?? [{ href: a.href }]).map((s) => s.href));
    const sem = telas.filter((t) => !abertas.has(t) && permissaoDaRota(t) === null);
    expect(sem).toEqual([]);
  });

  it("toda pasta de tela do painel está no mapa de permissões ou é aberta de propósito", () => {
    const raiz = path.resolve(import.meta.dirname, "../../app/admin/(painel)");
    const abertas = new Set(["conta", "mapa", "sem-permissao"]);
    const pastas = readdirSync(raiz).filter((p) => statSync(path.join(raiz, p)).isDirectory());
    const esquecidas = pastas.filter((p) => !abertas.has(p) && permissaoDaRota(`/admin/${p}`) === null);
    expect(esquecidas).toEqual([]);
  });

  it("o Administrador tem tudo, menos o recorte 'só as próprias vendas'", () => {
    const p = permissoesEfetivas(PERFIL_ADMIN, []);
    expect(p).toHaveLength(CHAVES.length - 1);
    expect(p).not.toContain("vendas.proprias");
  });

  it("outros perfis ficam só com o que foi gravado e ignoram chaves desconhecidas", () => {
    expect(permissoesEfetivas("Vendedor", ["links", "xyz", "clientes"])).toEqual(["links", "clientes"]);
  });

  it("os 5 perfis aprovados batem com a especificação", () => {
    expect(PERFIS_PADRAO.map((p) => p.nome)).toEqual(["Administrador", "Operação/expedição", "Cadastro/catálogo", "Vendedor", "Analista de risco"]);
    const vendedor = PERFIS_PADRAO.find((p) => p.nome === "Vendedor")!;
    expect(vendedor.descontoMax).toBe(5);
    expect(pode(vendedor.permissoes, "usuarios")).toBe(false);
    expect(pode(vendedor.permissoes, permissaoDaRota("/admin/links"))).toBe(true);
  });
});
