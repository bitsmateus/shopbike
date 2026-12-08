# Integração da loja com a Bruning

Como a plataforma usa a API da Bruning ([cópia da documentação](./API-Bruning-Sistemas.md)).
Código: `src/modules/erp-bruning/`. Decisão: `docs/DECISOES.md`, 08/12/2026.

## Quem chama quem

A **loja chama a Bruning**. Nada da Bruning chama a loja.

| O quê | Chamada | Quando |
|---|---|---|
| Produtos, preço, estoque, ativo e custo | `GET /v1/produtos` | a cada `BRUNING_INTERVALO_MIN` (padrão 15 min) e no botão "Sincronizar produtos agora" |
| Venda do site | `GET /v1/vendas?id_venda=<nº do pedido>&utiliza_id_venda_site=1` e depois `POST /v1/vendas` | a cada minuto, para os pedidos pagos que ainda não foram |
| Situação da nota | `GET /v1/vendas?id_venda=<nº do pedido>&utiliza_id_venda_site=1` | a cada 10 min, para as vendas já enviadas |

O token vai na URL (`?token=`), como a Bruning exige. Por isso a URL completa nunca vai para o log, para a tela nem para mensagens de erro.

## Produtos

- Na Bruning, **cada cor × tamanho é um produto** com id próprio, e os da mesma grade têm o mesmo `grade_agrupa`.
- Na loja:
  - **id da Bruning = variação** (`variacao.codigo_erp`, SKU `BR-<id>`);
  - **a grade = produto** (`produto.codigo_erp` = `G<grade_agrupa>`; sem grade, o próprio id).
- **A Bruning manda:** preço (da tabela `BRUNING_TABELA_PRECO`, padrão `preco1`), estoque, ativo e custo. O painel não edita preço nem estoque desses produtos.
- **A equipe manda:** nome, descrição, fotos, categorias, ficha, SEO, selos e publicação.
- **Grade nova** vira produto **em rascunho**, já com:
  - o nome sem a cor e o tamanho do fim;
  - a descrição, a marca (criada se não existir), o peso e as medidas;
  - grupo, subgrupo e referência da Bruning, que aparecem no editor para ajudar a escolher a categoria.

  Depois de criado, nada disso é sobrescrito.
- **Preço da grade:**
  - se as cores/tamanhos tiverem preços diferentes, vale o maior, com aviso no log;
  - sem preço na tabela, o preço da loja não muda.

  Toda mudança de preço vai para a auditoria e para o histórico do produto.
- **Estoque:** a quantidade da Bruning, **menos** o que a loja já vendeu (pedido pago) e ainda não chegou como venda lá. Nunca fica negativo. Reservas de pedidos não pagos continuam só na loja.
- Item que some da lista da Bruning não é apagado da loja.

## Vendas

1. Pedido **pago** (o que já passou pelo antifraude; "Em análise" não vai) entra na fila `erp_venda`. Só com `BRUNING_ENVIAR_PEDIDOS=1`.
2. **Antes de enviar**, a loja procura a venda pelo número do pedido. Se já estiver lá (um envio anterior caiu no meio), só registra. Assim nunca manda duas vezes.
3. A venda leva os itens pelo id da Bruning, os valores, o frete (`outros_valores`), a forma de pagamento, as parcelas e o cliente:
   - o cliente vai com o endereço de cobrança ou, se não houver, o de entrega;
   - entrega em outro endereço vai na `obs`, porque a API não tem campo para isso.

   Item sem código da Bruning não vai: fica em erro até alguém ligar o produto e reenviar.
4. **Recusa ou falha de rede:** erro, com nova tentativa em 2, 4, 8, 16 min. Depois de 5 tentativas, só pelo botão **Reenviar** (Integrações ou detalhe do pedido), que é auditado.
5. **Consulta:**
   - `EMITIDA`: o pedido passa a **Faturado**, com histórico;
   - `CANCELADA`: registra e avisa no histórico do pedido; cancelar na loja é decisão humana.

## Onde ver

- **Configurações › Integrações e API:**
  - situação da sincronização (avisa se parar por mais de 3 intervalos);
  - última leitura e avisos;
  - fila das vendas;
  - vendas com erro, com Reenviar;
  - log das últimas 100 chamadas.
- **Pedido › detalhe:** seção "Bruning", com a situação, o número da venda lá e Reenviar.
- **Produto › editor:** código da Bruning, grupo e subgrupo.

## Variáveis (`.env`)

`BRUNING_TOKEN` (vazio = desligada), `BRUNING_TABELA_PRECO`, `BRUNING_INTERVALO_MIN`, `BRUNING_ENVIAR_PEDIDOS`, `BRUNING_ID_REPRESENTANTE`, `BRUNING_ID_ORIGEM`. `BRUNING_URL_PRODUTOS` e `BRUNING_URL_VENDAS` só para teste. Detalhes no `.env.example`.

## Perguntas para a Bruning (TODO(confirmar) no código)

1. Token da ShopBike e se há ambiente de testes. Tem custo?
2. Qual dos quatro preços é o do site? Qual o `id_representante` do site? Precisa de `id_origem`?
3. `grade_agrupa` é o código da grade (itens com o mesmo valor = um produto)?
4. Peso e medidas vêm em quais unidades (suposto: kg e cm)? O estoque é de qual depósito/filial?
5. A paginação começa em 1? Há limite de chamadas? Existe consulta só do que mudou desde uma data?
6. `tipo_desc_acresc_geral`: é o tipo ("D"/"A") ou o valor? Aceita `vlr_desc_acresc_geral` no envio?
7. O estoque da Bruning baixa quando a venda chega (ABERTA) ou só ao emitir a nota?
8. Como obter o número, a chave e o XML/DANFE da NF-e (para o rastreio e para o cliente)?
9. Onde vai o e-mail do cliente e o endereço de entrega quando é diferente?
10. Como cancelar uma venda já enviada (pedido cancelado ou estornado na loja)?
11. Qual a resposta de erro (formato e códigos)?
