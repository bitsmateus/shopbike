# Virada: da Climba para a loja nova

Roteiro do Passo 28. A Climba fica no ar como plano de volta até tudo estar estável (ESPECIFICACAO §10).

## Onde estamos (08/12/2026)

| Item | Situação |
|---|---|
| Endereços da Climba (301) | ✅ sitemap importado (3.009 endereços); tela **Catálogo › Endereços da Climba**; script de conferência |
| Exportação da Climba (produtos, clientes, pedidos, avaliações, cupons) | ⏳ pedir à Climba (Passo 12) |
| Servidor e DNS | ⏳ Passo 27 |
| Rede, Pix, Correios | ⏳ Passos 17, 18 e 22 |

## Atualização (17/12/2026)

| Item | Situação |
|---|---|
| Produtos da Bruning | ✅ 1.885 em rascunho, com categorias pelos grupos e peso estimado por categoria |
| Descrição e endereço exato (301) dos produtos | ✅ pronto: **Endereços da Climba › Ligar produtos da loja antiga** (no teste local, 1.051 endereços ligados e 1.006 descrições). Falta rodar no servidor |
| Nomes em maiúsculas | ✅ pronto: o nome vem da loja antiga ao ligar; o resto, **Catálogo › Nomes** |
| Ativar os produtos | ⏳ decisão de 16/12/2026: fica para o fim (fila **Prontos para ativar**) |
| Preço da Bruning | ⏳ a ShopBike decide: tabela 1 ou "2ou1" (o que a loja atual cobra; ver DECISOES, 17/12/2026) |
| Envio de vendas à Bruning | ⏳ formato ajustado às respostas da Bruning; falta o **envio de teste** (Integrações › Venda de teste) e as decisões do Pix e do vendedor |
| Fotos da loja antiga | ⏳ endereços guardados; a importação entra com o R2 (Cloudflare) |
| Exportação da Climba | ⏳ ficou para depois (clientes, pedidos antigos, avaliações, cupons) |
| Rede, Correios, DNS | ⏳ terceiros |

O "De" riscado da loja atual (ex.: "De R$ 169 por R$ 139") é digitado à mão na Climba: não é nenhum dos preços da Bruning. Na loja nova ele é o campo "preço de" do produto, preenchido pela equipe onde quiser.

## Endereços antigos (SEO)

A loja antiga tem 3.009 endereços públicos no sitemap. Todos são tratados pela loja nova:

| Endereço da Climba | Quantos | Vai para |
|---|---|---|
| `/{slug}/p/{id}` (produto) | 2.324 | `/p/{slug}` do mesmo produto (301) |
| `/.../{slug}/c/{id}` (categoria) | 293 | `/c/{slug}` da mesma categoria (301); sem ela, a categoria-mãe (302) |
| `/marcas/{slug}` | 287 | página do editor ou categoria com o mesmo nome; senão a busca pela marca (301) |
| `/t/{tag}` | 81 | busca pela tag (301) |
| `/procura?...` | — | `/busca?q=` com o mesmo termo (301) |
| páginas (`/quem-somos`, `/pages/...`) | 24 | página do editor com o mesmo endereço, ou destino manual |

**Como o destino é escolhido** (`src/modules/climba/regras.ts`):

1. O destino manual digitado na tela vence tudo.
2. Depois, o vínculo da exportação: id da Climba → produto ou categoria.
3. Sem vínculo, um produto ou categoria ativo com o mesmo endereço.
4. Sem nada disso, um **302 provisório** para a busca pelo nome. A visita não cai num 404, mas o 302 não passa a posição no Google: na virada, ele precisa estar zerado.

O parâmetro de campanha (`utm_*`, `gclid`) vai junto para o destino.

**Hoje (com o banco local):**

- 644 endereços com destino definitivo: 441 produtos com o mesmo slug quando ativos, marcas e tags;
- 2.343 provisórios, porque os produtos ainda estão em rascunho e não há categorias;
- 22 páginas faltando.

**Depois das páginas institucionais (parte 2):** as 24 páginas da Climba estão cobertas: 22 criadas no editor com o mesmo endereço e `/pages/pagina-para-testes` indo para a home. Na conferência dos 3.009 endereços: 0 falhas.

O vínculo exato vem da exportação: a importação do Passo 12 chama `vincularEnderecos` com o id da Climba de cada produto e categoria.

**Páginas institucionais:** no editor, aba Páginas, o botão "Incluir páginas institucionais" cria no rascunho as que faltarem (políticas, termos, regulamentos, contato, localização, vitrines e as landing pages do `/pages/`) e liga os links do rodapé. Elas só vão ao ar ao publicar. No banco que for para o servidor, confira que estão publicadas e que `/pages/pagina-para-testes` tem destino `/` (tela Endereços da Climba).

Antes da virada, a ShopBike revisa os textos jurídicos e os regulamentos (ver DECISOES, Passo 28 parte 2).

## Antes da virada

1. **Exportação da Climba** importada na homologação e conferida por amostragem (Passo 12):
   - produtos, fotos, categorias, clientes e pedidos antigos;
   - avaliações, perguntas, cupons e leads.
2. **Endereços:** na tela, "Baixar de shopbike.com.br" de novo (entram só os novos), depois:

   ```bash
   VERIFICAR_USUARIO=shopbike VERIFICAR_SENHA='...' node scripts/verificar-redirecionamentos.mjs https://homolog.shopbike.com.br sitemap.xml.gz
   ```

   A meta é **0 falhas e 0 provisórios**. Corrija pela tela (filtro "302 provisório", ordenado pelos mais visitados).

   Guarde uma cópia do sitemap da Climba: depois da virada, `shopbike.com.br/sitemap.xml` passa a ser o da loja nova. Use "Exportar CSV" na tela.
3. **Testes com a equipe**, na homologação, pelo `docs/ROTEIRO-TESTES.md` (casos A a J, com registro). Enquanto pagamento e Correios não estão ligados, o pedido avança com **Simular pagamento / envio / entrega**. Quando entrarem, testar também:
   - compra com cartão (1x, 12x e, se liberado, 21x), Pix, 2 cartões, Pix + cartão;
   - antifraude: aprovar, pedir documento, recusar com estorno;
   - NF da Bruning, etiqueta e rastreio dos Correios;
   - WhatsApp (confirmação, Pix pendente, carrinho);
   - link de pagamento do vendedor;
   - troca e devolução;
   - área do cliente (login por código).
4. **Treinamento:** pelo `docs/TREINAMENTO.md` (rotina por função, situações do pedido, antifraude, link de pagamento, trocas). Uma sessão por função, usando a homologação.
5. **DNS:** baixar o TTL do registro de `shopbike.com.br` e `www` para 300 s pelo menos 48 h antes.
6. **Produção:** criar o ambiente com as variáveis da seção 2 do `docs/DEPLOY.md`, ainda sem `LOJA_INDEXAVEL`.

## No dia (horário de pouco movimento)

1. Avisar a equipe; pausar campanhas pagas que apontem para endereços sem 301 definitivo.
2. **Climba:** colocar a loja em manutenção (ou parar de aceitar pedidos) e anotar o último número de pedido. A numeração continua a da Climba (decisão de 10/12/2026): `select setval('pedido_numero', <último da Climba>)` antes do primeiro pedido novo. Avisar a equipe que o Mercado Livre (ANYMARKET) fica pausado.
3. **Última sincronização:**
   - pedidos e clientes desde a exportação;
   - estoque e preços pela Bruning, com a leitura em dia na tela Integrações.
4. **Bruning:**
   - ligar `BRUNING_ENVIAR_PEDIDOS=1` (só depois do envio de teste aprovado);
   - **não desligar a integração da Climba no JOB sem falar com a Bruning:** segundo ela (17/12/2026), o JOB só preenche a forma de pagamento das vendas do site enquanto houver uma integração de e-commerce configurada, e enquanto a da Climba estiver ligada o JOB troca o vendedor pelo "vendedor padrão" da configuração (o 80 só vale se estiver lá; isso também muda o vendedor do Mercado Livre). Combinar com a Bruning o que fica configurado no JOB a partir da virada;
   - pedidos que a Climba ainda mandar até o desligamento usam outros números: a numeração da loja nova continua a da Climba, então conferir que nenhum número se repete no JOB.
5. **DNS (Cloudflare, pela NX):** apontar `shopbike.com.br` e `www` para o servidor novo e esperar o certificado HTTPS sair.
6. Ligar `LOJA_INDEXAVEL=sim` e reiniciar o app.
7. **Conferir:**
   - `node scripts/verificar-ambiente.mjs https://www.shopbike.com.br` sem falhas;
   - `VERIFICAR_SEM_PROVISORIO=1 node scripts/verificar-redirecionamentos.mjs https://www.shopbike.com.br <sitemap da Climba>` sem falhas.
8. **Compra real** com cartão e com Pix, de ponta a ponta, por alguém da equipe.
9. **Google Search Console:** enviar o `sitemap.xml` novo. **Meta e GA4:** conferir os eventos chegando.
10. **n8n (Bia):** trocar as chamadas da API da Climba pela `/api/ia` (token criado no painel).

## Depois

- **Primeiros dias:** acompanhar em **Endereços da Climba** a coluna "Acessos". O que ainda chega pelo endereço antigo e cai em provisório é o que mais importa corrigir. Acompanhar também o Search Console (páginas não encontradas) e a tela **Sistema** (erros).
- **Plano de volta:** se algo grave acontecer (pagamento, estoque), devolver o DNS para a Climba (por isso o TTL baixo). Os pedidos feitos na loja nova nesse intervalo ficam no painel novo e são atendidos à mão.
- **Desligar a Climba** só com tudo estável. Antes, verificar no contrato o aviso prévio e a multa **[A CONFIRMAR]**.
