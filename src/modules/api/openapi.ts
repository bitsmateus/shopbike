/* Documentação OpenAPI 3.1 da API para a IA (Passo 26). Servida em /api/ia/openapi.json, sem token (não tem dado). */

const erro = { type: "object", properties: { erro: { type: "string" } }, required: ["erro"] } as const;
const respostaErro = (descricao: string) => ({ description: descricao, content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } });

const preco = {
  type: "object",
  description: "Valores em centavos (inteiro) e o texto pronto em reais. Sob consulta: centavos null.",
  properties: {
    centavos: { type: ["integer", "null"] },
    texto: { type: "string", example: "R$ 4.499,00" },
    deCentavos: { type: ["integer", "null"], description: "preço riscado, quando há" },
    emPromocao: { type: "boolean" },
    parcelas: {
      type: ["object", "null"],
      properties: { vezes: { type: "integer" }, valorCentavos: { type: "integer" }, texto: { type: "string", example: "10x de R$ 449,90 sem juros" } },
    },
    pix: { type: ["object", "null"], properties: { centavos: { type: "integer" }, texto: { type: "string", example: "R$ 4.049,10 no Pix" } } },
  },
} as const;

const resumo = {
  type: "object",
  properties: {
    slug: { type: "string" },
    nome: { type: "string" },
    marca: { type: "string" },
    categoria: { type: "string" },
    url: { type: "string", format: "uri", description: "página pública do produto" },
    preco: { $ref: "#/components/schemas/Preco" },
    disponivel: { type: "integer", description: "unidades disponíveis somando as variações" },
    tamanhos: { type: "array", items: { type: "string" } },
    aros: { type: "array", items: { type: "string" } },
    cores: { type: "array", items: { type: "string" } },
    foto: { type: ["string", "null"], format: "uri" },
  },
} as const;

export function documentoOpenApi(base: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "ShopBike · API para a IA de vendas",
      version: "1.0.0",
      description:
        "Catálogo e status de pedido para o agente de IA (n8n). Autenticação: Authorization: Bearer sb_live_… (token criado em Painel › Integrações; cada token tem os acessos e o limite por minuto dele). Dinheiro sempre em centavos, com o texto em reais ao lado.",
    },
    servers: [{ url: base }],
    security: [{ token: [] }],
    components: {
      securitySchemes: { token: { type: "http", scheme: "bearer", description: "sb_live_…" } },
      schemas: {
        Erro: erro,
        Preco: preco,
        ProdutoResumo: resumo,
        Produto: {
          type: "object",
          description: "Detalhe na cor pedida (id slug~cor). Opções, estoque e fotos são dessa cor; as outras cores com estoque vêm em outrasCores.",
          properties: {
            encontrado: { type: "boolean" },
            id: { type: "string", example: "bicicleta-aro-29-xyz~azul" },
            nome: { type: "string" },
            marca: { type: "string" },
            cor: { type: ["string", "null"] },
            link: { type: "string", format: "uri" },
            emEstoque: { type: "boolean" },
            estoqueTotal: { type: "integer" },
            preco: { $ref: "#/components/schemas/Preco" },
            opcoes: { type: "array", items: { type: "object", properties: { sku: { type: "string" }, opcao: { type: "string", example: "Quadro: 17, Cor: Azul, Aro: 29" }, qtd: { type: "integer" } } } },
            outrasCores: { type: "array", items: { type: "object", properties: { id: { type: "string" }, cor: { type: "string" }, link: { type: "string", format: "uri" } } } },
            categorias: { type: "array", items: { type: "string" } },
            descricaoCurta: { type: "string" },
            descricao: { type: "string" },
            ficha: { type: "array", items: { type: "object", properties: { nome: { type: "string" }, valor: { type: "string" } } } },
            garantia: { type: "string" },
            seminova: { type: ["object", "null"] },
            fotos: { type: "array", items: { type: "string", format: "uri" } },
          },
        },
        LinhaCatalogo: {
          type: "object",
          description: "Uma linha por produto + cor com estoque. Dinheiro em centavos.",
          properties: {
            produtoId: { type: "string", description: "slug, ou slug~cor quando o produto tem mais de uma cor" },
            nome: { type: "string", description: "com a cor no fim quando há mais de uma" },
            marca: { type: "string" },
            cor: { type: ["string", "null"] },
            permalink: { type: "string", format: "uri" },
            precoCentavos: { type: "integer", description: "preço no cartão" },
            precoDeCentavos: { type: ["integer", "null"] },
            precoPixCentavos: { type: "integer", description: "com o desconto do Pix configurado na loja" },
            promo: { type: "boolean" },
            estoque: { type: "integer" },
            variantes: { type: "array", items: { type: "object", properties: { sku: { type: "string" }, attr: { type: "string" }, qtd: { type: "integer" } } } },
            quadros: { type: "array", items: { type: "string" }, example: ["15,5", "17"] },
            aros: { type: "array", items: { type: "string" } },
            tipo: { type: "string", enum: ["bike", "ebike", "seminova", "peca", "acessorio", "vestuario", "outro"] },
            categorias: { type: "string", example: "Bicicletas > Mountain Bike" },
            categoriaLink: { type: ["string", "null"], format: "uri" },
            descricao: { type: "string", description: "até 600 caracteres" },
            busca: { type: "string", description: "texto normalizado (sem acento, minúsculas) para busca por palavra" },
          },
        },
        Pedido: {
          type: "object",
          properties: {
            numero: { type: "integer" },
            status: {
              type: "object",
              properties: {
                codigo: {
                  type: "string",
                  enum: ["aguardando_pagamento", "em_conferencia", "pago", "em_separacao", "faturado", "enviado", "pronto_para_retirar", "entregue", "cancelado", "nao_concluido"],
                },
                texto: { type: "string" },
              },
            },
            primeiroNome: { type: "string" },
            criadoEm: { type: "string", format: "date-time" },
            pagoEm: { type: ["string", "null"], format: "date-time" },
            pagamento: { type: "string", example: "Cartão de crédito em 10x" },
            total: { type: "object", properties: { centavos: { type: "integer" }, texto: { type: "string" } } },
            entrega: { type: "object", properties: { forma: { type: "string" }, retirada: { type: "boolean" }, prazo: { type: "string" } } },
            itens: { type: "array", items: { type: "object", properties: { nome: { type: "string" }, variacao: { type: "string" }, qtd: { type: "integer" } } } },
          },
        },
      },
    },
    paths: {
      "/api/ia/produtos": {
        get: {
          summary: "Busca de produtos",
          description: "Acesso: catálogo. Texto com correção de digitação e sinônimos (a mesma busca da loja), mais filtros. Sem q nem categoria: os atualizados por último.",
          parameters: [
            { name: "q", in: "query", schema: { type: "string", maxLength: 100 }, description: "texto livre, ex.: mtb aro 29" },
            { name: "categoria", in: "query", schema: { type: "string" }, description: "slug da categoria (inclui as de baixo), ex.: mountain-bike" },
            { name: "min", in: "query", schema: { type: "number" }, description: "preço mínimo em reais" },
            { name: "max", in: "query", schema: { type: "number" }, description: "preço máximo em reais" },
            { name: "aro", in: "query", schema: { type: "string" }, description: "ex.: 29" },
            { name: "tamanho", in: "query", schema: { type: "string" }, description: "ex.: M, 17" },
            { name: "disponivel", in: "query", schema: { type: "string", enum: ["1", "0"], default: "1" }, description: "0 inclui os sem estoque" },
            { name: "limite", in: "query", schema: { type: "integer", minimum: 1, maximum: 20, default: 10 } },
          ],
          responses: {
            "200": {
              description: "Produtos",
              content: { "application/json": { schema: { type: "object", properties: { total: { type: "integer" }, produtos: { type: "array", items: { $ref: "#/components/schemas/ProdutoResumo" } } } } } },
            },
            "400": respostaErro("Parâmetro inválido"),
            "401": respostaErro("Token ausente ou inválido"),
            "403": respostaErro("Token sem acesso ao catálogo"),
            "429": respostaErro("Limite por minuto atingido (cabeçalho Retry-After)"),
          },
        },
      },
      "/api/ia/catalogo": {
        get: {
          summary: "Catálogo para sincronizar",
          description: "Acesso: catálogo. Todos os produtos ativos com estoque, uma linha por produto + cor. Feito para a sincronização periódica da IA (a cada 1 ou 2 horas, não a cada mensagem).",
          responses: {
            "200": {
              description: "Catálogo",
              content: {
                "application/json": {
                  schema: { type: "object", properties: { geradoEm: { type: "string", format: "date-time" }, total: { type: "integer" }, itens: { type: "array", items: { $ref: "#/components/schemas/LinhaCatalogo" } } } },
                },
              },
            },
            "401": respostaErro("Token ausente ou inválido"),
            "403": respostaErro("Token sem acesso ao catálogo"),
            "429": respostaErro("Limite por minuto atingido"),
          },
        },
      },
      "/api/ia/categorias": {
        get: {
          summary: "Categorias da loja",
          description: "Acesso: catálogo. Categorias visíveis, com a trilha e o link da página (para a IA mandar a página com todas as opções).",
          responses: {
            "200": {
              description: "Categorias",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { categorias: { type: "array", items: { type: "object", properties: { slug: { type: "string" }, nome: { type: "string" }, trilha: { type: "string" }, link: { type: "string", format: "uri" } } } } },
                  },
                },
              },
            },
            "401": respostaErro("Token ausente ou inválido"),
          },
        },
      },
      "/api/ia/frete": {
        post: {
          summary: "Frete e prazo para um produto",
          description: "Acesso: catálogo. As mesmas opções da página do produto (frete grátis, retirada, tabelas), com valor e prazo.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["produto", "cep"],
                  properties: { produto: { type: "string", description: "id do catálogo (slug ou slug~cor) ou o link do produto" }, cep: { type: "string", example: "88701-000" }, tamanho: { type: "string" } },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Opções (ok=false: este CEP não tem entrega pelo site)",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      ok: { type: "boolean" },
                      cep: { type: "string" },
                      opcoes: {
                        type: "array",
                        items: { type: "object", properties: { tipo: { type: "string" }, retirada: { type: "boolean" }, valorCentavos: { type: "integer" }, valor: { type: "string", example: "R$ 67,37" }, prazo: { type: "string" } } },
                      },
                    },
                  },
                },
              },
            },
            "400": respostaErro("CEP ou produto inválido"),
            "404": respostaErro("Produto não encontrado"),
          },
        },
      },
      "/api/ia/produtos/{id}": {
        get: {
          summary: "Detalhe do produto",
          description: "Acesso: catálogo. id do catálogo (slug ou slug~cor). Opções com estoque, outras cores, fotos, ficha técnica e URL pública. Slug antigo leva ao produto atual.",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "Produto", content: { "application/json": { schema: { type: "object", properties: { produto: { $ref: "#/components/schemas/Produto" } } } } } },
            "401": respostaErro("Token ausente ou inválido"),
            "403": respostaErro("Token sem acesso ao catálogo"),
            "404": respostaErro("Produto não encontrado ou fora da loja"),
            "429": respostaErro("Limite por minuto atingido"),
          },
        },
      },
      "/api/ia/pedidos/status": {
        post: {
          summary: "Status do pedido (número + CPF)",
          description:
            "Acesso: pedidos. O CPF (ou CNPJ) do comprador vai no corpo, nunca na URL. Número com documento que não confere responde 404, igual a pedido inexistente. Não devolve endereço, e-mail, telefone nem dados de pagamento além da forma.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { type: "object", required: ["numero", "cpf"], properties: { numero: { type: "integer", example: 10234 }, cpf: { type: "string", example: "123.456.789-09" } } },
              },
            },
          },
          responses: {
            "200": { description: "Pedido", content: { "application/json": { schema: { type: "object", properties: { pedido: { $ref: "#/components/schemas/Pedido" } } } } } },
            "400": respostaErro("Número ou CPF inválido"),
            "401": respostaErro("Token ausente ou inválido"),
            "403": respostaErro("Token sem acesso a pedidos"),
            "404": respostaErro("Pedido não encontrado para este número e CPF"),
            "429": respostaErro("Limite por minuto atingido"),
          },
        },
      },
    },
  };
}
