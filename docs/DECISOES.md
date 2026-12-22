# Decisões técnicas — ShopBike

Respostas às 13 decisões da seção 12 de `docs/ESPECIFICACAO.md`, aprovadas em 25/11/2026.
Para mudar uma decisão, registre aqui a nova escolha, a data e o motivo; não apague a anterior.

Referências usadas:
- **Visual:** `finty123/CRM-SOLVIK` (clone do preview Solvik). Usado só como linguagem visual.
- **Tecnologia:** `bitsmateus/sbplace` (site da SB Place, em produção no Easypanel): Next.js 16, React 19, Tailwind 4, `jose`, `sharp`, Docker.

| # | Decisão | Escolha | Status |
|---|---|---|---|
| 1 | Framework | Next.js 16 (App Router) + TypeScript, um app só (loja + painel) e um worker | Aprovada |
| 2 | Base | Construir do zero, em módulos | Aprovada |
| 3 | Banco | PostgreSQL 16 + Drizzle ORM, migrações versionadas | Aprovada |
| 4 | Busca | Meilisearch | Aprovada |
| 5 | Filas | pg-boss (fila no Postgres) + cron no worker | Aprovada |
| 6 | Imagens | Bucket S3-compatível (Cloudflare R2) + variantes AVIF/WebP com `sharp` + Cloudflare | Aprovada |
| 7 | Bruning | ~~API compatível com a Climba V1~~ → **integração direta com a API da Bruning** (08/12/2026) | Aprovada |
| 8 | Pagamentos | Portar `lib/rede.js`; autorizar sem capturar; provedor do Pix em aberto | Parcial |
| 9 | Antifraude | Módulo interno, síncrono no checkout, regras em tabela | Aprovada |
| 10 | Autenticação | Sessão própria no banco, Argon2id, 2FA TOTP no painel, código por WhatsApp | Aprovada |
| 11 | Repositório/CI | Repo único, módulos por domínio, Vitest + Playwright, GitHub Actions, deploy Easypanel | Aprovada |
| 12 | Observabilidade | pino + Sentry (sem PII) + Uptime Kuma fora da VPS + alertas no WhatsApp NX | Aprovada |
| 13 | Design system | Tailwind 4 + primitivos Radix (padrão shadcn), tokens em CSS | Aprovada |

---

## 1. Framework: Next.js 16 + TypeScript, um app

- Loja em `src/app/(loja)`, painel em `src/app/admin`, link de pagamento em `src/app/pagar/[token]`, APIs em `src/app/api`.
- Renderização no servidor e ISR para catálogo (SEO e Core Web Vitals).
- Um processo **worker** (mesma imagem Docker, outro comando) roda filas e tarefas agendadas.
- Mesma stack do `sbplace`, que já roda no Easypanel; a NX mantém uma stack só.
- **TypeScript** (o `sbplace` é JavaScript): pagamentos, antifraude e integração com ERP pedem tipos.
- Next 16 tem mudanças (ex.: `params` é Promise, `middleware` virou `proxy`). Consultar `node_modules/next/dist/docs/` antes de usar uma API.

Descartadas: dois apps separados (dobra CI e deploy); Astro + API (painel e checkout mais pesados de manter).

## 2. Construir do zero

Antifraude síncrono, pagamento dividido, 21x pela Rede, link de pagamento do vendedor e API compatível com a Climba são o núcleo do projeto e não vêm prontos em Medusa, Saleor ou Vendure. Partir de uma base significaria brigar com o modelo dela e manter mais uma dependência. Usamos bibliotecas pequenas e estáveis (Zod, Drizzle, pg-boss).

## 3. PostgreSQL 16 + Drizzle

- Relacional para variações, pedidos e relatórios; migrações versionadas no repositório.
- Postgres em container próprio no Easypanel, com volume e backup diário externo.
- Driver em JavaScript puro (`postgres`), sem módulo nativo: no `sbplace`, o `better-sqlite3` derrubava o processo no servidor.

## 4. Meilisearch

Tolerância a erro, sinônimos, facetas e resultado instantâneo. O worker sincroniza o índice. A curadoria (fixar produtos para um termo) fica na aplicação. Postgres FTS fica como plano de reserva.

## 5. pg-boss + cron no worker

Fila dentro do Postgres: sem Redis, e o job nasce na mesma transação do pedido. Tarefas: sincronização ERP, rastreio, recuperação de carrinho e Pix, expiração de links, recálculo de notas de risco. Revisar se o volume crescer muito.

## 6. Imagens

Original no bucket S3-compatível (Cloudflare R2; reserva: MinIO no Easypanel). Variantes AVIF/WebP em tamanhos fixos geradas com `sharp` no upload, servidas pelo Cloudflare. O backup das mídias fica naturalmente fora da VPS.

## 7. Integração Bruning: API compatível com a Climba V1

> **Substituída em 08/12/2026** pela integração direta com a API da própria Bruning (ver a entrada "Etapa 2, Passo 11"). Mantida aqui como registro.

- A plataforma expõe os endpoints e formatos da API V1 da Climba (`/api/v1`, cabeçalho `x-idcommerce-api-token`). Do lado da Bruning muda só a URL e o token.
- A compatibilidade vive num **módulo adaptador** (`modules/erp-bruning`); o domínio interno não conhece o formato da Climba.
- Testes de contrato a partir das chamadas reais do "Log de Integração" da Climba.
- **Bloqueio:** precisamos da documentação da API V1 da Climba e do log real (pendência 13 da especificação).

## 8. Pagamentos

- **Cartão:** portar `lib/rede.js` e `lib/checkout.js` do `sbplace` para TypeScript (OAuth2, 3DS 2, consulta por referência, limite de tentativas). Atrás de uma interface `PaymentGateway`.
- **Captura:** autorizar sem capturar. Nota 0–29: captura na hora. 30–59: fica retida na fila de revisão. 60+: cancela a autorização. **[A CONFIRMAR]** prazo máximo de captura na Rede.
- **Ordem com o antifraude:** nota parcial antes de cobrar (camada 1 e regras sem cartão); nota final depois da autorização (titular do cartão, 3DS).
- **Pix:** **[EM ABERTO]** provedor. Requisito: QR dinâmico, webhook e **CPF do pagador** no retorno. Candidatos: Pix da Rede, PSP (Efí, Asaas) ou banco.
- **Gateway reserva:** só a interface na F1; Mercado Pago como contingência depois.
- **Parcelas:** menor entre o limite global, a regra (categoria, marca, produto) e a parcela mínima, como em `lib/installments.js`. Acima de 12x só após a Rede confirmar no PV da ShopBike.

## 9. Antifraude

- Módulo `modules/antifraude`, chamado de forma síncrona no checkout, com orçamento de tempo por regra.
- Regras, pesos e faixas em tabela (`regra_risco`), editáveis no painel; cada ponto grava o motivo.
- Vínculos (CPF, e-mail, telefone, cartão BIN+final, endereço, aparelho) em tabela indexada.
- Recálculo de notas por job quando uma regra muda.
- Fingerprint com FingerprintJS open-source + sinais próprios; sinais de aparelho e IP são fracos e nunca decidem sozinhos.

## 10. Autenticação

- Sessão própria em banco (token opaco em cookie httpOnly, Secure, SameSite=Lax), senha com Argon2id.
- Painel: 2FA TOTP obrigatório, perfis e permissões em tabela, log de acesso e auditoria.
- Cliente: e-mail e senha ou código pelo WhatsApp (NX).

## 11. Repositório, testes e CI

- Repo único; módulos em `src/modules/<dominio>`, que só se comunicam pelo `index.ts` do módulo.
- Vitest para regras (antifraude, parcelamento, estoque, pedidos); testes de contrato contra o sandbox da Rede; Playwright no checkout.
- GitHub Actions: lint, typecheck, testes e build da imagem. Deploy pelo Easypanel a partir do Git (Dockerfile).

## 12. Observabilidade

Logs JSON com pino; erros no Sentry com remoção de dados pessoais; Uptime Kuma **fora** da VPS da ShopBike; alertas no WhatsApp da NX (site fora, integração parada, fila travada, erro na Rede).

## 13. Design system

- Tailwind 4 + primitivos Radix (padrão shadcn), tokens em variáveis CSS (`src/app/globals.css`).
- **Solvik só como linguagem visual.** O HTML dele declara "licensed, not sold"; nenhum arquivo compilado é copiado. Recriamos proporções e padrões: cards de raio 22 px, controles em cápsula, topbar com navegação em pílula, drawer de detalhe, fonte Urbanist.
- **Cores (claro, leve):** fundo branco, superfícies `#F7F6F5`, texto `#1A1917` (o preto da logo), vermelho `#E30618` (o da logo) só em CTA, selos e destaques; preto em botões secundários e títulos.
- **Painel:** vidro translúcido claro, sem foto de fundo pesada. **Loja:** e-commerce limpo e rápido, sem vidro nem animações pesadas.
- **Logos:** loja usa a logo da ShopBike. O sistema (painel e login) usa **ShopBike + NX juntas**. Arquivos em `public/brand/`.

---

## Etapa 0: protótipo

Aprovada em 25/11/2026: protótipo navegável da loja e do painel, com dados fictícios e sem backend, na stack final. Serve para aprovar o layout. Dados em `src/mock/`; nada dele vai para produção sem passar pelos módulos reais.

## 30/11/2026 · Editor visual da loja (vitrine por blocos)

- **Decisão:** a loja passa a ser montada no painel por um editor visual em tela cheia (`/admin/editor`), no estilo Elementor: a loja real no centro, clique para editar o texto direto na página, painel de propriedades (Conteúdo, Estilo, Avançado), biblioteca de blocos com arrastar e soltar, estrutura, páginas, estilos globais, histórico com desfazer, prévia em computador/tablet/celular, rascunho salvo sozinho, publicar e agendar (hotsite que vira a página inicial num período, como a Climba).
- **Visual da loja:** a pedido do Mateus, o conteúdo inicial recria a home atual da shopbike.com.br (Montserrat, Oswald e Inter; menu #BC1420; fundo #F8F8F8). Isso substitui o layout "novo" da Etapa 0 na home, no cabeçalho e no rodapé. As outras páginas da loja (categoria, produto, checkout) continuam com o layout da Etapa 0 até serem revistas.
- **Um só renderizador:** `src/ui/loja/blocos/site.tsx` desenha a loja e o canvas do editor; o que se vê no editor é o que vai para a loja. Responsivo por container query, para o canvas simular celular e tablet.
- **Onde fica (Etapa 0):** arquivo JSON em `VITRINE_DADOS_DIR` (padrão `./data`, fora do Git) com rascunho, publicado e as 20 últimas publicações; imagens na mesma pasta, servidas por `/api/vitrine/midia/[nome]`. Etapa 1: tabelas `pagina`/`bloco` no Postgres e imagens no R2. No Easypanel, a pasta precisa de volume persistente.
- **Parcelas nos cards:** o editor só oferece 10x ou 12x. A home atual mostra 21x, mas acima de 12x só depois de a Rede confirmar no PV (regra do CLAUDE.md).
- **Pendências:** `TODO(etapa1)` para sessão com permissão "vitrine" e auditoria nas server functions; o cadastro de e-mail do rodapé ainda não grava em Leads; vitrines de produtos usam o catálogo fictício.

## 01/12/2026 · Relatórios funcionando (sem "Em breve")

- **Decisão:** os 28 relatórios da seção 5.19 passam a ser calculados de verdade em `src/modules/relatorios` (todos liberados, nenhum "Em breve"). Cada um tem colunas próprias: aniversariantes por mês, cadastros incompletos com o que falta, estoque por marca ou categoria, curva ABC com classe pelo acumulado, conversão por dispositivo etc.
- **Funciona na tela:** período (hoje, 7 e 30 dias, este mês, mês passado, 12 meses, este ano, personalizado), comparação com o período anterior equivalente (indicadores e coluna de variação), ordenação por coluna, filtro de texto, paginação de 50 linhas e filtros na URL (dá para mandar o link).
- **Exportação:** `/admin/relatorios/[slug]/exportar?formato=xlsx|csv` com os mesmos filtros. XLSX gerado no servidor (fflate, sem dependência pesada), com R$, % e cabeçalho congelado; CSV com ";" e vírgula decimal para o Excel em português.
- **Dados (Etapa 0):** base determinística gerada desde 01/09/2025 a partir do catálogo, clientes, cupons e pedidos fictícios; "produtos encontrados" nas pesquisas usa a busca real do catálogo. Sem período anterior completo (antes de 01/09/2025), a comparação é desligada com aviso em vez de mostrar variação enganosa. Etapa 1: mesma interface lendo o Postgres (e o histórico migrado da Climba).
- **Pendente:** `TODO(etapa1)` de permissão "relatorios" e registro das exportações na auditoria.

## 03/12/2026 · Link de pagamento "Só o valor"

- **Decisão (Mateus):** o link de pagamento tem duas opções: "Só o valor" (padrão: o vendedor digita o valor, uma descrição opcional e o cliente, sem escolher produto) e "Produtos do catálogo" (itens reais, variação, desconto do perfil e reserva de estoque). O antigo "item avulso" saiu.
- **Risco aceito:** a especificação (seção 4) lista como gambiarra a eliminar o produto genérico "30106 - Link de Pagamento ShopBike", porque a venda fica sem os itens reais e o estoque não baixa certo. O "Só o valor" tem o mesmo efeito: não baixa estoque nem leva itens para o pedido; a baixa e a nota ficam com a Bruning. Também não aplica o limite de desconto do perfil, porque o vendedor digita o valor final. Mantido assim por decisão do Mateus em 03/12/2026, sem restrição de perfil nem motivo obrigatório.
- **Pendente:** revisitar se os relatórios de produto ficarem incompletos por vendas sem item, ou se surgir divergência de estoque com a Bruning.
## 03/12/2026 · Antifraude sem confirmação SIM/NÃO pelo WhatsApp

- **Decisão (Mateus):** sai a "Confirmação pelo WhatsApp oficial" da camada 4 do antifraude (ESPECIFICACAO §5.8). A conferência ativa fica com documento com foto e selfie (link seguro, arquivo restrito) e 3DS.
- **Motivo:** a mensagem vai para o telefone que o próprio comprador digitou; se o fraudador cadastrou o número dele, ele mesmo responde SIM. A confirmação não protege no caso que mais importa.
- **Efeito:** saem a ação na fila de revisão, o template `confirma_compra_seguranca` das notificações e os registros de exemplo. Pedir documento mantém o pedido na fila (Aguardando documento → Documento recebido → Confere/Não confere) até alguém decidir.
## 04/12/2026 · Etiquetas de envio na expedição

- **Decisão:** a expedição imprime e baixa etiquetas em PDF de 10 × 15 cm (padrão de impressora térmica), uma página por pedido, em `/admin/expedicao/etiquetas?pedidos=…`. Gerado no servidor com `pdf-lib` (MIT, JavaScript puro, sem binário nativo).
- **Imprimir direto:** o PDF é carregado num quadro escondido e a janela de impressão do navegador abre na hora, sem abrir aba. O navegador sempre mostra essa janela; imprimir sem nenhuma janela exige um programa instalado no computador da expedição (ex.: QZ Tray) ou o Chrome em modo quiosque com `--kiosk-printing`. **[A CONFIRMAR]** com a loja qual impressora usam.
- **Etapa 1:** para Correios e transportadoras, usar o PDF oficial da pré-postagem (com código de barras); a etiqueta própria fica para a Entrega ShopBike. Retirada na loja não tem etiqueta.

## 04/12/2026 · Antifraude: sinais do e-mail no lugar de "criado há menos de 30 dias"

- **Decisão (Mateus):** sai a regra "E-mail ou telefone criado há menos de 30 dias" (+10, ESPECIFICACAO §5.8). Não existe fonte pública da data de criação de e-mail ou telefone, e cliente novo é comum: muitos fazem a primeira compra na loja, então ser novo não pode pesar.
- **No lugar**, três sinais calculados no próprio e-mail (`src/modules/antifraude/email.ts`), sem serviço externo: provedor descartável (+20), e-mail com cara de gerado, como 5+ números seguidos, 5+ consoantes seguidas ou letras e números misturados (+10), e e-mail que não lembra o nome do comprador, aceitando apelido e iniciais (+5). **[A CONFIRMAR]** os pesos com a loja; são editáveis em Antifraude › Regras.
- **Descartado:** "novo para a loja" (pune o cliente novo) e serviço pago de idade de e-mail/telefone (custo por consulta e nova dependência).
- **Etapa 1:** lista pública completa de domínios descartáveis, atualizada por job.

## 07/12/2026 · Etapa 1, Passo 1: container e homologação

- **Decisão:** protótipo aprovado pela loja (cores, logos e telas). O desenvolvimento segue em passos curtos (`docs/ROTEIRO.md`): faz, testa na prática com a imagem de produção e coloca na homologação.
- **Imagem:** `Dockerfile` na raiz com Next.js `output: "standalone"`, Node 22 (Debian slim), usuário sem privilégio, `HEALTHCHECK` em `/api/saude` e volume em `/app/data` para a vitrine (até ela ir para o Postgres). Passo a passo do Easypanel em `docs/DEPLOY.md`.
- **Homologação protegida (§9):** `src/proxy.ts` pede usuário e senha em todo o site quando `HOMOLOG_SENHA` está definida. Ficam fora da senha só `/api/saude`, os arquivos do build e imagens/fontes estáticas (o otimizador de imagem busca o arquivo sem repassar a senha; com senha, a logo quebrava).
- **Regra:** sem `HOMOLOG_SENHA` o painel fica aberto, porque o login ainda é simulado. **Nada vai para domínio público sem senha antes do Passo 3 (login real).**

## 07/12/2026 · Hospedagem provisória, destino no servidor da ShopBike

- **Decisão (Mateus):** a homologação roda primeiro num Easypanel provisório. Antes da virada, tudo vai para um **servidor próprio da ShopBike** (ESPECIFICACAO §1 e §9: servidor dedicado, dados da loja).
- **Regra para todo passo:** nada pode depender do servidor provisório.
  - Configuração só por variáveis de ambiente listadas no `.env.example`; nenhum endereço, IP ou caminho do servidor no código.
  - Banco: só PostgreSQL padrão, com migrações versionadas no repositório; a mudança é `pg_dump` aqui → `pg_restore` lá.
  - Arquivos: volume `/app/data` (vitrine, Etapa 0) e, depois, bucket S3-compatível; ambos copiáveis.
  - Backup e restauração (Passo 7) usam o mesmo procedimento da mudança: o backup testado é o plano de migração.
  - Tarefas agendadas e filas dentro da própria aplicação (pg-boss), sem recurso exclusivo do Easypanel.
- **Roteiro:** entra o passo "Mudança para o servidor da ShopBike", antes da migração da Climba.

## 07/12/2026 · Etapa 1, Passo 2: banco de dados

- **Banco:** PostgreSQL 16 com Drizzle ORM e o driver `postgres` (JavaScript puro). Esquema em `src/db/schema.ts`; migrações versionadas em `drizzle/` (`npm run db:gerar`). Primeira tabela: `configuracao` (parâmetros da loja, chave → valor).
- **Migrações no deploy:** rodam em `src/instrumentation.ts` quando o servidor sobe, com lock do Postgres. O app espera o banco por ~1 minuto (banco e app costumam subir juntos); se não conseguir, encerra com erro e o Docker/Easypanel reinicia, em vez de ficar de pé respondendo erro 500. Falha dentro de uma migração não espera: encerra na hora.
- **Opcional até o login:** sem `DATABASE_URL` o app funciona e `/api/saude` mostra `"banco": "não configurado"`. A partir do Passo 3 o banco passa a ser obrigatório.
- **Portabilidade testada:** `pg_dump` de um banco → `pg_restore` num banco novo com outra senha → app apontado para ele: dado preservado e migrações reconhecidas. É o procedimento da mudança para o servidor da ShopBike.
- **Local:** `npm run db:local` sobe um Postgres 16 com `docker-compose.dev.yml`.

## 07/12/2026 · Sem servidor por enquanto: tudo roda local

- **Decisão (Mateus):** a ShopBike vai contratar um servidor novo; o Easypanel provisório não será montado. Até o servidor chegar, cada passo é conferido no computador do Mateus.
- **Como:** `docker-compose.yml` na raiz sobe a aplicação (a mesma imagem do servidor) e o PostgreSQL 16, com volumes para o banco e para os dados da vitrine. Comando único: `docker compose up -d --build`. Guia para Windows em `docs/RODAR-LOCAL.md`.
- **Efeito:** o mesmo `docker-compose.yml` serve para subir num servidor só com Docker, se a loja não quiser Easypanel. O guia do Easypanel (`docs/DEPLOY.md`) fica para o servidor novo.
- **Regra mantida:** sem domínio público e sem senha, nada fica exposto; ao rodar local, o painel só é acessível do próprio computador.

## 07/12/2026 · Etapa 1, Passo 3: login real do painel

- **Usuários e sessões no banco** (`usuario`, `sessao`; migração `0001`). Senha com **Argon2id** (19 MiB, 2 iterações, parâmetros mínimos da OWASP) pela biblioteca `hash-wasm`, em WebAssembly: sem binário nativo, para não repetir o problema do `better-sqlite3` no `sbplace`.
- **Sessão:** token aleatório de 32 bytes num cookie `sb_sessao` (httpOnly, SameSite=Lax, Secure quando o acesso é HTTPS); no banco fica só o SHA-256 do token. Vale 12 horas a partir do login.
- **Proteções:** 5 senhas erradas seguidas bloqueiam o usuário por 15 minutos; e-mail inexistente leva o mesmo tempo de resposta (não revela quem tem acesso); POST de outro site é recusado (Origin); senha nova com no mínimo 12 caracteres; trocar a senha encerra as outras sessões. Logs em JSON só com o id do usuário, sem e-mail nem senha.
- **Primeiro administrador:** criado ao subir o servidor quando o banco não tem nenhum usuário, a partir de `ADMIN_EMAIL` e `ADMIN_SENHA_INICIAL`; ele é obrigado a trocar a senha no primeiro acesso. Não existe usuário ou senha padrão no código.
- **O que exige login:** todo `/admin` (layout do painel), o editor da vitrine e as ações dele (salvar, publicar, enviar imagem), a exportação de relatórios e as etiquetas em PDF. O `proxy.ts` manda direto para o login quem não tem o cookie; a sessão é conferida de verdade no servidor.
- **Formulários sem JavaScript obrigatório:** entrar, sair, trocar senha e encerrar sessão são POST para `/api/auth/*`.
- **Banco agora é obrigatório:** sem `DATABASE_URL`, `/api/saude` responde 503.
- **Fora deste passo:** 2FA (Passo 4); perfis, permissões, cadastro de usuários pelo painel e auditoria em tabela (Passo 5). "Esqueci a senha" por e-mail fica para quando houver envio de e-mail; até lá o administrador redefine.

## 07/12/2026 · Etapa 1, Passo 4: verificação em duas etapas, computador lembrado e esqueci a senha

- **Decisão (Mateus):** verificação em duas etapas pelo **Google Authenticator** (app autenticador, TOTP), obrigatória para todo usuário do painel, com opção **"Lembrar este computador por 30 dias"**; e **"Esqueci a senha"** por e-mail (SMTP).
- **Interpretação registrada:** "autenticação pelo Google" foi entendida como o app Google Authenticator (código de 6 dígitos), não como "Entrar com a conta Google". Microsoft Authenticator e Authy também funcionam (mesmo padrão, RFC 6238).
- **Entrada:** senha → código do app (ou entra direto se o computador é lembrado). Primeiro acesso: QR Code e chave para digitar, confirmação com o primeiro código, 10 códigos de recuperação mostrados uma vez (copiar, baixar, imprimir), depois a troca da senha inicial. Etapa intermediária vale 10 minutos; 5 códigos errados exigem a senha de novo; o mesmo código de 6 dígitos não serve duas vezes; aceita 30 s de diferença no relógio do celular.
- **Segredo do app:** criptografado no banco com AES-256-GCM e a chave `TOTP_CHAVE` (variável de ambiente). Uma cópia do banco sozinha não gera códigos. **Se a chave for perdida ou trocada, todos configuram o app de novo:** guardar no cofre de senhas e levar para o servidor novo junto com o backup.
- **Códigos de recuperação:** 10, formato XXXX-XXXX, uso único, só o hash no banco; gerar novos invalida os antigos (Minha conta). Perdeu celular e códigos: o administrador redefine (Passo 5); localmente, comando em `docs/RODAR-LOCAL.md`.
- **Computador lembrado:** cookie `sb_dispositivo` (httpOnly, 30 dias), só o hash no banco, vale só para o mesmo usuário. Lista e botão "Esquecer" em Minha conta. Trocar ou redefinir a senha esquece todos.
- **Esqueci a senha:** link por e-mail, 30 minutos, uso único, no máximo 3 pedidos por hora por usuário. A tela responde igual com ou sem conta e o e-mail sai depois da resposta (não revela quem tem acesso). O endereço do link vem de `APP_URL`, nunca do cabeçalho da requisição. Redefinir encerra todas as sessões, esquece os computadores e manda um aviso "sua senha foi alterada". Continua pedindo o código do app no login.
- **SMTP:** nodemailer (JavaScript puro). Configuração só por `SMTP_*`; na porta 587 a criptografia (STARTTLS) é obrigatória. Local: conta `atendimento@nxsystems.com.br` na Hostinger, testada (conexão e autenticação ok). Remetente: `SMTP_REMETENTE` ou, vazio, o próprio usuário do SMTP. **[A CONFIRMAR]** se a ShopBike terá conta de e-mail própria para o servidor novo; a senha do SMTP foi passada no chat e deve ser trocada na virada.
- **Saúde:** `/api/saude` falha sem `TOTP_CHAVE` válida (ninguém passaria da 2ª etapa) e informa se o e-mail está configurado.

## 07/12/2026 · Senha do painel com no mínimo 8 caracteres

- **Decisão (Mateus):** o mínimo da senha do painel passa de 12 para **8 caracteres** (`SENHA_MINIMO` em `src/modules/auth/senha.ts`; vale para troca, primeiro acesso e redefinição por e-mail).
- **Por que é aceitável:** todo acesso exige também o código do Google Authenticator, a senha é guardada com Argon2id e 5 erros bloqueiam por 15 minutos. Continuam valendo as outras regras: não pode conter o e-mail, não pode ser um caractere repetido, a nova tem de ser diferente da atual.

## 07/12/2026 · Mostrar a senha ao digitar

- **Decisão (Mateus):** todo campo de senha tem o botão de olho para mostrar ou esconder o que foi digitado: entrar, primeiro acesso, redefinir pelo e-mail, trocar senha em Minha conta e a área do cliente da loja. Componente único `src/ui/campo-senha.tsx`; cada campo tem o seu botão (mostrar a senha nova não revela a repetição). O campo volta escondido ao abrir a tela.

## 07/12/2026 · Etapa 1, Passo 5: equipe, perfis, permissões e auditoria

- **Perfis aprovados (Mateus):** Administrador, Operação/expedição, Cadastro/catálogo, Vendedor (desconto até 5% no link) e Analista de risco. Ficam na tabela `perfil` (migração `0003`, já com os 5). O Administrador é fixo e sempre tem tudo; os outros são editáveis na matriz da tela Usuários e perfis.
- **Permissões:** as 13 do protótipo, com dois ajustes: "Promoções e cupons" passa a cobrir toda a área Marketing (inclui a vitrine e o editor visual) e entra **"Clientes, leads e avaliações"**, porque a área Clientes não tinha permissão. Mapa tela → permissão em `src/modules/auth/permissoes.ts`. Visão geral, Minha conta e Mapa do sistema ficam abertas a todos. "Ver só as próprias vendas" e as permissões de ação (alterar pedido, estornar, regras do antifraude) já existem e passam a valer quando essas telas lerem o banco.
- **Onde a permissão é conferida:** no `proxy.ts`, que roda em toda requisição, inclusive na navegação por link dentro do painel. **Motivo:** layouts e templates do Next não são recalculados ao navegar; o teste mostrou um Vendedor abrindo o Antifraude por um link da Visão geral quando a conferência estava só no template. O proxy consulta a sessão no banco só nas telas que exigem permissão e, sem permissão, mostra `/admin/sem-permissao` no mesmo endereço. O template continua como segunda barreira. Rotas de arquivo (exportar relatório, etiquetas) e as ações da vitrine conferem a própria permissão e respondem 403. O menu e os atalhos só mostram o que o perfil pode.
- **Equipe pelo painel:** convite por e-mail (link de 7 dias para criar a senha; depois, o Google Authenticator no primeiro login), editar nome e perfil, desativar (derruba sessões e computadores lembrados na hora), reativar, reenviar convite, enviar link de senha nova, desbloquear, redefinir o autenticador de quem perdeu o celular. **Travas:** ninguém se desativa nem tira o próprio perfil de Administrador; sempre sobra pelo menos um Administrador ativo.
- **Auditoria** (tabela `auditoria`): acessos (login, falhas, bloqueio, código errado, autenticador, troca e redefinição de senha, convite aceito, sair) e ações (convite, perfil, nome, desativação, reativação, autenticador redefinido, link de senha, desbloqueio, permissões do perfil com o que ganhou e perdeu, exportação de relatório, etiquetas, publicação da vitrine). Guarda quem, quando, IP e o nome da pessoa no momento; nunca senha, código ou cartão. Não pode ser apagada pelo painel. Tela com abas, período e busca.
- **Administrador de teste removido** a pedido do Mateus; fica só o acesso dele. `ADMIN_EMAIL`/`ADMIN_SENHA_INICIAL` só criam alguém se o banco estiver sem nenhum usuário.

## 07/12/2026 · Etapa 1, Passo 6: testes automáticos e CI

- **Vitest 5**, dois grupos: `unidade` (regras puras, sem banco) e `integracao` (PostgreSQL de verdade, arquivos `*.integracao.test.ts`). Guia em `docs/TESTES.md`.
- **Banco de teste separado:** serviço `teste` no `docker-compose.dev.yml` (porta 55432, dados na memória). Os testes de integração apagam tudo e aplicam as migrações do zero; recusam qualquer banco sem "teste" no nome, para nunca rodar no banco do dia a dia.
- **GitHub Actions** (`.github/workflows/ci.yml`) a cada envio: lint, tipos, unidade, integração com PostgreSQL, build e montagem da imagem Docker com conferência de `/api/saude`. A imagem não é publicada em lugar nenhum (o servidor monta a própria a partir do Git).
- **Achado pelo teste:** `parcelasPermitidas(0)` oferecia 21x de R$ 0,00; valor zero ou negativo agora é só à vista.
- **Regra:** mudança em regra de negócio ou acesso vem com o teste no mesmo commit (CLAUDE.md).

## 07/12/2026 · Etapa 1, Passo 7: backup, restauração, erros e monitoramento

- **Backup diário** pelo serviço `backup` do `docker-compose.yml` (imagem do próprio PostgreSQL, script `scripts/backup/backup.sh`): banco + arquivos da vitrine às 03:00, 14 dias guardados, impressão digital sha256. **Cada backup é restaurado num banco temporário e conferido** (tabelas e migrações iguais às do momento do backup); o resultado vai para `ultimo.json`, `/api/saude` e a tela Sistema. Comandos e restauração em `docs/OPERACAO.md`.
- **Achado no teste:** o primeiro backup rodou enquanto o app aplicava uma migração e a cópia ficou com uma tabela a menos; a conferência marcou "não conferido" (funcionou como deveria). Correções: o backup espera o app saudável e compara com o banco no instante do pg_dump; ao subir, refaz o backup se o último não foi conferido.
- **Restauração testada como mudança de servidor:** um segundo sistema vazio, restaurado do backup, ficou idêntico ao original. Restaurar exige `CONFIRMAR=sim` e recusa arquivo com sha256 diferente.
- **Erros do sistema:** `onRequestError` (Next) grava na tabela `erro_sistema` (migração `0004`), agrupado por lugar + mensagem, sem dados pessoais (e-mail, números com 8+ dígitos, tokens). Tela **Configurações › Sistema** (permissão "Usuários e configurações"): saúde, backup e erros, com "marcar como resolvido" na auditoria. **Muda a decisão 12:** em vez do Sentry, registro próprio por enquanto (sem serviço externo nem conta; dados ficam na loja). Sentry/GlitchTip pode voltar se o volume pedir.
- **`/api/saude`** ganha `alertas` (backup atrasado ou não conferido, erros na última hora) sem derrubar o status 200, para o monitor externo vigiar com palavra-chave.
- **Achado no teste:** endereço com "%" malformado (ex.: `/p/%E0%A4%A`) derrubava produto, categoria e imagens com erro 500 sem passar pelo código da loja; o proxy agora responde 400.
- **Logs do Docker com limite** (5 × 10 MB por serviço), para não encher o disco.
- **Pendente para o servidor novo:** cópia diária dos backups para fora da máquina (**[A CONFIRMAR]** destino), monitor externo (Uptime Kuma noutra máquina ou serviço) e alerta no WhatsApp da NX (**[A CONFIRMAR]** número e API).

## 07/12/2026 · Etapa 2, Passo 8: catálogo no banco

- **Tabelas** (migração `0005`): `marca`, `categoria` (árvore com pai, ordem, ativa, no menu, SEO), `produto`, `produto_categoria` (várias categorias, uma principal), `variacao` (SKU único; estoque e reservado nunca negativos, garantido no banco), `slug_antigo_produto` e `slug_antigo_categoria`. Dinheiro em centavos; o texto digitado ("4.499,90") vira centavos sem passar por float (`centavosDeTexto`, com teste).
- **SEO:** mudar o endereço de produto ou categoria guarda o antigo para o 301. Endereço que já foi de outro produto não pode ser reusado (não sequestra o redirecionamento). A loja responde o 301 quando passar a ler o banco (Passo 14); até lá ela ainda mostra o protótipo.
- **Publicar exige** preço, categoria, uma variação ativa e descrição. Ativar em lote ativa só os prontos e conta os recusados.
- **Produto ligado ao ERP** (`codigo_erp` preenchido) não aceita preço nem estoque pelo painel: vêm da Bruning (Passo 11). O painel avisa que a mudança foi ignorada.
- **Variação com estoque ou reserva não pode ser removida**, só desativada (pedido antigo continua apontando para o SKU).
- **Qualidade do cadastro** gravada em `produto.nota_cadastro` a cada gravação, para a aba "Revisão do cadastro" paginar no banco (a Climba tem 7.395 produtos). Hoje conta 0 fotos; o Passo 9 passa a contar.
- **Auditoria:** criar, alterar (com o que mudou: preço, situação, endereço…), duplicar, ativar/pausar em lote, categorias e marcas. O editor mostra as últimas 30 alterações do produto.
- **Catálogo de exemplo:** botão no catálogo vazio carrega os 18 produtos do protótipo para testar o painel. Recusado com `APP_AMBIENTE=producao` e quando já existe produto.
- **Fora deste passo** (as telas não mostram mais dados falsos): perguntas frequentes, relacionados e desempenho do produto; imagem da categoria (Passo 9); edição das tabelas de tamanho (fixas no código por enquanto).
- **Achados no teste:** a carga de exemplo falhava porque duas seminovas tinham o mesmo código ("SN"); "ativos sem estoque" e as contagens de produtos por categoria e por marca saíam erradas porque o Drizzle escreve `"id"` sem a tabela dentro de subconsulta e o Postgres ligava o nome à tabela de dentro. As duas coisas têm teste agora.

## 07/12/2026 · Etapa 2, Passo 9: fotos

- **Decisão (Mateus):** por enquanto as imagens ficam **no próprio servidor**, não no R2 (ainda não há conta da Cloudflare). Pasta `MIDIA_DIR` (padrão `<pasta de dados>/midia`, no volume que o backup diário já copia). Trocar para o R2 muda só `src/modules/midia/armazenamento.ts` (gravar/ler/apagar) e a base do endereço em `regras.ts` (`TODO(r2)`); as telas e o banco não mudam. A decisão 6 (R2 + Cloudflare) continua valendo para o servidor novo.
- **Versões geradas no envio** com `sharp` (agora dependência direta): larguras 160, 480, 960 e 1600 px (nunca amplia; a maior é a da própria foto), cada uma em WebP (qualidade 80) e AVIF (55). Leva ~0,3 s por foto. Guarda também o original sem metadados, para gerar tamanhos novos no futuro; o original não é servido.
- **Metadados retirados** (EXIF com GPS da câmera, LGPD) e a foto de celular "deitada" é endireitada pela orientação do EXIF.
- **Conferência pelo conteúdo, não pela extensão:** aceita JPG, PNG, WebP e AVIF até 10 MB e 50 megapixels; recusa lado menor abaixo de 300 px; avisa (e aceita) lado maior abaixo de 1000 px. HEIC do iPhone não (a câmera exporta JPG ao compartilhar).
- **Entrega:** `/api/midia/<id>/<largura>.<webp|avif>`, com cache de 1 ano (`immutable`): imagem nova sempre ganha id novo. Fica fora da senha da homologação, como as demais imagens.
- **Tabelas** (migração `0006`): `midia` (uma linha por imagem enviada), `produto_foto` (ordem, texto alternativo, cor) e `categoria.imagem_id`. A cópia de um produto usa as mesmas imagens; a imagem só é apagada (banco e arquivos) quando nada mais aponta para ela.
- **Foto por cor, não por variação:** a ESPECIFICACAO §5.1 fala em "fotos próprias por variação"; na prática a foto muda com a cor, não com o tamanho do quadro. Cada foto vale para "todas as cores" ou para uma cor das variações; a página do produto (Passo 14) troca as fotos ao escolher a cor.
- **Gravam na hora**, sem esperar o "Salvar" do formulário: enviar (várias de uma vez, arrastando), ordenar (setas ou arrastar; a primeira é a capa), texto alternativo (obrigatório; começa com nome + cor) e remover. Limite de 20 fotos por produto. Tudo na auditoria e no histórico do produto. Produto novo precisa ser salvo antes de receber fotos.
- **Qualidade do cadastro** passa a contar as fotos (mínimo 5); a lista do catálogo mostra a capa.
- **Imagem da categoria** (bloco "categorias com imagem" da home) em Categorias e marcas.
- **Limite de envio:** o Next aceitava só 1 MB por server action e o proxy guardava até 10 MB; agora 11 MB (`next.config.ts`). Isso também corrige o envio de imagens acima de 1 MB no editor da vitrine.
- **Fora deste passo:** fotos em lote por ZIP casando com o código (fica com a importação, Passo 12) e vídeo por upload (segue por link do YouTube/Vimeo).
- **Atenção no servidor novo:** com 7.400 produtos × 5 fotos, as imagens passam de dezenas de GB e o backup diário completo da pasta fica pesado. Ao mudar de servidor, as imagens vão para o R2 (fora da máquina, como já previa a decisão 6) e saem do backup diário.

## 07/12/2026 · Etapa 2, Passo 10: preços, promoções e parcelamento no banco

- **Configuração da loja** (tabela `configuracao`, chave `precos`): limite de parcelas (1 a 21), parcela mínima, desconto à vista no Pix e no cartão 1x (percentual inteiro, até 30%). Padrão: 21x, R$ 50,00, 10% e 10%. Toda mudança vai para a auditoria com o antes e o depois.
- **Rede acima de 12x (CLAUDE.md):** o limite que vale de fato fica travado em 12x até a variável `REDE_PARCELAS_ACIMA_12X=sim` no servidor. Não é um botão do painel de propósito: quem liga é a NX, depois de uma transação real confirmar 13x a 21x no PV da ShopBike. A tela mostra "Travado em 12x" e avisa quando uma regra pede mais.
- **Regras de parcelamento** (tabela `regra_parcelamento`, migração `0007`): uma por categoria ou marca, com máximo de parcelas e parcela mínima opcional. A do produto continua no próprio cadastro (`limite_parcelas`). Vale a mais específica: produto → marca → categoria principal → categorias acima dela → regra geral; nenhuma passa da regra geral. No carrinho com vários produtos vale a mais restritiva (menor máximo, maior parcela mínima). Funções puras com teste em `src/modules/precos/parcelamento.ts`. As regras atuais da Climba (2 categorias, 9 marcas, 3.338 produtos) entram na importação (Passo 12).
- **Promoção com início e fim** (tabelas `promocao` e `promocao_item`): percentual ou valor, por marca, categoria (com as subcategorias), tag ou produtos escolhidos um a um; seminova só entra se marcar. O preço promocional de cada produto é calculado e gravado ao aplicar; o preço que vale é calculado na leitura (`precoVigente`), sem tarefa agendada: fora do período o produto volta sozinho ao preço normal, que vira o "de" riscado durante a promoção.
- **Regras da promoção:** nunca sobe preço; nunca troca uma promoção que já deixa o produto mais barato; promoção nova que cruza o período de outra no mesmo produto substitui a antiga (a antiga fica guardada, marcada como substituída); período que não cruza convive (ex.: agendar a Black Friday sem mexer na promoção de hoje). Datas no horário de Brasília, do 00:00 do início ao 23:59 do fim. "Encerrar agora" (ativa) e "Cancelar" (agendada) devolvem o preço na hora.
- **Reajuste permanente em massa:** aumenta ou reduz o preço normal (percentual ou valor) com os mesmos filtros. Produto ligado à Bruning fica de fora (o preço vem do ERP). O "de" do cadastro que ficaria menor ou igual ao preço novo é apagado.
- **Prévia no servidor** antes de aplicar, com o motivo de cada produto que fica de fora e a opção de desmarcar; confirmação antes de gravar. A auditoria grava um registro geral e um por produto (aparece no histórico do produto).
- **Preço sob consulta** (`produto.sob_consulta`): a loja mostra "Consulte" e chama no WhatsApp, sem botão de comprar; o produto pode ser ativado sem preço.
- **Painel:** lista do catálogo e editor mostram o preço da promoção que está valendo; o editor mostra de onde vem a regra de parcelas ("Marca Oggi", "Regra geral da loja"…) e o Pix com o desconto configurado.
- **Fora deste passo:** margem na prévia e confirmação do administrador abaixo de 15% (precisa do custo da Bruning, Passo 11); frete grátis por promoção (frete, Passo 16); listas de preço por grupo de cliente/lojista (grupos de cliente, Passo 23); formas manuais de pagamento e regra de cupom com desconto à vista (checkout, Passo 16). A loja do protótipo continua com os padrões no código até o Passo 14.
- **Achados no teste:** o aviso de "promoção criada" sumia ao voltar para a lista (agora fica no nível da página); "encerrar agora" aparecia como "Cancelada"; a prévia do editor mostrava o preço normal com promoção valendo e o preço com "sob consulta" ligado.

## 07/12/2026 · Etapa 3, Passo 14: loja lendo o catálogo real; SEO

- **A loja deixa o catálogo fictício** (`src/mock/catalogo.ts`): página do produto, categoria, busca, vitrines da página inicial (blocos "Vitrine de produtos" do editor visual), carrinho e checkout leem o banco. Leitura em `src/modules/loja/repositorio.ts`; regras puras com teste em `src/modules/loja/regras.ts`. O mock continua só nas telas do painel que ainda são protótipo (início, links de pagamento, seminovas, relatórios, busca) e no link de pagamento (`/pagar`), que entram nos próprios passos.
- **O que aparece:** só produto `ativo`; categoria só se ela e todas as de cima estiverem ativas; a categoria lista também os produtos das subcategorias. Preço é o vigente (promoção valendo vira "de/por"); parcelas pela regra resolvida (produto → marca → categoria → loja, travada em 12x até a Rede confirmar); Pix com o desconto configurado; "sob consulta" mostra "Consulte" e só o WhatsApp. Estoque mostrado = estoque − reservado das variações ativas; tamanho sem estoque fica riscado; produto esgotado continua na página (com "Avise-me"), vai para o fim da listagem e sai das vitrines.
- **Tudo lido a cada acesso** (preço, promoção e estoque mudam a qualquer hora), sem página estática. O cache fica para quando houver volume (Meilisearch no Passo 15 e CDN no servidor novo).
- **Endereço antigo responde 308** (redirecionamento permanente, que o Google trata como 301) para o slug atual, em produto e categoria, a partir das tabelas `slug_antigo_*` que o catálogo já grava ao trocar o slug. Produto inativo ou inexistente: 404.
- **Fotos reais** em `<picture>` com AVIF e WebP nas larguras geradas (Passo 9) e `sizes` por lugar (card, página, miniatura); a foto principal carrega na frente. A galeria troca as fotos ao escolher a cor (foto sem cor vale para todas). Produto sem foto mostra a ilustração do protótipo na cor da variação, para a vitrine não ficar com buraco, e avisa "Fotos deste produto em breve".
- **Sem dado inventado na página do produto:** saíram as avaliações e as perguntas fictícias (e a nota dos cards); as avaliações reais entram no passo de avaliações. Os dados estruturados (schema.org `Product` + `Offer` + `BreadcrumbList`) usam só dados reais: preço vigente, validade da promoção, em estoque/esgotado, novo/usado (seminova), marca, código, EAN e as fotos; sem `aggregateRating`. Produto sob consulta não publica preço.
- **SEO:** título e descrição do cadastro (SEO) com reserva no nome/resumo; canônico; Open Graph com a foto de capa; trilha (breadcrumb) da raiz até a categoria principal; `sitemap.xml` (início, páginas do editor no ar, categorias visíveis e produtos ativos com data de alteração); `robots.txt`. Busca não entra no Google (`noindex, follow`).
- **Fora do Google até a virada:** variável `LOJA_INDEXAVEL` (vazia = `noindex` em tudo e `robots.txt` bloqueando). Só "sim" no servidor de produção, depois da troca da Climba, para a homologação nunca aparecer na busca nem concorrer com a loja atual.
- **Busca provisória no Postgres** (nome, marca, código, categorias e etiquetas; sem acento; todos os termos precisam bater) até o Meilisearch do Passo 15. As sugestões instantâneas do cabeçalho também ficam para o Passo 15 (o cabeçalho antigo com sugestões do mock, que não era mais usado, foi apagado).
- **Vitrines da página inicial:** as fontes de categoria (mtb, speed…) leem a categoria com esse slug e as de baixo; "Em promoção" traz quem tem "de/por" valendo. **"Mais vendidos" ainda não tem pedidos para contar** e mostra os atualizados por último (`TODO(passo 16)`). O editor visual mostra os produtos reais de todas as fontes.
- **"É bicicleta"** (frete grátis e selo da vitrine, "tamanho do quadro", "montada pela oficina") = produto dentro da categoria raiz de slug `bicicletas`. As tabelas de medidas saíram da tela de categorias para `MEDIDAS_TABELA` (`src/modules/catalogo/regras.ts`) e aparecem na página do produto conforme a tabela escolhida no cadastro (a de capacete ainda não tem medidas).
- **Carrinho:** o item guarda a miniatura da foto; a chave do navegador mudou (`shopbike:carrinho:v2`), então o carrinho do protótipo some. O preço do item continua só para mostrar: o pedido recalcula tudo no servidor (Passo 16).
- **Listagem:** filtros por tipo (categoria principal), marca, aro, tamanho, preço e cor, como no protótipo; ordenação "Mais vendidos" e "Melhor avaliados" saiu (sem dados), entrou "Novidades". A categoria carrega até 500 produtos de uma vez; paginação e filtros no servidor vêm com o Meilisearch (`TODO(passo 15)`).
- **Achados no teste:** "Preto/Vermelho" pegava a cor da segunda palavra; o resumo do catálogo de exemplo cortava "7.0" no ponto ("A Big Wheel 7").

## 07/12/2026 · Etapa 3, Passo 15: Meilisearch

- **Altera a decisão 4 (sincronização):** enquanto o worker não existe, o índice é atualizado **na hora** em que o produto é salvo ou muda de status (só os produtos mexidos), **reconstruído por inteiro** quando muda categoria, marca ou o catálogo de exemplo (em segundo plano, num índice novo trocado de uma vez, sem a busca ficar vazia), **conferido na subida** do app e pelo botão "Reconstruir índice" no painel. Falha ao atualizar não trava o cadastro (a reconstrução conserta). Quando a integração Bruning (Passo 11) mexer em estoque e preço em lote, a sincronização passa para o worker.
- **Cliente REST próprio** (`src/modules/busca/meili.ts`), sem SDK: são poucas chamadas e fica uma dependência a menos. Índice com prefixo (`MEILISEARCH_PREFIXO`) para os testes não pisarem no índice de verdade. O índice guarda só o id para mostrar; o card sai do banco, então preço, promoção e estoque são sempre os do momento.
- **Relevância:** nome, marca, categorias (com as de cima), atributos, código, SKU, EAN, etiquetas e cores, nesta ordem. Código, SKU e EAN sem tolerância a erro de digitação (código parecido seria outro produto). Com o mesmo peso, quem tem estoque vem antes. A lista fica no painel para o lojista entender a ordem.
- **Plano de reserva:** com o Meilisearch fora do ar a busca cai no Postgres (o mesmo do Passo 14, agora também pela categoria de cima: "bicicleta" acha a MTB). Depois de uma falha de rede ele fica 30 s sem tentar, para cada busca não esperar o tempo-limite de 2,5 s. O painel mostra "fora do ar".
- **Sinônimos** valem nos dois sentidos e são gravados no banco (com acento, para o painel); o Meilisearch recebe a lista a cada alteração. Começam dois: bike → bicicleta e mtb → mountain bike. Alteração no painel gera auditoria.
- **Termos fixados:** até 12 produtos na ordem escolhida aparecem antes do resultado normal para aquele termo (exato, sem acento e minúsculo). Produto inativo some sozinho. Auditado.
- **Log de pesquisas sem dado pessoal:** só o termo (normalizado) e quantos resultados vieram, com data. Grava a página de busca (Enter); as sugestões instantâneas do cabeçalho não gravam (seria uma linha por tecla). O painel mostra buscas em 30 dias, % sem resultado, os mais buscados e os sem resultado dos últimos 7 dias, com atalho para criar sinônimo ou fixar produto. **[A CONFIRMAR]** por quanto tempo guardar o log; deixamos `limparLogAntigo` (1 ano) pronto, chamado pelo worker quando ele existir.
- **Sugestões instantâneas:** no cabeçalho (computador e celular), a partir de 2 letras, 150 ms depois de parar de digitar, até 6 produtos com foto e preço; teclado (setas, Enter, Esc) e leitor de tela (combobox). `GET /api/busca` não guarda cache.
- **Categoria continua no Postgres:** a listagem de categoria lê o banco (até 500 produtos, filtros no navegador). Paginação e filtros pelo Meilisearch quando alguma categoria passar disso (`TODO(volume)`).
- **Variáveis novas:** `MEILISEARCH_URL`, `MEILISEARCH_CHAVE`, `MEILISEARCH_PREFIXO` (app) e `MEILI_CHAVE` (chave do serviço no `docker-compose.yml`; trocar a padrão em qualquer servidor). Os testes de integração e o GitHub Actions sobem um Meilisearch próprio.
- **Achados no teste:** sinônimo era gravado sem acento ("bicicleta elétrica" virava "eletrica" no painel); com o Meilisearch parado cada busca demorava 2,6 s (entrou a pausa de 30 s); a busca de reserva não achava "bicicleta" porque a MTB fica numa subcategoria.

## 07/12/2026 · Etapa 4, Passo 16: carrinho, frete, cupom, pedido e reserva de estoque

- **Carrinho no servidor** (tabelas `carrinho` e `carrinho_item`), achado pelo cookie `sb_carrinho` (httpOnly, sameSite lax, 60 dias, `secure` em https). Vale entre abas e sobrevive a recarregar; carrinho sem mexer há 60 dias é apagado. O navegador só mostra o que o servidor devolve: preço, desconto, frete, parcelas e totais são calculados no servidor (`src/modules/pedidos/regras.ts`, funções puras com teste). O carrinho antigo do protótipo (`localStorage`) é levado ao servidor uma vez e apagado.
- **Travas do carrinho:** até 30 linhas e 20 unidades por item; a quantidade é limitada ao estoque disponível (estoque − reservado). Produto "sob consulta" não entra. Item que saiu da loja (inativo) é tirado com aviso; item que ficou sem estoque fica marcado e bloqueia o checkout até ser ajustado.
- **Frete por tabela própria de faixas de CEP** (Configurações → Frete e entrega), até a API dos Correios no Passo 22. Cada forma tem faixas (região, CEP inicial e final, valor, kg incluídos, valor por kg a mais, dias úteis); **a faixa mais estreita que contém o CEP vence**, para dar exceção dentro de uma faixa geral. Peso acima do incluído é cobrado por kg inteiro (arredondado para cima); produto sem peso conta 1 kg. Prazo = dias da faixa + o maior manuseio dos itens. As faixas podem ser coladas de uma planilha. A forma "Retirar na loja (Tubarão/SC)" vem criada, grátis. **[A CONFIRMAR]** valores e prazos reais de cada faixa e o texto da retirada ("Pronta para retirar em até 1 dia útil, já montada").
- **Frete grátis por regra:** forma de entrega, região de CEP (opcional), valor mínimo (depois do cupom) e "só com bicicleta no carrinho". O carrinho mostra quanto falta. Cupom de frete grátis zera a opção paga mais barata.
- **Cupons** (Marketing → Cupons): percentual, valor fixo ou frete grátis; para tudo, categorias (com as de baixo), marcas ou produtos escolhidos; mínimo, validade (horário de Brasília, até 23:59:59 do último dia), limite total, limite por CPF/CNPJ, só primeira compra, e se acumula com o desconto do Pix. **Se não acumula, vale o maior dos dois** e o resumo mostra qual. Uso conta pedido que não foi cancelado (pedido cancelado devolve o uso). Limite por documento e primeira compra são conferidos ao finalizar, quando o documento é conhecido. Cupom usado não pode ser apagado, só pausado. Criar, alterar, pausar e apagar gera auditoria. Cupom automático e cupom de vendedor ficam para o Passo 25.
- **Desconto à vista** (Pix, e cartão em 1x se configurado) vale só sobre os produtos, não sobre o frete.
- **Checkout sem conta:** e-mail, nome, CPF ou CNPJ (validados), WhatsApp e endereço (preenchido pelo ViaCEP, com 3 s de tempo-limite; se falhar, o cliente digita). O primeiro pedido cria o `cliente` pelo documento; os dados de contato e endereço de cada pedido ficam gravados no próprio pedido (o que valeu naquela compra). A área do cliente é o Passo 23.
- **Pedido** (`pedido`, `pedido_item`, `pedido_historico`): o servidor recalcula tudo dentro de uma transação e compara com o total que o cliente viu; se mudou (preço, estoque, cupom), devolve o carrinho novo e pede confirmação. Travas na ordem carrinho → cupom → variações (ordenadas por id), para dois pedidos ao mesmo tempo não se travarem. **Reserva** (`reservado += qtd`) ao criar; **baixa** (`estoque −= qtd`, `reservado −= qtd`) ao pagar; **devolução** (`reservado −= qtd`) ao cancelar ou expirar. Restrições no banco impedem estoque ou reservado negativos. Cada mudança de status grava de, para, motivo e quem.
- **Número do pedido** por sequência no banco, começando em 100001 **[A CONFIRMAR]** (continuar a numeração da Climba?). O link público do pedido é `/pedido/<token>` (32 caracteres aleatórios), não o número, para ninguém ver pedido alheio trocando o número; a página não entra no Google e mostra e-mail mascarado, sem CPF.
- **Expiração:** pedido aguardando pagamento expira em 30 minutos **[A CONFIRMAR]** e devolve a reserva. Enquanto o worker (pg-boss) não existe, quem expira é um intervalo de 60 s dentro do app (`src/instrumentation.ts`); passa para o worker quando ele vier.
- **Contra abuso de reserva:** no máximo 3 pedidos em aberto por CPF/CNPJ e 10 pedidos por IP por hora.
- **Sem dado de cartão neste passo:** o checkout só escolhe Pix ou cartão e as parcelas; os dados do cartão entram no Passo 17 (Rede) e o QR do Pix no Passo 18. A página do pedido avisa que o pagamento online entra nas próximas etapas. **Antifraude:** `TODO(passo 20)` no ponto em que o pedido é criado; nada é despachado (não há expedição ainda).
- **Painel de pedidos** deixa o protótipo: lista real (busca por número, nome, e-mail ou CPF; filtro por status), resumo (aguardando, hoje, pagos em 30 dias), detalhe com itens, valores, cliente, entrega, cobrança e histórico, e cancelamento com motivo (auditado). Expedição, NF e etiquetas são o Passo 22.
- **"Mais vendidos"** passa a contar unidades de pedidos pagos nos últimos 30 dias (sem vendas, os atualizados por último completam).
- **Variação que já está em pedido não pode ser removida** do produto, só desativada (o pedido guarda a ligação).
- **Achados no teste:** a contagem de itens na lista de pedidos dava sempre 0 e, no mesmo padrão, a lista da equipe não mostrava convite em aberto e o número de usuários por perfil dava 0 (Passo 5). Dentro de `sql\`\`` o Drizzle escreve a coluna sem a tabela (`"id"`), e na subconsulta ela apontava para a tabela de dentro. Agora as colunas de fora são escritas com a tabela, e os testes conferem.

## 07/12/2026 · Etapa 5, Passo 20: nota de risco no checkout, vínculos e lista de bloqueio

- **Onde a nota é calculada:** dentro da transação do pedido, **antes de reservar o estoque** e antes de qualquer cobrança (nota parcial, decisão 8). De novo **na confirmação do pagamento** (nota final: é ali que o cartão e o Pix vão trazer os sinais deles nos Passos 17 e 18). Cada cálculo grava uma análise (`analise_risco`): momento, nota, faixa, **todos os sinais detectados** e os motivos que pontuaram (regra, peso e detalhe, ex.: "Telefone (48) 98888-7777 (golpe de novembro)"), com o tempo que levou. O pedido guarda a última nota e a faixa.
- **O que acontece em cada faixa:**
  - **0 a 29 (aprova):** segue normal; ao pagar, baixa o estoque.
  - **30 a 59 (revisão):** o pedido é criado e o cliente paga; ao confirmar o pagamento ele fica **"Em análise"**, ainda segurando o estoque (não baixa), até alguém decidir na fila (Passo 21). O cliente vê "Pagamento recebido · estamos conferindo o pedido antes de separar".
  - **60 ou mais (bloqueia):** no checkout, o pedido é **registrado como "Bloqueado"** (para a fila e para os vínculos), **sem reservar estoque e sem gastar o cupom**, e o carrinho fica como estava. O cliente vê só "Não conseguimos concluir este pedido pelo site. Fale com a gente no WhatsApp", sem o motivo, para não ensinar quem está testando. Pedido barrado conta no limite de pedidos por IP (10 por hora). No pagamento, nota de bloqueio também fica "Em análise" (o estorno/cancelamento da autorização é do Passo 21).
- **Regras que já disparam:** lista de bloqueio, endereço de entrega usado por outros CPFs/CNPJs, primeira compra acima de R$ 3.000 (valor editável), os três sinais do e-mail (decisão de 04/12) e cliente com compra paga há mais de 30 dias **[A CONFIRMAR]** o prazo (não vale se algum dado estiver bloqueado). **Ainda sem sinal**, visíveis no painel com o motivo: titular do cartão, cartões tentados e 3DS (Passo 17), Pix de outro CPF (Passo 18), estado do IP e VPN/proxy (**[A CONFIRMAR]** fonte de localização e de detecção de VPN: base própria ou serviço pago). A regra específica do último golpe espera o relato da loja (Passo 21).
- **Regras no código, ajustes no banco:** a detecção de cada regra é código (`src/modules/antifraude/detectar.ts`, puro e com teste); a tabela `regra_risco` guarda só o que o painel mudou (peso, liga/desliga, valor). Regra nova no código aparece sozinha no painel. Base e faixas ficam em `configuracao` ("antifraude"), editáveis e validadas (aprova < revisão < 100).
- **Mudar regra recalcula sem detectar de novo:** a nota dos pedidos que ainda não saíram é refeita a partir dos sinais guardados, na hora (sem fila, o volume é pequeno). Só a nota muda; o que acontece com o pedido é decidido no próximo passo dele (pagamento, revisão, expedição). Auditado com antes e depois.
- **Rede de vínculos** (`vinculo`): CPF/CNPJ, e-mail, telefone, endereço de entrega e de cobrança e aparelho de cada pedido, normalizados (`vinculos.ts`): e-mail minúsculo e sem "+etiqueta" (no Gmail, sem pontos); telefone só DDD + número; endereço = CEP + número + complemento (rua escrita de outro jeito não engana); cartão = 6 primeiros + 4 últimos (Passo 17, nunca o número). O detalhe do risco mostra, para cada dado, em quantos outros pedidos ele aparece e com quantos outros CPFs.
- **Aparelho:** código aleatório num cookie httpOnly de 2 anos (`sb_aparelho`), sem dado pessoal. **No lugar do FingerprintJS** da decisão 9, por enquanto: sem script de terceiro no navegador e sem licença para conferir. É sinal fraco (some ao limpar os cookies) e nunca decide sozinho; o FingerprintJS pode entrar se esse sinal se mostrar insuficiente.
- **Lista de bloqueio** (`bloqueio`): dado normalizado, motivo obrigatório, origem (manual, pedido, chargeback), quem incluiu e quando. Incluir pela tela da lista ou direto do detalhe do pedido ("Bloquear" ao lado de cada dado). **Ao incluir, todo pedido ligado que ainda não saiu tem a nota refeita; quem ainda não pagou e cai em bloqueio é barrado na hora e devolve a reserva.** Pedido já pago fica com a nota nova e é decidido na fila; a expedição não vai despachar nota de bloqueio (Passo 22). Tirar da lista refaz as notas, mas pedido já barrado continua barrado (decisão humana). Incluir e tirar geram auditoria.
- **Permissões:** "Fila do antifraude" vê a fila e o risco e inclui na lista de bloqueio; "Regras do antifraude" muda regras e faixas e tira da lista. Quem só vê pedidos ("pedidos.ver") vê a nota e os motivos no detalhe do pedido, mas não os dados ligados.
- **Painel:** Antifraude › Fila de revisão (pagos e retidos, aguardando pagamento com nota alta, barrados em 30 dias; detalhe com nota, motivos, dados ligados e histórico da nota), Regras (pesos, liga/desliga, valor, faixas e um exemplo de como fica a nota) e Lista de bloqueio, todos lendo o banco. Chargebacks e Relatório continuam protótipo, com aviso, até o Passo 21. O número do menu Antifraude é real. Pedidos ganham a coluna Risco e a seção Antifraude no detalhe.
- **Achados no teste:** `confirmarPagamento` aceitava pedido "Em análise" como se ainda esperasse pagamento (agora só "Aguardando pagamento"); pedido bloqueado contaria como uso de cupom e como "já comprou" (agora não conta); a página do cliente dizia "Pedido confirmado!" para pedido bloqueado; o menu do painel mostrava a contagem da fila do protótipo.

## 07/12/2026 · Sistema zerado: fim dos dados de exemplo nas telas

- **Pedido do Mateus:** deixar o sistema como se estivesse começando a ser usado agora, sem nenhum dado de exemplo.
- **Telas do protótipo** (clientes, expedição, trocas, avaliações, leads, seminovas, links de pagamento, notificações, recuperação, promoções antigas, integrações, importação, oficina, vendedores, afiliados, conteúdo, chargebacks e relatório do antifraude, relatórios): os dados fictícios saíram. `src/mock/painel.ts` e `src/mock/operacao.ts` agora só guardam os formatos, com listas vazias; números escritos direto na tela (ex.: "312 carrinhos", "38%") viraram contagem da lista ou "—". Cada tela mostra o estado vazio até ler o banco no passo dela.
- **Relatórios:** o histórico de vendas gerado (desde 09/2025) foi removido; a base vem vazia até o Passo 24 trocar por consultas no Postgres.
- **Visão geral:** o card do antifraude e "Pedidos que pedem ação" passam a ler os pedidos reais; o gráfico de vendas usa o mês corrente (zerado até o Passo 24) e não mais "novembro" fixo.
- **Ficam**, por serem configuração padrão e não exemplo: eventos de notificação, serviços da oficina, motivos de troca (com contagem zero), a forma de entrega "Retirar na loja" e os sinônimos "bike" e "mtb" da busca.
- **Catálogo de exemplo:** `src/mock/catalogo.ts` continua só para o botão opcional "Carregar catálogo de exemplo" do Catálogo (desligado em produção); nenhuma tela lê esse arquivo.
- **Banco local:** apagados os 6 registros de erro de teste. Usuários, perfis e auditoria são reais e ficaram.

## 07/12/2026 · Etapa 5, Passo 21: fila de revisão real, documento com selfie, chargebacks e relatório

- **Quatro decisões na fila**, todas numa transação, gravadas em `decisao_risco` (ação, motivo, nota, status antes, quanto tempo o pedido esperou, quem), no histórico do pedido e na auditoria (`antifraude.<ação>`):
  - **Aprovar:** pedido pago e retido ("Em análise") baixa o estoque e vira "Pago". Pedido que ainda espera pagamento fica **liberado até a nota atual** (`risco_liberado_ate`): ao pagar, vai direto para "Pago"; se a nota subir depois (ex.: um dado entra na lista), volta para a fila.
  - **Pedir documento:** gera o link seguro e manda o e-mail ao cliente (se o SMTP estiver configurado). O painel mostra o link com botão Copiar para mandar pelo WhatsApp. O pedido continua na fila.
  - **Recusar** (motivo obrigatório): devolve a reserva e cancela. Se já estava pago, o pedido fica com **estorno pendente**.
  - **Recusar e bloquear** (motivo obrigatório): o mesmo, e **todos os dados do pedido** (CPF, e-mail, telefone, endereços, aparelho) vão para a lista de bloqueio. Os outros pedidos ligados têm a nota refeita: quem ainda não pagou é barrado na hora. Num pedido que já chegou barrado, só bloqueia os dados ("Confirmar fraude e bloquear").
- **Estorno manual até os Passos 17 e 18:** ainda não há Rede nem provedor de Pix. O pedido recusado depois de pago mostra "Estorno pendente" no detalhe do pedido; quem tem "Estornar pagamentos" faz a devolução na Rede ou no banco e marca "Estorno feito" (auditado). O relatório conta os pendentes. `TODO(passo 17)`: aprovar captura e recusar cancela a pré-autorização do cartão. `TODO(passo 18)`: estorno do Pix pela API.
- **Documento com selfie:**
  - Link próprio por pedido (`/documento/<token>`, 32 caracteres aleatórios). O banco guarda o **hash** do token para achar o pedido e o token **cifrado** para o painel mostrar o link de novo. Pedir de novo cancela o link anterior.
  - O cliente manda **duas fotos** (documento aberto e selfie segurando o documento) pelo celular, com a câmera já aberta. Cada foto é conferida, refeita em JPEG de no máximo 2000 px **sem metadados** (GPS, aparelho) e gravada **cifrada** (AES-256-GCM) em `DOCUMENTOS_DIR` (padrão `<pasta de dados>/documentos`, dentro do volume do backup), com acesso só do usuário do app.
  - **Chave das fotos:** derivada da `TOTP_CHAVE` (HKDF, rótulo próprio) em vez de uma variável nova: uma chave a menos para guardar, e a troca da `TOTP_CHAVE` já é um procedimento documentado.
  - Só quem tem "Fila do antifraude" vê as fotos, por uma rota que decifra na hora, sem cache. **Cada abertura vai para a auditoria** (`antifraude.documento_visto`, categoria acesso), por ser dado pessoal sensível.
  - **Prazos [A CONFIRMAR]:** o link vale **72 horas**; as fotos são apagadas **90 dias** depois da decisão e, se ninguém decidir, **180 dias** depois do envio. Fica só o registro (quem pediu, quando, o que foi decidido). A limpeza roda de hora em hora. `TODO(confirmar)` no código (`decisao.ts`).
  - A tela do pedido do cliente mostra "Falta só confirmar que é você" com o botão para enviar; depois do envio, "Recebemos o seu documento".
- **Chargebacks e fraude confirmada** (`chargeback`): pedido, tipo, valor (até o total do pedido), motivo, data do aviso, situação da disputa (só chargeback: em disputa, perdido, ganho) e quem registrou. Com "Bloquear os dados do pedido" (marcado por padrão), os dados vão para a lista com origem "chargeback" e os pedidos ligados têm a nota refeita; desmarca-se quando é desacordo comercial (ex.: produto não chegou). Auditado.
- **Relatório (30 dias):** pedidos analisados, taxa de aprovação (viraram venda ÷ analisados), revisões manuais, tempo médio de revisão, aprovados na revisão, documentos pedidos, fraudes evitadas (barrados + recusados) e valor evitado, chargebacks e valor, fraudes confirmadas, estornos pendentes, **regras que mais pegaram** nos barrados e recusados, **regras que pontuaram nos pedidos que escaparam** (chargeback ou fraude; candidatas a peso maior) e as últimas decisões.
- **Achado no teste:** ao bloquear "todos os dados do pedido", o endereço não entrava na lista (a chave gravada é `cep|número|complemento` e a inclusão esperava o formato do painel). Corrigido, com teste.
- **Ainda pendente:** a regra específica do último golpe espera o relato da loja.

## 08/12/2026 · Etapa 2, Passo 11: integração direta com a API da Bruning

- **Muda a decisão 7.** A Bruning publica uma API própria (cópia em `docs/bruning/API-Bruning-Sistemas.md`). Então **a loja chama a Bruning**, em vez de copiar a API da Climba para a Bruning chamar.
  - **Motivo:** a documentação da Climba V1 e o log real nunca chegaram e travavam o passo. A API da Bruning já existe, é pública, e não exige que a Bruning mude nada do lado dela além de passar um token.
  - **Aprovado pelo Mateus em 08/12/2026.** O módulo continua em `src/modules/erp-bruning`, e o resto do sistema não conhece o formato da Bruning.
- **Como funciona** (detalhes em `docs/bruning/INTEGRACAO.md`):
  - **Produtos:** a loja lê a lista inteira a cada 15 minutos (`BRUNING_INTERVALO_MIN`) e aplica preço, estoque, ativo e custo.
  - **Grade nova** vira produto **em rascunho**, para a equipe pôr fotos, descrição e categoria. Nome, descrição, fotos, categorias e SEO nunca são sobrescritos pela Bruning.
  - **Vendas:** o pedido pago (já aprovado no antifraude) vai como venda. A loja consulta a situação até a nota ser emitida e então passa o pedido a "Faturado".
- **Cada cor × tamanho da Bruning é uma variação da loja** (`variacao.codigo_erp`) e a grade (`grade_agrupa`) é o produto. **[A CONFIRMAR]** o significado de `grade_agrupa`.
- **Preço da grade:** se as variações tiverem preços diferentes na Bruning, vale o maior (nunca vender abaixo), com aviso. Mudança de preço vinda da Bruning vai para a auditoria e para o histórico do produto.
- **Estoque sem vender duas vezes:**
  - Estoque = quantidade da Bruning menos as peças de pedidos pagos que ainda não chegaram lá como venda.
  - **[A CONFIRMAR]:** se a Bruning só baixa o estoque ao emitir a nota, a conta muda.
- **Nunca enviar a mesma venda duas vezes:** antes de cada envio, a loja procura a venda pelo número do pedido (`utiliza_id_venda_site`).
- **Falhas:** recusa ou falha de rede tenta de novo sozinha (2, 4, 8, 16 min). Depois, só pelo botão Reenviar, que é auditado. Item sem código da Bruning espera alguém ligar o produto.
- **Envio de vendas desligado por padrão** (`BRUNING_ENVIAR_PEDIDOS`): cada envio cria uma venda de verdade no ERP. Só liga depois de combinar com a Bruning.
- **Segurança:** o token vai na URL (exigência da API), então a URL nunca vai para log, tela ou erro. O log da integração (`integracao_log`) não guarda dados de cliente.
- **Log e reprocessamento:** cada leitura, envio e consulta fica no log com resultado e tempo. A tela Integrações mostra a saúde da sincronização (avisa se parar por mais de 3 intervalos), a fila de vendas, as vendas com erro (Reenviar) e as 100 últimas chamadas. O detalhe do pedido mostra a situação na Bruning.
- **O que a API não tem**, e a loja contorna:
  - número, chave e XML da NF-e: o pedido fica "Faturado" sem eles. É preciso para o Passo 22 e para mandar a nota ao cliente;
  - e-mail do cliente;
  - endereço de entrega separado: vai na observação da venda;
  - consulta "alterados desde": a loja lê tudo e compara;
  - EAN e fotos.
- **Pendente com a Bruning:** token da ShopBike e as 11 perguntas de `docs/bruning/INTEGRACAO.md`. Os valores supostos estão como `TODO(confirmar)` no código:
  - tabela de preço 1;
  - vendedor 1;
  - peso em kg e medidas em cm;
  - páginas a partir de 1;
  - desconto enviado como tipo "D" mais valor.
- **Fora daqui:** a API "Ordem de serviço" é de oficina de veículos (placa, km) e não serve para a oficina de bicicletas. A importação da planilha da Climba (Passo 12) fica para as fotos e textos dos produtos que já existem.
- **Achado no teste:** uma cor nova numa grade que já existia formava um grupo separado, e o preço do mesmo produto era aplicado duas vezes. Corrigido, com teste.

## 08/12/2026 · Etapa 2, Passo 11: primeira leitura com o token real da ShopBike

- **Paginação confirmada** na API real: `pagina=1..N`, 5.000 itens por página (sem `pagina`, ou com 0, vem a 1). A leitura passou a pedir página por página até vir vazia, menor que as anteriores ou repetida. A versão anterior supunha 10.000 por página e teria lido só os 5.000 primeiros de 21.050.
- **Grade nova só vira produto se alguma cor/tamanho tiver estoque.**
  - **Motivo:** o cadastro da Bruning tem 21.050 itens e só 2.066 com estoque. Criar tudo poria cerca de 14 mil rascunhos de itens parados no painel.
  - A grade sem estoque fica "aguardando" (conta no log) e entra sozinha na leitura em que o estoque chegar. Produto que já está na loja continua sendo atualizado mesmo zerado.
- **EAN:** a API manda `cod_barras` (a documentação não cita). Ele vai para o EAN da variação quando ela é criada. Corrige o item "a API não tem EAN" da entrada anterior.
- **Nome do produto novo:** as palavras do começo que todos os itens da grade têm em comum, sem a cor e o tamanho do fim. Os nomes reais trazem tamanho e referência no meio ("… PRETO 39 EU (61524-1036)").
- **Resultado:** 1.826 produtos em rascunho (3.092 variações, 216 com EAN) em cerca de 12 s; a segunda leitura não mudou nada. Envio de vendas continua desligado.
- **Achados para a Bruning** (perguntas 12 e 13 em `docs/bruning/INTEGRACAO.md`):
  - cores do mesmo modelo às vezes vêm em grades separadas e viram produtos separados;
  - nenhum item tem peso, o que o frete vai precisar.

## 08/12/2026 · Etapa 3, Passo 13: vitrine do editor visual no banco

- **Muda o "Onde fica" do editor visual** (entrada da Etapa 0): o site sai do arquivo `vitrine.json` e vai para o Postgres.
- **Um documento, não tabelas `pagina`/`bloco`:**
  - tabela `vitrine` com uma linha (rascunho e publicado em `jsonb`);
  - tabela `vitrine_versao` com o que estava no ar antes de cada publicação.
  - **Motivo:** o editor monta, valida (`siteSchema`) e publica o site inteiro de uma vez, e cabeçalho, rodapé e estilos valem para todas as páginas. Quebrar em linhas não traria consulta útil e criaria publicação parcial. Se um dia for preciso consultar blocos (ex.: relatório de banners), dá para ler do `jsonb`.
- **Duas abas ou duas pessoas editando:**
  - cada gravação leva a `revisao` que o editor carregou;
  - se outra aba gravou depois, nada é sobrescrito e o editor mostra quem gravou e quando, com o botão Recarregar;
  - publicar segue a mesma regra, e as gravações da mesma aba vão em fila.
- **Versões:**
  - guarda as 50 últimas (antes eram 20);
  - a tela Vitrine da loja lista as versões e "Voltar para esta versão" põe a escolhida **no rascunho, sem publicar**;
  - publicar, descartar e voltar a uma versão ficam na auditoria.
- **Imagens do editor viram mídia**, como as fotos de produto (Passo 9): WebP e AVIF em várias larguras, servidas com `srcset`.
  - O banner baixo (1440 × 232) é aceito: mínimo de 100 px no lado menor para a vitrine, 300 px para produto.
  - Limite de 10 MB (antes 5 MB).
  - **Ainda no próprio servidor**, sem R2: o R2 depende da conta da Cloudflare da ShopBike. Quando chegar, muda só o armazenamento da mídia.
- **Migração:** na primeira leitura, sem vitrine no banco, o `vitrine.json` antigo é importado sozinho (rascunho, publicado e versões), e as imagens da pasta antiga viram mídia. Imagem que falhar continua pela rota antiga `/api/vitrine/midia`, que fica só para isso.
- **Achados no teste:**
  - a mensagem de conflito ficava cortada na barra do editor; virou um aviso fixo com Recarregar;
  - a hora da última alteração saía em UTC; corrigido para o horário de Brasília.

## 08/12/2026 · Etapa 7, Passo 23 (parte 1): área do cliente

O Passo 23 foi dividido em três entregas: área do cliente (esta), clientes no painel e trocas e devoluções.

- **Entrar:** e-mail ou CPF/CNPJ com senha, ou um código de 6 dígitos por e-mail.
  - **O código vai por e-mail, não por WhatsApp.** O WhatsApp depende dos templates da NX aprovados na Meta (Passo 24). Quando estiverem prontos, o código passa a poder ir pelos dois.
  - O código vale 10 minutos e uma vez só. Cinco erros invalidam o código. São no máximo 5 códigos por hora por cliente. Pedir outro invalida o anterior.
  - O código e o token de sessão ficam só como hash. Nenhum dos dois vai para o log.
  - Pedir código para um e-mail sem conta dá a mesma resposta de "enviado", para não revelar quem é cliente.
  - Cinco senhas erradas bloqueiam a senha por 15 minutos. O código por e-mail continua entrando e desbloqueia.
- **Sessão separada do painel:** cookie `sb_cliente`, httpOnly, 30 dias. Uma pessoa pode estar logada no painel e na loja ao mesmo tempo sem misturar as duas.
- **Criar conta:** o cadastro só vale depois do código mandado ao e-mail, e só então a senha passa a valer.
  - CPF/CNPJ que já tem conta ou que já comprou sem cadastro não abre conta nova; a pessoa entra com o código no e-mail da compra e cria a senha depois. **Motivo:** ninguém consegue "tomar" o CPF de outra pessoa.
  - Cadastro começado e nunca confirmado (sem senha, sem e-mail confirmado, sem pedido) pode ser recomeçado. Achado no teste no navegador: quem digitava o e-mail errado ficava preso com "Você já comprou com este CPF".
- **Quais pedidos aparecem em Meus pedidos:** só os feitos com um e-mail que a pessoa confirmou por código. A tela avisa quantos outros pedidos do mesmo CPF existem, sem mostrá-los.
  - **Motivo:** os pedidos sem cadastro estão ligados ao CPF, e o CPF não prova quem é a pessoa. Sem essa regra, quem soubesse o CPF de alguém veria endereço e compras dele.
  - Para ver os outros, a pessoa confirma o outro e-mail em Meus dados.
- **Meus dados:** nome, WhatsApp, nascimento e preferências de oferta. Trocar o e-mail exige o código mandado ao e-mail novo. Trocar a senha exige a senha atual.
- **Consentimento (LGPD):** cada aceite ou recusa de oferta por e-mail ou WhatsApp vira um registro com data e origem (cadastro, meus dados). Só o que muda é registrado.
- **Endereços:** até 10. O primeiro é o principal. Apagar o principal promove o seguinte.
- **Checkout preenchido:** logado, o checkout já vem com contato e endereço principal. Não apaga o que a pessoa já digitou. A compra sem cadastro continua igual.
- **Favoritos:** o coração na página do produto. Sem login, leva para entrar e volta para o produto. O atalho padrão "Lista de Favoritos" do cabeçalho agora aponta para `/conta/favoritos`. O site já publicado mantém o link antigo, que pode ser trocado no editor visual.
- **Cabeçalho:** logado, o atalho da conta mostra "Olá, Nome / Minha conta".
- **Privacidade (LGPD):**
  - "Baixar meus dados" gera um arquivo JSON com cadastro, endereços, consentimentos, pedidos e favoritos, e registra o pedido de exportação como concluído.
  - "Excluir minha conta" abre um pedido para a equipe. O texto promete conclusão em até 15 dias, que é o prazo da LGPD para resposta ao titular.
  - A fila desses pedidos no painel entra na parte 2 deste passo. Ao concluir, a equipe anonimiza cadastro, endereços e favoritos; pedidos e notas ficam pelo prazo legal, sem uso para ofertas.
- **Fica para a parte 2:**
  - lista de clientes, grupos e aniversariantes no painel;
  - preço por grupo (lojista). **TODO(confirmar):** a regra de preço do lojista, inclusive se o `preco2` da Bruning é o preço de lojista.

## 08/12/2026 · Etapa 7, Passo 23 (parte 2): clientes no painel

- **A tela de clientes lê o banco:**
  - os dados de exemplo saíram;
  - busca por nome, e-mail, CPF/CNPJ, WhatsApp ou cidade, mais filtros de grupo, oportunidade e "só quem aceita marketing", ordem e páginas de 50;
  - os filtros ficam na URL, então dá para mandar o link de uma lista para alguém da equipe.
- **Oportunidades** (top 20%, recorrentes, sumidos, uma compra, novos, ticket alto, aniversariantes do mês):
  - mesmos critérios do protótipo, agora com teste;
  - contam só pedidos pagos (pago, em separação, faturado, autorizado, enviado, entregue);
  - datas no horário de Brasília.
  - O cálculo roda em memória sobre números leves da base inteira (sem dado pessoal), porque o "top 20%" depende de todos. Até algumas dezenas de milhares de clientes leva milissegundos; se a base crescer muito, os critérios descem para o SQL.
- **Grupos de cliente:**
  - criados no painel (botão Grupos); quem está sem grupo é Varejo;
  - apagar um grupo devolve os clientes ao Varejo.
  - **TODO(confirmar):** preço por grupo (lojista). O grupo por enquanto só organiza e filtra.
- **Cadastro pela equipe** ("Novo cliente"), para loja física, lojistas e equipes. O documento não muda depois.
  - **Consentimento de marketing:** a equipe não marca. Só o próprio cliente aceita (checkout, cadastro ou área do cliente). **Motivo:** LGPD, o consentimento precisa vir do titular.
  - **E-mail:** o painel não troca o e-mail de quem tem conta na loja; o cliente troca na área, com código. **Motivo:** ninguém da equipe consegue desviar o login de um cliente.
- **Observações da equipe** ficam no cadastro com autor e data. Não aparecem para o cliente.
- **Quem pode o quê:**

  | Ação | Permissão |
  |---|---|
  | Ver, cadastrar, editar, grupo, observações | `clientes` |
  | Exportar a lista em CSV (sai a base com contatos) | `marketing` |
  | Exportar os dados de um cliente; concluir ou recusar exclusão | `usuarios` (administração) |

  - **Motivo:** a exportação e a exclusão entregam ou apagam o cadastro inteiro.
  - Abrir um perfil, exportar a lista ou os dados e excluir ficam na auditoria. O registro da exclusão não leva o nome.
  - O CSV protege contra fórmula do Excel (texto começando com `=`, `+`, `-` ou `@` entra com apóstrofo).
- **Fila LGPD:** os pedidos de exclusão em aberto aparecem no topo de Clientes, com os dias que faltam dos 15.
  - **Concluir a exclusão:** confirma digitando o nome do cliente. Apaga nome, documento, contatos, nascimento, senha, endereços, favoritos, sessões e observações; registra a saída das ofertas no histórico de consentimento; avisa por e-mail.
  - **Os pedidos ficam** (nota fiscal, garantia, antifraude) pelo prazo da lei.
  - O CPF fica livre: se a pessoa comprar de novo, nasce um cadastro novo.
  - **Recusar** exige motivo, e o cliente recebe o motivo por e-mail. Exemplo: troca ou garantia em andamento.
  - A equipe também pode excluir sem pedido da loja, por exemplo a pedido por telefone. Fica registrado.
- **Achado no teste:** campos de seleção dentro do rótulo levavam o texto da opção escolhida no nome lido pelo leitor de tela ("Grupo Varejo (sem grupo)"). Corrigido no componente do painel e no UF dos endereços da loja.

## 08/12/2026 · Etapa 7, Passo 23 (parte 3): trocas e devoluções

- **Fluxo:** solicitada → aprovada → recebida → concluída. Pode ser recusada em qualquer etapa aberta, sempre com motivo.
  - Cada mudança fica no histórico da troca (quem, quando, observação) e na auditoria (`troca.*`).
  - O cliente recebe e-mail a cada etapa.
- **Quem abre:**
  - **O cliente**, na área (aba Trocas ou "Trocar ou devolver" no pedido). Vale só para pedido enviado ou entregue.
  - **A equipe**, no painel ("Nova troca", pelo número do pedido). Serve para atendimento por WhatsApp, telefone ou balcão.
  - Uma peça não entra em duas trocas abertas; a quantidade disponível desconta as trocas já pedidas.
- **Motivos** ficam numa lista editável no painel. Começa com 5 motivos e mostra o resumo dos últimos 30 dias, para saber o que mais volta. A troca guarda o texto do motivo, então renomear um motivo não muda o histórico.
- **Valor devolvido:** o valor pago pelas peças, com o desconto do pedido rateado e sem o frete. A equipe pode dar menos (peça usada, por exemplo), nunca mais.
  - **TODO(confirmar):** se o frete volta no arrependimento de 7 dias (o CDC manda devolver tudo o que foi pago).
- **Estoque ao receber:** a equipe marca quais peças voltam para venda.
  - **Produto sem código Bruning:** a peça volta ao estoque da loja na hora.
  - **Produto da Bruning:** o estoque não muda aqui. A tela marca a peça "Bruning" para a equipe lançar a devolução no ERP, que é o dono desse estoque (Passo 11).
  - **Pergunta para a Bruning:** existe endpoint para lançar devolução ou troca? Se existir, o lançamento passa a ser automático.
  - Recusar uma troca já recebida tira a peça do estoque de novo. Se ela já foi vendida, a recusa trava e avisa.
- **Resolução:**
  - **Troca por outra peça:** só por variação do mesmo produto (outro tamanho ou cor). A peça nova sai do estoque da loja; quando é da Bruning, a equipe lança no ERP.
  - **Vale-compra:** gera um cupom de valor fixo (`VALE-XXXXXXXX`), de uso único, válido por 365 dias. O cliente vê o código na área e por e-mail.
    - **TODO(confirmar):** a validade e se o saldo sobra quando a compra é menor que o vale (hoje o cupom é usado uma vez só).
  - **Estorno:** até os Passos 17 e 18 (Rede/Pix) o estorno é feito no meio de pagamento e marcado à mão ("já fiz o estorno"). Exige a permissão `pagamentos.estornar` além de `trocas`, e fica na auditoria como `troca.estorno`.
- **Prazos:** 7 dias para arrependimento e 90 dias para troca, contados por enquanto da data do pedido (a data de entrega chega com o rastreio dos Correios). Fora do prazo o cliente não consegue abrir pela área; a equipe consegue, com aviso na tela.
  - **TODO(confirmar):** o prazo de troca da ShopBike (90 dias é provisório).
- **Logística reversa:** a equipe digita o código de postagem dos Correios ao aprovar, e o cliente vê o código na área. A geração automática da etiqueta entra com a integração dos Correios.
- **Fotos do cliente** (peça com defeito) ficaram para depois, porque dependem do R2. Por enquanto a descrição é obrigatória e as fotos vão por WhatsApp.
- **Permissões:** tudo em `trocas`; o estorno também pede `pagamentos.estornar`.

## 08/12/2026 · Etapa 8, Passo 25 (parte 1): link de pagamento do vendedor

- **O link sai do protótipo para o banco** (`link_pagamento`, `link_pagamento_item`). As duas opções de 03/12/2026 continuam:
  - **Só o valor:** o vendedor digita o valor final e uma descrição. O pedido leva uma linha sem produto (SKU "LINK") e não mexe no estoque; baixa e nota ficam com a Bruning, como decidido.
  - **Produtos do catálogo:** busca pelo nome, código ou SKU entre os produtos ativos, com preço e promoção do momento. Quantidade, variação e desconto do perfil.
- **Preço congelado:** o link guarda o preço do momento em que foi gerado. Se a loja mudar o preço depois, o cliente paga o que o vendedor combinou.
- **Desconto do vendedor:**
  - de 0,5 em 0,5%, até o limite do perfil (Vendedor: 5%; Administrador: livre), conferido no servidor;
  - vai para o pedido numa coluna própria (`desconto_vendedor_centavos`), separado do cupom e do desconto à vista, para os relatórios e a comissão (F2) enxergarem;
  - rateado nas linhas do pedido, como o cupom.
- **Estoque (modo produtos):**
  - **reservado ao gerar o link**, numa transação que trava as variações na mesma ordem do pedido;
  - quando o cliente confirma, a reserva do link vira a do pedido (não reserva duas vezes);
  - cancelar ou vencer sem uso devolve a reserva. A rotina de cada minuto que expira pedidos também expira links;
  - o pedido do link segura o estoque até o fim da validade do link (no mínimo 30 minutos para pagar).
  - **Motivo:** é o que o protótipo prometia ("estoque reservado por 48 h"). Sem reserva, o vendedor fecha a venda e a peça some no site antes de o cliente pagar.
- **Validade:** 24 horas, 48 horas (padrão) ou 7 dias. **Uso único:** depois que o cliente confirma, o link mostra "Você já confirmou este pedido" e leva ao pedido. A partir daí o status do link segue o do pedido (ativo, pagamento em andamento, pago, expirado, cancelado).
- **Cancelar:** se o cliente já confirmou e ainda não pagou, cancela o pedido junto. Depois de pago, o cancelamento passa pelo pedido (estorno).
- **Parcelas:** o vendedor escolhe o máximo, mas vale o menor entre o do link, o limite da loja (12x até a Rede confirmar 13x a 21x) e a parcela mínima. Cartão sem juros e sem desconto de 1x.
- **Pix:** o vendedor escolhe se dá o desconto do Pix da loja. Vem marcado em "Produtos do catálogo" e desmarcado em "Só o valor", onde o valor já é o final.
  - **TODO(confirmar):** se a loja quer o desconto do Pix também no "Só o valor".
- **Entrega:** retirada na loja ou envio com o frete que o vendedor digita (em branco = grátis). Sem tabela de frete aqui: o vendedor já combinou com o cliente.
- **O cliente informa** os mesmos dados do checkout (nome, CPF/CNPJ, e-mail, WhatsApp e endereço), com a mesma validação.
  - A validação saiu do checkout para `src/modules/pedidos/borda.ts`, usada pelos dois.
  - O pedido passa pelo **mesmo antifraude** do site (nota, vínculos, bloqueio). Pedido barrado não segura estoque, então a reserva do link é devolvida.
- **Venda atribuída:** o pedido grava `canal = link` e o vendedor (`vendedor_id`). A gaveta do pedido no painel mostra "link de pagamento de Fulano" e o desconto do vendedor; a página do pedido do cliente também mostra o desconto.
- **Envio pelo WhatsApp:** o botão abre o WhatsApp do vendedor com a mensagem pronta (link `wa.me`). O envio automático pela API oficial da NX entra no Passo 24.
- **Quem pode o quê:**
  - permissão `links` para gerar e cancelar;
  - quem tem "Ver só as próprias vendas" (perfil Vendedor) só vê e cancela os próprios links, e os números do topo contam só os dele;
  - gerar e cancelar ficam na auditoria (`link.criado`, `link.cancelado`), sem o nome nem o WhatsApp do cliente (LGPD).
- **Pagamento de verdade:** como no checkout, o pedido nasce "Aguardando pagamento" e a cobrança entra com a Rede e o Pix (Passos 17 e 18).
- **Achado no teste:** a página do pedido dizia "Reservamos seus produtos até 11:47" para uma reserva de 48 horas. Agora mostra a data quando não é hoje.

## 08/12/2026 · Etapa 8, Passo 25 (parte 2): cupom automático, cupom do vendedor, leads e avise-me

- **Cupom automático** (Cupons → "Automático"): entra sozinho no carrinho, sem digitar.
  - Vale o automático que der **mais desconto** entre os que valem para o carrinho; no empate, o de frete grátis.
  - **Código digitado ganha:** se o cliente digitar outro cupom, vale o digitado (um cupom por pedido, como antes). O carrinho mostra "aplicado automaticamente" e o campo "Tem outro cupom?".
  - Limites (usos, por CPF, primeira compra, mínimo, validade) iguais aos do cupom comum. Ao finalizar, os automáticos com limite de usos são travados na transação, para o limite não estourar com pedidos ao mesmo tempo.
- **Cupom do vendedor:** cupom ligado a um usuário do painel. O pedido com esse cupom grava o vendedor (`vendedor_id`), como o link de pagamento, e entra nas vendas dele. Um cupom não pode ser automático e de vendedor ao mesmo tempo (automático não tem quem indicou).
- **Leads** (Clientes → Leads), saem do protótipo:
  - captados no **pop-up**, no bloco **"Cadastro de e-mail"** do editor visual e no **avise-me** (quando a pessoa marca que quer ofertas);
  - **consentimento obrigatório** (caixa desmarcada) e o **texto aceito fica gravado** no lead, com a data (LGPD);
  - **um registro por e-mail ou WhatsApp**: cadastrar de novo completa o mesmo registro. A loja responde igual se o contato já existia;
  - **anti-robô:** campo escondido (armadilha) e no máximo 5 cadastros por rede em 1 hora. O IP **não é guardado**: só um hash do dia, apagado depois de 2 dias;
  - no painel o **contato aparece mascarado**; revelar, exportar CSV e excluir ficam na auditoria, **sem o contato na descrição**. O CSV tem proteção contra fórmula (célula que começa com = + - @ ganha um apóstrofo);
  - **excluir** (a pessoa pediu para sair) apaga o lead e os avise-me pendentes do e-mail;
  - números do topo: novos em 7 dias, aguardando o CRM e quantos viraram venda em 30 dias (pedido pago com o mesmo e-mail ou WhatsApp até 30 dias depois do cadastro);
  - **CRM NX:** todo lead fica "Pendente" até o Passo 26 (integração com o CRM). O botão "Reenviar" e o "Abrir no CRM" do protótipo saíram até lá.
  - Permissão: ver, revelar, exportar e excluir com `clientes`; configurar o pop-up com `marketing` (mexe na loja).
- **Pop-up de captação** (configurado no card da tela de Leads): título, texto, pede e-mail, WhatsApp ou os dois, botão, cupom mostrado depois do cadastro, atraso e frequência.
  - **Começa desligado.** Só salva com cupom que existe.
  - Não aparece em carrinho, checkout, link de pagamento, pedido e área do cliente. Depois de fechado, volta só depois da frequência; depois do cadastro, não volta.
  - Alterar fica na auditoria (`popup.configurado`).
  - A conversão do pop-up (exibições × cadastros) ficou de fora: não contamos exibições. O card mostra os leads do pop-up em 7 dias.
- **Avise-me quando chegar** (página do produto, variação sem estoque): pede o e-mail; um pedido por e-mail e variação.
  - A rotina de cada minuto manda **um aviso único** quando a variação volta a ter estoque disponível e o produto está ativo. Marca antes de enviar (duas instâncias não mandam o mesmo e-mail); se o envio falhar, tenta na próxima volta. Sem SMTP, os pedidos esperam.
  - O e-mail traz o link do produto e não é marketing: quem não marcou "quero ofertas" não vira lead.
  - O painel mostra quantas pessoas esperam, por produto, e quantos avisos saíram em 30 dias.
- **Achados no teste:** o resumo de leads quebrava (data passada crua para o SQL) e o link do e-mail de "chegou" apontava para `/slug` em vez de `/p/slug`. Corrigidos; o resumo ganhou teste.

## 08/12/2026 · Etapa 8, Passo 25 (parte 3): avaliações, perguntas e promoções

- **Avaliações nativas** na página do produto (substituem Trustvox e Ebit).
  - **TODO(confirmar):** que a loja deixa a Trustvox e o Ebit, e se quer importar as avaliações antigas.
- **Só quem comprou avalia:**
  - cliente logado com pedido do produto **enviado ou entregue** (a mesma regra da troca), que aparece na área dele (e-mail confirmado);
  - uma avaliação por cliente e produto; editar volta para a moderação;
  - aparece com o selo "Compra verificada".
  - **Motivo:** sem compra, a avaliação é fácil de forjar (concorrente ou robô), e o Google pede avaliações verdadeiras para mostrar as estrelas.
- **Perguntas:**
  - qualquer visitante pergunta, com o nome;
  - armadilha anti-robô e no máximo 5 perguntas por rede em 1 hora (IP só em hash do dia, apagado em 2 dias);
  - só aparecem **respondidas**.
- **Moderação** (Clientes → Avaliações e perguntas):
  - **nada vai para a loja sem a equipe publicar**;
  - avaliação: publicar (com resposta pública opcional) ou não publicar;
  - pergunta: responder e publicar, ou não publicar;
  - abas Aguardando / Publicadas / Não publicadas; dá para tirar da loja ou publicar depois;
  - avaliação de 1 ou 2 estrelas mostra "Ver cliente", que abre o cadastro dele no painel;
  - fica na auditoria (`avaliacao.publicada`, `avaliacao.recusada`, `pergunta.respondida`, `pergunta.recusada`), **sem o texto nem o nome** de quem escreveu;
  - permissão `clientes`.
- **Nome na loja:** primeiro nome e inicial do sobrenome ("Ana S."). Na exclusão do cliente (LGPD), as avaliações e perguntas dele ficam no produto como "Cliente".
- **Texto:**
  - avaliação: nota de 1 a 5, título opcional e texto de 10 a 2.000 letras;
  - pergunta: de 10 a 600 letras;
  - **sem links** nos dois (spam).
- **Página do produto:**
  - nota média e quantidade ao lado do código (leva às avaliações);
  - seção "Avaliações" com média, distribuição e as 20 mais recentes;
  - seção "Perguntas e respostas" com as 30 mais recentes.
- **SEO:** o JSON-LD do produto ganha `aggregateRating` e até 5 `review`, **só com avaliação publicada**. Sem nenhuma, não vai nada (não inventa nota).
- **Números do painel:**
  - nota média da loja (publicadas);
  - aguardando moderação;
  - tempo médio de resposta das perguntas em 30 dias;
  - notas por produto.
- **Promoções (Marketing → Promoções):** saiu do protótipo e lê as promoções do banco (Passo 10).
  - Mostra status, período, como os produtos foram escolhidos, desconto e **vendas no período**: itens dos produtos da promoção em pedidos vendidos (pago em diante), feitos entre o início e o fim ou o encerramento antecipado.
  - **Criar e encerrar continuam em Catálogo → Preços** (permissão `catalogo`): "Nova promoção" leva para lá e só aparece para quem tem essa permissão. Assim não há dois lugares que mudam preço.
  - "Frete grátis" e "Vitrine" do protótipo saíram do card: frete grátis é por cupom ou regra de frete, e a vitrine "Em promoção" entra sozinha com o de/por.
- **Testes:**
  - de vez em quando, só no Windows local, todos os arquivos falham juntos com "reading 'config'" (nenhum teste roda). Desligar o cache de módulos do Vitest (`fsModuleCache`) parecia resolver, mas a falha voltou com ele desligado, então a mudança foi desfeita. O GitHub Actions (Linux) nunca teve esse erro; rodar de novo resolve. Causa ainda desconhecida;
  - **o CI estava vermelho desde o Passo 23 (parte 3)** por outro motivo: o teste de "Mais vendidos" esperava o produto do teste em 1º, mas outros arquivos também vendem e, no CI, a ordem deles muda. Agora confere que o produto entra na vitrine e fica à frente de um produto mais novo sem venda;
  - o teste do catálogo de exemplo, que às vezes falhava conforme a ordem dos arquivos (uma troca ainda apontava para um pedido), agora limpa os pedidos com `truncate … cascade`.
- **Achado no teste:** as caixas de resposta da fila tinham o mesmo rótulo; agora cada uma diz de quem é ("Resposta à pergunta de João T."), para leitor de tela e teclado.

## 08/12/2026 · Etapa 9, Passo 26 (parte 1): API para a IA (n8n)

- **Contexto:** a Bia (agente de vendas no WhatsApp) roda no n8n do Mateus. As ferramentas dela hoje leem a Climba:
  - Buscar_Produtos e Consultar_Produto_Atual usam a tabela `shopbike_catalogo` do n8n, que um fluxo enche a cada 2 h com `GET ml.shopbike.com.br/api/v1/products`;
  - Calcular_Frete raspa a página do produto e o cálculo de frete da Climba.
  - A Bia não tem acesso a pedidos.
- **Decisão:** a plataforma oferece uma API própria em `/api/ia/*` para o n8n trocar a fonte na virada. Endpoints:
  - `GET /api/ia/catalogo`: feed com uma linha por produto + cor em estoque, no formato da tabela atual (produtoId, nome, permalink, preço, estoque, variantes, tipo, categorias, descrição, busca, promo), mais `quadros`, `aros` e `precoPixCentavos`;
  - `GET /api/ia/produtos?q=&categoria=&min=&max=&aro=&tamanho=`: busca (até 20 resultados);
  - `GET /api/ia/produtos/{id}`: detalhe no lugar do Consultar_Produto_Atual. O id é o `slug` ou `slug~cor`, e também aceita o link do produto;
  - `GET /api/ia/categorias`;
  - `POST /api/ia/frete` `{produto, cep, tamanho?}`: usa as mesmas regras de frete do checkout, sem raspar página;
  - `POST /api/ia/pedidos/status` `{numero, cpf}`: status do pedido para o cliente. O CPF vai no corpo, nunca na URL, para não cair em log de proxy;
  - `GET /api/ia/openapi.json`: a documentação (OpenAPI 3.1), pública.
- **Valores em centavos**, com o texto pronto ("R$ 55,00"). O n8n hoje divide por 100; na virada ele passa a usar os campos `…Centavos` e os textos prontos.
- **Pix:** vem da configuração da loja (`precoPixCentavos`). O n8n hoje calcula 5% fixo; na virada deve usar o campo, para não divergir se o desconto mudar.
- **A API não manda instruções para a IA** (os textos `aviso` de hoje). Ela devolve dados; o prompt e os avisos continuam no n8n. Assim, mudar o tom da Bia não exige deploy da loja.
- **Pedido para a IA:** só o número, o status em linguagem de cliente (`aguardando_pagamento`, `em_conferencia`, `pago`, `em_separacao`, `faturado`, `enviado`, `pronto_para_retirar`, `entregue`, `cancelado`, `nao_concluido`), datas, total, forma de pagamento, frete, rastreio e itens.
  - Só o primeiro nome do cliente.
  - Sem endereço, e-mail, telefone ou CPF.
  - "Em análise" e "bloqueado" do antifraude aparecem como "em conferência" e "não concluído": a IA não conta ao cliente que o pedido caiu no antifraude.
- **Tokens (Integrações → Tokens de API, permissão `usuarios`):**
  - formato `sb_live_…`, mostrado **uma vez**. O banco guarda só o hash SHA-256 e o prefixo para identificar;
  - acessos por token: `catalogo` e `pedidos`;
  - limite por minuto (1 a 600, padrão 60); acima disso a resposta é 429 com `retry-after`;
  - criar e revogar ficam na auditoria;
  - cada chamada grava método, rota, status e tempo em `api_log` (sem corpo, sem CPF), apagado após 30 dias. O painel mostra o uso e os erros de 24 h.
- **Cor na página do produto:** o link `?cor=<cor>` abre o produto com a cor escolhida, para o link que a IA manda cair na cor certa. A leitura é no navegador, para a página continuar em cache.
- **Virada no n8n (no go-live, não agora; os fluxos da Bia estão em produção e não foram mexidos):**
  - sincronizar catálogo: a fonte passa a ser `GET /api/ia/catalogo` com o token, usando `precoCentavos`, `precoPixCentavos` e `quadros`;
  - Consultar_Produto_Atual: não tirar mais os não-números do id (o id agora é o slug);
  - Calcular_Frete: `POST /api/ia/frete`, sem raspar página;
  - nova ferramenta opcional "status do pedido" (token com acesso `pedidos`).
- **Fica para depois:** a IA criar link de pagamento.
- **Segurança:** o JSON do fluxo da Bia tem o token da API NX em texto no nó Config. Recomendado passar para uma credencial do n8n. Ele não foi copiado para o projeto.
- **Teste na prática (imagem Docker):**
  - token criado no painel e mostrado uma vez;
  - sem token e token falso dão 401; token sem acesso a pedidos dá 403; acima do limite dá 429 com `retry-after: 60`;
  - busca, detalhe, 404, feed, categorias, frete (CEP inválido dá 400) e pedido inexistente (404) funcionaram;
  - contadores do painel e auditoria batem;
  - os dois tokens de teste foram revogados.
- **Pendente de testar:** o frete local só devolveu a retirada na loja, porque não há transportadora configurada neste ambiente. O caso de pedido encontrado ficou no teste de integração, porque o banco local não tem pedidos.

## 08/12/2026 · Etapa 9, Passo 26 (parte 2): leads e vendas no CRM NX

- **Como:** pela API Z-PRO da NX (`/v2/api/external/{NX_API_ID}/…`, token Bearer).
  - Cada envio é **uma oportunidade** (`createOpportunity`). A própria rota cria ou acha o contato pelo número.
  - Depois vem a **tag do site** no contato (`addTagContact`). Se a tag falhar, o envio não é desfeito; fica como aviso.
  - **Lead do site** (pop-up, rodapé, avise-me) vira oportunidade **aberta** na etapa do lead, com o interesse e a página na descrição.
  - **Pedido pago** vira oportunidade **ganha** na etapa da venda:
    - valor em reais (a API pede decimal; a loja continua em centavos);
    - fechamento na data do pagamento, no fuso da loja;
    - na descrição: itens, forma de pagamento, canal, cupom e vendedor. Sem CPF nem endereço.
- **Sem WhatsApp não vai** (status "Sem WhatsApp"): o CRM identifica o contato pelo número. O lead só com e-mail continua na base da loja e na exportação.
- **Fila e repetição:**
  - mesma ideia da fila da Bruning: 20 por rodada, a cada minuto, numa rotina separada (o CRM fora do ar não atrasa a expiração de pedidos);
  - em erro de rede, 5xx ou 429, tenta de novo em 2, 4, 8, 16 min, até 5 vezes;
  - 4xx (ex.: etapa errada) para de tentar sozinho;
  - "Enviar agora" em Integrações devolve os erros à fila e envia (auditado: `integracao.crm_reenviar`).
- **Vendas que entram:** pedidos em pago, separação, faturado, enviado ou entregue, **pagos nos últimos 30 dias**. Ligar o envio não manda o histórico inteiro.
- **Log:** `integracao_log` (serviço `nx_crm`), sem nome, e-mail, telefone, CPF nem token. Sequências longas de dígitos em mensagens de erro saem trocadas por •••.
- **Configuração (ambiente):**
  - `NX_API_URL`, `NX_API_ID`, `NX_API_TOKEN` (os mesmos das notificações do Passo 24);
  - `NX_CRM_LIGADO=1`;
  - funil, etapa do lead, etapa da venda, responsável e tag.
  - Só envia com tudo obrigatório preenchido. O painel mostra o que falta (nunca o valor).
- **[A CONFIRMAR] com a ShopBike/NX:**
  - em que etapa do funil 62 (o da Bia) entram o lead e a venda (a Bia usa 187 a 190);
  - se o responsável é o 797 (o padrão da Bia);
  - se a tag é a "site" (1445);
  - TODO(confirmar): a venda do vendedor deveria ir com o responsável dele no CRM. Hoje vai o padrão e o nome do vendedor na descrição, porque não há ligação entre usuário do painel e usuário da NX.
- **Limite conhecido:** a API não tem chave de idempotência na oportunidade. Se o CRM gravar e a resposta se perder (timeout), a nova tentativa cria uma oportunidade repetida. Raro; dá para apagar no CRM.
- **Ainda não:** atualizar a oportunidade aberta pela Bia na mesma conversa em vez de criar outra. A documentação não diz como buscar oportunidade por contato. Fica para quando a NX disser.
- **Teste na prática (imagem Docker, com um CRM NX falso no computador; o CRM real não foi chamado):** um lead do pop-up (inserido no banco) e um do formulário do site (só e-mail) foram processados pela rotina.

## 08/12/2026 · Etapa 9, Passo 26 (parte 3): relatórios e Visão geral lendo o banco

- **Uma base só:** `baseDoBanco` (src/modules/relatorios/repositorio.ts) monta, a cada abertura, a mesma estrutura que os relatórios já usavam. Os cálculos continuam puros em `definicoes.ts`, iguais na tela e na exportação. A Visão geral usa a mesma base (`dashboard.ts`), então os números do painel e dos relatórios batem.
- **O que entra:**
  - pedidos dos últimos 3 anos, com itens, canal, vendedor, cupom, frete, pagamento e o endereço do pedido (cidade/UF de cada venda);
  - clientes e grupos do cadastro (o relatório de clientes usa os grupos do painel mais "Sem grupo", não mais a lista fixa do protótipo);
  - catálogo de agora, com a nota de cadastro gravada (`nota_cadastro`) e o estoque livre (estoque − reservado);
  - trocas e devoluções;
  - buscas (`busca_log`), avise-me (como procura por variação esgotada), favoritos e adições ao carrinho.
- **Regras da tradução** (mapear.ts, com teste):
  - venda = pago, separação, faturado/NF autorizada, enviado, entregue;
  - cliente novo = a primeira venda válida do cliente;
  - faixas de pagamento Pix / 1x / 2x a 12x / 13x a 21x;
  - prazo do frete = o maior número do texto do checkout;
  - dispositivo pelo navegador do pedido (o texto não é copiado para os relatórios).
- **Ainda sem dado, e por isso zerado nos relatórios** (não inventamos número):
  - visitas, visualizações, conversão e origem (Google/Meta) dependem de medição: entram com GA4/Meta (parte 4). Até lá, "origem" mostra o canal;
  - "tentativas" sem estoque: só o avise-me é registrado.
- **Visão geral:**
  - os indicadores são Vendas, Pedidos pagos, Ticket médio e Clientes novos (mês até hoje contra os mesmos dias do mês anterior). "Conversão", "Visitas" e "Carrinhos abandonados" saíram até haver medição: mostrar 0 enganaria;
  - também: projeção do mês, gráfico diário por canal, vendas por canal, vendedores (top 5) e mais vendidos (30 dias);
  - o card da Bruning lê o log real.
- **Desempenho:** com o banco local (1.826 produtos, 3.092 SKUs) cada relatório abre em menos de 1 s. Se o histórico crescer muito, o próximo passo é guardar a base em cache por alguns minutos.
- **Teste na prática (imagem Docker):**
  - Visão geral, estatísticas de cadastro (1.826 produtos "Sem categoria", 1.029 SKUs zerados), estoque por marca (252 marcas, R$ 2.459.001,92 a preço de venda), vendas, clientes e pesquisas abriram sem erro;
  - a exportação CSV trouxe os mesmos números.

## 08/12/2026 · Etapa 9, Passo 26 (parte 4): GA4, Meta Pixel e API de Conversões

- **Só com consentimento:** o gtag.js e o fbevents.js não carregam até o cliente clicar "Aceitar todos" no aviso de cookies (LGPD). O aviso agora também grava o cookie `sb_cookies` (1 ano), para o servidor saber do consentimento na hora do pedido.
- **No navegador** (`src/ui/loja/rastreio.tsx`):
  - eventos page_view (com a troca de rota), view_item, add_to_cart e begin_checkout;
  - no Pixel, os mesmos eventos se chamam PageView, ViewContent, AddToCart e InitiateCheckout;
  - eventos disparados antes de os scripts carregarem (o produto aberto direto pelo link) ficam numa fila curta e saem logo depois do page_view. Sem a fila, o view_item se perdia: o efeito do componente filho roda antes do layout.
- **A compra sai do servidor, não do navegador:**
  - o envio vai pela API de Conversões (Meta) e pelo Measurement Protocol (GA4), na rotina de saída (a cada 60 s);
  - assim a compra conta mesmo com o Pix pago depois, em outro aparelho, ou com bloqueador de anúncios.
- **Dados guardados no pedido:**
  - o pedido grava em `pedido.rastreio` só o consentimento e os identificadores dos cookies (`_fbp`, `_fbc`, client_id do `_ga`), com o formato conferido;
  - sem consentimento, o pedido não entra na fila.
- **Dados pessoais:**
  - e-mail, telefone, nome, cidade, UF e CEP vão à Meta só em hash SHA-256 (padrão da API);
  - o GA4 não recebe dado pessoal.
  - O log (`integracao_log`, serviços "meta" e "ga4") não guarda token, URL nem dado do cliente.
- **Sem compra em dobro:** o id do evento é `compra-<número do pedido>`. É o mesmo no reenvio e no GA4 (transaction_id).
- **Id do item:** o slug do produto, igual nos eventos do navegador e na compra.
- **Janela da fila:** entram os pedidos pagos nas últimas 70 h. A Meta recusa eventos com mais de 7 dias, e o GA4 recomenda até 72 h.
- **Repetição:** até 5 tentativas com espera crescente. Um 4xx não é repetido, exceto 408/429.
- **Painel:** os cards Google Analytics 4 e Meta Pixel + API de Conversões, em Integrações, mostram o que está ligado e o que falta.
- **Teste na prática (imagem Docker, com ids falsos, scripts do Google e da Meta interceptados; nada foi enviado a eles):**
  - sem aceitar, nenhum script carregou;
  - depois de "Aceitar todos", carregaram os dois scripts, o cookie ficou "todos" e saíram os eventos do navegador;
  - os cards de Integrações mostraram "compra não medida" (falta o segredo do servidor).
  - A compra pelo servidor foi testada com servidor falso no teste de integração.
- **[A CONFIRMAR]:**
  - o ID do GA4 e o segredo do Measurement Protocol da ShopBike;
  - o ID do Pixel e o token da API de Conversões;
  - se o Mailbiz continua (ele tem o próprio script).
  - Também falta a página de política de privacidade: o link no aviso de cookies segue "#" (`TODO(confirmar)`).

## 08/12/2026 · Etapa 9, Passo 27 (parte 1): pronto para o servidor

O servidor da ShopBike ainda não existe. Esta parte deixa a subida reduzida a uma lista de passos, ensaiada (`docs/DEPLOY.md`).

- **Trava de e-mail fora da produção:** com `APP_AMBIENTE` diferente de `producao`, `enviarEmail` só envia para os endereços de `EMAIL_PERMITIDOS` (endereço, `@domínio` ou `*`). Os outros viram `email.bloqueado` no log, sem o endereço.
  - Motivo: a homologação vai receber backup da produção ou dados da Climba, com clientes de verdade.
  - Vale também para o ambiente local.
  - A tela do antifraude mostra "não enviado" quando o e-mail é travado.
- **Conferência da configuração** (`src/modules/sistema/configuracao.ts`, com teste): mostrada na tela Sistema e nos `alertas` de `/api/saude`. Não derruba a saúde (não vira 503): um container "doente" por causa de uma variável faria o Easypanel reiniciar sem parar. Confere:
  - homologação sem senha ou liberada para o Google;
  - `APP_URL` sem https;
  - senha do banco ou chave da busca de exemplo;
  - produção sem e-mail ou com a senha da homologação;
  - homologação ligada na Bruning, no CRM NX ou na Meta sem código de teste.
- **Cabeçalhos de segurança** em todas as respostas: HSTS (1 ano, sem subdomínios), nosniff, `X-Frame-Options: SAMEORIGIN`, Referrer-Policy e Permissions-Policy.
  - CSP fica para depois de conferir na homologação o que GA4, Pixel, vídeos e a Rede (3DS) precisam.
- **HTTPS sem Easypanel:** `docker-compose.https.yml` com Caddy (certificado automático do Let's Encrypt). O app deixa de ter porta aberta para fora. No Easypanel, o HTTPS é dele.
- **Easypanel:** recomendado o serviço **Compose** com o mesmo `docker-compose.yml`, para não perder o serviço de backup com conferência. A forma exata depende da versão do Easypanel no servidor: conferir na hora.
- **`scripts/verificar-ambiente.mjs`:** conferência de um ambiente no ar (saúde, certificado, http→https, senha, páginas, cabeçalhos, robots). A senha vai por variável de ambiente, não pela linha de comando. Sai com código 1 se algo obrigatório falhar.
- **`BANCO_SENHA`** entrou no `.env.example`: o compose já usava, mas faltava a explicação.
- **Ensaio da mudança de servidor**, num segundo projeto do Docker com HTTPS local:
  - o backup local (67 tabelas, 1.827 produtos) foi restaurado no ambiente vazio;
  - as 23 migrações foram reconhecidas e o painel abriu com os mesmos usuários;
  - o "esqueci a senha" ficou travado;
  - uma homologação sem senha foi apontada pela saúde e pelo script.
- **[A CONFIRMAR]:**
  - o servidor (provedor, Easypanel ou não);
  - quem administra o DNS;
  - os e-mails da equipe para `EMAIL_PERMITIDOS`;
  - onde fica a cópia externa dos backups (já pendente desde o Passo 7).

## 08/12/2026 · Etapa 9, Passo 28 (parte 1): endereços da Climba e roteiro da virada

A exportação da Climba ainda não chegou. Esta parte cuida do que não depende dela: os endereços antigos (SEO) e o roteiro da virada (`docs/VIRADA.md`).

- **Fonte dos endereços:** o sitemap público da loja antiga (3.009 endereços; o índice em `shopbike.com.br/sitemap.xml` aponta para `feeds.climbacommerce.com.br`). Só o sitemap foi baixado, nenhuma página da loja. Ele traz cinco padrões:
  - produto `/{slug}/p/{id}` (2.324);
  - categoria `/.../c/{id}` (293);
  - marca `/marcas/{slug}` (287);
  - tag `/t/{tag}` (81);
  - páginas (24).
- **Tabela `endereco_climba`:** guarda caminho, tipo, id da Climba, vínculo com produto ou categoria (por id, então segue o slug atual), destino manual e contador de acessos. Os produtos e as categorias do catálogo não ganharam coluna nova. Reimportar o sitemap não mexe no que já existe.
- **Destino** (`regras.ts`, puro, com teste): manual → vínculo da exportação → mesmo slug (produto ou categoria ativos; slug antigo também vale) → provisório.
  - Marcas e tags vão para a busca (a loja nova não tem página de marca), a menos que exista página do editor ou categoria com o mesmo nome.
  - O provisório é um 302 para a busca pelo nome, ou para a categoria-mãe. Motivo: um 404 perde a visita, e um 301 para a busca diria ao Google que o produto virou a busca para sempre. O 302 sai com `no-store`, para não ficar no cache do navegador.
- **Na loja:**
  - o proxy reconhece os padrões só por regex e reescreve para `/api/climba/redirecionar`;
  - o caminho e a query originais vão em cabeçalhos definidos pelo proxy (na rota reescrita, a URL antiga não chega de forma confiável);
  - a resposta usa `Location` relativo, porque atrás do Caddy ou do Easypanel o host interno do container é `0.0.0.0`;
  - páginas de um segmento continuam na rota `[slug]`, que consulta o destino manual antes do 404;
  - `utm_*` e `gclid` seguem para o destino.
- **Painel:** a tela "Endereços da Climba" (Catálogo, permissão `catalogo`) tem:
  - cobertura por tipo;
  - filtro por situação, ordenado pelos mais visitados;
  - destino manual, só interno e auditado (`climba.destino_alterado`);
  - importação do sitemap pelo site ou por arquivo `.xml`/`.gz` (só os domínios da loja e da Climba, sem seguir redirecionamento);
  - exportação CSV.
- **`scripts/verificar-redirecionamentos.mjs`:** visita cada endereço antigo na loja nova e confere se o 301 (ou 308 das páginas) leva a uma página que abre.
  - No dia da virada, roda com `VERIFICAR_SEM_PROVISORIO=1`.
  - No Docker local, 3.009 endereços em 15 s, com os mesmos números da tela.
- **Teste na prática (imagem Docker):**
  - importação pelo botão: 3.009 endereços em 2 s;
  - com os 441 produtos de slug igual publicados de propósito (voltaram para rascunho depois): 644 definitivos, 2.343 provisórios e 22 páginas faltando;
  - os redirecionamentos de produto, categoria, marca, tag, busca e `/pages/` foram conferidos um a um; o destino manual pela tela também.
- **Pendências:**
  - o vínculo exato depende da exportação (o Passo 12 chama `vincularEnderecos`);
  - as 22 páginas institucionais precisam ser criadas no editor ou ganhar destino;
  - **[A CONFIRMAR]** o aviso prévio e a multa do contrato da Climba.

## 08/12/2026 · Etapa 9, Passo 28 (parte 2): páginas institucionais

- **O que mudou:** as 22 páginas da Climba que não tinham par na loja nova agora existem no editor, com o mesmo endereço. As do `/pages/` ficam em `/{slug}`, como a regra de redirecionamento já previa.
- **Como entram:** no editor, aba Páginas, o botão "Incluir páginas institucionais" põe no rascunho as que faltam, sem tocar em página que já usa o mesmo endereço, e liga os links do rodapé (`Texto | /endereco`; antes todos iam para `#`). A loja só muda ao publicar, e a publicação já fica na auditoria. Código em `src/modules/vitrine/institucionais.ts` (fora do index, para os textos não irem para a loja). Motivo: a vitrine fica no banco, então a mesma ação serve no local, na homologação e no servidor.
- **Textos:** tirados das páginas atuais da shopbike.com.br (08/12/2026) e ajustados à loja nova:
  - sem boleto, depósito, dois cartões nem parcelas acima de 12x (regra do projeto até a Rede confirmar). O desconto à vista e as parcelas remetem ao que aparece em cada produto, porque os dois são configuráveis no painel;
  - os termos tinham "(NÚMERO DO CNPJ)" e "site /" sem preencher; entrou o CNPJ e o endereço do site;
  - certificados citados (Let's Encrypt, Comodo, Site Seguro) viraram "certificado SSL (HTTPS)";
  - a privacidade ganhou cookies com consentimento (GA4 e Meta), dados do cartão (não gravados) e direitos da LGPD (Minha conta › Privacidade e Meus dados);
  - "Como comprar" descreve o checkout novo (sem cadastro prévio, Pix e cartão);
  - a lista de presentes não existe na loja nova: a página orienta a falar com a equipe.
- **Vitrines:** destaques, promoções e lançamentos usam blocos de produtos. Ainda não há fonte "lançamentos", então a página usa mais vendidos e MTB (`TODO(confirmar)`).
- **`/pages/pagina-para-testes`:** destino manual `/`, pela tela Endereços da Climba.
- **Teste prático (imagem de produção):**
  - as 22 páginas entraram pelo editor e 12 links do rodapé foram ligados; publicado;
  - a cobertura de páginas ficou em 24 de 24;
  - a conferência dos 3.009 endereços deu 0 falhas (antes eram 22). Os provisórios são os produtos e categorias em rascunho no banco local.
- **[A CONFIRMAR] com a ShopBike antes da virada:**
  - revisão jurídica da privacidade, dos termos e da troca/garantia (a troca diz "não faz troca de produtos", e os termos falam em troca);
  - as regras do frete grátis (valores por estado e seminovas para todo o Brasil) iguais às cadastradas no painel;
  - as condições do seguro grátis de 14 meses das MTB;
  - o WhatsApp (48) 3632-2030, que hoje é o mesmo número do telefone.

## 09/12/2026 · Etapa 9, Passo 28 (parte 3): roteiro de testes, treinamento e simulação na homologação

- **Roteiro de testes** (`docs/ROTEIRO-TESTES.md`): casos A a J para a equipe da ShopBike (acesso, catálogo, compra, antifraude, link de pagamento, trocas, avaliações, vitrine, endereços antigos, relatórios e LGPD). Cada caso diz quem faz, os passos e o resultado esperado, e há uma planilha de registro. Deixa de fora o que ainda é demonstração (Expedição, Importação, Conteúdo, Recuperação, Notificações e as abas de Configurações, menos Frete).
- **Guia do painel** (`docs/TREINAMENTO.md`): entrada com Authenticator, perfis, situações do pedido, estoque, nota de risco, a rotina de cada função, atendimento e trocas.
- **Simulação de pagamento, envio e entrega (homologação):**
  - Por quê: o levantamento das telas mostrou que nenhum pedido chegava a "Pago" sem a Rede e o Pix (Passos 17 e 18). Sem isso, não dava para testar aprovação com baixa de estoque, trocas, avaliação de compra nem relatórios de venda.
  - O quê: no detalhe do pedido, os botões **Simular pagamento**, **Simular envio** e **Simular entrega**, conforme a situação.
  - O pagamento simulado usa o mesmo `confirmarPagamento` do pagamento real, então passa pelo antifraude e pode cair em "Em análise". Envio e entrega só seguem a ordem (pago/faturado → enviado → entregue) e não mexem no estoque.
  - Travas: exige `pedidos.alterar`; é recusado no servidor quando `APP_AMBIENTE=producao` (o botão nem aparece); fica no histórico do pedido ("Simulação da homologação") e na auditoria (`pedido.simulacao_*`).
  - Sai quando os Passos 17, 18 e 22 entrarem? Fica: continua útil para testar na homologação depois da virada.
- **Testes (correção da parte 2):** o `unico()` dos testes ganhou um trecho aleatório; dois arquivos em paralelo geravam o mesmo nome e um teste via o cliente do outro.

## 10/12/2026 · Decisões pendentes da especificação (rodada com a NX)

Revisão das pendências desde a parte 1. Cada item abaixo deixa de ser **[A CONFIRMAR]** na especificação.

- **Pagamentos:**
  - boleto continua desligado; sem gateway reserva por enquanto; Pix pela Rede (o Passo 18 usa a Rede);
  - forma manual: só **pagar na retirada**. Aparece no checkout só com a entrega "retirada na loja", sem desconto à vista (nem o do cartão 1x), e reserva o estoque por 48 h (`EXPIRA_RETIRADA_HORAS`, **[A CONFIRMAR o prazo]**). No painel, o detalhe do pedido ganhou **Confirmar pagamento na loja** (`pedidos.alterar`): usa o mesmo `confirmarPagamento`, então passa pelo antifraude, e fica no histórico e na auditoria (`pedido.pago_na_retirada`). O link de pagamento continua só com Pix e cartão (`FORMAS_ONLINE`). Migração 0027 (`pedido_forma_valida`);
  - a combinar, depósito, financiamento e condicional não entram.
- **Pedidos:**
  - numeração continua a da Climba: último número + 1. O Passo 12 ajusta a sequência (`setval('pedido_numero', ...)`) depois de importar o histórico;
  - histórico de pedidos da Climba: importado só para leitura, quando o servidor existir, para consulta;
  - pedido sem pagamento expira em 30 min (o mesmo do Pix);
  - status "Autorizado" saiu: NF autorizada é "Faturado". Migração 0025 converte o que houver e troca a regra do banco; os relatórios ainda leem "autorizado" para o histórico da Climba;
  - frete como na Climba: contrato dos Correios e tabelas das transportadoras (São Miguel, Translovato, Jamef, Rodonaves, Coopex). Perguntar à ShopBike quais têm API.
- **Antifraude:**
  - pesos e faixas ficam como estão e são ajustados pelo painel com os pedidos reais;
  - cliente recorrente: compra paga há mais de 30 dias;
  - documento com selfie: link vale 72 h e as fotos são apagadas 90 dias depois da decisão;
  - sem bureau de dados nem serviço de IP/VPN na virada (as regras "estado diferente" e "VPN" continuam pendentes no painel).
- **Trocas:**
  - a ShopBike não faz troca de produtos: só devolução (arrependimento, 7 dias) e garantia (defeito, 90 dias), resolvidas com estorno ou vale-compra. A área do cliente e o painel só abrem devolução; "Troca por outra peça" saiu das opções e as server functions recusam. O tipo "troca" fica no banco para ler histórico;
  - vale-compra vale 365 dias, e o que sobrar de uma compra menor vira um vale novo. Como: o cupom ganhou `vale` (migração 0026, que marca os vales já gerados por trocas). Quando o pedido com vale fica pago (no pagamento ou na aprovação do antifraude), a mesma transação cria um vale novo com o saldo e a mesma validade, grava no histórico do pedido e manda o código por e-mail (falha no envio não desfaz o pagamento). Motivo de nascer no pagamento e não no pedido: pedido que expira devolve o vale, e o saldo não pode existir duas vezes;
  - o texto da página de troca/garantia ganhou a frase do vale.
- **Clientes:**
  - lojista / preço por grupo: desligado (a ShopBike não vende para lojista pelo site). Os grupos continuam só para organizar; a tela de listas de preço diz isso. Se voltar, entra como evolução;
  - senhas da Climba não vêm: o cliente cria uma nova ou entra com código no e-mail (já é assim).
- **Integrações e marketing:**
  - Mercado Livre (ANYMARKET): pausado na virada;
  - Mailbiz, MailChimp, SmartHint, Trustvox, Ebit, CartStack e blog WordPress: nenhum continua;
  - CRM NX: funil 62, lead na etapa 187, venda paga na 190, responsável 797 e tag "site" 1445. Os valores entraram no `.env.example` (não são segredo); o envio só liga com `NX_CRM_LIGADO=1`;
  - vitrine **Lançamentos**: nova fonte de produtos no editor, com os últimos que entraram na loja. O produto ganhou `ativado_em` (migração 0028; os já ativos usam a data do cadastro), gravado quando passa a "ativo" pelo cadastro ou em lote. A página /lancamentos passou a usar a fonte.
- **Infra:**
  - VPS com Easypanel; DNS e proxy no Cloudflare, administrados pela NX; cópia do backup fora do servidor num bucket privado do Cloudflare R2;
  - estoque da Bruning a cada 15 min (`BRUNING_INTERVALO_MIN`); registro de buscas guardado 1 ano.
- **Selos e telas:** o rodapé deixou de mostrar o selo de boleto e o padrão da vitrine deixou de citar o Ebit; Configurações › Pagamentos descreve as decisões (Pix pela Rede, só pagar na retirada, sem gateway reserva).
- **Correção achada no teste prático:** o campo de cupom do checkout ficava dentro do formulário da compra (form dentro de form): "Aplicar" recarregava a página e perdia o que o cliente tinha digitado, sem aplicar o cupom. Virou um grupo sem `<form>` (botão e Enter aplicam). No carrinho já funcionava.
- **Teste prático (imagem de produção):** pagar na retirada só aparece com a retirada, sem desconto, reserva até 48 h, e o "Confirmar pagamento na loja" deixou o pedido pago e auditado; um vale de R$ 15,00 numa compra de R$ 10,00 gerou o vale novo de R$ 5,00 com a mesma validade, no histórico do pedido (e-mail barrado pela trava fora da produção); a página /lancamentos mostrou o produto ativado. Dados de teste apagados.
- **Pendências desta rodada:**
  - ~~vitrine publicada com o conteúdo antigo~~ (feito em 10/12/2026): o rascunho ganhou os selos sem "Ebit", a fonte "Lançamentos" no bloco "Novidades da loja" e os textos de Forma de pagamento e Troca refeitos pela definição atual de `institucionais.ts`, validado pelo `siteSchema`; a publicação foi pelo botão Publicar do editor (versão guardada e auditoria `vitrine.publicada`). Conferido na loja: pagar na retirada na página de pagamento, vale na de troca, rodapé sem Ebit e sem boleto;
  - ~~pedido com total zero~~ (feito em 10/12/2026, ver a entrada abaixo).
- **Continua [A CONFIRMAR] (depende de terceiros):** Rede (PV, 13x a 21x, prazo de captura), Bruning (endpoints, `grade_agrupa`, unidades, baixa de estoque, NF, código do vendedor), Climba (exportação, aviso prévio e multa), credenciais dos Correios, IDs do GA4 e da Meta, revisão jurídica dos textos, condições do seguro, número do WhatsApp, regras do frete grátis iguais às do painel e quais transportadoras têm API.

## 10/12/2026 · Backup: cópia fora do servidor no Cloudflare R2

- **O que mudou:** depois de cada backup conferido, o serviço `backup` manda o banco, os arquivos e o `.sha256` para um bucket privado do R2, confere lá (tamanho e hash, `rclone check`) e apaga o que passar de `BACKUP_R2_DIAS` (padrão 30; 0 ou valor inválido vira 30, para nunca apagar o que acabou de subir). Backup que não passou na conferência não sobe.
- **Como:** a imagem do serviço passou a ser `scripts/backup/Dockerfile` (`postgres:16-alpine` + `rclone`). O `rclone` roda sem arquivo de configuração: o remoto vem das variáveis `BACKUP_R2_*`, e as chaves não aparecem no log nem no `ultimo.json`. Motivo do `rclone`: fala S3 com o R2 e com qualquer outro destino (MinIO, S3) sem código novo.
- **Comandos novos:** `enviar [data]` (reenvio, limpa o alerta se for o último), `remotos` (lista no R2) e `baixar <data>` (traz do R2 e confere o sha256, para servidor novo ou disco perdido).
- **Painel e saúde:** o `ultimo.json` ganhou `fora` (ligado, enviado, dias, erro). Configurações › Sistema mostra "Cópia fora do servidor (R2)"; o `/api/saude` alerta quando a cópia falha e, na produção, quando está desligada.
- **Teste prático:** com um MinIO local no lugar do R2. Funcionaram:
  - envio e conferência;
  - `baixar` numa pasta vazia com a restauração de teste passando (68 tabelas, 10.573 linhas);
  - chave errada: falha registrada sem a chave, saúde alertando, e o reenvio limpando o alerta;
  - código de saída 0 com e sem R2.

  O MinIO foi removido depois.
- **Pendente:** criar o bucket e o token na conta da Cloudflare da ShopBike e preencher as `BACKUP_R2_*` no servidor.

## 10/12/2026 · Pedido com total zero

- **O que mudou:** quando o vale ou o cupom cobre o pedido inteiro (`nadaAPagar`), não há o que cobrar na Rede nem no Pix. Logo depois de criar o pedido, a loja confirma o pagamento pelo mesmo `confirmarPagamento`: o antifraude roda de novo (pode ficar "Em análise"), o estoque baixa, e o saldo do vale, se houver, vira vale novo. O histórico diz "Nada a pagar: total coberto por vale ou cupom". Se a confirmação falhar, o pedido continua aguardando e o log registra `pedido.total_zero_nao_confirmado`.
- **Checkout:** com total zero, o botão vira "Finalizar pedido".
- **Teste prático (imagem de produção):** vale de R$ 15 numa compra de R$ 10 com retirada. O pedido saiu pago na hora ("Pedido confirmado!"), com o vale novo de R$ 5. Dados apagados.

## 10/12/2026 · Passo 17: cartão pela e.Rede (base, sem credenciais)

- **O que entrou:** porta de `lib/rede.js` e `lib/checkout.js` da SB Place para TypeScript (`src/modules/pagamentos`): OAuth2 com as duas URLs de token da produção, 3DS 2, consulta por TID ou referência, limite de tentativas. Só falta o PV e o token: quando chegarem, muda a configuração (`REDE_PV`, `REDE_TOKEN`, `REDE_AMBIENTE`), não o código.
- **Onde o cliente paga:** na página do pedido (`/pedido/<token>`), depois do checkout e do link de pagamento. O pedido já reservou o estoque; o cartão vai da ação do servidor direto para a Rede, em memória. Sem `REDE_PV`/`REDE_TOKEN` a página diz "indisponível".
- **Autoriza sem capturar** (decisão do Passo 8). Autorizado, o pedido passa pelo antifraude de novo, agora com o cartão:
  - nota boa → "Pago" e a autorização é **capturada** na hora;
  - revisão ou bloqueio → "Em análise", com a autorização segura. Na fila, **aprovar captura** e **recusar cancela a autorização** (nada foi cobrado, então não há estorno pendente);
  - pedido cancelado ou expirado com autorização aberta → a autorização é cancelada.
- **Sinais novos do antifraude** (saíram de "ainda sem sinal"): titular do cartão diferente do comprador (primeiro nome e último sobrenome do cartão no nome do pedido), mais de 2 cartões no pedido ou no aparelho em 24 h, e compra autenticada no banco (3DS, −30). O cartão entra na rede de vínculos e na lista de bloqueio como 6 primeiros + 4 últimos.
- **3DS:** ligado por padrão (`REDE_3DS=nao` desliga). O banco devolve o cliente em `/api/rede/retorno`; o resultado nunca vem da URL, é conferido na Rede. A reserva do pedido fica de pé pelo menos 20 minutos depois de começar o pagamento; autenticação sem resposta em 20 minutos é encerrada (nada cobrado).
- **O que fica guardado** (tabela `pagamento`, uma linha por tentativa): referência (`número-tentativa`), valor, parcelas, status, TID, NSU, autorização, código e mensagem da Rede, 6 primeiros + 4 últimos, se o titular confere e se houve 3DS. **Nunca** número, CVV, validade ou nome impresso. O log da integração (`integracao_log`, serviço `rede`) leva só códigos.
- **Limites:** 5 tentativas por pedido, 6 por IP a cada 10 minutos (como na SB Place), parcelas travadas em 12x até `REDE_PARCELAS_ACIMA_12X=sim`.
- **Falhas:** sem resposta da Rede, o pagamento fica "verificando" e a rotina de cada minuto consulta pela referência. Captura ou cancelamento que falha tenta de novo (2, 4, 8, 16, 32, 60 min). Cancelamento que não sai em 6 tentativas vira "estorno pendente" para a equipe cancelar no portal da Rede.
- **Painel:** o pedido mostra as tentativas de cartão (status, final, TID, NSU, códigos). A tela Sistema e `/api/saude` acusam cartão desligado ou no sandbox na produção, e endereço de teste da Rede no servidor.
- **Testes:** uma Rede falsa local (`src/test/rede-falsa.ts`) responde como a API v2 (token, autorização, 3DS com página de banco, consulta, captura, cancelamento, falhas). 15 testes de integração cobrem os fluxos acima.
- **TODO(confirmar) no sandbox da ShopBike:**
  - rota e resposta da captura (`PUT /transactions/{tid}` com o valor);
  - códigos do cancelamento (359, 360 e 355);
  - 3DS com `capture: false`;
  - prazo máximo para capturar uma autorização;
  - 13x a 21x no PV.
- **Teste prático (imagem de produção):** a loja no Docker apontada para a Rede falsa no computador.
  - Cartão aprovado: "Pedido confirmado!", autorizado sem captura e capturado em seguida.
  - 3DS: a página do banco falso, "Autenticar" e a volta para o pedido pago (nota 0 com o −30 do 3DS).
  - Recusa: a mensagem aparece e o número e a validade ficam no formulário para tentar de novo.
  - 3DS que falha: a recusa aparece na volta do banco.
  - O painel mostra a seção "Cartão (Rede)" no pedido.
  - Número, nome impresso e token não aparecem no banco (pg_dump) nem no log do container.
  - Dados apagados e o container voltou sem a Rede.
- **Fica para depois:** estorno automático de pagamento já capturado (hoje continua marcado à mão), 2 cartões e Pix + cartão (Passo 19).

## 10/12/2026 · Estorno automático do cartão já capturado

- **O que muda:** o estorno de cartão capturado deixa de ser só "marcado à mão". O painel pede à Rede (`POST /transactions/{tid}/refunds` com o valor) e só marca feito quando a Rede confirma.
- **Pedido com "estorno pendente"** (cancelado ou recusado depois de pago): botão **"Estornar no cartão (Rede)"** no pedido. Cancela autorizações ainda abertas, estorna o que falta do valor capturado, marca o estorno como feito, grava no histórico e na auditoria (`pedido.estorno`, permissão `pagamentos.estornar`). O botão "Já estornei no portal da Rede" continua para quem fez fora do sistema.
- **Troca concluída com estorno:** se o pedido foi pago no cartão pela Rede, a troca oferece "Devolver agora no cartão final N, pela Rede (até R$ X)". O estorno é pedido à Rede antes de concluir; se a Rede recusar, a troca não é concluída e nada muda.
- **Estorno parcial:** a tabela `pagamento` ganhou `estornado_centavos` (nunca passa do valor). Trocas podem devolver parte do valor, em mais de uma vez; o pedido mostra quanto já foi estornado.
- **Concorrência:** o valor é reservado no banco antes de chamar a Rede (atualização condicional), então dois cliques não estornam duas vezes. Se a Rede falhar, a reserva volta.
- **Pix e pedidos sem cartão capturado** continuam com o estorno marcado à mão (o do Pix entra com o Passo 18).
- **TODO(confirmar) no sandbox da ShopBike:** estorno parcial no mesmo dia da captura (algumas adquirentes só aceitam cancelamento total no D0) e os códigos de retorno do estorno (359, 360).
- **Teste prático (imagem de produção, Rede falsa):** pedido pago no cartão, cancelado com estorno pendente; "Estornar no cartão (Rede)" no painel deixou o pedido com "estorno feito", o pagamento com R$ 9,00 de R$ 9,00 estornado, a transação cancelada na Rede falsa e a auditoria "Estornou R$ 9,00 do pedido #100012 no cartão, pela Rede". Dados apagados e o container voltou sem a Rede.

## 10/12/2026 · Passo 19 (parte 1): pagar o pedido com 2 cartões

- **Onde:** na página do pedido, junto do cartão, a escolha "1 cartão / 2 cartões". O cliente diz quanto vai no 1º cartão; o resto vai no 2º. Os dois números vão juntos para o servidor e seguem para a Rede só em memória, como no Passo 17.
- **Desligado por padrão** (`REDE_DOIS_CARTOES=sim` liga). Motivo: as páginas institucionais publicadas em 08/12/2026 dizem que não há pagamento com 2 cartões; ligar junto com a mudança do texto.
- **Regras da divisão** (`dividirEmDoisCartoes`, com teste):
  - cada parte com pelo menos R$ 10,00, e as duas somam o total do pedido;
  - cada cartão usa as parcelas do pedido, limitadas pela parcela mínima da loja (R$ 50) no valor da parte. Exemplo: pedido em 10x, parte de R$ 300 → 6x;
  - os dois cartões precisam ser diferentes.
- **Como cobra:** as duas partes formam uma cobrança (coluna `grupo` na tabela `pagamento`; 1 cartão = grupo de 1, e o fluxo é o mesmo).
  - Cada cartão é autorizado sem captura. O 2º só vai para a Rede se o 1º não foi recusado.
  - Se uma parte é recusada, abandonada no banco ou dá erro, a autorização da outra é cancelada na Rede e nada é cobrado. O cancelamento que falha é refeito pela rotina (2, 4, 8… min), mesmo com o pedido ainda aguardando pagamento.
  - Só com as duas autorizadas o pedido passa pelo antifraude (uma análise só). Pago → as duas são capturadas; em análise → ficam seguras até a decisão.
- **3DS nos dois cartões:** o cliente vai ao banco do 1º; na volta, a página mostra "Confirmar no banco" para o 2º. O link do banco fica em `pagamento.url_autenticacao` até ser usado; não é dado do cartão. Se o 2º não for confirmado em 20 minutos, a cobrança é desfeita.
- **Antifraude:**
  - os dois cartões entram na rede de vínculos e na lista de bloqueio;
  - "titular diferente" vale se um dos dois não confere;
  - o −30 do 3DS só vale se os dois passaram pelo banco;
  - "mais de 2 cartões" continua contando os cartões tentados.
- **Limite de tentativas:** 5 cobranças por pedido (uma cobrança com 2 cartões conta como 1).
- **Estorno:** o estorno no cartão (pedido com estorno pendente ou troca) passa de um cartão para o outro, começando pelo último.
  - Se a Rede recusar no meio, a mensagem diz quanto já foi devolvido.
  - Correção junto: a reserva do valor do estorno agora é feita por cartão (antes, com 2 cartões capturados, marcaria os dois).
- **Painel:** cada cartão aparece com o próprio valor, em ordem.
- **Testes:**
  - unidade: divisão, situação da cobrança, cartão para o antifraude, chaves de vínculo;
  - integração contra a Rede falsa (8 testes): os dois aprovados, 2º recusado, 1º recusado, cancelamento que falha e é refeito pela rotina, 3DS nos dois, 2º não confirmado em 20 minutos, estorno passando de um cartão para o outro e validações.
  - A Rede falsa ganhou um modo por final do cartão, para recusar só um deles.
- **Teste prático (imagem de produção, Rede falsa, R$ 27,00 em R$ 10,00 + R$ 17,00):**
  - os dois aprovados → "Pedido confirmado!" e as duas capturadas;
  - 2º recusado → a mensagem aparece e a autorização do 1º é cancelada na Rede;
  - 3DS nos dois → banco do 1º, a volta oferece o 2º, depois "Pedido confirmado!";
  - estorno pendente pelo painel → R$ 10,00 + R$ 17,00 devolvidos e a auditoria "Estornou R$ 27,00…";
  - números e nome impresso não aparecem no banco nem no log;
  - dados apagados e o container voltou sem a Rede.
- **Fica para depois:** Pix + cartão e Pix + 2 cartões (com o Pix, Passo 18). TODO(confirmar) no sandbox: a Rede aceita duas autorizações do mesmo pedido com referências diferentes (`10234-1`, `10234-2`).

## 11/12/2026 · Loja no servidor sem botão de compra (LOJA_COMPRAS)

- **Pedido da NX:** ao subir no servidor (Easypanel), o site não pode expor nenhum botão de compra até a ShopBike liberar as vendas.
- **Como:** nova variável `LOJA_COMPRAS`. Vazia (padrão) = vitrine:
  - a página do produto não mostra quantidade, "Adicionar ao carrinho" nem "Comprar pelo WhatsApp";
  - o cabeçalho fica sem o carrinho, e o mini carrinho não é montado;
  - `/carrinho`, `/checkout`, `/pagar/...` e `/pedido/...` voltam para a home (`proxy.ts`);
  - as ações do servidor (adicionar ao carrinho, finalizar, pagar o link, pagar com cartão) recusam com "As compras pelo site ainda não estão abertas", mesmo chamadas direto.
- **Continua aparecendo:** preço, estoque, frete por CEP, "Avise-me", favoritos, WhatsApp flutuante, o quadro "Falar com vendedor" e o link do rodapé para a página "Como comprar" (texto institucional).
- **Junto:** o selo "Protótipo · dados fictícios / Ver painel" só aparece com `APP_AMBIENTE=local`. No servidor ele mostraria o caminho do painel.
- **Ligar:** `LOJA_COMPRAS=sim` no Environment do servidor, quando a ShopBike liberar e com a Rede (e depois o Pix) configurada. Regra em `src/modules/loja/compras.ts`, com teste.

## 11/12/2026 · Branch `main` e deploy automático no Easypanel

- **Branch:** o trabalho passa para a `main` (pedido da NX), que vira a branch padrão do GitHub. A `claude/dreamy-cannon-07i47i` fica como histórico.
- **Deploy automático:** a cada envio para a `main`, o GitHub Actions verifica tudo (lint, tipos, testes, imagem Docker). Só com tudo verde o passo "Implantar no Easypanel" chama o *Deployment Trigger* do serviço Compose.
  - A URL do trigger fica no segredo `EASYPANEL_DEPLOY_URL` do GitHub. Sem o segredo, o passo só avisa e não implanta.
  - Motivo: a documentação do Easypanel não garante o "Auto Deploy" em serviço Compose, e o auto deploy direto implantaria antes dos testes.
  - TODO(confirmar) no painel: o método aceito pela URL do trigger. O passo tenta POST e, se falhar, GET.
- **Porta do app:** o `docker-compose.yml` publica a 3000 só em `127.0.0.1`. No Easypanel o acesso é pelo domínio, com HTTPS; antes, `IP:3000` ficaria aberto sem HTTPS. No computador continua `localhost:3000`.
- **Backups no Easypanel:** `BACKUP_PASTA=/opt/shopbike/backups`, fora da pasta do código. O padrão `./backups` ficaria dentro do código, que o Easypanel pode refazer a cada deploy.
- Passo a passo em `docs/DEPLOY.md`, seção 3b.

## 11/12/2026 · App sem porta publicada no docker-compose.yml

- **O que aconteceu:** o primeiro deploy no Easypanel falhou com "Bind for 0.0.0.0:3000 failed: port is already allocated". A porta 3000 do servidor é do painel do próprio Easypanel.
- **Mudança:** o `docker-compose.yml` não publica mais a porta do app. Substitui a decisão anterior do mesmo dia (porta só em `127.0.0.1`).
  - No Easypanel e com o Caddy, o domínio chega ao app pela rede interna do Docker.
  - No computador, `docker-compose.local.yml` abre `localhost:3000`. Ele liga pelo `COMPOSE_FILE` do `.env`; as duas linhas estão no `.env.example`.
  - O Easypanel chama o Compose com `-f` explícito, então ignora o `COMPOSE_FILE`.

## 14/12/2026 · Servidor sem a senha da homologação (HOMOLOG_SENHA vazia)

- **Decisão do Mateus:** tirar o pop-up de usuário e senha do site no servidor (`shopbike.nxdigital.com.br`). O que importa agora é ninguém conseguir comprar.
- **O que continua protegendo:**
  - `LOJA_COMPRAS` vazia: sem botão de compra nem carrinho, rotas de compra voltam para a home e as ações do servidor recusam;
  - painel com login, senha e código do autenticador;
  - `LOJA_INDEXAVEL` vazia: o site pede aos buscadores para não indexar.
- **Efeito colateral aceito:** `/api/saude` mostra o alerta "Homologação sem senha" (não derruba a saúde).
- Para voltar a trancar: preencher `HOMOLOG_SENHA` na aba Ambiente e implantar.

## 14/12/2026 · Passo 18: Pix pela Rede (QR dinâmico e baixa automática)

- **Como funciona:**
  - a página do pedido com Pix pede o QR à Rede (`POST /v2/transactions`, `kind: "pix"`) e mostra o QR e o copia e cola;
  - abrir de novo a página reaproveita o QR que ainda vale;
  - o QR vence 2 minutos antes da reserva do pedido (30 min), para a consulta ver o pagamento antes de o pedido expirar;
  - QR vencido sem pagamento: o cliente gera outro, até 5 por pedido.
- **Baixa automática, sempre pela consulta na Rede:**
  - três caminhos levam à consulta: a página (a cada 4 s), o aviso da Rede (`/api/rede/pix`) e a rotina de cada minuto;
  - o aviso nunca vale sozinho: ele só diz qual cobrança mudou, e o resultado vem de `GET /v2/transactions/{tid}`. Assim um aviso falso não marca nada como pago, e o endereço do aviso fica fora da senha da homologação;
  - `REDE_PIX_AVISO_CHAVE` (opcional) confere um cabeçalho fixo, se a Rede oferecer.
- **Pago:** o pedido passa pelo antifraude (`confirmarPagamento`) e fica "Pago" ou "Em análise", como no cartão.
- **Pago fora do prazo** (pedido já expirado ou cancelado) **ou 2º Pix pago:** o pedido fica com estorno pendente e o histórico diz para devolver. O estoque não volta a ser reservado.
- **Tabela nova** `pagamento_pix` (migração 0032), separada do cartão: um QR por linha, com status, TID, copia e cola, vencimento e códigos da Rede. Nada do pagador vai para log.
- **Ligar:** `REDE_PIX=sim`, com a Rede configurada (`REDE_PV`, `REDE_TOKEN`). Sem isso, o pedido com Pix mostra "fale no WhatsApp". No servidor continua desligado, junto com `LOJA_COMPRAS`.
- **Fonte do formato:** o portal da Rede não abre para leitura automática. Os campos vieram do código aberto de outra integração que cita o manual. Testado só contra a Rede falsa.
- **TODO(confirmar) no sandbox da Rede:**
  - formato de `dateTimeExpiration` (hora de Brasília, sem fuso) e prazo mínimo e máximo do QR;
  - se a consulta devolve o CPF de quem pagou. O campo `pagador_documento` está pronto, mas o sinal do antifraude "Pix de outro CPF" ainda não pontua;
  - estorno do Pix pela API. Até lá, a devolução é feita no banco e marcada à mão;
  - como cadastrar o endereço do aviso (pela central da Rede).

## 14/12/2026 · Passo 19 (parte 2): Pix + cartão no mesmo pedido

- **Onde:** na página do pedido com cartão, a escolha passa a ser "1 cartão / 2 cartões / Pix + cartão". O cliente diz quanto vai no cartão; o resto vai no Pix.
- **Desligado por padrão** (`REDE_PIX_CARTAO=sim` liga, junto com `REDE_PIX=sim`). Motivo: o mesmo dos 2 cartões; as páginas institucionais não falam desse pagamento.
- **Ordem: cartão primeiro, Pix depois.**
  - O cartão é só autorizado, sem captura. Com ele autorizado, a página mostra "Cartão final X autorizado: R$ A. Falta pagar R$ B no Pix" e o QR do resto.
  - Pix pago → o pedido passa pelo antifraude (uma análise só) e o cartão é capturado. Em análise → o cartão fica autorizado até a decisão.
  - Pix não pago → o pedido expira e a autorização do cartão é cancelada: nada é cobrado.
  - Motivo da ordem: na ordem inversa, um cartão recusado deixaria um Pix já pago para devolver à mão (o estorno do Pix pela API ainda não está confirmado).
- **Prazo:** com o cartão autorizado, a reserva do pedido vai para pelo menos 20 minutos dali, para dar tempo de pagar o Pix (a autenticação no banco pode ter usado parte da reserva).
- **Regras da divisão** (`dividirPixECartao`, com teste): cartão e Pix com pelo menos R$ 10,00 cada; o cartão usa as parcelas do pedido, limitadas pela parcela mínima no valor dele.
- **Como fica no banco:** `pagamento.pix_centavos` diz quanto vai no Pix; `pagamento_pix.grupo` liga o QR à cobrança do cartão (migração 0033). O QR vencido pode ser gerado de novo (limite de 5 QR por pedido).
- **Pagamento a mais ou fora do prazo:** Pix pago com o cartão já cancelado (pedido expirado) ou 2º Pix pago → estorno pendente, como no Passo 18.
- **Recusa no antifraude com o Pix pago:** o pedido é cancelado, a autorização do cartão é cancelada na Rede e o Pix fica com estorno pendente.
- **"Estornar na Rede" no painel:**
  - pedido cancelado com Pix + cartão: o cartão volta pela Rede e o estorno continua pendente, com o aviso "falta devolver R$ X do Pix no banco";
  - **correção junto:** em pedido que continua valendo (estorno pendente por um 2º Pix, ou por uma autorização de cobrança que falhou e não foi cancelada), o botão só desfaz autorizações de cobranças que falharam. Antes, ele também devolveria o cartão que pagou o pedido.
- **TODO(confirmar) com a ShopBike:** a parte do Pix ganha o desconto à vista? Hoje não: o total é o do pedido no cartão.
- **TODO(confirmar) no sandbox:** os mesmos do Passo 18 (Pix) e dos 2 cartões; além disso, se a autorização sem captura continua válida pelo tempo do Pix (até ~40 min).
- **Fica para depois:** Pix + 2 cartões; botão para o cliente desistir do Pix + cartão no meio (hoje a autorização é desfeita quando o pedido expira).
- **Testes:**
  - unidade: divisão e chave liga/desliga;
  - integração contra a Rede falsa (7 testes): caminho completo, cartão recusado, Pix não pago com o pedido expirando, revisão do antifraude e recusa, estorno pelo painel com o Pix pendente, 2º Pix pago sem devolver o cartão, validações.
- **Teste prático (imagem de produção, Rede falsa, R$ 27,00 em R$ 10,00 no cartão + R$ 17,00 no Pix):**
  - cartão autorizado sem captura, QR de R$ 17,00 na tela, pago no banco falso → "Pedido confirmado!" e o cartão capturado;
  - cartão recusado → mensagem e nenhum QR;
  - no celular, a opção é escolhida pelo teclado;
  - número e nome impresso não aparecem no banco nem no log;
  - dados apagados, produto de volta a rascunho e o app voltou sem a Rede.

## 14/12/2026 · Passo 19 (parte 3): Pix + 2 cartões

- **Onde:** 4ª opção na página do pedido com cartão: "Pix + 2 cartões". O cliente diz quanto vai em cada cartão; o resto vai no Pix. A tela começa com um terço em cada parte.
- **Ligar:** precisa das duas chaves, `REDE_DOIS_CARTOES=sim` e `REDE_PIX_CARTAO=sim` (com `REDE_PIX=sim`). Sem uma delas, a opção não aparece e a ação recusa.
- **Regras da divisão** (`dividirPixEDoisCartoes`, com teste): as três partes com pelo menos R$ 10,00 (pedido de pelo menos R$ 30,00); cada cartão com as parcelas que cabem no valor dele.
- **Como cobra:** junta as duas regras que já existiam.
  - Os dois cartões são autorizados como nos 2 cartões: se um falha, o outro é cancelado e nada é cobrado; com 3DS nos dois, a volta do 1º banco oferece o 2º.
  - Só com os dois autorizados aparece o QR do resto ("Cartões finais 0007 e 1111 autorizados: R$ 20,00. Falta pagar R$ 16,00 no Pix").
  - Pix pago → um antifraude e as duas capturas. Pix não pago → o pedido expira e as duas autorizações são canceladas.
- **Banco:** nada novo. As duas linhas de `pagamento` levam o mesmo `pix_centavos`, e o QR leva o grupo da cobrança.
- **Testes:**
  - unidade: a divisão em três;
  - integração contra a Rede falsa (5 testes): caminho completo, 2º cartão recusado, 3DS nos dois com o QR só depois do 2º banco, Pix não pago cancelando as duas autorizações, validações e chaves.
- **Teste prático (imagem de produção, Rede falsa, R$ 36,00 em R$ 10,00 + R$ 10,00 + R$ 16,00 no Pix):**
  - os dois aprovados → QR de R$ 16,00, pago → "Pedido confirmado!" e os dois capturados;
  - 3DS nos dois → banco do 1º, banco do 2º, QR, pago → confirmado;
  - no celular, as quatro opções em duas linhas;
  - dados apagados, produto de volta a rascunho e o app voltou sem a Rede.
- **Com isso o Passo 19 fica completo** contra a Rede falsa. Continua desligado; antes de ligar, ajustar as páginas institucionais. Os TODO(confirmar) do sandbox continuam os das partes 1 e 2.

## 14/12/2026 · Passo 22 (parte 1): expedição real, sem a API dos Correios

- **Onde:** Pedidos → Expedição. O quadro deixa o protótipo e lê os pedidos do banco. Permissão "Expedição e etiquetas"; toda ação vai para o histórico do pedido e para a auditoria.
- **Fluxo** (ESPECIFICACAO §5.9), uma coluna por etapa:
  - **Separar:** pago e aprovado no antifraude → "Marcar separado" (vira Em separação);
  - **Aguardando NF:** "Informar nota fiscal" (número digitado; vira Faturado). Com o envio à Bruning ligado, o Faturado chega sozinho, como já era;
  - **Etiqueta:** imprimir ou baixar a etiqueta. Imprimir passa para Pronto;
  - **Pronto:** "Despachar" pede quem leva e o código de rastreio (Correios: formato AB123456789BR) ou a minuta da transportadora (vira Enviado);
  - **Enviado:** fica 7 dias no quadro; "Marcar entregue" (vira Entregue).
  - **Retirada na loja:** sem etiqueta nem despacho: nota → "Pronto para retirada" → "Entregue ao titular".
- **Arrastar** o card para a coluna seguinte faz a mesma ação; as que pedem dados (nota, despacho) abrem a ficha com o campo pronto. Não dá para voltar etapa. Tudo também funciona pelo teclado (Enter abre a ficha).
- **Banco:** tabela `envio` (migração 0034): NF digitada, transportadora, código e as datas de separado, pronto, enviado e entregue.
- **O cliente vê** na página do pedido: quem leva, o código e o link "Rastrear nos Correios"; na retirada, "Seu pedido está pronto para retirar".
- **Antifraude:** se um dado entra na lista de bloqueio depois do pagamento, o pedido fica **retido** no quadro (não anda, sem etiqueta). Quem tem a permissão da fila do antifraude libera na ficha, com motivo (grava a decisão "aprovar" e a auditoria). Um bloqueio novo depois disso retém de novo.
- **Etiqueta:** continua a de conferência (10 × 15 cm), agora com os dados do banco: NF, endereço, telefone e o código quando já houver. A oficial, com código de barras, vem com a API dos Correios.
- **Saíram do quadro** os botões que eram só simulação: "Lista de separação" e "Gerar PLP Correios" (voltam com os Correios).
- **Junto:** as gavetas do painel fecham com Esc (só a do topo, e não com o foco num campo, para não perder o que foi digitado).
- **TODO(confirmar) com a ShopBike:**
  - quem emite a NF e digita o número enquanto o envio à Bruning está desligado;
  - "pagar na retirada": o pedido só entra no quadro depois de pago no balcão; a loja quer separar antes?
  - o que fazer com um pedido pago retido que é fraude: hoje o antifraude só libera; cancelar e devolver um pedido pago continua manual.
- **Fica para depois:**
  - API dos Correios: etiqueta oficial, PLP e rastreio automático (marca Entregue sozinho);
  - aviso ao cliente no envio (e-mail e WhatsApp, Passo 24).
- **Testes:**
  - unidade: etapas, ações por status, retirada, retido, NF e código de rastreio;
  - integração (4 testes): caminho completo com rastreio e o que o cliente vê, retirada, retido e liberação, pedido sem pagar fora do quadro.
- **Teste prático (imagem de produção, compras ligadas só no computador):**
  - pedido com entrega: separado, NF com letra recusada, NF 12345, etiqueta em PDF, código errado recusado, despachado com AB123456789BR, cliente vendo o rastreio, entregue;
  - pedido com retirada: NF pela ficha aberta pelo teclado, pronto para retirada, cliente vendo "pronto para retirar", entregue ao titular;
  - auditoria com cada ação; celular;
  - dados apagados, forma de frete de teste removida, produto de volta a rascunho e o app voltou sem compras. O estoque do item ficou no valor que a leitura da Bruning gravou (as vendas de teste nunca foram para lá).

## 14/12/2026 · Passo 24 (parte 1): avisos ao cliente por e-mail e recuperação de vendas

O Passo 24 foi dividido: os e-mails (esta parte, o SMTP já funciona) e o WhatsApp da NX (depois dos templates aprovados na Meta, usando os mesmos eventos).

- **Avisos por e-mail** (ESPECIFICACAO §5.14), mandados por uma rotina a cada minuto (sem SMTP não faz nada):
  - **pagamento aprovado:** pago e aprovado no antifraude (pedido em análise só recebe quando for aprovado). Não vale para "pagar na retirada", que é pago no balcão;
  - **lembrete do Pix:** 10 min depois de gerar o Pix, se ainda não foi pago e faltam 5 min ou mais para vencer (o pedido vence em 30 min). No Pix + cartão, avisa que o cartão só é cobrado quando o Pix for pago;
  - **pedido cancelado sem pagamento:** quando a rotina cancela por prazo (cancelamento da equipe ou do antifraude não manda);
  - **reserva para pagar na retirada:** logo depois do pedido, com o prazo da reserva;
  - **pronto para retirada** e **pedido enviado** (com transportadora, código de rastreio, prazo e NF): saem das ações da Expedição (Passo 22);
  - **carrinho abandonado:** ver abaixo.
- **Cada aviso sai uma vez** (tabela `notificacao`, migração 0035, chave única por pedido e aviso) e **só para o que aconteceu nas últimas 24 h**. Ligar um aviso ou subir uma versão não manda e-mail de pedido antigo nem de pedido migrado.
- **Falha no envio:** grava o erro sem o endereço, tenta de novo depois de 5 min, até 3 vezes. A rotina para no primeiro erro (SMTP com problema) e continua na volta seguinte.
- **LGPD:** a tabela não guarda e-mail nem texto. O destino sai do pedido ou do cliente na hora do envio, e o log e o painel mostram só o número do pedido. A trava da homologação continua: fora da produção, só recebem os endereços de `EMAIL_PERMITIDOS`. Os outros ficam como "Retido (homologação)".
- **Carrinho abandonado só para cliente logado que aceitou ofertas por e-mail** (o lembrete é marketing). O carrinho passa a guardar o cliente que mexeu nele logado (`carrinho.cliente_id`).
  - Sai 1 h depois da última mudança (até 24 h), com os itens que ainda estão à venda e com estoque, sem preço (o preço é conferido no carrinho).
  - Não sai se o cliente fez um pedido depois, e no máximo um lembrete a cada 7 dias por cliente.
  - O link `/carrinho/voltar/<id>` abre o mesmo carrinho em outro aparelho. Só vale para carrinho de cliente: o id é aleatório e não serve para abrir carrinho de visitante.
  - O rodapé diz como parar de receber (Minha conta › Meus dados).
  - Visitante que só digitou o e-mail no checkout não recebe: guardar o e-mail antes de o pedido existir, sem aceite, seria contato sem base na LGPD.
- **Painel:**
  - **Configurações › Notificações** deixa o protótipo: liga e desliga cada aviso por e-mail (permissão da tela, auditado), mostra a prévia do e-mail com dados fictícios e o log de envios do banco. A aba "Alertas internos" saiu até os alertas existirem;
  - **Marketing › Recuperação de vendas** deixa o protótipo: lembretes dos últimos 30 dias (Pix, pedido cancelado e carrinho, só o primeiro nome do cliente), recuperados e valor recuperado.
- **Recuperado** = pedido pago em até 7 dias depois do lembrete: no Pix, o próprio pedido; no pedido cancelado e no carrinho, um pedido do cliente feito depois do aviso (um pedido que já existia não conta).
- **Ficaram de fora desta parte:**
  - e-mail de "nota fiscal emitida": a nota vai no e-mail de envio, e um e-mail a mais logo antes do envio seria ruído;
  - "saiu para entrega": depende do rastreio dos Correios (Passo 22);
  - "troca atualizada": já sai desde o Passo 23;
  - textos editáveis no painel: entram junto com a escolha dos templates do WhatsApp;
  - alertas internos (novo pedido, em análise, integração parada, estoque baixo);
  - botão "refazer o pedido" no e-mail de cancelado.
- **TODO(confirmar) com a ShopBike:**
  - a espera do lembrete de carrinho (1 h) e o intervalo de 7 dias;
  - se querem o e-mail de nota emitida separado.
- **Testes:**
  - unidade: configuração, textos de cada aviso, lista de itens, horário de São Paulo e erro sem e-mail;
  - integração (8 testes): pagamento aprovado e enviado uma vez cada; Pix só depois de 10 min e não se estiver vencendo; cancelado por prazo sim e pela equipe não; pagar na retirada; falha com nova tentativa; aviso desligado e religado com auditoria; carrinho (aceite, espera, 7 dias, link); recuperação.
- **Teste prático (imagem de produção, compras ligadas só no computador; trava de e-mail fechando tudo, nenhum e-mail saiu):**
  - cliente logado pôs um item no carrinho (carrinho ficou ligado a ele) e, parado, gerou o lembrete;
  - 2 pedidos com Pix e 1 com pagar na retirada. A rotina de verdade gerou os 7 avisos: carrinho, lembrete do Pix, cancelado por prazo, reserva, pagamento aprovado, enviado com rastreio e pronto para retirada. O pedido pago no balcão não recebeu "pagamento aprovado";
  - painel: interruptores pelo mouse e pelo teclado, com auditoria; prévia de cada e-mail; log; celular;
  - o link do carrinho abriu o carrinho num navegador sem login; um id inventado não abre nada;
  - o teste mostrou que um pedido feito antes do aviso de cancelamento contava como recuperado. Corrigido e coberto por teste;
  - dados apagados, forma de frete de teste removida, produto de volta a rascunho e o app voltou sem compras.


## 15/12/2026 · Passo 24 (parte 2): alertas internos para a equipe

- **Quatro alertas** (ESPECIFICACAO §5.14, "notificações internas"), detectados por uma rotina a cada minuto a partir do estado do banco:
  - **novo pedido pago:** o pagamento foi aprovado (inclui link de pagamento e venda pela IA; não conta o "pagar na retirada", pago no balcão). Quem vê: "Ver pedidos";
  - **pedido em análise:** o antifraude segurou o pedido, com a nota. Quem vê: "Fila do antifraude";
  - **integração parada:** a leitura de produtos da Bruning ficou 3 intervalos sem funcionar (a mesma regra da tela Integrações; um alerta por parada), ou uma venda desistiu das tentativas automáticas de ir para a Bruning. Só com `BRUNING_TOKEN`. Quem vê: "Usuários e configurações";
  - **estoque baixo:** uma venda deixou a variação de um produto ativo com até N unidades à venda (padrão 2, editável). Olha só a variação vendida: avisar de todo o catálogo que já está zerado na Bruning seria ruído. Quem vê: "Editar produtos e fotos".
- **Tabela `alerta`** (migração 0036): chave única por acontecimento (nunca repete, mesmo com duas instâncias), título, texto, link do painel e a permissão de quem vê. **Sem dado pessoal do cliente:** número do pedido, valor, forma de pagamento e produto. Pedidos e vendas: só o que aconteceu nas últimas 24 h, para subir a versão não alertar o passado.
- **Sino do painel** deixa de ser exemplo: mostra os alertas dos últimos 7 dias que a permissão da pessoa libera, com o número de novos. Atualiza a cada minuto (com a aba aberta) e ao abrir. "Marcar todas como lidas" vale por pessoa (`usuario.alertas_lidos_em`). Cada alerta leva à tela certa (pedido, fila do antifraude, Integrações ou produto).
- **E-mail para a equipe:** vai para os usuários ativos com a permissão do alerta. Cada tipo liga e desliga em **Configurações › Notificações › Alertas internos** (auditado, com o limite do estoque baixo). Cada pessoa pode desligar para si em **Minha conta › Meus alertas** (`usuario.alertas_email`, auditado).
  - A decisão de mandar é tomada quando o alerta nasce: ligar depois não manda os antigos.
  - Falha: guarda o erro sem o endereço e tenta de novo depois de 5 min, até 3 vezes, sem repetir para quem já recebeu (`email_feitos`, ids dos usuários).
  - Sem SMTP, só o sino. A trava da homologação vale aqui também (`EMAIL_PERMITIDOS`).
- **Saiu o card de exemplo** "Meus alertas" de Minha conta, com o "resumo do dia às 18h" que nunca existiu. Se quiserem o resumo diário, entra depois.
- **TODO(confirmar) com a ShopBike:**
  - quais alertas vão por e-mail no começo (hoje: em análise e integração parada ligados; novo pedido e estoque baixo só no sino);
  - o limite do estoque baixo (2 unidades);
  - se querem os alertas também no WhatsApp da NX (precisa do número e da API, como o monitor do Passo 7).
- **Testes:**
  - unidade: configuração, textos sem dado pessoal, link do e-mail, regra da integração parada e o "há 5 min";
  - integração (5 testes): novo pedido uma vez e só no sino; em análise com e-mail para quem tem a fila (e não para quem não tem nem para quem desligou), sino e "marcar como lidas"; estoque baixo com limite e auditoria; Bruning parada uma vez por parada e nada sem token; e-mail que falha e a nova tentativa sem repetir.

## 15/12/2026 · Configurações sem demonstração

- **Aba Loja:** os **dados da loja** (nome, razão social, CNPJ, e-mail de atendimento, WhatsApp, Instagram, horário e endereço) e o **aviso no topo do checkout** passam a ser gravados (`configuracao`, chave "loja"; permissão "Usuários e configurações"; auditado com o que mudou). Validação na borda: CNPJ com dígito, WhatsApp com DDD, Instagram só o @.
  - Onde aparecem: o aviso, no checkout (vazio = nada); nome, CNPJ e contato, nos dados estruturados da página inicial (schema.org `BicycleStore`), para o Google.
  - Um valor salvo inválido volta ao padrão e não derruba a loja.
- **O resto mostra o estado real, sem botões de mentira.** O que liga compras, Google, e-mail, Rede, Pix, pagamento facilitado e rastreamento é variável de ambiente do servidor (decisão de segurança: segredo e chave de pagamento nunca no banco). A tela diz se está ligado, sem mostrar o valor, e manda falar com a NX para mudar:
  - Loja: compras pelo site, aparece no Google, e-mail do servidor;
  - Pagamentos: cartão (sandbox ou produção, 3DS, nome na fatura), parcelas e descontos lidos de Preços e parcelamento, Pix e pagamento facilitado;
  - SEO: quantos endereços antigos respondem 301 (produtos, categorias e Climba), os últimos que mudaram, robots e sitemap;
  - Rastreamento: GA4, GA4 pelo servidor, Meta Pixel e API de Conversões;
  - LGPD: os prazos de guarda que o código aplica e quantos pedidos de titular estão em aberto (a fila continua em Clientes).
- **Saíram:** "Loja em manutenção" (as compras fechadas por `LOJA_COMPRAS` já fazem esse papel na homologação; se quiserem manutenção na produção, entra depois), "Scripts personalizados" (script de terceiro no checkout pode ler o cartão: a loja não aceita), Mailbiz e MailChimp (não continuam, 10/12/2026), Search Console, Merchant, Bing e catálogo da Meta (fora desta versão), o "remetente" editável (vem do SMTP).
- **Testes:** unidade (limpeza e validação dos campos, leitura tolerante, formatação, dados estruturados); integração (salva, audita só o que mudou, recusa CNPJ inválido sem mexer no salvo, retrato sem segredos). Teste prático: erro do CNPJ, salvar pelo teclado, campos formatados, aviso no checkout, dados na página inicial, todas as abas; dados apagados depois.

## 15/12/2026 · Busca global do painel

- **Ctrl K (ou a lupa) acha pedidos, clientes e produtos**, no lugar dos atalhos fixos:
  - pedido pelo número (com ou sem #), nome ou e-mail do cliente, ou CPF/CNPJ;
  - cliente pelo nome, e-mail, CPF/CNPJ ou WhatsApp (os números só quando a busca é um número; cliente anonimizado não aparece);
  - produto pelo nome, código, código da Bruning, marca, SKU ou EAN.
- **Cada grupo só aparece para quem tem a permissão da tela** (Ver pedidos, Clientes, Editar produtos). Até 5 por grupo; Enter abre o primeiro. Sem texto, continuam os atalhos.
- Reaproveita as buscas das telas de Pedidos e Catálogo; a de clientes é uma consulta curta própria (a da tela calcula os segmentos de todos os clientes, pesada para cada tecla).
- Corrigida a lupa da busca, que aparecia gigante (o ícone perdia o tamanho padrão ao receber só a cor).
- **Testes:** integração (número com #, CPF formatado, SKU; grupos por permissão; busca curta não procura) e prático no navegador (Ctrl K, sem resultado, Enter abre o produto).

## 15/12/2026 · Exportação do catálogo e feeds do Google e da Meta

- **Importação e exportação deixa de ser demonstração na parte de exportar.** Cinco arquivos, só para quem tem "Editar produtos e fotos", e cada download fica na auditoria:
  - catálogo completo (CSV, uma linha por variação, todos os status: códigos da loja e da Bruning, EAN, preços, estoque, reservado, disponível, fotos, endereço);
  - links das fotos (o maior tamanho gerado de cada foto);
  - EANs repetidos (o SKU já é único no banco; EAN repetido faz o Google recusar o item).
  - feed do Google Shopping (XML) e catálogo da Meta (CSV), para baixar.
- **Feeds públicos** em `/feeds/google.xml` e `/feeds/meta.csv`, com cache de 1 hora. **Só respondem quando a loja estiver liberada para o Google (`LOJA_INDEXAVEL=sim`)**; antes disso dão 404, para não expor preços e estoque de uma loja que ainda não abriu.
- **Regras do feed** (as mesmas para os dois):
  - entra a variação ativa de produto ativo e à venda (sem "sob consulta"), **com foto e preço**; a tela mostra quantas ficaram de fora por falta de foto;
  - id = SKU, agrupadas pelo produto (item_group_id = endereço do produto);
  - "preço de" maior que o preço vira preço cheio + preço promocional;
  - EAN só vai se tiver 8, 12, 13 ou 14 dígitos; sem EAN válido, o Google recebe `identifier_exists = no` (EAN errado é pior que nenhum);
  - seminova vai como usada; categoria vai como a trilha ("Bicicletas > Mountain Bike").
- **Planilhas em CSV** (abre no Excel em português: ";", BOM, vírgula decimal), não XLSX: sem biblioteca nova e igual às outras exportações do painel. Texto que viraria fórmula no Excel entra com apóstrofo; no feed da Meta, lido por máquina, não.
- **Importar:** a tela agora diz como os dados entram de verdade (Bruning de hora em hora; fotos no cadastro do produto). A importação da planilha da Climba continua no Passo 12, à espera da exportação da Climba. Saíram o histórico e os números fictícios.
- **Testes:** unidade (aspas, fórmula, BOM, GTIN, promoção, sem foto fora, escape do XML) e integração (feed com foto, EAN e link; planilhas; EAN repetido); prático no navegador (5 downloads, feeds 404 com a loja fechada, auditoria).

## 15/12/2026 · Conteúdo sem demonstração

- **A tela Conteúdo vira a conferência das páginas institucionais**: as 22 páginas da loja antiga (Passo 28), cada uma com a situação real:
  - no ar (a loja mostra agora);
  - falta publicar (só no rascunho do editor);
  - fora do ar (publicada como rascunho, agendada para depois ou vencida);
  - não criada.
  Cada linha abre o editor visual já na página, ou a página na loja. Motivo: as páginas já são feitas no editor visual (Vitrine); um segundo editor de páginas só confundiria.
- **Loja e horários** mostra os dados de Configurações, aba Loja (endereço, horário, WhatsApp, e-mail), com o atalho para editar. Saiu o cadastro de lojas fictício.
- **Blog:** saiu da tela. O blog WordPress não continua (10/12/2026). TODO(confirmar): a ShopBike quer um blog na loja nova? Hoje não está no roteiro.
- **Formulários recebidos:** saiu da tela, porque o site não tem formulário de contato; o contato é pelo WhatsApp e pelo e-mail da página /contato. TODO(confirmar): a especificação cita "formulário de contato no painel"; se a ShopBike quiser o formulário (e o "trabalhe conosco"), ele entra com caixa de entrada aqui.
- **Testes:** unidade (as quatro situações e a chave para abrir o editor) e prático no navegador (22 páginas, Editar pelo teclado abre o editor na página).

## 15/12/2026 · Passo 24: textos dos e-mails editáveis

- **Em Notificações, cada aviso ao cliente ganha "Personalizar o texto":** assunto, título, texto do botão e uma "mensagem da loja" (até 600 caracteres, em parágrafos). Vazio = texto padrão; "Voltar ao padrão" limpa tudo.
- **Marcadores:** `{nome}` (primeiro nome) e `{numero}` (número do pedido; no carrinho fica vazio). Outro marcador fica como foi escrito.
- **O que não é editável, de propósito:** itens, valores, total, forma de entrega, prazo, código de rastreio, nota fiscal, validade do Pix, links e o rodapé (inclusive o texto de descadastro do carrinho, exigido pela LGPD). Motivo: a equipe não apaga sem querer uma informação do pedido, e o link do botão não pode ser trocado por outro endereço.
- **Segurança:** o texto passa pelo mesmo escape do molde do e-mail (não vira HTML); caracteres de controle saem; limites por campo (assunto 120, título 80, botão 40, mensagem 600), conferidos com Zod na ação e de novo ao ler.
- Mesma permissão de ligar e desligar o aviso ("Usuários e permissões"). **Auditoria** "notificacoes.texto" com os campos que mudaram, antes e depois. Desligar e religar um aviso não perde o texto.
- Os textos ficam na mesma configuração "notificacoes" (sem migração). O WhatsApp segue com os templates aprovados na Meta (texto fixo pela Meta, não editável aqui).
- **Testes:** unidade (padrão, marcadores, mensagem depois do automático, limpeza e limite, configuração antiga) e integração (texto no e-mail enviado, automático preservado, auditoria, liga/desliga mantém o texto, volta ao padrão); prático no navegador (salvar pelo Enter, prévia, recarregar, trocar de aviso, voltar ao padrão).

## 16/12/2026 · Categorias pelos grupos da Bruning

- **Catálogo › Categorias e marcas › Grupos da Bruning:** cada grupo/subgrupo da Bruning (ex.: Peças › Câmara de ar) é ligado uma vez a uma categoria da loja. Os produtos daquele grupo que ainda não têm categoria recebem na hora, e os que a Bruning trouxer depois também (no fim de cada sincronização).
- **Nunca troca a categoria de um produto que já tem uma.** Ligação do subgrupo vale mais; sem ela, vale a do grupo inteiro.
- **Sugestão pela loja antiga:** a tela sugere, para cada subgrupo, a categoria da Climba com o mesmo nome (sitemap já importado). "Criar e ligar as sugestões" cria a categoria e a mãe **com o mesmo endereço da loja antiga** (ex.: `/c/camara-de-ar`, `/c/outros-3`), então o 301 da virada acha a categoria sozinho. Categoria que já existe com aquele endereço é reaproveitada.
- **Medido na cópia local (dados reais, 16/12/2026):** 208 sugestões, 211 categorias criadas, 1.867 de 1.881 produtos com categoria em cerca de 2 s. Sobram 9 subgrupos sem par na loja antiga (14 produtos), ligados à mão pelo seletor da mesma tela.
- Nomes vêm do texto da Bruning em frase ("CÂMARA DE AR" → "Câmara de ar"); onde a Bruning escreve sem acento ("Cambio", "Espatula"), a equipe corrige o nome na aba Categorias (o endereço não muda).
- TODO(confirmar): grupos "Loja", "Oficina" e "Mão de obra" parecem itens de serviço ou de uso interno; a ShopBike diz se vendem no site (ficam em rascunho até alguém ativar).
- Tabela `categoria_bruning` (migração 0037). Auditoria: "categoria.bruning" (ligar/desligar) e "categoria.bruning_sugestoes" (em lote).
- **Testes:** unidade (nome, sugestão com sufixo e grupo certo, grupo inteiro, sem par) e integração (ligar aplica só a quem não tem, grupo inteiro, produto novo, sem duplicar, escolha manual mantida, sugestões criam mãe e filha, 301 da Climba acha a categoria); prático no navegador com os dados reais.

## 16/12/2026 · Peso e medidas padrão por categoria

- **Motivo:** a Bruning não manda o peso de nenhum produto (lido na API em 16/12/2026: peso vazio em todos; medidas em cerca de 80%). Sem peso, o frete usa 1 kg para tudo, o que erra muito em bicicleta e e-bike.
- **Catálogo › Categorias e marcas › Peso e medidas:** cada categoria pode ter peso (g) e caixa (altura × largura × comprimento, cm) padrão. O produto sem peso recebe o da sua categoria principal ou da mãe mais próxima que tiver um, e fica marcado como **estimado** (`produto.peso_estimado`).
- **Peso digitado manda:** quem digita o peso no cadastro tira a marca de estimado, e o padrão nunca mais troca esse peso. Mudar o padrão de uma categoria atualiza só os estimados. Medidas: o padrão preenche só as que estão vazias (as da Bruning ficam).
- **Quando aplica:** ao salvar um padrão, ao preencher as sugestões, ao ligar grupos da Bruning (produto que ganhou categoria) e ao salvar um produto.
- **Sugestões pelo nome da categoria** (pneu 800 g, capacete 500 g, mountain bike 16 kg, e-bike 25 kg…), em `catalogo/peso-categoria.ts`, aplicadas só com o botão "Preencher as sugestões" e só em categoria sem padrão. TODO(confirmar): são médias para começar; a ShopBike confere principalmente as de bicicleta e e-bike, que pesam mais no frete.
- **No cadastro do produto** o campo Peso mostra "Estimado pela categoria. Digite o peso real." enquanto o peso for o estimado.
- **Medido na cópia local (dados reais, 16/12/2026):** com as categorias pelos grupos, as sugestões deram peso estimado a 1.417 de 1.881 produtos (75%) em menos de 1 s; um padrão em "Peças" cobriu mais 246 (88%). Depois disso entraram mais sugestões para as categorias pequenas que sobraram (paralama, descanso, macaquinho…).
- Colunas novas em `categoria` (peso e caixa padrão) e `produto.peso_estimado` (migração 0038). Auditoria: "categoria.peso_padrao" (antes e depois) e "categoria.peso_sugerido" (em lote).
- **Testes:** unidade (sugestão por começo de palavra, "farol" não é "aro", padrão da mãe, validação do formulário) e integração (padrão da mãe, padrão da filha vence, só medida vazia é preenchida, salvar sem mexer mantém estimado, digitar torna real, padrão novo não troca peso real, auditoria); prático no navegador com os dados reais.

## 16/12/2026 · Edição em lote e fila "Prontos para ativar"

- **Catálogo › Produtos:** a barra de seleção ganhou **Categoria**, **Marca** e **Peso**, além de Ativar e Pausar. Cada um abre uma gaveta com um campo só.
  - **Categoria:** "Trocar" (vira a única, principal) ou "Adicionar" (entra junto; vira principal só se o produto não tinha nenhuma). Depois, o peso estimado é recalculado pela categoria nova.
  - **Marca:** escolhe uma ou "sem marca". A sincronização da Bruning não troca a marca de produto que já existe.
  - **Peso:** peso real (tira a marca de estimado); medida vazia não muda a do produto.
- **Selecionar todos do filtro:** marcando a página inteira aparece "Selecionar os N do filtro", e a ação vale para todos os produtos da busca, categoria, situação e aba, até 5.000 por vez (acima disso pede para filtrar mais). O servidor refaz a lista pelo filtro, não confia em ids da tela.
- **Aba "Prontos para ativar":** rascunhos que passam nas regras de publicação (preço ou sob consulta, categoria, variação ativa, descrição) **e têm estoque**. A regra em SQL é conferida no teste contra `problemasParaPublicar`, para não divergirem.
- **Ativar e pausar em lote agora rodam no banco de uma vez** (antes era produto por produto): 1.881 produtos em cerca de 0,3 s na cópia local.
- **Auditoria:** um registro por produto ("… (em lote)"), para aparecer no histórico de cada um (`registrarVarios`).
- **Medido na cópia local (dados reais, 16/12/2026):** só 1 rascunho estava pronto para ativar (os da Bruning chegam sem descrição); a fila cresce conforme a equipe completa o cadastro.
- **Testes:** unidade (texto do histórico e do aviso) e integração (fila igual à regra de publicação mais estoque, ativação em lote com recusados, trocar e adicionar categoria sem duplicar, marca, peso real com medida parcial, histórico, categoria inexistente); prático no navegador (filtro Pneu com 43 produtos, todos do filtro com 1.881, teclado na gaveta, erro de peso 0).

## 16/12/2026 · CI busca as imagens por espelho

- **Motivo:** desde 16/12/2026 o Docker Hub respondia "429 Too Many Requests" aos downloads anônimos do GitHub, e o CI falhava antes de rodar qualquer teste (3 vezes seguidas, sem relação com o código).
- O CI passa a baixar as **mesmas imagens oficiais** por espelho: Postgres e Node pelo ECR público da AWS (`public.ecr.aws/docker/library/...`), Meilisearch pelo `mirror.gcr.io`.
- O `Dockerfile` ganhou `ARG NODE_IMAGE=node:22-bookworm-slim`: o Easypanel continua usando o padrão (Docker Hub); só o CI passa o espelho. Nada muda na imagem de produção.

## 16/12/2026 · Ativar produtos na loja fica para o fim

- **Decisão da ShopBike:** a ativação dos produtos no site oficial fica para a etapa final. Descrição e o que faltar no cadastro serão trazidos da loja atual (Climba), nem que seja à mão, na hora de cadastrar.
- Por isso **não** vamos gerar descrições com IA agora. A fila "Prontos para ativar" e a edição em lote já ficam prontas para essa etapa.
- Hoje (cópia local): 1.880 de 1.881 produtos da Bruning chegam sem descrição; seguem em rascunho até lá.

## 16/12/2026 · Produtos da loja antiga: descrição e 301 exato

- **Motivo:** os produtos da Bruning chegam sem descrição (1.880 de 1.881) e nenhum dos 2.324 endereços antigos de produto estava ligado a um produto novo: na virada, todos cairiam no 302 provisório (busca), perdendo a posição no Google. A exportação da Climba, que traria o vínculo exato, ficou para depois.
- **Catálogo › Endereços da Climba › Ligar produtos da loja antiga:** o painel lê as páginas públicas de produto da loja atual (uma por segundo, em segundo plano, com o robots.txt permitindo) e guarda nome, marca, trilha de categorias, descrição (em texto, sem o rodapé padrão da loja nem o vídeo) e os endereços das fotos (tabela `conteudo_climba`, migração 0039).
- **Sugestão pelo nome:** a página só traz o código interno da Climba (sem EAN nem referência), então o par é sugerido pelo nome (palavras em comum, números valem mais, marca igual ajuda, "seminovo" de um lado só derruba). **Provável** = nota de 70% ou mais e 10 pontos à frente da segunda opção (com 60% apareciam enganos de cor e de modelo na amostra conferida); o resto a equipe escolhe (busca por nome ou código) ou marca "sem par".
- **Ao confirmar:** o endereço antigo passa a ir direto para o produto (301) e, se o produto não tem descrição, ganha a da loja antiga. **Descrição escrita nunca é trocada.** Várias cores da loja antiga podem cair no mesmo produto novo; só a primeira copia a descrição. "Desfazer" volta o endereço ao 302 (a descrição copiada fica).
- **Fotos:** só os endereços ficam guardados; a importação entra com o R2 (Cloudflare).
- Auditoria "produto.loja_antiga" em cada produto (aparece no histórico dele). Variável opcional `CLIMBA_LOJA_URL`.
- Coerente com a decisão de deixar a ativação para o fim: a leitura e a confirmação podem ser feitas a qualquer momento; nada vai para a loja sem alguém ativar o produto.
- **Testes:** unidade (leitura da página real em miniatura, texto, nome com enchimento, normalização, nota, provável) e integração (leitura com 404, sugestão, 301 depois de ligar, descrição só onde falta e uma vez por produto, histórico, desfazer, sem par, confirmar prováveis).
- **Medido com os dados reais (cópia local, 16 e 17/12/2026):** as 2.324 páginas lidas em cerca de 55 min, nenhuma com erro (2.305 com descrição, 2.298 com fotos). Confirmar as prováveis ligou **1.051 endereços** e deu descrição a **1.006 produtos** (53% do catálogo) em poucos segundos; sobram 1.272 páginas para escolher ou marcar sem par (boa parte são produtos que a Climba tem e a Bruning não manda). Recalcular as sugestões leva cerca de 1 min.
- Também é provável o **nome com exatamente as mesmas palavras** quando nenhum outro produto tem o nome igual: a outra cor do mesmo modelo fica perto na nota, mas não é igual.
- **O 301 só vale para produto ativo** (regra que já existia): produto em rascunho continua com o 302 para a busca. Quando a equipe ativar os produtos no fim, os endereços ligados passam a 301 sozinhos.
- Os dados da cópia local foram restaurados depois do teste: no servidor, a leitura é feita pelo botão, quando a equipe quiser.

## 17/12/2026 · Integração Bruning ajustada às respostas da Bruning

- **Motivo:** a Bruning respondeu o questionário (resumo em `docs/bruning/INTEGRACAO.md`, "Respostas da Bruning"). Várias suposições do código estavam erradas. O envio continua **desligado** (`BRUNING_ENVIAR_PEDIDOS` vazio) até o primeiro envio de teste combinado.
- **Desconto dentro dos itens:** o POST não aceita valor de desconto (`vlr_desc_acresc_geral` saiu). Cada preço unitário cai na mesma proporção; a soma dos itens fecha no centavo com o valor pago sem o frete (centavo do arredondamento num item de quantidade 1; se não houver, a linha é dividida em duas). `sub_total` = soma dos itens, `total_liquido` = `sub_total` + frete. Teste com 500 pedidos aleatórios: sempre fecha, nenhum preço acima do original.
- **Vendedor 80** ("SITE") por padrão; **`id_origem` não vai mais** (`BRUNING_ID_ORIGEM` removida).
- **Forma de pagamento pelo nome do JOB:** cartão "CARTÃO DE CREDITO SITE"; Pix "PIX E DEPÓSITO BANCÁRIO" por padrão, trocável em `BRUNING_FORMA_PIX` (a outra opção é "PIX (MERCADO PAGO) SITE"). TODO(confirmar) com a ShopBike. Pix vai sempre com 1 parcela.
- **Entrega sempre na `obs`** ("ENTREGA: rua, número, bairro, cidade/UF, CEP"; quem recebe, se for outra pessoa). Frete em `outros_valores` como número, como no exemplo da Bruning.
- **Estoque:** a Bruning só baixa ao **finalizar** a venda (EMITIDA). Antes, a loja parava de descontar assim que a venda era enviada; agora desconta também as enviadas e ainda não finalizadas (senão, entre o envio e a finalização, a loja mostraria a peça vendida como disponível).
- **EMITIDA = venda finalizada no JOB**, não NF-e autorizada: os textos do painel passam a "Finalizada na Bruning" / "aguardando finalizar". O pedido continua indo para "Faturado".
- **Tabela de preço:** nova opção `BRUNING_TABELA_PRECO=2ou1` (o preço 2 quando tiver valor, senão o 1), que é o que a Climba pratica segundo a Bruning. O padrão continua `1` até a ShopBike decidir. TODO(confirmar).
  - **Medido em 17/12/2026 (dados reais, só leitura):** dos 2.033 itens com estoque, 860 têm preço 2 diferente do 1 (857 menores; mediana 37,6% abaixo). Em 18 produtos conferidos na loja atual, o preço mostrado bateu em todos com a regra "2ou1" (nos 5 em que os preços diferem, a loja mostra o 2). Com o padrão `1`, esses itens subiriam de preço na virada.
- **Falta a ShopBike decidir:** tabela de preço, qual Pix, se o "vendedor padrão" do JOB vira 80 (também afeta os pedidos do Mercado Livre) e o dia do primeiro envio de teste (`id_venda_site` "999000001", obs "TESTE DE INTEGRAÇÃO - NÃO FINALIZAR", cancelado no JOB depois).

## 17/12/2026 · Botão de venda de teste da Bruning

- **Motivo:** a Bruning não tem ambiente de teste e combinou um primeiro envio controlado (número "999000001", produto barato de verdade, cliente de teste, obs "TESTE DE INTEGRAÇÃO - NÃO FINALIZAR", depois cancelado no JOB). A ShopBike pediu um botão para fazer isso pelo painel.
- **Tela Integrações › Venda de teste da Bruning** (perfil "usuarios"): Conferir (monta sem enviar, com a mesma função das vendas reais), Enviar (só com a caixa "Combinei este envio com a Bruning" marcada) e Consultar situação.
- Número só na faixa 999.000.000 a 999.999.999, para nunca colidir com pedido real. Antes de enviar, consulta o número na Bruning e recusa se já existir (nunca reenviar o mesmo número).
- Não depende de `BRUNING_ENVIAR_PEDIDOS` (que continua desligado): o envio de pedidos reais segue parado até a ShopBike decidir.
- Auditoria `integracao.venda_teste` (número e código do item); o log da integração não leva dados do cliente.
- **Testes:** unidade (formato da venda de teste, faixa, sem preço) e integração com a Bruning falsa (conferir não envia, envia uma vez, recusa o mesmo número, consulta, auditoria, nada do cliente no log); prático no navegador da cópia local **sem clicar em Enviar** (a cópia local usa o token real): validações, prévia, botão travado até a confirmação, consulta (a 999000001 não existe na Bruning).

## 17/12/2026 · Nomes dos produtos em caixa normal

- **Motivo:** 1.678 dos 1.885 produtos da Bruning têm o nome todo em maiúsculas ("PNEU 29X2.2 KENDA REGIO K1256 PRETO"), o que pesa na vitrine e no Google. O cadastro na Bruning não muda.
- **Catálogo › Produtos › seleção › Nomes:** prévia (quantos mudam e exemplos "antes → depois") e **Aplicar**. Só muda nome inteiro em maiúsculas: nome que alguém já escreveu nunca é tocado. O endereço (slug) não muda. Um registro por produto no histórico.
- **Regra (pura, com teste, `catalogo/nome.ts`):** cada palavra com inicial maiúscula; "de, da, do, com, sem, para, e…" minúsculas no meio; siglas conhecidas (MTB, BMX, SRAM, LED…) e palavras sem vogal (KMC, TSW, GBK) em maiúsculas; código com número fica como está (CN-HG53-9, 9V, 36F), só a unidade fica minúscula (60mm, 700ml, 29x2.2); "C/" e "P/" viram "c/" e "p/"; tamanho sozinho (P, M, G) fica maiúsculo; acentos das palavras mais comuns (Alumínio, Câmbio, Guidão, Mão, Revisão…). Abreviações (Sup, Diant, Mov) não são expandidas: o gênero da palavra varia.
- **Loja antiga primeiro:** ao ligar um produto à página da loja antiga, o **nome de lá** entra junto com a descrição, se o produto ainda tem o nome da Bruning em maiúsculas (a primeira página ligada vale). Como lá cada cor era um produto, o nome perde a cor e o tamanho do fim quando o produto novo tem várias variações ("Camisa Furbo Euro Essence Cacau" → "Camisa Furbo Euro Essence"). Por isso a ordem recomendada é ligar a loja antiga e depois usar **Nomes** nos que sobrarem.
- **Medido na cópia local (dados reais):** prévia em 0,1 s; 1.678 nomes aplicados em 2,4 s; nenhum endereço mudou. Cópia restaurada depois do teste.

## 17/12/2026 · "De" riscado não vem da Bruning

- **Conferido na loja atual (páginas públicas) contra a API da Bruning:** o "De R$ X por R$ Y" da Climba não é o preço 1 da Bruning (ex.: "De R$ 169 por R$ 139" com preço 1 de R$ 299; "De R$ 59,90" com só R$ 49,90 na Bruning). O "De" é digitado à mão na Climba.
- Por isso a loja nova **não** usa o preço 1 como "De" automático. O "Por" segue a decisão da tabela de preço; o "De" é o campo "preço de" do produto, que a equipe preenche onde quiser.
- `TODO(confirmar)` fechados com as respostas da Bruning: `grade_agrupa` é o código da grade; a nota fiscal é sempre digitada pela equipe (a API não devolve NF-e), mesmo com o envio de vendas ligado.

## 17/12/2026 · Nome da loja antiga conferido com dados reais

- **Teste só de leitura** com 60 páginas da loja atual e a lista da Bruning: 28 acharam o produto pela regra de "provável"; em 6 o produto novo tem várias cores/tamanhos.
- Dois acertos depois do teste: (1) cores ligadas por "e" saem juntas ("… Supreme Branca e Laranja" → "… Supreme"; antes sobrava "Branca e"); (2) a loja antiga também tem nomes descuidados ("Meia nomad apex cinza", "Suspensao", "Mao de Obra", "Tubo Com 10"): o nome de lá passa por um acerto leve (inicial maiúscula em palavra toda minúscula, acento das palavras comuns, palavra curta minúscula no meio). Sigla, caixa mista e número ficam como estão (GTS, X-Time, CL566R, 9-10v).
- **Loja antiga, aba Para escolher (22/12/2026):** a equipe conferiu as sugestões no servidor (as prováveis por amostra de 20 e as bicicletas da aba Para escolher, todas certas) e pediu um botão para confirmar o resto de uma vez. Criado **Confirmar as N sugestões** na aba Para escolher: liga as que têm sugestão, só as da busca quando houver busca, com confirmação antes; desfaz uma a uma em Ligadas. Motivo: muitas ficam "Talvez · 100%" porque o mesmo nome aparece em mais de um candidato (a folga para o segundo some), não por nota baixa. A busca do "Escolher outro" passou a achar as palavras em qualquer ordem. As 226 páginas com erro são produtos que a Climba já tirou do ar (404).
