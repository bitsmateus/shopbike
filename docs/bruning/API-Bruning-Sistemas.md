# API Bruning Sistemas (cópia da documentação)

Cópia da documentação pública da Bruning, tirada em 08/12/2026 de
<https://fate-fifth-a06.notion.site/API-Bruning-Sistemas-1c7e713c3460805bac00d1aa8b58337f>
(página "Integrações › API Bruning Sistemas" no Notion da Bruning).

- As seções **Vendas** e **Produtos** estão na íntegra, com tabelas e exemplos como a Bruning publicou (inclusive os erros e as incoerências, marcados com ⚠️).
- **Assinador** e **Ordem de serviço** são da oficina de veículos e não entram na loja; ficam resumidas.
- Os tokens dos exemplos (`9999999999`) são fictícios. O token real da ShopBike fica só na variável `BRUNING_TOKEN` (`.env`), nunca neste arquivo.
- Como a ShopBike usa esta API e as dúvidas em aberto estão em [`INTEGRACAO.md`](./INTEGRACAO.md).

---

## API - Vendas

API para inclusão e requisição de pedidos.

### POST

```
URL: https://xysxl4d0mc.execute-api.sa-east-1.amazonaws.com/v1/vendas?token=9999999999
Métodos: POST
```

Parâmetros (query string):

| Propriedade | Obrigatório | Descrição |
|---|---|---|
| token | obrigatório | Token passado pela Bruning |

#### Layout do JSON para post: `venda`

| Descrição | Tipo | Propriedade | Obrigatório |
|---|---|---|---|
| Data da venda | Date | dt_venda | Sim |
| Hora da venda | Time | hr_venda | Sim |
| ID do vendedor | Number | id_representante | Sim |
| Quantidade de itens selecionados | Number | qtdade_itens | Sim |
| Quantidade de unidades selecionados | Number | qtdade_unidades | Sim |
| Subtotal | Number | sub_total | Sim |
| Total | Number | total_liquido | Sim |
| Tipo de ação: Desconto ou Acrescimo | Number | tipo_desc_acresc_geral | Sim |
| ID do pedido no site | String | id_venda_site | Sim |
| Tipo do frete no site | String | tipo_frete | Sim |
| Forma de pagamento utilizada no pedido do site | String | forma_pagto_site | Sim |
| Quantidade de parcelas do site | String | qtdade_parcelas_site | Sim |
| Valores variados, por exemplo, valor do frete | Number | outros_valores | Sim |
| Observação | String | obs | Sim |
| Campo opcional para definir a origem da venda | Number | id_origem | Não |
| Array de objetos dos produtos selecionados | Array | itens | Sim |
| Array de objetos do cliente informado | Array | cliente | Sim |

⚠️ `tipo_desc_acresc_geral` aparece como "Number" e "Tipo de ação"; no exemplo do POST vem `"0.00"` e na consulta (GET) volta `"D"`.

#### Array de itens

| Descrição | Tipo | Obrigatório | Propriedade |
|---|---|---|---|
| ID do produto | Number | Sim | id_produto |
| Descrição ou nome do produto | String | Sim | descricao_produto |
| Descrição da unidade | String | Sim | unidade_produto |
| Quantidade selecionada | Number | Sim | qtdade |
| Valor unitário do produto | Number | Sim | vlr_unitario |
| Valor total do item | Number | Sim | vlr_total_item |

#### Array de cliente

| Tipo | Obrigatório | Descrição | Propriedade |
|---|---|---|---|
| Number | Sim | Nome do cliente | descricao |
| String | Sim | Fantasia do cliente | fantasia |
| String | Sim | Tipo de pessoa 'F' ou 'J' | tipo |
| Number | Sim | CPF ou CNPJ | cpf_cnpj |
| Number | Sim | Número do RG | rg_num |
| Number | Sim | Endereço do cliente | endereco |
| String | Sim | CEP do cliente | cep |
| String | Sim | Bairro do cliente | bairro |
| String | Sim | Estado do cliente | uf |
| String | Sim | Cidade do cliente | cidade |
| String | Sim | Telefone principal do cliente | fone |
| String | Sim | Complemento do endereço | complemento |
| String | Sim | Número do endereço | numero |

⚠️ Os tipos da tabela de cliente estão trocados (nome e endereço como "Number"). Não há campo de e-mail nem de endereço de entrega.

#### Enviando uma venda

`POST: /vendas`

Parâmetros: dt_venda, hr_venda, id_representante, qtdade_itens, qtdade_unidades, sub_total, total_liquido, tipo_desc_acresc_geral, obs, id_venda_site, tipo_frete, forma_pagto_site, qtdade_parcelas_site, outros_valores, itens, cliente

Exemplo: enviando uma venda com um produto

```json
{
  "dt_venda": "2020-05-30",
  "hr_venda": "14:30:00",
  "id_representante": "1",
  "qtdade_itens": "1",
  "qtdade_unidades": "1",
  "sub_total": "100.00",
  "total_liquido": "100.00",
  "tipo_desc_acresc_geral": "0.00",
  "obs": "Demostração Exemplo",
  "id_venda_site": "908061",
  "tipo_frete": "Correios PAC - 03298",
  "forma_pagto_site": "Cartões de Crédito PagSeguro",
  "qtdade_parcelas_site": "3",
  "outros_valores": 2.31,
  "itens": [
    {
      "id_produto": "6",
      "descricao_produto": "Teste de Funcionalidade 1",
      "unidade_produto": "UN",
      "qtdade": "10",
      "vlr_unitario": "100.00",
      "vlr_total_item": "1000.00"
    },
    {
      "id_produto": "7",
      "descricao_produto": "Teste de Funcionalidade 2",
      "unidade_produto": "UN",
      "qtdade": "11",
      "vlr_unitario": "101.00",
      "vlr_total_item": "1001.00"
    }
  ],
  "cliente": [
    {
      "descricao": "Yuri",
      "fantasia": "Yuri Teste",
      "tipo": "F",
      "cpf_cnpj": "9687045645",
      "rg_num": "3333333",
      "endereco": "Rua Teste",
      "cep": "89801014",
      "bairro": "Teste",
      "uf": "SC",
      "cidade": "Tubarão",
      "fone": "48993764734",
      "complemento": "Teste",
      "numero": "36"
    }
  ]
}
```

⚠️ No exemplo, `qtdade_itens`/`qtdade_unidades` (1) e `sub_total` (100.00) não batem com os itens (2 itens, 21 unidades, 2.001,00), e o total não soma `outros_valores`.

Retorno:

```json
{
  "statusCode": 200,
  "headers": {
    "Access-Control-Allow-Origin": "*"
  },
  "body": "Venda inserida com sucesso!"
}
```

⚠️ O retorno não traz o número da venda na Bruning (a Ordem de serviço traz: `"Ordem de serviço ID:'20824' inserida com sucesso!"`).

### GET: consultando a venda

```
URL: https://xysxl4d0mc.execute-api.sa-east-1.amazonaws.com/v1/vendas?token=9999999999
Métodos: GET
```

| Descrição | Obrigatório | Propriedade |
|---|---|---|
| Token passado pela Bruning | obrigatório | token |
| Identificação da venda | opcional | id_venda |
| Se esse campo for informado, o id_venda passado por parâmetro utilizará o id_venda_site para consulta e não o id_venda | opcional | utiliza_id_venda_site |
| CPF/CNPJ do cliente (somente números) | opcional | cpf_cnpj |
| Data inicial e final separadas por vírgula. Exemplo: `data_venda=2024-06-24,2024-06-30` | opcional | data_venda |
| Filtro de situação da venda. Opções: ABERTA, CANCELADA, EMITIDA. Exemplo: `situacao=EMITIDA` | opcional | situacao |
| Filtro de tipo da venda. Opções: VENDA, ORCAMENTO, ENTREGA, ENTREGA FUTURA, CONDICIONAL, BONIFICACAO, DEVOLUCAO. Exemplo: `tipo=CONDICIONAL` | opcional | tipo |

- Obs: é permitido utilizar mais de um filtro, por exemplo `id_venda` com `cpf_cnpj` para filtrar apenas uma venda de um cliente específico.
- Obs²: caso não informado um período de `data_venda`, serão puxadas todas as vendas dentro de 31 dias.

O que retorna:

```json
[
  {
    "Venda_180": {
      "id_venda": 180,
      "qtdade_itens": 1,
      "tipo": "ORÇAMENTO",
      "id_cliente": "1",
      "nome_cliente": "TESTE API",
      "fone1": "48996064456",
      "fone2": "",
      "cpf_cnpj": "11.111.111/0001-11",
      "endereco": "AVENIDA CENTENARIO",
      "cidade": "TUBARAO",
      "uf": "SC",
      "bairro": "PROSPERA",
      "cep": "88800-000",
      "endereco_numero": "1115",
      "dt_venda": "23/04/2024",
      "hr_venda": "16:45:39",
      "situacao": "EMITIDA",
      "tipo_desc_acresc_geral": "D",
      "sub_total": 180,
      "vlr_desc_acresc_geral": 0,
      "outros_valores": 0,
      "total_liquido": 180,
      "troca": 0,
      "id_origem_troca": 0,
      "status": "",
      "pagamentos": [
        {
          "id_forma_pagto": 1,
          "forma_pagto_ecf": "DINHEIRO",
          "valor": 180
        }
      ],
      "itens": [
        {
          "id_venda_item": 794,
          "id_produto": 1915,
          "descricao_produto": "SILENCIOSO RENAULT SCENIC TODOS",
          "valor_unitario": 180,
          "qtdade": 1
        }
      ]
    }
  }
]
```

⚠️ Cada venda vem embrulhada numa chave `Venda_<id>`. Não há número, chave nem XML da NF-e; só a `situacao` (ABERTA, CANCELADA, EMITIDA). A consulta não devolve `id_venda_site`.

Observação: os dados devem ser enviados no formato JSON.

---

## API - Produtos

API para busca de produtos.

### GET: produtos

```
URL: https://wt6uqxxpx5.execute-api.sa-east-1.amazonaws.com/v1/produtos?token=9999999999
Métodos: GET
```

Layout `produto`:

| Obrigatório | Descrição | Tipo | Propriedade |
|---|---|---|---|
| Sim | Seu token do sistema | number | token |
| Não | ID do produto | number | id |
| Não | Agrupamento da grade | string | grade_agrupa |
| Não | Página (10.000 por página) | number | pagina |

#### Obtendo um único produto

`GET: /produtos`, parâmetros: token, id. Exemplo: obtendo o produto com o id 10.

```
GET: https://wt6uqxxpx5.execute-api.sa-east-1.amazonaws.com/v1/produtos?token=999999999&id=10
```

Retorno:

```json
[
  {
    "id": 10,
    "nome": "Produto Demostração",
    "descricao_completa": "Descrição completa do produto",
    "id_grupo": 1,
    "grupo": "Alimentos",
    "id_subgrupo": 5,
    "subgrupo": "Alimenticios",
    "id_marca": 10,
    "ativo": 1,
    "marca": "JCV",
    "quantidade": 20,
    "custo_total": 55,
    "referencia": "T25",
    "unidade": "UN",
    "tamanho": "60",
    "cor": "Verde",
    "altura": 0,
    "largura": 0,
    "peso": 0,
    "preco1": "124,80",
    "preco2": 0,
    "preco3": 0,
    "preco4": 0,
    "comprimento": 0,
    "grade_agrupa": 1,
    "id_grade_cor": 5
  }
]
```

#### Obtendo lista de produtos

`GET: /produtos`, parâmetros: token.

```
GET: https://wt6uqxxpx5.execute-api.sa-east-1.amazonaws.com/v1/produtos?token=999999999
```

Retorno:

```json
[
  {
    "id": 10,
    "nome": "Produto Demostração",
    "descricao_completa": "Descrição completa do produto",
    "id_grupo": 1,
    "grupo": "Alimentos",
    "id_subgrupo": 5,
    "subgrupo": "Alimenticios",
    "id_marca": 10,
    "ativo": 1,
    "marca": "JCV",
    "quantidade": 20,
    "custo_total": 55,
    "referencia": "T25",
    "unidade": "UN",
    "tamanho": "60",
    "cor": "Verde",
    "altura": 0,
    "largura": 0,
    "peso": 0,
    "preco1": "124,80",
    "preco2": 0,
    "preco3": 0,
    "preco4": 0,
    "comprimento": 0,
    "grade_agrupa": 1,
    "id_grade_cor": 5
  },
  {
    "id": 20,
    "nome": "Produto Demostração 2",
    "descricao_completa": "Descrição completa do produto",
    "id_grupo": 1,
    "grupo": "Alimentos",
    "id_subgrupo": 5,
    "subgrupo": "Alimenticios",
    "id_marca": 10,
    "marca": "JCV",
    "ativo": 1,
    "quantidade": 10,
    "custo_total": 55,
    "referencia": "T25",
    "unidade": "UN",
    "tamanho": "58",
    "cor": "Azul",
    "altura": 0,
    "largura": 0,
    "peso": 0,
    "preco1": "124,80",
    "preco2": 0,
    "preco3": 0,
    "preco4": 0,
    "comprimento": 0,
    "grade_agrupa": 1,
    "id_grade_cor": 10
  }
]
```

Depois do exemplo, a página traz solta a linha `"custo_total": 5.5,` (custo com casas decimais).

⚠️ `preco1` vem como texto com vírgula ("124,80") e os outros preços como número. Não há EAN, fotos, preço promocional nem filtro de "alterados desde". As unidades de peso e medidas não são informadas.

---

## API - Assinador (resumo)

Gera a URL para o cliente assinar uma ordem de serviço:
`GET https://app.bruningsistemas.com.br/assinar?empresa={tenant_id}&assinar={criptografia}`, com
`assinar = base64(base64(tenant_id) + "." + base64(id_os))`. A OS precisa estar marcada com
`gerou_url_assinatura = 1`. Não se aplica à loja.

## API - Ordem de serviço (resumo)

`POST` e `GET https://6awclc092k.execute-api.sa-east-1.amazonaws.com/v1/ordem-servico?token=...`.
Mesmo formato da venda, com campos de veículo (`veiculo_placa`, `veiculo_km`), `data_abertura`,
`hora_abertura`, `valor_desconto`, `total` e itens com `valor_unitario`/`valor_total`. O retorno
do POST traz o ID (`"Ordem de serviço ID:'20824' inserida com sucesso!"`). A consulta filtra por
`id_os`, `cpf_cnpj` e `data_abertura` (31 dias se vazio) e devolve situação (ENCERRADA, CANCELADA…),
vendedor e itens. É da oficina de veículos; não se aplica à loja de bicicletas.
