# Guia do painel da ShopBike

Para quem vai usar o painel no dia a dia. Explica o que cada área faz, a rotina de cada função e o que fazer nos casos mais comuns. O painel fica em `/admin` (ex.: `https://www.shopbike.com.br/admin`).

## 1. Entrar e manter a conta segura

- **Primeiro acesso:** você recebe um convite por e-mail (vale 7 dias). Crie a senha e ative o **Google Authenticator** no celular. Guarde os **códigos de recuperação** num lugar seguro: são eles que salvam você se perder o celular.
- **No dia a dia:** e-mail, senha e o código de 6 números do Authenticator. Em computador seu, marque "lembrar este computador" (30 dias sem pedir o código).
- **Errou a senha 5 vezes:** o acesso trava por 15 minutos. Um administrador pode desbloquear antes.
- **Esqueceu a senha:** "Esqueci minha senha" na tela de entrada manda um link por e-mail (vale 30 minutos).
- **Perdeu o celular:** use um código de recuperação ou peça ao administrador para **Redefinir o Google Authenticator**.
- Em **Minha conta** você troca a senha, vê onde está logado e encerra sessões de outros computadores. Em **Meus alertas** escolhe se recebe os alertas também por e-mail.
- **O sino (no alto da tela)** mostra os alertas que o seu perfil recebe: novo pedido pago, pedido em análise no antifraude, integração com a Bruning parada e estoque baixo depois de uma venda. O número vermelho é quantos você ainda não viu; clique no alerta para ir direto à tela dele.
- **Buscar qualquer coisa:** aperte **Ctrl K** (ou a lupa no alto) e digite o número do pedido, o nome ou o CPF do cliente, ou o nome ou SKU do produto. Enter abre o primeiro resultado.

Nunca passe sua senha ou código para outra pessoa, nem para alguém que diga ser da NX. Cada pessoa tem o seu acesso, e tudo que é sensível fica registrado com o nome de quem fez.

## 2. Quem vê o quê

Cada pessoa tem um perfil. O menu mostra só o que o perfil permite.

| Perfil | Para quem | O que faz |
|---|---|---|
| Administrador | Gestão | Tudo, inclusive usuários, configurações e estornos |
| Operação/expedição | Quem atende pedidos | Pedidos, cancelamentos, trocas e clientes |
| Cadastro/catálogo | Quem cadastra produtos | Produtos, preços, categorias, cupons e vitrine |
| Vendedor | Vendas pelo WhatsApp e balcão | Links de pagamento (até 5% de desconto) e clientes; vê só as próprias vendas |
| Analista de risco | Quem cuida do antifraude | Fila de revisão, regras e lista de bloqueio |

O administrador ajusta as permissões de cada perfil e o desconto máximo do vendedor em **Configurações › Usuários e perfis**.

## 3. Conceitos que valem para tudo

**Situação do pedido**

| Situação | O que significa |
|---|---|
| Aguardando pagamento | Cliente fechou o pedido; o estoque está reservado. Sem pagamento em 30 minutos (48 horas no "pagar na retirada", ou na validade do link), cancela sozinho e devolve o estoque. No "pagar na retirada", quando o cliente pagar no balcão, abra o pedido e clique em **Confirmar pagamento na loja**. |
| Em análise | Pagou, mas o antifraude segurou. Nada sai antes de alguém decidir na fila. |
| Bloqueado | O antifraude barrou antes do pagamento (nota muito alta). Não reserva estoque. |
| Pago | Pagamento confirmado e aprovado. O estoque já saiu. |
| Faturado | A venda foi finalizada na Bruning (no JOB). |
| Enviado / Entregue | Saiu para entrega / chegou ao cliente. |
| Cancelado | Cancelado por alguém, pelo prazo ou pelo antifraude. O estoque reservado voltou. |

**Estoque.** O estoque fica reservado quando o pedido é criado, sai de verdade quando o pedido é pago e volta se o pedido for cancelado ou expirar. Por isso o estoque "disponível" da loja pode ser menor que o físico enquanto houver pedidos aguardando pagamento.

**Nota de risco.** Todo pedido, de qualquer canal, recebe uma nota de 0 a 100. Cada regra soma ou tira pontos e mostra o motivo (ex.: "Primeira compra acima de R$ 3.000: +15"; "Cliente com compras anteriores: −15"). Pelas faixas padrão:

- até 29 → aprova sozinho;
- de 30 a 59 → vai para a fila de revisão;
- 60 ou mais → bloqueia.

**Dinheiro e parcelas.** Desconto à vista (Pix ou cartão em 1x), número de parcelas sem juros e parcela mínima são configurados em **Catálogo › Preços e parcelamento**. A loja mostra o cálculo em cada produto; ninguém precisa fazer conta à mão.

## 4. Rotina por função

### Operação (todo dia, pela manhã e à tarde)

1. **Visão geral:** veja "Pedidos que pedem ação" e o card do Antifraude.
2. **Pedidos:** filtre por situação. Clique no pedido para ver produtos, cliente, entrega, nota de risco e histórico.
   - Cliente desistiu antes de pagar: **Cancelar pedido** (o motivo é obrigatório; o estoque volta na hora).
   - Pedido já pago não se cancela por aqui: o caminho é o estorno (fale com o administrador).
   - **Ver como o cliente vê** abre a página que o cliente acompanha.
3. **Trocas e devoluções:** atenda as solicitações novas (ver seção 6).
4. **Clientes:** busque por nome, e-mail ou CPF para atender no WhatsApp ou no telefone.

### Analista de risco (várias vezes ao dia; a fila não pode acumular)

1. **Antifraude › Fila de revisão.** Cada pedido mostra a nota, **Por que esta nota** e os **Dados ligados** (outros pedidos com o mesmo CPF, e-mail, telefone, endereço ou aparelho).
2. Decida:
   - **Aprovar:** o pedido segue (se já pagou, vira Pago e o estoque sai).
   - **Pedir documento:** gera um link seguro (vale 72 h) para o cliente mandar a foto do documento e uma selfie segurando o documento. O link vai por e-mail ou você copia e manda pelo WhatsApp.
   - **Recusar:** cancela o pedido (o motivo é obrigatório). Se já tinha pago, o estorno fica pendente.
   - **Recusar e bloquear:** além de recusar, põe CPF, e-mail, telefone, endereço e aparelho na **Lista de bloqueio**, e os pedidos ligados são reavaliados.
3. Documento recebido: confira as fotos e aprove ou recuse. As fotos ficam guardadas cifradas, só quem tem permissão vê, e elas são apagadas 90 dias depois da decisão.
4. **Chargebacks:** registre toda contestação de cartão ou fraude confirmada e acompanhe até o fim (Em disputa → Perdido ou Contestado com sucesso).
5. **Regras e Faixas:** ajustes de peso ou de faixa mudam a nota de todos os pedidos novos. Combine com a gestão antes de mexer; toda mudança fica na auditoria.

Na dúvida, peça documento. Nenhum pedido é despachado antes da aprovação.

### Vendedor

1. **Pedidos › Links de pagamento › Novo link de pagamento.**
2. Escolha **Só o valor** (um valor combinado) ou **Produtos do catálogo** (reserva o estoque na hora).
3. Preencha o nome do cliente, o desconto (até o seu limite), as parcelas máximas, a entrega (retirada ou envio, com valor ou grátis) e a validade (24 h, 48 h ou 7 dias). Clique em **Gerar link**.
4. Mande pelo botão **WhatsApp** ou **Copiar link**. O cliente preenche os dados e paga. O pedido aparece com o seu nome e passa pelo antifraude como qualquer outro.
5. Em **Links recentes** você acompanha: Ativo, Pagamento em andamento, Pago, Expirado ou Cancelado. Cliente desistiu: **Cancelar** (o estoque volta).

Cada link vale para um pedido só. Para vender de novo, gere outro.

### Cadastro/catálogo

1. **Produtos novos da Bruning** chegam em rascunho com nome, preço e estoque. Complete:
   - fotos (a primeira é a capa) e vídeo, se houver;
   - descrição, ficha técnica e tabela de tamanhos;
   - categoria e marca, peso e medidas (para o frete).

   A nota de **Qualidade do cadastro** mostra o que falta. Depois, **Ativar na loja**.
2. **Preço e estoque** de produto da Bruning vêm de lá. Mude na Bruning, não no painel.
3. **Promoções:** em **Preços e parcelamento**, **Criar promoção** com data de início e fim, ou **Alterar em massa** para reajustar vários produtos de uma vez. Toda mudança de preço fica registrada.
4. **Categorias e marcas:** crie, renomeie, ordene e ponha imagem. Ao renomear uma categoria, o endereço antigo continua funcionando (301). Na aba **Grupos da Bruning**, ligue cada grupo da Bruning a uma categoria: os produtos dele (e os que chegarem depois) entram nela sozinhos. Comece por **Criar e ligar as sugestões**. Na aba **Peso e medidas**, dê um peso e uma caixa a cada categoria (ou use **Preencher as sugestões** e confira): produto sem peso recebe o da categoria como **estimado**, para o frete não sair errado. Quando souber o peso real, digite no cadastro do produto; ele nunca mais é trocado. Para mudar muitos produtos de uma vez, marque-os na lista de **Produtos** (ou marque a página e clique em **Selecionar os N do filtro**) e use **Categoria**, **Marca**, **Peso** ou **Nomes** na barra de baixo. **Nomes** passa para caixa normal os nomes que vieram da Bruning todos em maiúsculas (mostra antes como fica; nome já escrito e endereço não mudam). Faça depois de ligar a loja antiga, que já traz o nome escrito de lá. A aba **Prontos para ativar** mostra os rascunhos completos e com estoque: confira e ative em lote. Em **Endereços da Climba › Ligar produtos da loja antiga**, clique em **Ler as páginas** (leva perto de uma hora e continua mesmo fora da tela), confira alguns na aba **Prováveis** e use **Confirmar as prováveis**; os outros, escolha o produto ou marque **Sem par**. Na aba **Para escolher**, depois de conferir alguns, **Confirmar as N sugestões** liga de uma vez todas as que têm sugestão (só as da busca, se você buscou algo, por exemplo "bicicleta"). Páginas **Com erro** "não existe mais na loja antiga" são produtos que a Climba já tirou do ar: não há o que ligar. Cada confirmação faz o endereço antigo ir para o produto novo e traz a descrição de lá para quem ainda não tem.
5. **Busca da loja:** veja os **Termos sem resultado** toda semana e crie sinônimos (ex.: "magrela" = "bicicleta") ou fixe produtos no topo de uma busca.
6. **Importação e exportação:** baixe o catálogo completo, os links das fotos e os **EANs repetidos** (corrija na Bruning: o Google recusa EAN repetido). Os feeds do Google Shopping e da Meta ficam aqui também.

### Marketing

1. **Cupons:** percentual, valor ou frete grátis; com mínimo, limite de uso, validade e abrangência (site todo, categorias, marcas ou produtos). Cupom pode ser do vendedor.
2. **Vitrine da loja (editor):**
   - clique no bloco para editar texto, imagem e link;
   - arraste para mudar a ordem; veja em Celular, Tablet e Computador;
   - **Pré-visualizar**, depois **Publicar o site**. Nada muda na loja antes de publicar;
   - errou? Em Vitrine da loja, **Voltar para esta versão** traz uma versão anterior (as últimas 50 ficam guardadas);
   - hotsites (Black Friday, Dia dos Pais…): **Nova página**, com datas de "Entra no ar em" e "Sai do ar em", e a opção de substituir a página inicial no período;
   - se outra pessoa estiver editando ao mesmo tempo, o editor avisa antes de sobrescrever.
3. **Páginas institucionais** (políticas, termos, regulamentos, contato) ficam na aba **Páginas** do editor. Os links do rodapé se editam no próprio rodapé, um por linha: `Texto | /endereco`. Em **Marketing › Conteúdo** você vê quais estão no ar, quais falta publicar e quais não existem.
4. **Leads:** os contatos captados pelo pop-up. O dado aparece escondido; **Revelar** fica registrado com o seu nome (LGPD).
5. **Avaliações e perguntas:** **Publicar**, **Não publicar** ou **Responder e publicar**. Responda as perguntas em até um dia útil; elas vendem.

### Administrador

- **Usuários e perfis:** **Convidar pessoa**, **Desativar acesso** de quem sai da empresa no mesmo dia, **Desbloquear**, **Redefinir o Google Authenticator**.
- **Estorno:** depois de devolver o dinheiro na Rede ou no banco, abra o pedido e clique em **Marcar estorno como feito**.
- **Clientes › Pedidos de exclusão (LGPD):** o cliente pede pela área dele; conclua em até 15 dias. Os pedidos e as notas ficam guardados pelo prazo da lei, sem uso para ofertas.
- **Configurações › Frete e entrega:** formas de entrega (retirada na loja, tabela por CEP) e regras de frete grátis.
- **Configurações › Notificações:** liga e desliga cada e-mail ao cliente e, ao clicar no aviso, **Personalizar o texto** (assunto, título, botão e uma mensagem da loja). Use {nome} e {numero}; itens, valores e rastreio continuam automáticos. **Voltar ao padrão** desfaz.
- **Relatórios:** vendas por período, canal, forma de pagamento, frete, cupons, produtos (curva ABC) e tentativas sem estoque.
- **Auditoria:** quem fez o quê e quando (preço, aprovação de pedido, regra de risco, usuário, estorno, vitrine).
- **Sistema:** saúde da loja, backups e erros. Alerta vermelho aqui: avise a NX.
- **Integrações:** situação da Bruning (com **Sincronizar produtos agora** e as vendas que não entraram lá), do CRM NX e dos tokens da IA. A **Venda de teste da Bruning** só é usada no dia combinado com a Bruning: preencha, clique **Conferir**, marque a confirmação e **Enviar**; depois **Consultar situação** e cancele a venda no JOB.

## 5. Atendimento ao cliente: casos comuns

| O cliente diz | O que fazer |
|---|---|
| "Não recebi o e-mail do pedido" | Busque o pedido em Pedidos e mande o link do **Ver como o cliente vê**. |
| "Paguei e está em análise" | É o antifraude. Veja na fila; se faltar documento, mande o link. Avise que é para a segurança dele. |
| "Quero cancelar" | Antes de pagar: **Cancelar pedido**. Depois de pago: passe para o administrador (estorno). |
| "Esqueci a senha / não consigo entrar" | Na loja, ele pode entrar pela aba **Com código** (chega por e-mail, vale 10 minutos). |
| "Quero trocar / devolver" | A loja não troca: ele pede a devolução ou a garantia em Minha conta › Trocas; se não conseguir, **Abrir troca pelo painel** com o número do pedido. |
| "Quero que apaguem meus dados" | Minha conta › Privacidade › **Pedir exclusão**, ou registre pelo atendimento e passe ao administrador. |

## 6. Trocas e devoluções

A ShopBike não faz troca de produtos: só devolução (arrependimento, 7 dias) e garantia (defeito, 90 dias).

1. A solicitação chega como **Solicitada** (pelo cliente ou aberta no painel). O sistema avisa se estiver fora do prazo.
2. **Aprovar** (informe a etiqueta reversa e uma observação, se houver) → o cliente recebe as instruções por e-mail.
3. Quando a peça chegar: **Marcar como recebida** e escolha o que volta ao estoque.
4. **Concluir** de um destes jeitos:
   - **Vale-compra:** gera um código `VALE-…` de uso único, válido por 1 ano, no valor pago pelas peças. Se o cliente comprar menos que o vale, o saldo vira um vale novo, mandado por e-mail quando o pedido é pago;
   - **Estorno:** depois de devolver o dinheiro, marque "O dinheiro já voltou ao cliente".
5. Não aceitou: **Recusar** com o motivo; o cliente é avisado.

O cliente recebe um e-mail a cada etapa. Os motivos de troca se cadastram na mesma tela.

## 7. O que ainda não está ligado

Estas partes entram quando chegarem as credenciais e, até lá, aparecem no painel como demonstração:

- **Pagamento** com cartão (Rede) e Pix com baixa automática;
- **Correios** (etiqueta oficial, PLP e rastreio automático) e a nota fiscal pela Bruning. A Expedição já funciona com a nota e o código de rastreio digitados;
- **Avisos por WhatsApp.** Os avisos por e-mail e a recuperação de carrinho e de Pix por e-mail já funcionam (Configurações › Notificações e Marketing › Recuperação de vendas);
- importação da planilha da Climba.

Este guia é atualizado conforme cada uma entrar.

## 8. Ajuda

Dúvida ou problema no painel: fale com a NX Digital, informando a tela, o número do pedido (se houver) e um print. Não mande senha nem código do Authenticator por mensagem.
