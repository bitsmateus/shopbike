import { describe, expect, it } from "vitest";
import { altPadrao, conferirImagem, larguraPara, largurasPara, lerNomeVariante, MAX_BYTES, MIN_LADO_VITRINE, srcSet, srcSetDaUrl, urlImagemVitrine, urlMidia } from "./regras";

describe("imagens do editor visual", () => {
  const ID = "0b6f3a52-1d1e-4c3b-9f7a-111111111111";
  it("banner de faixa (1440 × 232) é aceito na vitrine, não como foto de produto", () => {
    const faixa = { formato: "png", largura: 1440, altura: 232, bytes: 50_000 };
    expect(conferirImagem(faixa).ok).toBe(false);
    expect(conferirImagem(faixa, MIN_LADO_VITRINE)).toEqual({ ok: true, avisos: [] });
    expect(conferirImagem({ ...faixa, altura: 60 }, MIN_LADO_VITRINE).ok).toBe(false);
  });
  it("o site guarda a URL da maior largura; dela sai o srcset completo em WebP e AVIF", () => {
    const url = urlImagemVitrine(ID, [160, 480, 960, 1440]);
    expect(url).toBe(`/api/midia/${ID}/1440.webp`);
    expect(srcSetDaUrl(url)).toEqual({ srcSet: srcSet(ID, [160, 480, 960, 1440]), srcSetAvif: srcSet(ID, [160, 480, 960, 1440], "avif") });
    expect(srcSetDaUrl("/api/vitrine/midia/x.png")).toBeNull();
    expect(srcSetDaUrl("https://exemplo.com/a.webp")).toBeNull();
  });
});

describe("largurasPara", () => {
  it("gera todas as larguras para foto grande, sem passar de 1600", () => {
    expect(largurasPara(4000)).toEqual([160, 480, 960, 1600]);
    expect(largurasPara(1600)).toEqual([160, 480, 960, 1600]);
  });
  it("nunca amplia: a maior é a própria largura", () => {
    expect(largurasPara(1200)).toEqual([160, 480, 960, 1200]);
    expect(largurasPara(960)).toEqual([160, 480, 960]);
    expect(largurasPara(300)).toEqual([160, 300]);
  });
});

describe("conferirImagem", () => {
  const base = { formato: "jpeg", largura: 2000, altura: 1500, bytes: 800_000 };
  it("aceita foto boa sem aviso", () => {
    expect(conferirImagem(base)).toEqual({ ok: true, avisos: [] });
  });
  it("recusa formato fora da lista (ex.: HEIC, GIF)", () => {
    expect(conferirImagem({ ...base, formato: "heif" }).ok).toBe(false);
    expect(conferirImagem({ ...base, formato: "gif" }).ok).toBe(false);
  });
  it("recusa arquivo pesado, gigante ou pequeno demais", () => {
    expect(conferirImagem({ ...base, bytes: MAX_BYTES + 1 }).ok).toBe(false);
    expect(conferirImagem({ ...base, largura: 9000, altura: 6000 }).ok).toBe(false);
    expect(conferirImagem({ ...base, largura: 1200, altura: 250 }).ok).toBe(false);
  });
  it("aceita foto pequena com aviso de nitidez", () => {
    const r = conferirImagem({ ...base, largura: 800, altura: 600 });
    expect(r.ok && r.avisos.length).toBe(1);
  });
});

describe("endereços", () => {
  const id = "0b0e7c8a-3f7e-4b1a-9d43-2f8a4b5c6d7e";
  it("monta url e srcset", () => {
    expect(urlMidia(id, 480)).toBe(`/api/midia/${id}/480.webp`);
    expect(srcSet(id, [160, 480], "avif")).toBe(`/api/midia/${id}/160.avif 160w, /api/midia/${id}/480.avif 480w`);
  });
  it("escolhe a menor largura que cobre o alvo", () => {
    expect(larguraPara([160, 480, 960], 200)).toBe(480);
    expect(larguraPara([160, 480, 960], 2000)).toBe(960);
  });
  it("só aceita nomes de variante (o original não é servido)", () => {
    expect(lerNomeVariante("480.webp")).toEqual({ largura: 480, formato: "webp" });
    expect(lerNomeVariante("original.jpg")).toBeNull();
    expect(lerNomeVariante("../480.webp")).toBeNull();
  });
});

describe("altPadrao", () => {
  it("nome, cor e posição", () => {
    expect(altPadrao("Bike Aro 29", "Preto", 1)).toBe("Bike Aro 29 – Preto");
    expect(altPadrao("Bike Aro 29", "", 3)).toBe("Bike Aro 29 (foto 3)");
  });
});
