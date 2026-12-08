import type { Metadata } from "next";
import { connection } from "next/server";
import { meusEnderecos } from "@/modules/clientes/repositorio";
import { AreaCliente, exigirCliente } from "../area";
import { Enderecos } from "./enderecos";

export const metadata: Metadata = { title: "Meus endereços", robots: { index: false } };

export default async function EnderecosPage() {
  await connection();
  const c = await exigirCliente("/conta/enderecos");
  const lista = await meusEnderecos(c.id);
  return (
    <AreaCliente c={c} atual="/conta/enderecos" titulo="Endereços">
      <Enderecos lista={lista.map((e) => ({ id: e.id, apelido: e.apelido, destinatario: e.destinatario, cep: e.cep, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cidade: e.cidade, uf: e.uf, principal: e.principal }))} />
    </AreaCliente>
  );
}
