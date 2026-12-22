# BuscaSite

Encontra negócios locais **sem site** (ou só com Instagram/Linktree/WhatsApp) para você oferecer criação de site.

É um **site estático** (pasta `public/`, publicado no GitHub Pages) que guarda os leads no **Supabase**, com **login só seu**.
Não existe servidor próprio e **nenhum segredo fica no código**.

## O que faz
- **Buscar (grátis):** estado + cidade + nicho → lista negócios sem site cadastrado, com telefone e Instagram quando existem (Overture Maps + OpenStreetMap).
- **Adicionar manualmente:** cole @, bio, link e telefone de uma loja. O app **não acessa o Instagram**; lê só o texto colado, extrai os contatos e diz se o link é um site de verdade ou só Linktree/WhatsApp/rede social.
- **Leads:** filtros, status (novo, sem contato, contatado, respondeu, fechado, descartado), notas, link de WhatsApp, mensagem-modelo e exportação CSV.

## Painel do gestor (`/painel/`)
Mostra o funil (chamados, respostas, recusas e fechados), as finanças (clientes, cobranças e mensalidades) e os gastos da empresa, com o mesmo login.
- **Banco:** rode `supabase/painel.sql` no SQL Editor, depois do `schema.sql`. Ele só acrescenta tabelas, com a mesma regra de acesso (cada usuário só vê o que é dele).
- **Datas:** o histórico de status começa quando esse SQL é rodado. Contatos anteriores entram nos totais, mas sem data.
- **Contas:** ficam em `public/painel/js/calculos.js` e na função `painel_funil`, com testes em `test/painel.test.js`.
- Nenhum cliente ou valor fica no código: tudo está no Supabase.

## Como funciona a busca
Escolha **estado, cidade e nicho** e clique em **Buscar**. Não precisa de terminal.

1. **Overture Maps** (base aberta e gratuita): o site baixa só os arquivos da região pesquisada, guarda no navegador e filtra pelo contorno da cidade. Salva até 1.000 negócios sem site por clique, começando pelos que têm telefone; clique de novo para trazer os próximos.
2. **OpenStreetMap**: roda em seguida e acrescenta o que tiver.

Os arquivos em `public/data/` não ficam no Git. No site publicado, o GitHub Actions baixa o Brasil e gera tudo a cada push na `main` e todo dia 25. Para testar no seu PC, gere uma vez com `npm install` e `npm run dados` (uns 300 MB de download, alguns minutos); `npm run dados -- --atualizar` baixa a versão mais nova.

Banco criado antes desta versão: rode de novo o `supabase/schema.sql` (ou só as duas linhas de `leads_source_check`) para aceitar `source = 'overture'`.

## Segurança (por que o repositório pode ser público)
- No código só existem a **URL do projeto** e a chave **publishable** do Supabase, feitas para serem públicas.
- Quem protege os dados é o banco: **RLS ligado**, cada usuário só lê e altera as próprias linhas, e o visitante sem login não acessa nada (`supabase/schema.sql`).
- O cadastro de novos usuários fica **desligado**; só existe o usuário que você criou.
- As chaves **secret** / **service_role** do Supabase **não são usadas em lugar nenhum**. Se alguém colar uma no `config.js`, o site se recusa a abrir.
- `npm run check` procura segredos antes de cada push; o mesmo teste roda no GitHub Actions e **bloqueia a publicação** se achar algo.
- O site tem CSP restrita (só fala com o seu Supabase, Nominatim e Overpass) e nunca insere dados de terceiros como HTML.

## Passo a passo
1. **Banco:** Supabase → SQL Editor → New query → cole `supabase/schema.sql` → Run.
2. **Login só seu:** Authentication → Users → Add user (e-mail + senha, marque "Auto Confirm"). Depois, em Authentication → Sign In / Providers, **desligue "Allow new users to sign up"**.
3. **Chave pública:** Settings → API Keys → copie a **publishable** e cole em `public/config.js`. Não use a *secret*.
4. **Testar no seu PC (opcional):** `npx serve public` (ou `python -m http.server -d public`) e abra o endereço indicado.
5. **GitHub:** crie o repositório público e, em Settings → Advanced Security, ative **Secret scanning** e **Push protection**.
6. **Publicar:** em Settings → Pages, escolha **Source: GitHub Actions**. A cada push na `main`, o workflow roda os testes e publica a pasta `public/`.
7. **Redirecionamento do login:** no Supabase, Authentication → URL Configuration, coloque o endereço do seu site (`https://SEU-USUARIO.github.io/NOME-DO-REPO/`) em **Site URL**.

Antes de cada push: `npm run check`.

## Desenvolvimento
- `npm test`: testes (sem internet e sem chaves).
- `npm run vendor`: atualiza `public/vendor/supabase.js` a partir do `@supabase/supabase-js` instalado (o site não usa CDN).
- Estrutura: `public/` (site), `public/js/` (lógica, testada), `supabase/schema.sql`, `scripts/`, `test/`, `.github/workflows/`.

## Limites conhecidos
- A cobertura de lojas pequenas no OpenStreetMap varia por região; use o modo manual para completar.
- Nominatim/Overpass são serviços públicos gratuitos: o app reaproveita buscas repetidas por 7 dias. Respeite os termos de uso deles.
- Sem IA por enquanto: a mensagem é um modelo. Dá para plugar uma IA depois (via Edge Function, para não expor chave).

## Uso responsável (LGPD)
Os dados são de empresas e públicos nas fontes, mas contate **1 a 1**, com mensagem personalizada e opção de a pessoa recusar.
Disparo em massa no WhatsApp leva a banimento do número.
