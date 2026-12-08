"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import * as acoes from "@/modules/clientes/acoes";
import { CampoSenha } from "@/ui/campo-senha";
import { mascaraFone } from "@/ui/loja/mascaras";
import { Campo } from "@/ui/loja/pagamento";

type Dados = { nome: string; whatsapp: string; nascimento: string; marketingEmail: boolean; marketingWhatsapp: boolean };

const cartao = "rounded-3xl p-5 ring-1 ring-line";
const botao = "inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 font-semibold text-white transition hover:opacity-90 disabled:opacity-60";
const campoSenha = "h-12 w-full rounded-xl bg-white px-4 text-[15px] ring-1 ring-line-2 outline-none transition placeholder:text-faint focus:ring-2 focus:ring-ink";

function Retorno({ r }: { r: { ok: boolean; msg: string } | null }) {
  if (!r) return null;
  return (
    <p role={r.ok ? "status" : "alert"} className={`text-sm font-semibold ${r.ok ? "text-ok" : "text-red"}`}>
      {r.msg}
    </p>
  );
}

export function FormDados({ inicial, email, documento, temSenha }: { inicial: Dados; email: string; documento: string; temSenha: boolean }) {
  const router = useRouter();
  const [d, setD] = useState({ ...inicial, whatsapp: mascaraFone(inicial.whatsapp) });
  const [rDados, setRDados] = useState<{ ok: boolean; msg: string } | null>(null);
  const [senha, setSenha] = useState({ atual: "", nova: "" });
  const [rSenha, setRSenha] = useState<{ ok: boolean; msg: string } | null>(null);
  const [novoEmail, setNovoEmail] = useState("");
  const [codigo, setCodigo] = useState("");
  const [esperandoCodigo, setEsperandoCodigo] = useState(false);
  const [rEmail, setREmail] = useState<{ ok: boolean; msg: string } | null>(null);
  const [ocupado, setOcupado] = useState("");

  const rodar = async (qual: string, fn: () => Promise<void>) => {
    setOcupado(qual);
    try {
      await fn();
    } catch {
      alert("Não foi possível falar com a loja. Tente de novo.");
    }
    setOcupado("");
  };

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <form
        className={`${cartao} grid gap-3 sm:grid-cols-2`}
        onSubmit={(e) => {
          e.preventDefault();
          void rodar("dados", async () => {
            const r = await acoes.salvarDados(d);
            setRDados(r.ok ? { ok: true, msg: "Dados salvos." } : { ok: false, msg: r.erro });
            if (r.ok) router.refresh();
          });
        }}
      >
        <h2 className="font-bold sm:col-span-2">Cadastro</h2>
        <p className="text-sm text-muted sm:col-span-2">{documento} · para mudar o CPF/CNPJ, fale com a loja.</p>
        <Campo label="Nome completo" autoComplete="name" className="sm:col-span-2" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} required />
        <Campo label="WhatsApp" type="tel" autoComplete="tel-national" value={d.whatsapp} onChange={(e) => setD({ ...d, whatsapp: mascaraFone(e.target.value) })} required />
        <Campo label="Nascimento" type="date" value={d.nascimento} onChange={(e) => setD({ ...d, nascimento: e.target.value })} />
        <fieldset className="space-y-2 text-sm sm:col-span-2">
          <legend className="mb-1 font-semibold">Ofertas e novidades</legend>
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" className="size-4 accent-[var(--color-red)]" checked={d.marketingEmail} onChange={(e) => setD({ ...d, marketingEmail: e.target.checked })} /> Por e-mail
          </label>
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" className="size-4 accent-[var(--color-red)]" checked={d.marketingWhatsapp} onChange={(e) => setD({ ...d, marketingWhatsapp: e.target.checked })} /> Pelo WhatsApp
          </label>
          <p className="text-xs text-faint">Avisos do pedido (pagamento, envio, troca) chegam sempre; isto vale só para ofertas.</p>
        </fieldset>
        <div className="flex items-center gap-3 sm:col-span-2">
          <button className={botao} disabled={ocupado === "dados"}>
            {ocupado === "dados" ? "Salvando…" : "Salvar"}
          </button>
          <Retorno r={rDados} />
        </div>
      </form>

      <div className="grid content-start gap-5">
        <div className={`${cartao} space-y-3`}>
          <h2 className="font-bold">E-mail</h2>
          <p className="text-sm text-muted">
            Atual: <strong className="text-ink">{email}</strong>
          </p>
          {!esperandoCodigo ? (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void rodar("email", async () => {
                  const r = await acoes.pedirNovoEmail(novoEmail);
                  if (!r.ok) return setREmail({ ok: false, msg: r.erro });
                  setEsperandoCodigo(true);
                  setREmail({ ok: true, msg: `Mandamos um código para ${novoEmail}.` });
                });
              }}
            >
              <Campo label="Novo e-mail" type="email" autoComplete="email" className="min-w-0 flex-1" value={novoEmail} onChange={(e) => setNovoEmail(e.target.value)} required />
              <button className={botao} disabled={ocupado === "email"}>
                Trocar
              </button>
            </form>
          ) : (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void rodar("email", async () => {
                  const r = await acoes.confirmarNovoEmail(codigo);
                  if (!r.ok) return setREmail({ ok: false, msg: r.erro });
                  setEsperandoCodigo(false);
                  setNovoEmail("");
                  setCodigo("");
                  setREmail({ ok: true, msg: "E-mail trocado." });
                  router.refresh();
                });
              }}
            >
              <Campo label="Código recebido no e-mail novo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="min-w-0 flex-1" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} required />
              <button className={botao} disabled={ocupado === "email" || codigo.length !== 6}>
                Confirmar
              </button>
            </form>
          )}
          <Retorno r={rEmail} />
        </div>

        <form
          className={`${cartao} space-y-3`}
          onSubmit={(e) => {
            e.preventDefault();
            void rodar("senha", async () => {
              const r = await acoes.trocarSenha(senha.atual, senha.nova);
              setRSenha(r.ok ? { ok: true, msg: temSenha ? "Senha trocada." : "Senha criada. Da próxima vez, entre com ela." } : { ok: false, msg: r.erro });
              if (r.ok) {
                setSenha({ atual: "", nova: "" });
                router.refresh();
              }
            });
          }}
        >
          <h2 className="font-bold">{temSenha ? "Trocar a senha" : "Criar uma senha"}</h2>
          {!temSenha && <p className="text-sm text-muted">Você entrou com o código. Com uma senha, dá para entrar sem esperar o e-mail.</p>}
          {temSenha && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-ink-2">Senha atual</span>
              <CampoSenha className={campoSenha} aria-label="Senha atual" autoComplete="current-password" value={senha.atual} onChange={(e) => setSenha({ ...senha, atual: e.target.value })} required />
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink-2">Senha nova (8 caracteres ou mais)</span>
            <CampoSenha className={campoSenha} aria-label="Senha nova" autoComplete="new-password" value={senha.nova} onChange={(e) => setSenha({ ...senha, nova: e.target.value })} required />
          </label>
          <div className="flex items-center gap-3">
            <button className={botao} disabled={ocupado === "senha"}>
              {temSenha ? "Trocar senha" : "Criar senha"}
            </button>
            <Retorno r={rSenha} />
          </div>
        </form>
      </div>
    </div>
  );
}
