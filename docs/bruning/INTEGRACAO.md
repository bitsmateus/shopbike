# Integração da loja com a Bruning

Como a plataforma usa a API da Bruning ([cópia da documentação](./API-Bruning-Sistemas.md)).
Código: `src/modules/erp-bruning/`. Decisão: `docs/DECISOES.md`, 08/12/2026.

## Quem chama quem

A **loja chama a Bruning**. Nada da Bruning chama a loja.

| O quê | Chamada | Quando |
|---|---|---|
| Produtos, preço, estoque, ativo e custo | `GET /v1/produtos` | a cada `BRUNING_INTERVALO_MIN` (padrão 15 min) e no botão "Sincronizar produtos agora" |
| Venda do site | `GET /v1/vendas?id_venda=<nº do pedido>&utiliza_id_venda_site=1` e depois `POST /v1/vendas` | a cada minuto, para os pedidos pagos que ainda não foram |
| Situação da venda | `GET /v1/vendas?id_venda=<nº do pedido>&utiliza_id_venda_site=1` | a cada 10 min, para as vendas já enviadas |

O token vai na URL (`?token=`), como a Bruning exige. Por isso a URL completa nunca vai para o log, para a tela nem para mensagens de erro.

## Produtos

- Na Bruning, **cada cor × tamanho é um produto** com id próprio, e os da mesma grade têm o mesmo `grade_agrupa`.
- Na loja:
  - **id da Bruning = variação** (`variacao.codigo_erp`, SKU `BR-<id>`);
  - **a grade = produto** (`produto.codigo_erp` = `G<grade_agrupa>`; sem grade, o próprio id).
- **A Bruning manda:** preço (da tabela `BRUNING_TABELA_PRECO`: `1` a `4`, ou `2ou1` = o preço 2 quando tiver valor, senão o 1; padrão `1`), estoque, ativo e custo. O painel não edita preço nem estoque desses produtos.
- **A equipe manda:** nome, descrição, fotos, categorias, ficha, SEO, selos e publicação.
- **Leitura:** página por página (`pagina=1, 2, ...`; até 10.000 itens por página, segundo a Bruning). Não há consulta "só o que mudou": a lista vem inteira. Para na página vazia, menor que as anteriores ou repetida.
- **Grade nova só entra se alguma cor/tamanho tiver estoque.** O cadastro da Bruning tem milhares de itens parados; a grade sem estoque fica "aguardando" (conta no log) e entra na leitura em que o estoque chegar. Produto que já está na loja é atualizado sempre, mesmo zerado.
- **Grade nova** vira produto **em rascunho**, já com:
  - o nome: as palavras do começo que todos os itens da grade têm em comum, sem a cor e o tamanho do fim (a Bruning põe cor, tamanho e referência em qualquer ponto do nome);
  - o EAN de cada variação (`cod_barras`, campo que a API manda e a documentação não cita);
  - a descrição, a marca (criada se não existir), o peso e as medidas;
  - grupo, subgrupo e referência da Bruning, que aparecem no editor para ajudar a escolher a categoria.

  Depois de criado, nada disso é sobrescrito.
- **Preço da grade:**
  - se as cores/tamanhos tiverem preços diferentes, vale o maior, com aviso no log;
  - sem preço na tabela, o preço da loja não muda.

  Toda mudança de preço vai para a auditoria e para o histórico do produto.
- **Estoque:** a quantidade da Bruning, **menos** o que a loja já vendeu e a Bruning ainda conta. A Bruning só baixa o estoque quando a venda é **finalizada no JOB** (EMITIDA); não há reserva. Então a loja desconta:
  - pedido pago ou em separação que ainda não foi para a Bruning;
  - pedido já enviado que ainda não foi finalizado lá.

  Nunca fica negativo. Reservas de pedidos não pagos continuam só na loja. Venda cancelada na Bruning não baixou nada lá e não é descontada.
- Item que some da lista da Bruning não é apagado da loja.

## Vendas

1. Pedido **pago** (o que já passou pelo antifraude; "Em análise" não vai) entra na fila `erp_venda`. Só com `BRUNING_ENVIAR_PEDIDOS=1`.
2. **Antes de enviar**, a loja procura a venda pelo número do pedido. Se já estiver lá (um envio anterior caiu no meio), só registra. Assim nunca manda duas vezes.
3. A venda leva (formato combinado com a Bruning em 17/12/2026):
   - **itens** pelo id da Bruning da cor/tamanho (o da variação, não o `grade_agrupa`);
   - **desconto dentro dos preços dos itens:** o POST não tem campo de valor de desconto, só o tipo (`tipo_desc_acresc_geral: "D"`). Cada preço cai na mesma proporção e a soma dos itens fecha no centavo com o que o cliente pagou sem o frete; o centavo do arredondamento vai para um item de quantidade 1 (se não houver, a linha é dividida em duas). `sub_total` = soma dos itens; `total_liquido` = `sub_total` + frete. A `obs` registra cupom e desconto;
   - **frete** em `outros_valores` (número, como no exemplo da Bruning) e o nome em `tipo_frete` (até 50 caracteres);
   - **forma de pagamento** pelo nome exato do JOB (`BRUNING_FORMA_CARTAO`, padrão "CARTÃO DE CREDITO SITE"; `BRUNING_FORMA_PIX`, padrão "PIX E DEPÓSITO BANCÁRIO") e `qtdade_parcelas_site` (1 no Pix). O JOB só preenche a forma enquanto tiver uma integração de e-commerce configurada;
   - **vendedor** `id_representante` 80 ("SITE"). Não vai `id_origem`. Enquanto a integração Climba estiver ligada no JOB, ele troca o vendedor pelo "vendedor padrão" da configuração;
   - **cliente** no array `cliente` (não precisa estar cadastrado antes), tudo em texto, CPF/CNPJ e CEP só com dígitos, com o endereço de cobrança ou, se não houver, o de entrega. Não há campo de e-mail;
   - **entrega** na `obs`: "ENTREGA: rua, número, bairro, cidade/UF, CEP".

   Item sem código da Bruning não vai: fica em erro até alguém ligar o produto e reenviar.
4. **Recusa ou falha de rede:** erro, com nova tentativa em 2, 4, 8, 16 min. Depois de 5 tentativas, só pelo botão **Reenviar** (Integrações ou detalhe do pedido), que é auditado.
5. **Consulta:**
   - `EMITIDA` (= venda **finalizada no JOB**, não "NF-e autorizada"): o pedido passa a **Faturado**, com histórico;
   - `CANCELADA`: registra e avisa no histórico do pedido; cancelar na loja é decisão humana.

   A API **não cancela** venda (é feito no JOB) e não devolve número, chave nem XML da NF-e. O mesmo número de pedido nunca é reenviado.

## Venda de teste

Em **Configurações › Integrações e API › Venda de teste da Bruning › Preparar venda de teste** (perfil com "usuarios"). Só no dia combinado com a Bruning; não depende de `BRUNING_ENVIAR_PEDIDOS`.

1. Informe o número (padrão 999000001; só de 999000000 a 999999999, longe dos pedidos reais), o código da Bruning de um item barato e os dados do cliente de teste (sugestão: o CNPJ da própria loja).
2. **Conferir** monta a venda exatamente como uma venda real (mesma função), com "TESTE DE INTEGRAÇÃO - NÃO FINALIZAR" no começo da `obs`, e mostra o que vai (e o JSON). Nada é enviado.
3. Marque "Combinei este envio com a Bruning" e clique **Enviar para a Bruning**. Antes de enviar, a loja consulta o número: se já existir lá, não envia de novo. O envio vai para a auditoria (`integracao.venda_teste`) e para o log da integração (sem dados do cliente).
4. **Consultar situação** mostra a venda na Bruning (ABERTA, EMITIDA, CANCELADA) ou que ela não existe.
5. Depois de conferir, a loja **cancela a venda no JOB**. Para outro teste, use outro número.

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

`BRUNING_TOKEN` (vazio = desligada), `BRUNING_TABELA_PRECO`, `BRUNING_INTERVALO_MIN`, `BRUNING_ENVIAR_PEDIDOS`, `BRUNING_ID_REPRESENTANTE`, `BRUNING_FORMA_PIX`, `BRUNING_FORMA_CARTAO`. `BRUNING_URL_PRODUTOS` e `BRUNING_URL_VENDAS` só para teste. Detalhes no `.env.example`.

## Respostas da Bruning (17/12/2026)

Questionário respondido pela Bruning. O que mudou no código está acima; o resumo:

1. **Preço:** `preco1` a `preco4` são só tabelas. A Climba pratica o **preço 2 quando é diferente do 1** (maior que zero), senão o 1 (148 de 159 itens conferidos). `preco1` vem como texto com vírgula ("124,80"); os outros, como número (a leitura aceita os dois).
2. **Vendedor:** 80 ("SITE"). Sem `id_origem`. O "vendedor padrão" da configuração do JOB (hoje vazio) também vale para os pedidos do Mercado Livre (vendedor 120).
3. **Pagamento:** sem código na API; vai o nome exato da forma do JOB: cartão "CARTÃO DE CREDITO SITE" (108); Pix "PIX E DEPÓSITO BANCÁRIO" (105) ou "PIX (MERCADO PAGO) SITE" (111).
4. **Desconto:** só o tipo ("D"/"A"); `vlr_desc_acresc_geral` não existe no POST. Desconto dentro dos itens.
5. **Cliente:** não precisa cadastrar antes; sem campo de e-mail; entrega na `obs`. Se a API cria o cadastro, confere-se no primeiro envio.
6. **Estoque:** baixa só ao finalizar (EMITIDA); sem reserva. Até 10.000 produtos por página, sem filtro por data.
7. **Cancelamento:** só no JOB; a loja vê `CANCELADA` pelo GET. Nunca reenviar o mesmo número.
8. **NF-e:** número, chave e XML não saem pela API.
9. **Sem ambiente de teste.** Primeiro envio combinado com a Bruning: uma venda com `id_venda_site` "999000001", um produto barato de verdade, cliente de teste, obs "TESTE DE INTEGRAÇÃO - NÃO FINALIZAR"; conferir pelo GET e a loja cancela no JOB. Sucesso = `statusCode` 200 e "Venda inserida com sucesso!".

**Falta a ShopBike decidir:** tabela de preço (1 ou "2ou1"), qual Pix (105 ou 111), se o vendedor padrão do JOB passa a ser 80 (afeta o Mercado Livre) e o dia do primeiro envio de teste.

## Perguntas que foram para a Bruning (histórico)

1. Token da ShopBike e se há ambiente de testes. Tem custo?
2. Qual dos quatro preços é o do site? Qual o `id_representante` do site? Precisa de `id_origem`?
3. `grade_agrupa` é o código da grade (itens com o mesmo valor = um produto)?
4. Peso e medidas vêm em quais unidades (suposto: kg e cm)? O estoque é de qual depósito/filial?
5. ~~A paginação começa em 1?~~ (confirmado na API real: `pagina=1..N`, 5.000 por página). Há limite de chamadas? Existe consulta só do que mudou desde uma data?
6. `tipo_desc_acresc_geral`: é o tipo ("D"/"A") ou o valor? Aceita `vlr_desc_acresc_geral` no envio?
7. O estoque da Bruning baixa quando a venda chega (ABERTA) ou só ao emitir a nota?
8. Como obter o número, a chave e o XML/DANFE da NF-e (para o rastreio e para o cliente)?
9. Onde vai o e-mail do cliente e o endereço de entrega quando é diferente?
10. Como cancelar uma venda já enviada (pedido cancelado ou estornado na loja)?
11. Qual a resposta de erro (formato e códigos)?
12. Cores do mesmo modelo às vezes vêm em grades separadas (ex.: capacete Suomy MTB, uma grade por cor) e viram produtos separados na loja. Dá para agrupar no cadastro da Bruning?
13. Nenhum dos 21.050 itens tem peso. O frete (Passo 16) precisa do peso: a equipe preenche na loja ou a Bruning passa a mandar?

## Primeira leitura real (08/12/2026)

- 21.050 itens em 5 páginas, lidos em cerca de 12 s; todos ativos; 2.066 com estoque.
- Entraram **1.826 produtos em rascunho** (3.092 variações, 216 com EAN). 12.026 grades sem estoque ficaram aguardando.
- A segunda leitura não mudou nada (como esperado). Token fora dos logs e da tela.
- O que os dados mostram: `preco1` preenchido em quase todos (o do site, suposto); `preco2` parece preço de lojista/atacado (menor); `preco4` vazio; peso 0 em todos; medidas em 2.107; estoque negativo em 6 itens (a loja usa 0); `descricao_completa` vazia em quase todos.
