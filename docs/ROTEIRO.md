# Roteiro de desenvolvimento

Do protótipo aprovado até desligar a Climba, em passos pequenos. Enquanto o servidor novo da ShopBike não chega, cada passo roda no computador do Mateus com Docker; tudo é feito para subir sem retrabalho no servidor deles (Passo 27). Cada passo segue o mesmo ciclo:

1. **Faz:** código + testes automáticos.
2. **Testa na prática:** a imagem Docker de produção roda localmente e o fluxo é exercitado de ponta a ponta (navegador de verdade).
3. **Coloca no ar:** envio ao GitHub → o Mateus roda no computador dele com `docker compose up -d --build` (`docs/RODAR-LOCAL.md`), a mesma imagem do servidor. Quando o servidor novo da ShopBike existir, o mesmo envio passa a atualizar a homologação lá (`docs/DEPLOY.md`).
4. **Aprovação:** o Mateus confere na homologação e libera o próximo passo.

Legenda: ✅ feito · 🔜 próximo · ⏳ depende de terceiros (ver "Pendências que travam").

## Etapa 1 · Base (ESPECIFICACAO §11, item 1)

| # | Passo | Pronto quando | Status |
|---|---|---|---|
| 1 | **Container e homologação no ar** | Imagem de produção (`Dockerfile`), `/api/saude`, senha na homologação, volume da vitrine; `docker-compose.yml` para rodar local | ✅ testado · rodar local |
| 2 | **Banco de dados** | Postgres, Drizzle com migrações rodando ao subir, `/api/saude` checa o banco | ✅ testado · rodar local |
| 3 | **Login real do painel** | Usuários no banco, senha Argon2id, sessão em cookie seguro, sair, trocar senha; primeiro administrador criado por variável de ambiente | ✅ testado · rodar local |
| 4 | **2FA obrigatório e esqueci a senha** | Google Authenticator para todo usuário do painel, códigos de recuperação, "lembrar este computador por 30 dias"; redefinição de senha por e-mail (SMTP) | ✅ testado · rodar local |
| 5 | **Perfis, permissões e auditoria** | As telas respeitam o perfil; ações sensíveis gravam quem, quando e o quê; `/admin/usuarios` e `/admin/auditoria` com dados reais | ✅ testado · rodar local |
| 6 | **CI e testes** | GitHub Actions roda lint, tipos, testes (Vitest) e build a cada envio; regras de parcelamento e nota de risco com testes | ✅ testado · CI no GitHub |
| 7 | **Monitoramento e backup** | Logs estruturados, erros registrados (tela Sistema), monitor fora da VPS com alerta no WhatsApp da NX, backup diário do banco com restauração testada | ✅ backup, restauração e erros testados · monitor externo, cópia fora e alerta no WhatsApp ligam no servidor novo |

**Ao fim da Etapa 1:** o painel tem login de verdade e pode ir para um domínio público com segurança.

## Etapa 2 · Catálogo, preços e ERP (§5.1, §5.2, §5.3)

| # | Passo | Status |
|---|---|---|
| 8 | Tabelas de produto, variação, categoria, marca, etiqueta; telas do Catálogo lendo e gravando no banco | ✅ |
| 9 | Fotos: envio (no servidor por enquanto; R2 depois), variantes WebP/AVIF, ordem e texto alternativo | ✅ |
| 10 | Preços, promoção em massa e regras de parcelamento no banco | ✅ |
| 11 | Integração direta com a API da Bruning (produtos, estoque, preço, vendas e situação da nota) + log de integração e reprocessamento | ✅ leitura de produtos ligada com o token real (1.826 produtos em rascunho, 08/12/2026); ⏳ envio de vendas desligado até as respostas da Bruning (docs/bruning/INTEGRACAO.md) |
| 12 | Importação da planilha de produtos da Climba (7.395 itens) | ⏳ exportação da Climba |

## Etapa 3 · Loja e busca (§5.4, §5.5, §5.21)

| # | Passo | Status |
|---|---|---|
| 13 | Vitrine (editor visual) no Postgres e imagens no R2, no lugar do arquivo JSON | ✅ no Postgres, com versões e aviso de edição simultânea; imagens em WebP/AVIF no servidor; ⏳ R2 (conta da Cloudflare) |
| 14 | Categoria e produto lendo o catálogo real; SEO (sitemap, dados estruturados) | ✅ |
| 15 | Meilisearch: busca instantânea, sinônimos, termos fixados, log de pesquisas | ✅ |

## Etapa 4 · Carrinho, checkout e pagamentos (§5.6, §5.7)

| # | Passo | Status |
|---|---|---|
| 16 | Carrinho persistente, frete por CEP, cupom; pedido e reserva de estoque | ✅ (+ pagar na retirada, 10/12/2026) |
| 17 | Cartão pela e.Rede com 3DS (porta do `rede.js` do `sbplace`), no sandbox | ✅ base pronta e testada contra uma Rede falsa (autorização sem captura, 3DS, captura e cancelamento ligados ao antifraude); ⏳ PV e token de sandbox da Rede para conferir captura, cancelamento e 3DS |
| 18 | Pix com QR dinâmico e baixa automática | ✅ pela Rede, testado contra a Rede falsa (14/12/2026); ⏳ conferir no sandbox (credenciais da Rede) |
| 19 | 2 cartões e Pix + cartão, com estorno automático se uma parte falhar | ✅ estorno automático do cartão capturado (pedido e troca) e 2 cartões contra a Rede falsa, desligado até o texto das páginas mudar (10/12/2026); ✅ Pix + cartão e Pix + 2 cartões contra a Rede falsa, desligados (`REDE_PIX_CARTAO`) (14/12/2026); ⏳ sandbox da Rede |

## Etapa 5 · Antifraude (§5.8)

| # | Passo | Status |
|---|---|---|
| 20 | Nota de risco no checkout (regras em tabela), vínculos, lista de bloqueio | ✅ |
| 21 | Fila de revisão real, captura/cancelamento na Rede, documento com selfie | ✅ decisões, documento com selfie, estorno pela Rede (cartão) ou marcado à mão, chargebacks e relatório; captura/cancelamento na Rede ✅ (Passo 17); estorno do Pix com o 18; ⏳ relato do último golpe para a regra específica |

## Etapas 6 a 9 · Operação, marketing, API e virada

| # | Passo | Status |
|---|---|---|
| 22 | Pedidos, expedição, NF da Bruning, etiquetas e rastreio (Correios) | ✅ expedição real sem os Correios: quadro lendo o banco, separação, NF (Bruning ou digitada), etiqueta de conferência, despacho com código de rastreio, entregue, retirada na loja, pedido retido pelo antifraude, rastreio na página do cliente (14/12/2026); ⏳ credenciais dos Correios (etiqueta oficial, PLP e rastreio automático) |
| 23 | Trocas e devoluções, clientes e área do cliente | ✅ área do cliente, clientes no painel (oportunidades, grupos, cadastro, fila LGPD) e trocas e devoluções (área e painel, vale-compra, estoque); ✅ decisões de 10/12/2026: só devolução e garantia (sem troca por outra peça), saldo do vale vira vale novo, lojista desligado; ⏳ fotos na troca (R2), etiqueta reversa (Correios) |
| 24 | Notificações WhatsApp (NX) e e-mail, recuperação de carrinho e Pix | ✅ e-mails ao cliente (pagamento aprovado, lembrete do Pix, cancelado sem pagamento, reserva e pronto para retirada, enviado com rastreio, carrinho abandonado para cliente logado com aceite), liga e desliga no painel, log de envios e Recuperação de vendas lendo o banco (14/12/2026); alertas internos no sino e por e-mail para a equipe: novo pedido, em análise, integração parada e estoque baixo (15/12/2026); ✅ textos dos e-mails editáveis (assunto, título, botão e mensagem da loja; 15/12/2026); ⏳ templates aprovados na Meta (WhatsApp) |
| 25 | Link de pagamento do vendedor, cupons, promoções, leads, avaliações | ✅ link de pagamento (só o valor ou produtos, desconto do perfil, reserva de estoque, antifraude, venda do vendedor); cupom automático e de vendedor; leads (pop-up, rodapé, exportar, revelar, excluir) e avise-me; avaliações nativas (compra verificada) e perguntas, com moderação e aggregateRating; promoções do marketing lidas do banco, com vendas no período |
| 26 | API para a IA (n8n) e para o CRM NX; relatórios lendo o banco; GA4, Meta Pixel e CAPI | ✅ API para a IA (`/api/ia`: feed do catálogo, busca, detalhe, frete, status do pedido, OpenAPI; tokens no painel com limite e log); ✅ CRM NX (leads e vendas como oportunidades, fila com repetição, card em Integrações); ✅ relatórios e Visão geral lendo o banco; ✅ GA4, Meta Pixel e API de Conversões (só com consentimento; compra pelo servidor); ✅ feeds do Google Shopping e da Meta (ligam com a loja liberada para o Google) e exportação do catálogo; ✅ etapas do funil decididas (62: lead 187, venda 190; responsável 797, tag 1445); ⏳ credenciais NX, IDs do GA4/Meta (A CONFIRMAR), página de privacidade, virada da Bia no n8n (go-live) |
| 27 | **Servidor da ShopBike:** Easypanel (ou Docker) no servidor novo, homologação com domínio e HTTPS, restauração do banco e dos arquivos se já houver dados | ✅ pronto para o servidor: guia de deploy, HTTPS com Caddy (sem Easypanel), trava de e-mail fora da produção, conferência da configuração (Sistema e saúde), cabeçalhos de segurança, script `verificar-ambiente.mjs`, mudança ensaiada com restauração; ⏳ servidor da ShopBike, DNS, e-mails da equipe para a homologação |
| 28 | Migração da Climba, redirecionamentos 301, testes com a equipe, treinamento e virada | ✅ endereços da Climba (3.009 do sitemap, 301 por vínculo ou slug, 302 provisório, tela de cobertura e destino manual, script de conferência); ✅ roteiro da virada (`docs/VIRADA.md`); ✅ 22 páginas institucionais no editor (textos da loja atual ajustados, links do rodapé); ✅ roteiro de testes da homologação (`docs/ROTEIRO-TESTES.md`), guia do painel (`docs/TREINAMENTO.md`) e simulação de pagamento, envio e entrega fora da produção; ⏳ revisão dos textos jurídicos pela ShopBike, exportações da Climba (vínculo exato, dados), testes com a equipe e treinamento (homologação), DNS |

## Pendências que travam passos (pedir já, em paralelo)

- ~~**Servidor da ShopBike**~~: no ar desde 11/12/2026 no Easypanel, em `https://shopbike.nxdigital.com.br` (vitrine sem compras, dados restaurados do computador, deploy automático pela `main`).
- **DNS** de `shopbike.com.br`: decidido Cloudflare, administrado pela NX (10/12/2026); falta o acesso ao registro.br para apontar.
- **Bruning:** respostas às perguntas de `docs/bruning/INTEGRACAO.md` (tabela de preço, vendedor do site, grade, peso, NF-e, cancelamento) para ligar o envio de vendas. O token já chegou e a leitura de produtos está ligada.
- **Rede:** PV e token de sandbox e produção, 3DS habilitado, teste de 13x a 21x (Passo 17).
- **Pix:** pela Rede (decidido em 10/12/2026; construído em 14/12/2026). Confirmar com a Rede: Pix habilitado no PV, se a consulta devolve o CPF de quem pagou, o formato do vencimento do QR, o cadastro do endereço do aviso (`/api/rede/pix`) e o estorno do Pix pela API (Passo 18).
- **Correios:** contrato, cartão de postagem e credenciais da API (Passo 22).
- **Climba:** exportação completa (produtos, clientes, pedidos, URLs) e prazo de aviso do contrato (Passos 12 e 28).
- **Monitoramento (Passo 7, anotado em 07/12/2026, o Mateus ainda não tem):**
  1. ~~Onde guardar a cópia externa dos backups~~: bucket privado do Cloudflare R2 (decidido e implementado em 10/12/2026); falta criar o bucket e o token na conta da Cloudflare.
  2. Número ou grupo de WhatsApp da NX para os alertas e qual API de envio da NX usar.
  3. Monitor externo: UptimeRobot (serviço grátis) ou Uptime Kuma numa máquina da NX.
- **Cloudflare R2 (imagens):** conta da Cloudflare da ShopBike, bucket e chaves. Até lá as fotos ficam no próprio servidor (Passo 9); a troca precisa estar feita antes da importação das 7.395 fotos da Climba (Passo 12).
