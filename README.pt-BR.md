# Streamerz Web

Site público, catálogo de overlays e backend de contas do Streamerz.

- **Site público (não precisa de backend):** a página inicial, os downloads do app, os guias de instalação, overlays e automação e todos os overlays oficiais funcionam com `PILOT_ENABLED=false` e sem nenhuma credencial.
- **Banco de dados local de verdade (`npm run db:start`):** sobe a pilha oficial da CLI do Supabase no Docker (PostgreSQL 17, GoTrue Auth, PostgREST, Kong, Supabase Studio em `:54323` e Mailpit em `:54324`), roda as migrações SQL com data de `supabase/migrations/` com Row Level Security de verdade e cria os usuários de teste de `supabase/seed.sql`.
- **Arquitetura de produção:** saída estática do Astro em `dist/` + Cloudflare Worker (`service/worker.mjs`) + Supabase Auth e PostgreSQL hospedados (esquema `private` fora do PostgREST + RPCs `security invoker`). Veja as regras de engenharia em [AGENTS.md](AGENTS.md) e o roteiro de lançamento em [PLAN.md](PLAN.md).

## Rodar localmente

Precisa do Node 22.23.4 ou mais novo (e do Docker para o Supabase local):

```sh
npm ci
npm run db:start   # Real Postgres 17 + GoTrue + PostgREST + Mailpit + Studio
npm run dev        # Worker API (:18787) + Astro HMR (:4321) wired to local Supabase
```

Com o Supabase local rodando:
- **App:** `http://127.0.0.1:4321`
- **Contas de desenvolvedor:** `http://127.0.0.1:4321/dev/` deixa você escolher uma conta local já criada e entrar com um código do Mailpit.
- **Caixa de entrada do Mailpit (códigos OTP de verdade):** `http://127.0.0.1:54324` (e-mails criados: `alice@streamerz.local`, `bob@streamerz.local`, `studio@streamerz.local`)
- **Supabase Studio:** `http://127.0.0.1:54323`

Sem o Docker rodando, `npm run dev` continua funcionando no modo só estático (`PILOT_ENABLED=false`), ou você pode copiar `.dev.vars.example` para `.dev.vars` e apontar para um projeto Supabase de homologação hospedado. Para rodar no runtime local completo do Cloudflare Wrangler sobre o `dist/` compilado, execute `npm run dev:edge`.

## Testes e verificação

| Comando | O que roda |
| --- | --- |
| `npm test` | Testes rápidos de unidade, contrato do Worker, ZIP `.streamerz`, lint de textos e ícones e testes de RLS em SQL com PGlite |
| `npm run test:db` | Suíte pgTAP num PostgreSQL 17 de verdade (`supabase/tests/rls_and_rpc.sql`) |
| `npm run test:integration` | Suíte de integração com HTTP de verdade -> Worker -> OTP via GoTrue + Mailpit -> PostgREST -> Postgres 17 |
| `npm run test:e2e:supabase` | E2E num navegador de verdade com Playwright, entrando com e-mails OTP do Mailpit |
| `npm run test:browser` | E2E com Playwright contra `wrangler dev --local` (375px e 1280px, claro e escuro, sem JS) |
| `npm run supabase:check` | Auditoria de segurança e de exposição do PostgREST, sem alterar nada, num Supabase local ou hospedado |
| `npm run check` | Roda todas as verificações rápidas, além de `test:db`, `supabase:check`, `test:integration` e `test:e2e:supabase` quando o Supabase local está rodando |

## Configuração do Supabase hospedado

1. Crie ou vincule o projeto Supabase e execute `npm run db:push`. Deixe os **Exposed schemas** da Data API limitados a `public`.
2. Em **Authentication → URL Configuration**, defina **Site URL** como `https://streamerz.app`. Adicione exatamente estas URLs de redirecionamento:
   - `https://streamerz.app/account/`
   - `https://streamerz.app/pilot/`

   Dê a um projeto de homologação as próprias URLs. Evite redirecionamentos com curinga para prévias do Worker. Se o host antigo do Worker ainda serve páginas de login, mantenha os redirecionamentos exatos que já existem durante a migração.
3. Para qualquer pessoa poder criar uma conta, deixe **Allow new users to sign up** ligado no Supabase e defina `PILOT_OPEN_SIGNUPS=true` no Worker. Para acesso só por convite, desligue os cadastros no Supabase e deixe `PILOT_OPEN_SIGNUPS=false`. Quem aplica a regra de cadastro é o Supabase; a variável do Worker só muda o formulário de login. Instale os modelos de e-mail de código hospedados de [supabase/templates](supabase/templates/) em **Authentication → Email Templates**. O `supabase/config.toml` local é para desenvolvimento, onde `npm run dev` abre os cadastros a menos que `PILOT_OPEN_SIGNUPS` esteja definido.
4. Execute a [auditoria do Supabase](dev/supabase-check.mjs) hospedado, que não altera nada, antes de ativar as contas:
   ```sh
   SUPABASE_URL=https://example.supabase.co \
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
   WORKER_URL=https://streamerz.app \
   npm run supabase:check
   ```
5. Nas configurações do Worker, defina `PILOT_ENABLED=true`, `PILOT_CONTACT=support@streamerz.app`, `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`. Publique o código pelo fluxo de pull request da branch `main` protegida.

### Ativar o login com o Google

1. No [Google Cloud](https://console.cloud.google.com/), crie ou escolha um projeto. Abra **Google Auth Platform → Branding**, preencha o nome do app (Streamerz), o e-mail de suporte, o logo e os links para `https://streamerz.app/privacy/` e `https://streamerz.app/terms/`, e adicione `streamerz.app` em **Authorized domains**.
2. Em **Audience**, escolha **External**. Enquanto está em **Testing**, só os usuários de teste listados ali conseguem entrar; selecione **Publish app** para abrir a todos. O login pede só `openid`, `email` e `profile`, que não exigem verificação do Google.
3. Em **Data Access**, adicione os escopos `openid`, `.../auth/userinfo.email` e `.../auth/userinfo.profile`.
4. Em **Clients**, crie um cliente OAuth do tipo **Web application**:
   - **Authorized JavaScript origins:** `https://streamerz.app`
   - **Authorized redirect URIs:** o callback mostrado no Supabase em **Authentication → Sign In / Providers → Google**, `https://<ref>.supabase.co/auth/v1/callback`

   Copie o ID e o segredo do cliente.
5. No Supabase, em **Authentication → Sign In / Providers → Google**, ligue e cole o ID e o segredo do cliente. Deixe **Skip nonce checks** desligado.
6. Defina `PILOT_GOOGLE_ENABLED=true` nas variáveis do Worker e publique. Teste o login com o Google, o login por e-mail e a aprovação de dispositivo em `https://streamerz.app/account/`. O botão só aparece no site canônico e em origens locais.

Para testar localmente, adicione `http://127.0.0.1:54321/auth/v1/callback` aos URIs de redirecionamento do mesmo cliente (ou crie um segundo cliente) e então:

```sh
cat > supabase/.env <<'ENV'
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=<client id>
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=<client secret>
ENV
```

Defina `enabled = true` em `[auth.external.google]` no `supabase/config.toml` sem fazer commit disso, execute `npm run db:stop && npm run db:start` e reinicie o `npm run dev`. Ele mostra o botão do Google quando o provedor local está ligado. O `supabase/.env` é ignorado pelo Git. [Login com o Google no Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

As fotos de perfil do Google aparecem no cabeçalho e na página da conta. O Streamerz mostra a imagem hospedada pelo Google e, se faltar, a inicial do e-mail, sem envio nem armazenamento de imagens.

### Suporte e e-mail de login

- **Suporte recebido.** Em **Compute → Email Service → Email Routing** na Cloudflare, verifique a caixa de destino e adicione uma regra de encaminhamento para `support@streamerz.app` se precisar. Confira a regra atual com `npx wrangler email routing rules list streamerz.app`. Isso encaminha o e-mail recebido para uma caixa que já existe. Se você também quiser responder como `support@streamerz.app`, configure esse remetente num provedor de e-mail ou serviço de caixa postal. [Cloudflare Email Routing](https://developers.cloudflare.com/email-service/get-started/route-emails/)
- **Códigos de login enviados.** Escolha um provedor de SMTP transacional e verifique o domínio do remetente no DNS da Cloudflare. No Supabase, em **Authentication → Emails → SMTP Settings**, ative o SMTP próprio, informe o host, a porta TLS e as credenciais, e defina o nome do remetente como `Streamerz` e o endereço como `signin@streamerz.app` ou outro que você controle. Confira a entrega com um convite de teste e um código de uso único. O Cloudflare Email Sending também é uma opção de SMTP depois que você cadastra o domínio remetente. Ele usa `smtp.mx.cloudflare.net:465` com TLS implícito e um token do Email Sending. [SMTP próprio no Supabase](https://supabase.com/docs/guides/auth/auth-smtp), [SMTP da Cloudflare](https://developers.cloudflare.com/email-service/examples/email-sending/smtp/)

### Domínio do site e lançamento do app

`streamerz.app` é o site canônico. Mantenha o host antigo do Worker atendendo chamadas de API e arquivos de pacotes enquanto o app v1.11.0 estiver em uso. Atualize a origem padrão da nuvem no repositório do app antes de desligar o host antigo.

Os links do instalador e os rótulos de versão seguem o último lançamento estável do GitHub sem republicar o site. Se o GitHub estiver fora do ar, os links do instalador continuam disponíveis. Cada página tem uma URL única em todos os idiomas. O Worker serve o idioma do visitante pelo cookie `streamerz-language` (definido pelo menu de idioma do cabeçalho) ou, na falta dele, pelo `Accept-Language` do navegador; o `npm run dev` faz o mesmo com o `dev/language-plugin.mjs`. As páginas traduzidas são compiladas em `/pt-br/`. Esse endereço responde sozinho para os buscadores, e a pessoa que o abre continua em português nas URLs comuns. O tema segue o esquema de cores do navegador até o menu de tema substituí-lo.

Os guias vêm do Markdown do repositório do app (`src/lib/guides.js` os lista). A compilação baixa os documentos do último lançamento uma vez (em cache em `node_modules/.cache/streamerz-docs`; defina `STREAMERZ_DOCS_DIR=../streamerz` para usar um checkout local), publica cada documento listado e cada página de referência de gatilho e subação em `/guides/`, e usa o `NAME.pt-BR.md` quando o lançamento o tem (ou uma tradução guardada em `src/guides/`). No navegador, um guia busca o mesmo arquivo no GitHub quando há um lançamento mais novo.

### Piloto do app Streamerz

Execute `npm run db:start`, aplique as migrações locais novas com `npx supabase migration up --local` e inicie
o site com `DESKTOP_ENABLED=true npm run dev`. Teste com a caixa do Mailpit que vem junto ou execute
`npm run test:integration` e `npm run test:e2e:supabase`. Os testes se habilitam sozinhos e usam o projeto
Supabase local. A compilação de teste do app usa `STREAMERZ_CLOUD_ORIGIN=http://127.0.0.1:4321` em tempo de
compilação. Use a origem do site, incluindo a página da conta, para a aprovação no navegador.

Para homologação hospedada, aplique as migrações primeiro e guarde o segredo do Supabase no Worker como
`SUPABASE_SECRET_KEY`. Defina `DESKTOP_ENABLED=true` para a aprovação de dispositivos e os snapshots. Comece com
contas só por convite na mesma origem HTTPS da API do Worker. As credenciais de atualização e de acesso do app
são separadas da sessão do Supabase no navegador. Use a aba Devices do painel da conta para revogar uma
instalação. Defina `DESKTOP_BACKUP_WRITES_ENABLED=false` para pausar os envios do app mantendo os
snapshots existentes legíveis.

O primeiro formato de snapshot do app cobre tema, idioma e animações. Um POST do app envia o snapshot como
texto JSON em UTF-8 dentro de `payload`, com um UUID em `idempotency_key`. A restauração confere o
digest SHA-256 do servidor contra exatamente esses bytes. Snapshots antigos do navegador são listados à parte
e continuam disponíveis pelo painel da conta.

Use o [guia do piloto de pacotes protegidos](PACKS.md) para assinar e registrar um pacote privado liberado pelo criador.

### Ajudante de token OAuth da Kick

A Kick exige o `client_secret` do app tanto na troca do código de autorização PKCE quanto na renovação do token. O Worker oferece um ajudante sem estado (`POST /api/v1/kick/token` e `POST /api/v1/kick/refresh`) que acrescenta o segredo, valida as entradas e a resposta da Kick e devolve os tokens sem guardá-los nem registrá-los. Funciona sem login (nenhuma conta Streamerz é necessária), rejeita pedidos com o cabeçalho `Origin` de navegador e limita a taxa por IP com `KICK_EDGE_LIMIT`.

- `KICK_ENABLED`: defina `true` para ativar as duas rotas (padrão `false`, que devolve `404`).
- `KICK_CLIENT_ID`: o ID público do cliente do app OAuth da Kick.
- `KICK_CLIENT_SECRET`: o segredo confidencial do cliente OAuth da Kick (em produção, guarde com `npx wrangler secret put KICK_CLIENT_SECRET`).
- `KICK_REDIRECT_URIS`: lista exata de URIs de redirecionamento permitidas, separadas por vírgula (padrão `http://127.0.0.1:45563/callback`).

## Rotas da API

| Rota | Acesso | Para quê |
| --- | --- | --- |
| `GET /healthz` | Público | Prontidão do Worker e checagem da configuração |
| `GET /api/pilot` | Público | Estado do serviço de contas, se os cadastros estão abertos, contato e a configuração do Supabase para o navegador quando ativada |
| `GET /api/releases/latest` | Público | A tag do último lançamento estável do app, lida do GitHub |
| `GET /api/v1/capabilities` | Público | O que o app pode usar: contas, backups de configuração, seguidores da Kick e ajudantes de OAuth |
| `GET /api/marketplace` | Público | Navegar pelas publicações dos criadores (esconde as configurações pagas até serem liberadas) |
| `GET / PUT / DELETE /api/backup-interest` | Com login | Registrar ou retirar o interesse no beta de backup na nuvem |
| `GET / PUT /api/profile` | Com login | Ler ou mudar `@handle`, nome de exibição, biografia e a opção de criador |
| `GET /api/designs`, `PUT / DELETE /api/designs/:id` | Com login | Salvar, listar e apagar overlays (até 50); cada um é baixado como um arquivo `.streamerz` |
| `PUT / DELETE /api/designs/:id/grants` | Com login | Dar ou revogar acesso privado a um overlay por `@handle` ou UUID |
| `POST / DELETE /api/marketplace`, `POST /:id/claim`, `PUT / DELETE /:id/grants` | Com login | Publicar pacotes (até 25), resgatar pacotes grátis, liberar ou revogar desbloqueios de criador |
| `GET /api/entitlements` | Com login | Listar suas publicações e os pacotes desbloqueados |
| `GET / POST /api/backups`, `GET / DELETE /api/backups/:id` | Com login | Guardar backups JSON portáteis (até 100 KB, 5 espaços, bloqueia segredos) |
| `GET /api/connections`, `DELETE /api/connections/:provider` | Com login | Ver ou desconectar conexões OAuth gerenciadas de canais (`PUT` responde 501 até o OAuth de verdade existir) |
| `GET /api/devices`, `POST /api/devices/pair`, `DELETE /api/devices/:id` | Com login | Parear (até 20 ativos) e revogar uma a uma as instalações do app Streamerz |
| `POST /api/v1/desktop/pair/start`, `POST /api/v1/desktop/token` | PKCE ou refresh grant | Iniciar a aprovação de um dispositivo e trocar ou rotacionar as credenciais dele |
| `GET /api/v1/desktop/pair/:id`, `POST /api/v1/desktop/pair/:id/approve`, `POST /api/v1/desktop/pair/:id/deny` | Navegador com login | Ver e decidir um pedido de dispositivo pendente |
| `GET /api/v1/desktop/account`, `DELETE /api/v1/desktop/session` | Sessão do dispositivo | Ler a conta pareada ou sair neste dispositivo |
| `GET / POST /api/v1/desktop/backups`, `GET /api/v1/desktop/backups/:id` | Sessão do dispositivo | Listar, salvar e recuperar snapshots portáteis |
| `GET /api/v1/desktop/packs`, `GET /api/v1/desktop/packs/:id` | Sessão do dispositivo e liberação | Listar e buscar pacotes de app revisados e assinados, quando ativado |
| `POST /api/v1/kick/token`, `POST /api/v1/kick/refresh` | App (sem `Origin`) | Troca de código PKCE e renovação de token OAuth da Kick, sem estado, quando `KICK_ENABLED=true` |
| `POST /api/v1/streamlabs/token`, `/refresh`, `POST /api/v1/streamelements/token`, `/refresh` | App (sem `Origin`) | O mesmo ajudante para Streamlabs e StreamElements, cada um com seu próprio `_ENABLED` |
| `POST /api/v1/kick/events`, `GET /api/v1/desktop/kick/follows/:broadcaster` | Assinatura da Kick; sessão do dispositivo e recurso da conta | Receber o webhook de seguidores da Kick e repassá-lo ao app pareado quando `KICK_FOLLOWS_ENABLED=true` |
| `/api/v1/desktop/setup/...` | Sessão do dispositivo | Backups de configuração lacrados, quando ativados ([PLAN.md](PLAN.md#streamerz-1150-online-setup-backups)) |

## Conteúdo do app

Os guias e os downloads do instalador seguem o último lançamento do app. Os links para o README e a documentação de overlays são fixados nesse lançamento em `src/lib/release.js`. Os avisos ficam em [public/licenses](public/licenses/).

### Backups criptografados da configuração do app

Separados dos snapshots de preferências de 100 KB. O app lacra o manifesto e cada parte, então o
serviço vê só tamanhos, hashes, datas e categorias, e não consegue recuperar uma frase secreta perdida.
Fica desligado até a migração ser aplicada, um bucket R2 privado ser ligado como `SETUP_BACKUPS` e
`SETUP_BACKUP_ENABLED=true` ser definido. Os planos, limites, os passos para ligar e o custo estão em [PLAN.md](PLAN.md#streamerz-1150-online-setup-backups).
