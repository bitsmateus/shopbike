# Roteiro de testes da homologação

Para a equipe da ShopBike testar a loja nova antes da virada. Cada caso diz **quem** faz, **o que fazer** e **o que deve acontecer**. Se acontecer outra coisa, anote na planilha de registro (fim deste documento) com o número do caso e um print.

Tempo estimado: 2 a 3 dias, dividido entre as pessoas.

## Antes de começar

**Endereço e senha da homologação.** A NX passa o endereço (ex.: `https://homologacao.shopbike.com.br`). O site inteiro pede um usuário e uma senha antes de abrir. Isso é só da homologação, para o Google e os clientes não acharem a loja de teste.

**E-mails.** Na homologação, a loja só manda e-mail para os endereços que a NX cadastrar. Passe para a NX o e-mail de cada pessoa que vai testar. Sem isso, convites, códigos de acesso e avisos de troca não chegam.

**Acesso ao painel.** Cada pessoa recebe um convite por e-mail. No primeiro acesso, ela cria a senha e liga o **Google Authenticator** no celular (instale antes). Guarde os códigos de recuperação que aparecem.

**O que está de verdade e o que não está.** A loja de teste tem um selo "Protótipo" no canto. Enquanto a Rede, o Pix e os Correios não estão ligados:

- **não dá para pagar de verdade.** Os pedidos ficam "Aguardando pagamento" e são cancelados sozinhos em 30 minutos. Para seguir o teste, o painel tem o botão **Simular pagamento** dentro do pedido (só existe na homologação, e fica registrado);
- **não há envio pelos Correios.** Use **Simular envio** e **Simular entrega** no pedido;
- a tela Conteúdo ainda é de demonstração e **não entra no teste**. Em Importação e exportação, só a parte de exportar entra (a importação da planilha da Climba espera o Passo 12). Também ficam de fora as do menu marcadas como fase 2 (Oficina e pós-venda, Seminovas, Afiliados, Vendedores e metas). Configurações entra inteira: a aba Loja grava os dados da loja e as outras mostram o estado do servidor.

**Preparação (a NX faz com o administrador da ShopBike no 1º dia):**

1. Convidar as pessoas que vão testar, cada uma com o perfil que usa no dia a dia (Usuários e perfis).
2. Em Configurações › Frete e entrega, deixar ativas a "Retirada na loja" e uma tabela de frete. Sem forma de entrega ativa, o checkout não fecha pedido.
3. Em Catálogo, ativar na loja uns 20 produtos de categorias diferentes (bike, peça, acessório, vestuário), com foto, preço e estoque.
4. Criar as categorias principais (Mountain bike, Speed, Peças, Acessórios, Vestuário) e colocar os produtos nelas.
5. Criar o cupom `TESTE10` (10%, todo o site) em Marketing › Cupons.

**Dados de teste.** Use CPFs de teste válidos (um gerador de CPF serve) e o seu e-mail, ou variações dele se o provedor aceitar (ex.: `voce+1@gmail.com`). Nunca use dados de clientes de verdade.

---

## A. Acesso e segurança

**A1 · Primeiro acesso** (todos)
1. Abra o convite do e-mail, crie a senha e ative o Google Authenticator.
2. Saia e entre de novo com senha e código do celular.

Esperado: entra no painel e vê só os menus do seu perfil. Marcar "lembrar este computador" pula o código por 30 dias.

**A2 · Senha errada** (qualquer pessoa + administrador)
1. Erre a senha 5 vezes.
2. O administrador abre Usuários e perfis e clica em **Desbloquear**.

Esperado: depois da 5ª tentativa o acesso fica bloqueado por 15 minutos; o desbloqueio libera na hora.

**A3 · Sem permissão** (perfil Vendedor)
1. Digite no navegador o endereço da tela do Antifraude (`/admin/antifraude`).

Esperado: aparece a tela de "sem permissão". O menu do vendedor não mostra Antifraude.

**A4 · Auditoria** (administrador, no fim dos testes)
1. Abra Configurações › Auditoria e procure pelo nome de quem testou.

Esperado: aparecem os acessos e as ações sensíveis (aprovar pedido, mudar preço, simular pagamento, publicar vitrine…), com quem, quando e o quê.

## B. Catálogo

**B1 · Produto da Bruning** (Cadastro/catálogo)
1. Em Catálogo › Produtos, abra um produto que veio da Bruning (está em rascunho).
2. Complete fotos, descrição, ficha técnica e categoria. Veja a nota de "Qualidade do cadastro".
3. Clique em **Ativar na loja**.

Esperado: o produto aparece na categoria e na busca da loja, com o preço e o estoque da Bruning.

**B2 · Promoção com data** (Cadastro/catálogo)
1. Em Preços e parcelamento, crie uma promoção de 15% num produto, começando agora.
2. Abra o produto na loja.

Esperado: preço "De/Por", o preço no Pix com desconto e o parcelamento sem juros conforme o produto. Ao **Encerrar agora**, o preço volta.

**B3 · Busca** (Cadastro/catálogo)
1. Em Busca da loja, crie o sinônimo "magrela" = "bicicleta".
2. Busque "magrela" na loja. Busque também um nome com erro de digitação (ex.: "shimno").

Esperado: aparecem bicicletas; o erro de digitação ainda acha o produto. Os termos aparecem em "Mais buscados".

## C. Loja e compra

**C1 · Navegação** (qualquer pessoa, no celular e no computador)
1. Navegue pela home, por uma categoria (use os filtros) e por um produto.
2. No produto, escolha cor e tamanho e calcule o frete pelo CEP.

Esperado: tudo carrega rápido, as fotos aparecem, o frete mostra preço e prazo, e o botão do WhatsApp funciona.

**C2 · Compra no Pix sem conta** (qualquer pessoa)
1. Coloque 2 produtos no carrinho, aplique o cupom `TESTE10` e calcule o frete.
2. Clique em **Finalizar compra**, preencha seus dados e endereço, escolha **Pix** e finalize.

Esperado: abre a tela do pedido com o número, o valor com o desconto do Pix e do cupom e o aviso de homologação. No painel, o pedido aparece como **Aguardando pagamento**, e o estoque dos produtos fica reservado.

**C3 · Pedido que expira** (qualquer pessoa)
1. Faça um pedido e não faça nada por 30 minutos.

Esperado: o pedido vira **Cancelado** ("Pagamento não recebido no prazo") e o estoque reservado volta.

**C3b · Pagar na retirada** (qualquer pessoa + Operação)
1. No checkout, escolha a entrega **Retirada na loja** e o pagamento **Pagar na retirada** (só aparece com a retirada).
2. Finalize. No painel, abra o pedido e clique em **Confirmar pagamento na loja**.

Esperado: o pedido não tem desconto à vista, reserva o estoque por 48 horas e, confirmado, vira **Pago** (ou **Em análise**, se o antifraude reter). A confirmação aparece na auditoria. Trocando a entrega para uma transportadora, a opção some e o pagamento volta para Pix.

**C4 · Área do cliente** (qualquer pessoa)
1. Em Entrar, crie uma conta com o **mesmo CPF e e-mail** do caso C2 (chega um código por e-mail).
2. Saia e entre de novo pela aba **Com código**.
3. Cadastre um endereço, favorite um produto e, em Privacidade, clique em **Baixar meus dados**.

Esperado: o pedido do C2 aparece em Meus pedidos (a conta é ligada pelo CPF); o arquivo baixado traz cadastro, endereços e pedidos.

## D. Pedidos e antifraude

**D1 · Pagamento aprovado** (Operação)
1. Abra o pedido do caso C2 em Pedidos e clique em **Simular pagamento**.

Esperado: o pedido vira **Pago** e o estoque sai de verdade (some da reserva). O histórico do pedido mostra "Pagamento simulado (homologação)".

**D2 · Pedido que cai na revisão** (cliente de teste + Analista de risco)
1. Na loja, faça uma compra acima de R$ 3.000 com um CPF novo e um e-mail `@mailinator.com` (ex.: `teste123@mailinator.com`).
2. No painel, abra o pedido e clique em **Simular pagamento**.
3. No Antifraude, abra a **Fila de revisão**.

Esperado: o pedido fica **Em análise** e aparece na fila com a nota (por volta de 43) e o porquê de cada ponto (primeira compra alta, e-mail descartável). O estoque continua reservado. Ao clicar em **Aprovar** (com um motivo), o pedido vira **Pago**.

**D3 · Pedir documento** (Analista de risco)
1. Repita o D2 com outro CPF e, na fila, clique em **Pedir documento**. Use **Copiar** para pegar o link.
2. Abra o link no celular e envie uma foto de um documento qualquer e uma selfie (use imagens de teste, não documentos de verdade).
3. Volte à fila.

Esperado: a situação muda para "Recebido, conferir" e as fotos aparecem só para quem tem a permissão. Decida com **Aprovar** ou **Recusar**.

**D4 · Recusar e bloquear** (Analista de risco)
1. Faça mais um pedido como no D2, simule o pagamento e, na fila, use **Recusar e bloquear** com um motivo.
2. Faça um novo pedido na loja com o mesmo CPF.

Esperado: o primeiro pedido é cancelado com estorno marcado como pendente; os dados entram na Lista de bloqueio. O novo pedido já nasce **Bloqueado** e não reserva estoque.

**D5 · Cancelar pedido** (Operação)
1. Abra um pedido aguardando pagamento e use **Cancelar pedido** (o motivo é obrigatório).

Esperado: pedido **Cancelado**, estoque de volta, e o cancelamento aparece no histórico.

**D6 · Estorno e chargeback** (Administrador)
1. No pedido recusado do D4, clique em **Marcar estorno como feito**.
2. No Antifraude › Chargebacks, registre um chargeback para um pedido pago.

Esperado: o estorno fica registrado com quem marcou; o chargeback aparece "Em disputa" e pode mudar de situação.

## E. Link de pagamento

**E1 · Venda pelo WhatsApp** (Vendedor)
1. Em Pedidos › Links de pagamento, crie um **Novo link de pagamento** com 2 produtos do catálogo, 5% de desconto e retirada na loja. Clique em **Gerar link**.
2. Tente colocar 10% de desconto.
3. Abra o link como cliente (**Ver como cliente**), preencha os dados e clique em **Continuar para o pagamento**.

Esperado: acima do limite do perfil o desconto não passa. O pedido aparece com o canal "link" e o nome do vendedor, e passa pelo antifraude como os do site. O link usado não abre de novo.

## F. Trocas e devoluções

**F1 · Troca com vale-compra** (cliente de teste + Operação)
1. Pegue um pedido pago, com a conta do cliente criada (C4), e no painel clique em **Simular envio** e depois **Simular entrega**.
2. Como cliente, em Minha conta › Trocas, peça a devolução de um item com um motivo.
3. No painel, em Trocas e devoluções: **Aprovar** → **Marcar como recebida** (escolha se a peça volta ao estoque) → **Concluir** com **Vale-compra**.
4. Use o código `VALE-…` que chegou no e-mail numa nova compra.

Esperado: o cliente recebe um e-mail a cada etapa; o vale tem o valor pago pelas peças e só pode ser usado uma vez. Na área do cliente só existe a opção de devolver (a loja não troca). Se a nova compra for menor que o vale, quando ela for paga (Simular pagamento) chega por e-mail um vale novo com o saldo, que aparece também no histórico do pedido.

**F2 · Troca recusada** (Operação)
1. Abra outra solicitação e use **Recusar** com o motivo.

Esperado: a troca fica **Recusada** e o cliente é avisado por e-mail com o motivo.

## G. Avaliações

**G1 · Avaliação de compra** (cliente de teste + Operação)
1. Com um pedido **Entregue** (F1), avalie o produto na página dele e faça uma pergunta.
2. No painel, em Avaliações e perguntas, **Publicar** a avaliação e **Responder e publicar** a pergunta.

Esperado: a avaliação aparece na loja como compra verificada; a resposta aparece embaixo da pergunta.

## H. Vitrine e páginas

**H1 · Editar a home** (Marketing)
1. Em Marketing › Vitrine da loja, abra o editor. Troque o texto de um banner e mude a ordem de dois blocos.
2. Veja em Celular e Computador, use **Pré-visualizar** e depois **Publicar o site**.
3. Em Vitrine da loja, use **Voltar para esta versão** na versão anterior e publique de novo.

Esperado: a loja muda só depois de publicar; a versão anterior volta inteira.

**H2 · Páginas institucionais** (responsável jurídico/comercial)
1. Leia as páginas de Política de privacidade, Termos e condições, Troca, devolução e garantia, Política de entrega, Regulamento frete grátis, Desconto à vista, Parcelamento e pagamento e Seguro (links no rodapé da loja ou na aba Páginas do editor).

Esperado: os textos estão corretos para a ShopBike. Anote o que mudar. Em especial: regras de troca, valores do frete grátis por estado e condições do seguro das MTB.

## I. Endereços antigos (Google)

**I1 · Links da loja de hoje** (Marketing)
1. Pegue 5 links da loja atual (um produto, uma categoria, uma marca, uma página como `/politica-de-entrega` e um do Google).
2. Troque `www.shopbike.com.br` pelo endereço da homologação e abra.

Esperado: cada um cai na página equivalente da loja nova. Os que forem para a busca são "provisórios" e só ficam certos depois da importação da Climba. Veja a cobertura em Catálogo › Endereços da Climba.

## J. Relatórios e LGPD

**J1 · Relatório de vendas** (Administrador)
1. Em Relatórios, abra Vendas por período com as datas dos testes.

Esperado: os totais batem com os pedidos pagos dos testes (os cancelados não entram).

**J2 · Pedido de exclusão (LGPD)** (cliente de teste + Administrador)
1. Como cliente, em Minha conta › Privacidade, clique em **Pedir exclusão**.
2. No painel, em Clientes, abra a fila de exclusão e use **Concluir exclusão**.

Esperado: o cadastro, os endereços e os favoritos somem; os pedidos ficam guardados sem os dados para oferta; o cliente recebe e-mail.

---

## Registro

Copie para uma planilha e preencha:

| Caso | Quem testou | Data | Deu certo? (sim/não) | O que aconteceu | Print |
|---|---|---|---|---|---|
| A1 | | | | | |
| … | | | | | |

Mande a planilha para a NX ao fim de cada dia. Problemas que impedem vender (compra, pedido, antifraude) são corrigidos primeiro.

## Fora deste teste

Entram depois, quando chegarem as credenciais: pagamento com cartão (Rede) e Pix de verdade, etiqueta e rastreio dos Correios, nota fiscal pela Bruning, avisos por WhatsApp, expedição, importação da planilha da Climba e as telas de demonstração citadas no início.
