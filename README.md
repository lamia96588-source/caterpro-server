# CaterPro (server)

REST API for CaterPro, a platform for finding and booking catering services.
Built with Express 5, TypeScript and MongoDB.

The website is in [caterpro-client](https://github.com/lamia96588-source/caterpro-client).

## Run it

1. Copy `.env.example` to `.env` and choose a `SEED_PASSWORD`.
2. `npm install`
3. `npm run db:local` starts MongoDB on this computer. Skip it if you use Atlas.
4. `npm run seed` adds demo accounts, categories and packages.
5. `npm run dev` starts the API on http://localhost:5050.

`npm test` runs the API tests on a temporary database.

Demo accounts, all with your `SEED_PASSWORD`: `admin@caterpro.test`,
`customer@caterpro.test`, `manager.dhanmondi@caterpro.test`,
`manager.gulshan@caterpro.test`.

## Endpoints

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/categories` | Everyone |
| GET | `/api/packages`, `/api/packages/featured`, `/api/packages/:id` | Everyone |
| POST | `/api/contact` | Everyone |
| GET, PATCH | `/api/account` | Logged-in users |
| POST | `/api/admin/categories` | Admin |
| PATCH, DELETE | `/api/admin/categories/:id` | Admin |

## Security

- Tokens are signed by Better Auth and checked here against its public keys.
- Role and account status are read from the database on every request, not from the token.
