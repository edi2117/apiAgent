# Requirements Document

## Introduction

Esta especificação define os requisitos para uma API RESTful de autenticação de usuários construída com NestJS. O sistema segue princípios de Clean Architecture/DDD e é totalmente containerizado para produção. O escopo inclui cadastro e login de usuários com JWT, rota de perfil protegida, cache com Redis, persistência no MongoDB e suíte completa de testes automatizados.

## Glossary

- **API**: A aplicação NestJS que expõe os endpoints RESTful.
- **AuthService**: Serviço responsável pela lógica de autenticação (cadastro, login, validação de token).
- **UserService**: Serviço responsável pelas operações de leitura e atualização de dados do usuário.
- **UserRepository**: Camada de abstração para persistência de dados do usuário no MongoDB.
- **CacheService**: Serviço responsável pelas operações de leitura e escrita no Redis.
- **JwtGuard**: Guard do NestJS que valida o Bearer Token JWT nas rotas protegidas.
- **Token**: JSON Web Token (JWT) assinado pelo sistema após autenticação bem-sucedida.
- **Payload**: Conjunto de dados do usuário contidos dentro do Token JWT (e.g., `userId`, `email`).
- **TTL**: Time-To-Live; tempo em segundos após o qual uma entrada de cache expira automaticamente.
- **User**: Entidade de domínio que representa um usuário cadastrado, composta por `id`, `name`, `email` e `passwordHash`.
- **Hash**: Resultado da criptografia unidirecional de uma senha via bcrypt.
- **Container**: Instância de um serviço executando dentro do Docker.
- **HealthCheck**: Verificação periódica do estado de saúde de um Container.

---

## Requirements

### Requirement 1: Cadastro de Usuário

**User Story:** Como um visitante, quero me cadastrar na plataforma fornecendo meu nome, e-mail e senha, para que eu possa obter acesso à API.

#### Acceptance Criteria

1. WHEN a requisição `POST /auth/register` é recebida com `name` (1–100 caracteres), `email` em formato RFC 5322 válido e `password` com no mínimo 8 caracteres, THE API SHALL criar um novo User no banco de dados e retornar `HTTP 201` com os campos `id`, `name` e `email` do usuário criado, sem incluir o campo `passwordHash` na resposta.
2. WHEN a requisição `POST /auth/register` é recebida com um `email` já existente no banco de dados, THE API SHALL retornar `HTTP 409 Conflict` com a mensagem `"email already in use"` no corpo da resposta.
3. WHEN a requisição `POST /auth/register` é recebida com campos obrigatórios ausentes ou malformados (e.g., `email` sem `@` e domínio, `password` com menos de 8 caracteres, `name` vazio ou ausente), THE API SHALL retornar `HTTP 400 Bad Request` com um array de objetos identificando cada campo inválido e a razão da rejeição.

---

### Requirement 2: Login de Usuário

**User Story:** Como um usuário cadastrado, quero realizar login com meu e-mail e senha, para que eu receba um token JWT e possa acessar os recursos protegidos da API.

#### Acceptance Criteria

1. WHEN a requisição `POST /auth/login` é recebida com `email` e `password` correspondentes a um User existente, THE API SHALL retornar `HTTP 200` contendo o `accessToken` (JWT) e o `expiresIn` representando o tempo de expiração do token em segundos como um valor inteiro positivo.
2. IF a requisição `POST /auth/login` contiver `email` inexistente ou `password` incorreta, THEN THE API SHALL retornar `HTTP 401 Unauthorized` com uma mensagem de erro que não indique qual dos dois campos está incorreto.
3. IF a requisição `POST /auth/login` contiver campos obrigatórios ausentes, `email` em formato inválido (sem `@` e domínio), ou `password` com menos de 8 caracteres, THEN THE API SHALL retornar `HTTP 400 Bad Request` com um array identificando cada campo inválido e o motivo da rejeição.
4. THE AuthService SHALL assinar o Token com uma chave secreta configurada via variável de ambiente e definir uma expiração máxima de 3600 segundos (1 hora).
5. THE Token SHALL conter no Payload ao menos o `userId` e o `email` do User autenticado.
6. IF a chave secreta de assinatura do Token não estiver configurada no ambiente de execução, THEN THE API SHALL rejeitar qualquer requisição de login com `HTTP 503 Service Unavailable` e uma mensagem de erro indicando que o serviço de autenticação está indisponível.

---

### Requirement 3: Acesso ao Perfil do Usuário Autenticado

**User Story:** Como um usuário autenticado, quero acessar meu perfil via rota protegida, para que eu possa visualizar meus dados cadastrais sem expor a rota publicamente.

#### Acceptance Criteria

1. WHEN a requisição `GET /profile` é recebida com um Bearer Token JWT válido no cabeçalho `Authorization`, THE API SHALL retornar `HTTP 200` com os campos `id`, `name`, `email` e `createdAt` do User autenticado, sem incluir o campo `passwordHash` na resposta.
2. WHEN a requisição `GET /profile` é recebida sem o cabeçalho `Authorization`, THE JwtGuard SHALL retornar `HTTP 401 Unauthorized`.
3. WHEN a requisição `GET /profile` é recebida com um Token expirado, com estrutura malformada ou com assinatura inválida, THE JwtGuard SHALL retornar `HTTP 401 Unauthorized`.
4. WHILE o perfil do User está presente no cache Redis, THE CacheService SHALL retornar os dados do cache sem realizar consulta ao UserRepository, com TTL de 300 segundos.
5. WHEN o User atualiza seu perfil, THE CacheService SHALL invalidar a entrada de cache correspondente ao `userId`.
6. WHEN a entrada de cache do User é invalidada, THE UserRepository SHALL persistir os novos dados no banco de dados.
7. WHEN a requisição `GET /profile` é recebida com um Token válido mas o User correspondente não existe mais no UserRepository, THE API SHALL retornar `HTTP 404 Not Found`.
8. IF a invalidação do cache falhar durante uma atualização de perfil, THEN THE UserRepository SHALL prosseguir com a persistência dos novos dados e registrar o erro de cache no log sem retornar erro ao cliente.

---

### Requirement 4: Estratégia de Cache com Redis

**User Story:** Como operador da plataforma, quero que o Redis seja usado como camada de cache para o perfil do usuário, para que as consultas repetitivas ao MongoDB sejam reduzidas e a performance da rota `/profile` seja melhorada.

#### Acceptance Criteria

1. WHEN a requisição `GET /profile` resulta em um cache miss e o UserRepository retorna um User, THE CacheService SHALL armazenar o resultado no Redis com TTL de 300 segundos utilizando a chave `profile:{userId}` e retornar os dados ao chamador. IF o UserRepository não encontrar o User, THEN nenhum dado SHALL ser armazenado no cache.
2. WHEN a requisição `GET /profile` resulta em um cache hit, THE CacheService SHALL retornar os dados diretamente do Redis sem consultar o UserRepository.
3. THE CacheService SHALL utilizar o `userId` como chave de cache no formato `profile:{userId}`.
4. IF a conexão com o Redis falhar, THEN THE CacheService SHALL consultar o UserRepository diretamente e retornar os dados ao chamador sem retornar erro ao cliente, registrando o erro de conectividade no log.
5. THE CacheService SHALL serializar os dados do perfil do usuário para JSON ao armazenar no Redis e deserializar ao ler. IF a deserialização falhar, THEN THE CacheService SHALL descartar a entrada corrompida, consultar o UserRepository diretamente e retornar os dados ao chamador.
6. IF a conexão com o Redis falhar e o UserRepository também retornar erro, THEN THE API SHALL retornar `HTTP 503 Service Unavailable` ao cliente.

---

### Requirement 5: Persistência com MongoDB e Mongoose

**User Story:** Como desenvolvedor, quero que os dados dos usuários sejam persistidos no MongoDB via Mongoose, para que eu tenha uma modelagem de dados estruturada e validada na camada de banco de dados.

#### Acceptance Criteria

1. THE UserRepository SHALL utilizar o Mongoose para definir o schema do User com os campos: `name` (string, obrigatório), `email` (string, obrigatório, único), `passwordHash` (string, obrigatório) e `createdAt` (timestamp automático gerado pelo Mongoose).
2. WHEN a conexão com o MongoDB não puder ser estabelecida na inicialização, THE API SHALL registrar o erro no log e encerrar o processo com código de saída não-zero.
3. THE UserRepository SHALL expor métodos para: criar um User (rejeitando com erro de validação se campos obrigatórios estiverem ausentes), buscar um User por `email` (retornando `null` se não encontrado) e buscar um User por `id` (retornando `null` se não encontrado).
4. IF a variável de ambiente `MONGODB_URI` estiver ausente ou vazia na inicialização, THEN THE API SHALL registrar um erro identificando a variável ausente e encerrar o processo com código de saída não-zero.
5. WHEN uma tentativa de criar um User com um `email` já existente for realizada, THE UserRepository SHALL rejeitar a operação com um erro de duplicidade que permita ao chamador retornar `HTTP 409 Conflict`.

---

### Requirement 6: Testes Unitários do AuthService

**User Story:** Como desenvolvedor, quero testes unitários cobrindo o AuthService, para que eu possa validar a lógica de autenticação de forma isolada e rápida.

#### Acceptance Criteria

1. WHEN o teste unitário de cadastro é executado, THE AuthService unit test SHALL verificar que o UserRepository.create foi chamado com um `passwordHash` que passa na verificação `bcrypt.compare` com a senha original, e que a resposta retornada não contém o campo `passwordHash`.
2. WHEN o teste unitário de login bem-sucedido é executado, THE AuthService unit test SHALL verificar que o JwtService.sign foi chamado com um payload contendo `userId` e `email`, e que a resposta retornada contém o campo `accessToken` com valor não vazio.
3. IF o teste unitário de login com credenciais inválidas é executado com `email` inexistente ou `password` incorreta, THEN THE AuthService unit test SHALL verificar que uma `UnauthorizedException` é lançada com a mesma mensagem de erro genérica em ambos os casos.
4. THE AuthService unit tests SHALL utilizar `jest.fn()` para substituir UserRepository e JwtService, garantindo que nenhuma chamada de I/O real (banco de dados, rede) seja realizada durante a execução dos testes.
5. IF o teste unitário é executado com `email` válido mas `password` inválida, THEN THE AuthService SHALL lançar `UnauthorizedException` com mensagem idêntica à retornada quando o `email` não existe, sem incluir na mensagem qualquer informação sobre a existência do User.

---

### Requirement 7: Testes de Integração (E2E) com Supertest

**User Story:** Como desenvolvedor, quero testes E2E cobrindo os fluxos críticos da API, para que eu possa garantir que os endpoints funcionam corretamente de ponta a ponta.

#### Acceptance Criteria

1. THE E2E test suite SHALL cobrir o fluxo de cadastro bem-sucedido: `POST /auth/register` retorna `HTTP 201` com um objeto contendo os campos `id`, `name` e `email` sem o campo `passwordHash`.
2. THE E2E test suite SHALL cobrir o fluxo de login bem-sucedido: `POST /auth/login` retorna `HTTP 200` com um objeto contendo o campo `accessToken` com valor não vazio e `expiresIn` como inteiro positivo.
3. THE E2E test suite SHALL cobrir o fluxo de login com falha tanto para `email` inexistente quanto para `password` incorreta: ambos os casos devem retornar `HTTP 401` com a mesma mensagem de erro genérica.
4. THE E2E test suite SHALL cobrir o acesso bloqueado à rota protegida: `GET /profile` sem cabeçalho `Authorization` retorna `HTTP 401`.
5. THE E2E test suite SHALL cobrir o acesso bem-sucedido à rota protegida: `GET /profile` com Token válido retorna `HTTP 200` com um objeto contendo os campos `id`, `name`, `email` e `createdAt` sem o campo `passwordHash`.
6. THE E2E test suite SHALL utilizar instâncias de MongoDB e Redis dedicadas para testes, limpando todos os dados antes de cada caso de teste individual (beforeEach) para garantir isolamento entre os testes.
7. THE E2E test suite SHALL cobrir o fluxo de cadastro com dados inválidos: `POST /auth/register` com `email` malformado ou `password` com menos de 8 caracteres retorna `HTTP 400` com um array identificando os campos inválidos.

---

### Requirement 8: Containerização com Docker e Docker Compose

**User Story:** Como operador da plataforma, quero que toda a aplicação seja containerizada com Docker, para que eu possa executar o ambiente completo com um único comando e garantir consistência entre ambientes de desenvolvimento e produção.

#### Acceptance Criteria

1. THE Dockerfile SHALL utilizar build multi-stage com um estágio `builder` para instalação de dependências e compilação do TypeScript, e um estágio `production` contendo apenas os arquivos JavaScript compilados e as dependências de runtime (`node_modules` sem devDependencies), sem incluir arquivos TypeScript fonte ou devDependencies na imagem final.
2. THE `docker-compose.yml` SHALL definir três serviços (`api`, `mongodb` e `redis`), cada um com suas configurações de imagem, variáveis de ambiente, portas, volumes e uma rede Docker compartilhada que permita comunicação entre os serviços pelo nome do serviço.
3. IF o serviço `api` for iniciado, THEN THE `docker-compose.yml` SHALL garantir que os serviços `mongodb` e `redis` estejam com status `healthy` antes de iniciar o serviço `api`, utilizando `healthcheck` com intervalo de 10 segundos, timeout de 5 segundos e 5 tentativas, e `depends_on` com condição `service_healthy`.
4. THE serviço `mongodb` SHALL persistir dados em um volume Docker nomeado para evitar perda de dados entre reinicializações do Container.
5. THE serviço `redis` SHALL persistir dados com AOF (Append Only File) habilitado em um volume Docker nomeado.
6. IF o arquivo `.env` estiver ausente na raiz do projeto ao iniciar o `docker-compose.yml`, THEN o Docker Compose SHALL rejeitar a inicialização com uma mensagem de erro indicando a ausência do arquivo de configuração.
7. WHERE o ambiente for de desenvolvimento, THE serviço `api` SHALL suportar hot-reload via `npm run start:dev` com o código-fonte montado como volume, de forma que uma alteração em um arquivo fonte resulte em reinicialização automática do processo Node.js em até 30 segundos sem necessidade de rebuild da imagem.

---

### Requirement 9: Configuração de Variáveis de Ambiente

**User Story:** Como desenvolvedor, quero que todas as configurações sensíveis sejam gerenciadas via variáveis de ambiente, para que eu possa implantar a aplicação em diferentes ambientes sem alterar o código.

#### Acceptance Criteria

1. THE API SHALL carregar as seguintes variáveis de ambiente obrigatórias na inicialização: `PORT`, `MONGODB_URI`, `REDIS_HOST`, `REDIS_PORT`, `JWT_SECRET` e `JWT_EXPIRES_IN`.
2. IF uma variável de ambiente obrigatória estiver ausente na inicialização, THEN THE API SHALL registrar no log uma mensagem de erro identificando o nome exato da variável ausente e encerrar o processo com código de saída não-zero.
3. IF uma variável de ambiente obrigatória estiver presente mas com valor inválido (e.g., `PORT` ou `REDIS_PORT` com valor não numérico, `JWT_SECRET` vazio, `JWT_EXPIRES_IN` com formato inválido), THEN THE API SHALL registrar no log uma mensagem de erro identificando a variável e o motivo da rejeição, e encerrar o processo com código de saída não-zero.
4. THE repositório SHALL incluir um arquivo `.env.example` com todas as variáveis obrigatórias listadas com valores de exemplo (e.g., `PORT=3000`, `JWT_EXPIRES_IN=3600`) que não sejam segredos reais.
5. THE arquivo `.env` SHALL estar listado no `.gitignore` para evitar exposição de segredos no controle de versão.
