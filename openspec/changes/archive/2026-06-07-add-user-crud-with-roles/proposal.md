# Change: add-user-crud-with-roles

## Why

O sistema atual (`apitoagent`) só conhece um único tipo de usuário —
um `User` genérico criado via auto-registro em `POST /auth/register`,
sem papéis, sem dados cadastrais além de `name`/`email`/`passwordHash`,
e sem possibilidade de inativação. Não existe um caminho administrativo
para cadastrar, listar, atualizar ou inativar contas.

A próxima evolução do produto precisa de **gestão de usuários** com
dois papéis distintos — **clientes** e **funcionários** — cada um com
dados cadastrais completos (documento, telefone, endereço) e ciclo de
vida controlado (criação → atualização → inativação). Sem isso, não
há como operar o negócio: clientes não conseguem ser cadastrados por
atendentes, funcionários não podem ser promovidos/rebaixados, e
contas problemáticas não podem ser desativadas sem perder histórico.

## What Changes

- **Nova capability `user-management`**: CRUD administrativo completo
  de usuários com papéis `customer` (cliente) e `employee`
  (funcionário).
- **Amplia a entity `User`** com dados cadastrais: `cpf` (obrigatório
  para `customer`, opcional para `employee`), `phone`, `address`
  (logradouro, número, complemento, bairro, cidade, estado, CEP) e
  `role` (`customer` | `employee`).
- Adiciona **soft delete** via campo `active: boolean` (default
  `true`); inativação é uma transição reversível, não remoção
  física.
- Cria **endpoints administrativos** sob `GET/POST/PATCH/DELETE
  /users` (ou `/admin/users`), protegidos por guard de papel —
  apenas `employee` pode gerenciar usuários.
- **Adiciona paginação e filtros** em listagens (por papel,
  `active`, busca textual por nome/e-mail/documento).
- **Modifica o payload do JWT** para incluir `role` e `active`,
  permitindo que guards e decorators rejeitem tokens inativados
  ou de papel insuficiente.
- Mantém o endpoint `POST /auth/register` para auto-registro de
  clientes, mas a partir desta mudança o registro exige `role` e
  o usuário nasce com `active: true` por padrão.
- Atualiza o cache de perfil: a chave de cache passa a incluir a
  role e o `UserService` invalida também quando o papel muda.

## Capabilities

### New Capabilities

- `user-management`: CRUD administrativo de usuários com papéis
  `customer` e `employee`, dados cadastrais completos, listagem
  paginada/filtrada, atualização parcial, e inativação (soft
  delete) reversível. Cria `specs/user-management/spec.md`.

### Modified Capabilities

- `user-authentication`: o payload do JWT passa a incluir `role` e
  `active`; o registro (`POST /auth/register`) passa a aceitar e
  exigir `role` (default `customer` quando omitido); o
  `JwtAuthGuard`/`@GetUser()` passam a expor `role` e `active`;
  perfis inativados são rejeitados mesmo com token válido.
  Requer delta spec em
  `specs/user-authentication/spec.md`.

## Impact

- **Domain**
  - Entity `User` ganha `cpf`, `phone`, `address`, `role`, `active`.
  - Novos errors: `InvalidUserRoleError`, `UserInactivatedError`,
    `CpfAlreadyInUseError`.
  - `IUserRepository` ganha `findMany` (paginado/filtrado),
    `update`, `inactivate` (ou `update` genérico com `active`),
    `findByCpf`.
- **Application**
  - Novo `UserManagementService` (ou expansão do `UserService`)
    com `createUser`, `listUsers`, `getUserById`, `updateUser`,
    `inactivateUser`, `reactivateUser`.
  - `AuthService.register` aceita `role`; `UserService.getProfile`
    checa `active`.
- **Infrastructure**
  - `UserSchemaClass` (Mongoose) ganha os novos campos com índices
    apropriados (`unique` em `cpf` quando presente, índice em
    `role`, índice parcial em `active`).
  - `MongoUserRepository` ganha os novos métodos.
  - `JwtStrategy` retorna `role` e `active` no `req.user`.
  - Cache key do perfil muda de `profile:<id>` para
    `profile:<id>:<role>` para evitar colisões semânticas.
- **Presentation**
  - Novo `UsersController` (admin) sob `GET/POST/PATCH/DELETE
    /users` com DTOs `CreateUserDto`, `UpdateUserDto`,
    `ListUsersQueryDto`, `UserResponseDto` expandido.
  - Novo `RolesGuard` + decorator `@Roles(...)`.
  - DTOs de auth e perfil ganham `role` e `active` na resposta.
  - `AllExceptionsFilter` ganha mapeamento para os novos domain
    errors.
- **Auth / Segurança**
  - `JWT_SECRET` continua sendo o mesmo; o payload cresce — tokens
    existentes ficam inválidos (clientes precisam logar de novo).
    Isso é uma **mudança incompatível de sessão**, não de schema.
- **Dependências externas**: nenhuma nova — MongoDB e Redis já
  suportam tudo que é necessário.
