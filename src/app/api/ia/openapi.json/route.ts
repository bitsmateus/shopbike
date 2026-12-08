import { NextResponse } from "next/server";
import { documentoOpenApi } from "@/modules/api/openapi";
import { urlDaLoja } from "@/modules/loja/repositorio";

/* Documentação da API para a IA (OpenAPI 3.1). Pública: não tem dado da loja, só o formato. */
export function GET() {
  return NextResponse.json(documentoOpenApi(urlDaLoja()), { headers: { "cache-control": "public, max-age=300" } });
}
