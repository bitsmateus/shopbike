"use client";

/*
 * Entrar na área do cliente (Passo 23a): com senha, com código no e-mail, ou criar conta.
 * O código pelo WhatsApp entra com as notificações da NX (Passo 24).
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import * as acoes from "@/modules/clientes/acoes";
import { cn } from "@/lib/format";
import { CampoSenha } from "@/ui/campo-senha";
import { mascaraDoc, mascaraFone } from "@/ui/loja/mascaras";
import { Campo } from "@/ui/loja/pagamento";

type Modo = "senha" | "codigo" | "criar";

const botao = "flex h-12 w-full items-center justify-center rounded-full bg-ink font-semibold text-white transition hover:opacity-90 disabled:opacity-60";
const campoSenha = "h-12 w-full rounded-xl bg-white px-4 text-[15px] ring-1 ring-line-2 outline-none transition placeholder:text-faint focus:ring-2 focus:ring-ink";

export function EntrarCliente({ voltar }: { voltar: string }) {
  const router = useRouter();
  const [modo, setModo] = useState<Modo>("senha");
  const [identificador, setIdentificador] = useState("");
  const [senha, setSenha] = useState("");
  const [codigo, setCodigo] = useState("");
  // código enviado: para onde (mostra a tela de digitar o código)
  const [enviadoPara, setEnviadoPara] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [cad, setCad] = useState({ nome: "", documento: "", email: "", whatsapp: "", nascimento: "", senha: "", marketingEmail: false, marketingWhatsapp: false });

  const entrou = () => {
    router.replace(voltar);
    router.refresh();
  };
  const rodar = async (fn: () => Promise<void>) => {
    setErro("");
    setOcupado(true);
    try {
      await fn();
    } catch {
      setErro("Não foi possível falar com a loja. Confira a internet e tente de novo.");
    }
    setOcupado(false);
  };
  const trocar = (m: Modo) => {
    setModo(m);
    setErro("");
    setEnviadoPara(null);
    setCodigo("");
  };

  const formCodigo = (confirmar: () => Promise<void>, reenviar: () => Promise<void>) => (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void rodar(confirmar);
      }}
    >
      <p className="text-sm text-muted">
        Mandamos um código de 6 números para <strong className="text-ink">{enviadoPara}</strong>. Ele vale por 10 minutos.
      </p>
      <Campo label="Código" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} required autoFocus />
      <button className={botao} disabled={ocupado || codigo.length !== 6}>
        {ocupado ? "Conferindo…" : "Confirmar"}
      </button>
      <button type="button" className="w-full text-sm font-semibold underline-offset-2 hover:underline" disabled={ocupado} onClick={() => void rodar(reenviar)}>
        Mandar outro código
      </button>
    </form>
  );

  const pedirCodigo = async () => {
    const r = await acoes.pedirCodigo(identificador);
    if (!r.ok) return setErro(r.erro);
    setEnviadoPara(r.para ?? identificador);
    setCodigo("");
  };

  return (
    <section className="rounded-[28px] p-6 ring-1 ring-line">
      <h1 className="text-2xl font-bold tracking-tight">{modo === "criar" ? "Criar conta" : "Entrar"}</h1>
      <p className="mt-1 text-sm text-muted">Acompanhe pedidos, trocas e favoritos.</p>

      <div role="tablist" aria-label="Como entrar" className="mt-5 grid grid-cols-3 gap-1 rounded-full bg-snow p-1 text-sm font-semibold">
        {(
          [
            ["senha", "Com senha"],
            ["codigo", "Com código"],
            ["criar", "Criar conta"],
          ] as const
        ).map(([m, rotulo]) => (
          <button key={m} role="tab" aria-selected={modo === m} onClick={() => trocar(m)} className={cn("h-10 rounded-full transition", modo === m ? "bg-white shadow-sm" : "text-muted hover:text-ink")}>
            {rotulo}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {modo === "senha" && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void rodar(async () => {
                const r = await acoes.entrarComSenha(identificador, senha);
                if (r.ok) return entrou();
                setErro(r.erro);
              });
            }}
          >
            <Campo label="E-mail ou CPF/CNPJ" autoComplete="username" value={identificador} onChange={(e) => setIdentificador(e.target.value)} required />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-ink-2">Senha</span>
              <CampoSenha className={campoSenha} aria-label="Senha" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
            </label>
            <button className={botao} disabled={ocupado}>
              {ocupado ? "Entrando…" : "Entrar"}
            </button>
            <button type="button" className="w-full text-sm font-semibold underline-offset-2 hover:underline" onClick={() => trocar("codigo")}>
              Esqueci a senha / ainda não tenho senha
            </button>
          </form>
        )}

        {modo === "codigo" &&
          (enviadoPara ? (
            formCodigo(async () => {
              const r = await acoes.entrarComCodigo(identificador, codigo);
              if (r.ok) return entrou();
              setErro(r.erro);
            }, pedirCodigo)
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void rodar(pedirCodigo);
              }}
            >
              <Campo label="E-mail ou CPF/CNPJ" autoComplete="username" value={identificador} onChange={(e) => setIdentificador(e.target.value)} required />
              <button className={botao} disabled={ocupado}>
                {ocupado ? "Enviando…" : "Receber código por e-mail"}
              </button>
              <p className="text-xs text-muted">Comprou na loja sem criar conta? Use o e-mail ou o CPF da compra: o código chega no e-mail e você entra na hora. Dá para criar a senha depois.</p>
            </form>
          ))}

        {modo === "criar" &&
          (enviadoPara ? (
            formCodigo(
              async () => {
                const r = await acoes.confirmarCadastro(cad.documento, codigo);
                if (r.ok) return entrou();
                setErro(r.erro);
              },
              async () => {
                const r = await acoes.criarConta(cad);
                if (!r.ok) return setErro(r.erro);
                setCodigo("");
              },
            )
          ) : (
            <form
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                void rodar(async () => {
                  const r = await acoes.criarConta(cad);
                  if (!r.ok) return setErro(r.erro);
                  setEnviadoPara(r.para ?? cad.email);
                });
              }}
            >
              <Campo label="Nome completo" autoComplete="name" className="sm:col-span-2" value={cad.nome} onChange={(e) => setCad({ ...cad, nome: e.target.value })} required />
              <Campo label="CPF ou CNPJ" inputMode="numeric" value={cad.documento} onChange={(e) => setCad({ ...cad, documento: mascaraDoc(e.target.value) })} required />
              <Campo label="Nascimento (opcional)" type="date" value={cad.nascimento} onChange={(e) => setCad({ ...cad, nascimento: e.target.value })} />
              <Campo label="E-mail" type="email" autoComplete="email" className="sm:col-span-2" value={cad.email} onChange={(e) => setCad({ ...cad, email: e.target.value })} required />
              <Campo label="WhatsApp" type="tel" autoComplete="tel-national" className="sm:col-span-2" value={cad.whatsapp} onChange={(e) => setCad({ ...cad, whatsapp: mascaraFone(e.target.value) })} required />
              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-sm font-medium text-ink-2">Senha (8 caracteres ou mais)</span>
                <CampoSenha className={campoSenha} aria-label="Senha" autoComplete="new-password" value={cad.senha} onChange={(e) => setCad({ ...cad, senha: e.target.value })} required />
              </label>
              <fieldset className="space-y-2 text-sm text-muted sm:col-span-2">
                <legend className="sr-only">Ofertas</legend>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-[var(--color-red)]" checked={cad.marketingEmail} onChange={(e) => setCad({ ...cad, marketingEmail: e.target.checked })} /> Quero receber ofertas por e-mail
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-[var(--color-red)]" checked={cad.marketingWhatsapp} onChange={(e) => setCad({ ...cad, marketingWhatsapp: e.target.checked })} /> Quero receber ofertas pelo WhatsApp
                </label>
              </fieldset>
              <button className={cn(botao, "sm:col-span-2")} disabled={ocupado}>
                {ocupado ? "Criando…" : "Criar conta"}
              </button>
              <p className="text-xs text-muted sm:col-span-2">Vamos mandar um código para o seu e-mail para confirmar que ele é seu.</p>
            </form>
          ))}

        {erro && (
          <p role="alert" className="mt-3 text-sm font-semibold text-red">
            {erro}
          </p>
        )}
      </div>
    </section>
  );
}
