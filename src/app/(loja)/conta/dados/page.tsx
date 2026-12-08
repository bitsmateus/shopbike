import type { Metadata } from "next";
import { connection } from "next/server";
import { mascararDocumento } from "@/modules/clientes";
import { meusDados } from "@/modules/clientes/repositorio";
import { AreaCliente, exigirCliente } from "../area";
import { FormDados } from "./form";

export const metadata: Metadata = { title: "Meus dados", robots: { index: false } };

export default async function DadosPage() {
  await connection();
  const c = await exigirCliente("/conta/dados");
  const d = (await meusDados(c.id))!;
  return (
    <AreaCliente c={c} atual="/conta/dados" titulo="Meus dados">
      <FormDados
        inicial={{ nome: d.nome, whatsapp: d.whatsapp, nascimento: d.nascimento ?? "", marketingEmail: d.marketingEmail, marketingWhatsapp: d.marketingWhatsapp }}
        email={d.email}
        documento={`${d.tipo === "pj" ? "CNPJ" : "CPF"} ${mascararDocumento(d.documento)}`}
        temSenha={d.temSenha}
      />
    </AreaCliente>
  );
}
