"use client";

/*
 * Fotos do produto: enviar (várias de uma vez, arrastando ou escolhendo), ordenar, texto alternativo,
 * cor e remover. Cada mudança grava na hora (não depende do "Salvar" do formulário).
 */
import { useRef, useState, useTransition } from "react";
import { cn } from "@/lib/format";
import * as acoes from "@/modules/catalogo/acoes";
import { MINIMO_FOTOS } from "@/modules/catalogo/qualidade";
import type { FotoProduto } from "@/modules/catalogo/repositorio";
import { larguraPara, MAX_BYTES, MAX_FOTOS_PRODUTO, TIPOS_ACEITOS, urlMidia } from "@/modules/midia";
import { Icon } from "@/ui/icons";
import { Botao } from "@/ui/painel/ui";

type Props = {
  produtoId: string | null;
  inicial: FotoProduto[];
  cores: string[];
  avisar: (t: string) => void;
  onQuantidade: (n: number) => void;
};

export function FotosProduto({ produtoId, inicial, cores, avisar, onQuantidade }: Props) {
  const [fotos, setFotos] = useState(inicial);
  const [salvas, setSalvas] = useState(inicial);
  const [erros, setErros] = useState<string[]>([]);
  const [enviando, setEnviando] = useState<{ atual: number; total: number } | null>(null);
  const [corEnvio, setCorEnvio] = useState("");
  const [sobre, setSobre] = useState(false);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [, iniciar] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const aplicar = (lista: FotoProduto[]) => {
    setFotos(lista);
    setSalvas(lista);
    onQuantidade(lista.length);
  };

  if (!produtoId)
    return (
      <div className="grid place-items-center rounded-2xl border-2 border-dashed border-black/15 px-4 py-8 text-center text-sm text-muted">
        <Icon name="imagem" className="size-6" />
        <p className="mt-2 font-semibold text-ink">Salve o produto para enviar fotos</p>
        <p>As fotos ficam ligadas ao produto já gravado.</p>
      </div>
    );

  const enviar = async (arquivos: File[]) => {
    if (!arquivos.length || enviando) return;
    const problemas: string[] = [];
    const vagas = MAX_FOTOS_PRODUTO - fotos.length;
    if (arquivos.length > vagas) problemas.push(`Limite de ${MAX_FOTOS_PRODUTO} fotos: ${arquivos.length - Math.max(vagas, 0)} arquivo(s) ficaram de fora.`);
    const fila = arquivos.slice(0, Math.max(vagas, 0)).filter((a) => {
      if (a.size > MAX_BYTES) problemas.push(`${a.name}: acima de ${MAX_BYTES / 1024 / 1024} MB.`);
      else if (!TIPOS_ACEITOS.split(",").includes(a.type)) problemas.push(`${a.name}: use JPG, PNG, WebP ou AVIF.`);
      else return true;
      return false;
    });
    let ok = 0;
    for (const [i, a] of fila.entries()) {
      setEnviando({ atual: i + 1, total: fila.length });
      const dados = new FormData();
      dados.set("arquivo", a);
      dados.set("cor", corEnvio);
      try {
        const r = await acoes.enviarFotoProduto(produtoId, dados);
        if (r.ok) {
          aplicar(r.fotos);
          problemas.push(...r.avisos);
          ok++;
        } else problemas.push(r.erro);
      } catch {
        problemas.push(`${a.name}: falha no envio (conexão ou arquivo grande demais).`);
      }
    }
    setEnviando(null);
    setErros(problemas);
    if (ok) avisar(ok === 1 ? "Foto enviada" : `${ok} fotos enviadas`);
  };

  const gravar = (lista: FotoProduto[], msg: string) => {
    setFotos(lista);
    iniciar(async () => {
      const r = await acoes.salvarFotos(
        produtoId,
        lista.map((f) => ({ id: f.id, alt: f.alt, cor: f.cor })),
      );
      if (r.ok) {
        aplicar(r.fotos);
        setErros([]);
        avisar(msg);
      } else {
        setFotos(salvas);
        setErros([r.erro]);
      }
    });
  };

  const mover = (de: number, para: number) => {
    if (para < 0 || para >= fotos.length || de === para) return;
    const lista = [...fotos];
    const [f] = lista.splice(de, 1);
    lista.splice(para, 0, f);
    gravar(lista, para === 0 ? "Capa trocada" : "Ordem salva");
  };

  const mudaLocal = (id: string, v: Partial<FotoProduto>) => setFotos((x) => x.map((f) => (f.id === id ? { ...f, ...v } : f)));

  const gravarAlt = (id: string) => {
    const f = fotos.find((x) => x.id === id)!;
    if (f.alt === salvas.find((x) => x.id === id)?.alt) return;
    if (!f.alt.trim()) {
      setErros(["Toda foto precisa de texto alternativo."]);
      setFotos(salvas);
      return;
    }
    gravar(fotos, "Texto alternativo salvo");
  };

  const remover = (id: string) => {
    if (!window.confirm("Remover esta foto do produto?")) return;
    iniciar(async () => {
      const r = await acoes.removerFoto(produtoId, id);
      if (r.ok) {
        aplicar(r.fotos);
        avisar("Foto removida");
      } else setErros([r.erro]);
    });
  };

  return (
    <div>
      <div
        onDragOver={(e) => {
          if (arrastando !== null) return;
          e.preventDefault();
          setSobre(true);
        }}
        onDragLeave={() => setSobre(false)}
        onDrop={(e) => {
          if (arrastando !== null) return;
          e.preventDefault();
          setSobre(false);
          enviar(Array.from(e.dataTransfer.files));
        }}
        className={cn("grid place-items-center rounded-2xl border-2 border-dashed px-4 py-6 text-center text-sm text-muted transition", sobre ? "border-red bg-red-50" : "border-black/15")}
      >
        <Icon name="imagem" className="size-6" />
        {enviando ? (
          <p className="mt-2 font-semibold text-ink" role="status">
            Enviando {enviando.atual} de {enviando.total}…
          </p>
        ) : (
          <>
            <p className="mt-2 font-semibold text-ink">Arraste as fotos aqui ou</p>
            <Botao tom="ghost" tamanho="card" className="mt-2" onClick={() => input.current?.click()} disabled={fotos.length >= MAX_FOTOS_PRODUTO}>
              <Icon name="plus" className="size-4" /> Escolher fotos
            </Botao>
            <p className="mt-2 text-xs">
              JPG, PNG, WebP ou AVIF, até {MAX_BYTES / 1024 / 1024} MB. Ideal: 1600 px ou mais, fundo claro. O cadastro completo pede {MINIMO_FOTOS} fotos.
            </p>
          </>
        )}
        {cores.length > 0 && !enviando && (
          <label className="mt-3 flex items-center gap-2 text-xs">
            Fotos da cor
            <select value={corEnvio} onChange={(e) => setCorEnvio(e.target.value)} className="h-8 rounded-lg bg-white px-2 text-xs campo">
              <option value="">Todas as cores</option>
              {cores.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <input
          ref={input}
          type="file"
          accept={TIPOS_ACEITOS}
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            enviar(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>

      {erros.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-xl bg-danger-50 px-3 py-2 text-xs font-medium text-danger" role="alert">
          {erros.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}

      {fotos.length > 0 && (
        <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {fotos.map((f, i) => (
            <li
              key={f.id}
              data-foto={i}
              draggable
              onDragStart={() => setArrastando(i)}
              onDragEnd={() => setArrastando(null)}
              onDragOver={(e) => arrastando !== null && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (arrastando !== null) mover(arrastando, i);
                setArrastando(null);
              }}
              className={cn("rounded-2xl bg-white p-2 ring-1 ring-black/5", arrastando === i && "opacity-50")}
            >
              <div className="relative aspect-square overflow-hidden rounded-xl bg-snow">
                {/* eslint-disable-next-line @next/next/no-img-element -- versão já gerada no envio (WebP) */}
                <img src={urlMidia(f.midiaId, larguraPara(f.larguras, 320))} alt={f.alt} className="size-full object-contain" loading="lazy" />
                <span className={cn("absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold", i === 0 ? "bg-ink text-white" : "bg-white/90 text-ink")}>{i === 0 ? "Capa" : i + 1}</span>
                <button
                  type="button"
                  onClick={() => remover(f.id)}
                  className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-white/90 text-ink ring-1 ring-black/10 hover:text-danger"
                  aria-label={`Remover a foto ${i + 1}`}
                  title="Remover"
                >
                  <Icon name="close" className="size-3.5" />
                </button>
              </div>
              <div className="mt-1 flex items-center gap-1">
                <span className="text-[11px] text-muted">
                  {f.largura} × {f.altura}
                </span>
                <span className="ml-auto flex gap-1">
                  <button type="button" onClick={() => mover(i, i - 1)} disabled={i === 0} className="grid size-7 place-items-center rounded-lg bg-snow disabled:opacity-30" aria-label={`Mover a foto ${i + 1} para trás`} title="Para trás">
                    <Icon name="chevronLeft" className="size-4" />
                  </button>
                  <button type="button" onClick={() => mover(i, i + 1)} disabled={i === fotos.length - 1} className="grid size-7 place-items-center rounded-lg bg-snow disabled:opacity-30" aria-label={`Mover a foto ${i + 1} para frente`} title="Para frente">
                    <Icon name="chevronRight" className="size-4" />
                  </button>
                </span>
              </div>
              <label className="mt-1 block">
                <span className="sr-only">Texto alternativo da foto {i + 1}</span>
                <input
                  value={f.alt}
                  maxLength={200}
                  onChange={(e) => mudaLocal(f.id, { alt: e.target.value })}
                  onBlur={() => gravarAlt(f.id)}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  placeholder="Texto alternativo"
                  title="Texto alternativo: descreve a foto para quem usa leitor de tela e para o Google"
                  className="h-8 w-full rounded-lg bg-snow px-2 text-xs campo"
                />
              </label>
              {cores.length > 0 && (
                <select
                  value={f.cor}
                  onChange={(e) => gravar(fotos.map((x) => (x.id === f.id ? { ...x, cor: e.target.value } : x)), "Cor da foto salva")}
                  aria-label={`Cor da foto ${i + 1}`}
                  className="mt-1.5 h-8 w-full rounded-lg bg-snow px-1.5 text-xs campo"
                >
                  <option value="">Todas as cores</option>
                  {/* cor que saiu das variações continua visível até trocarem */}
                  {[...new Set([...cores, f.cor].filter(Boolean))].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
