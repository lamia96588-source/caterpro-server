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
| POST, GET | `/api/bookings` | Customer |
| GET | `/api/bookings/summary`, `/api/bookings/:id` | Customer |
| POST | `/api/bookings/:id/cancel` | Customer, while pending |
| GET | `/api/payments` | Customer, Manager |
| GET | `/api/manager/summary` | Manager |
| PUT | `/api/manager/business` | Manager |
| GET, POST | `/api/manager/packages` | Manager |
| GET, PUT, DELETE | `/api/manager/packages/:id` | Manager |
| PATCH | `/api/manager/packages/:id/availability` | Manager |
| GET | `/api/manager/bookings`, `/api/manager/bookings/:id` | Manager |
| POST | `/api/manager/bookings/:id/{accept,reject,progress}` | Manager |
| GET | `/api/admin/summary` | Admin |
| GET | `/api/admin/users`, `/api/admin/users/:id` | Admin |
| POST | `/api/admin/users/managers` | Admin, makes a registered customer a manager |
| PATCH | `/api/admin/users/:id/{role,status}` | Admin |
| GET | `/api/admin/packages` | Admin |
| GET, PUT, DELETE | `/api/admin/packages/:id` | Admin |
| PATCH | `/api/admin/packages/:id/{visibility,featured}` | Admin |
| POST | `/api/admin/categories` | Admin |
| PATCH, DELETE | `/api/admin/categories/:id` | Admin |
| GET | `/api/admin/bookings`, `/api/admin/bookings/:id` | Admin |
| POST | `/api/admin/bookings/:id/cancel` | Admin, before the event is completed |
| GET | `/api/admin/transactions`, `/api/admin/transactions/:id` | Admin |
| GET, PATCH | `/api/admin/messages`, `/api/admin/messages/:id` | Admin |

`GET /api/packages` accepts `search`, `category` (slug), `minPrice`, `maxPrice`,
`sort` (`newest`, `price-asc`, `price-desc`), `page` and `limit`.

The figures and charts of the admin dashboard come from MongoDB aggregation
pipelines in `src/modules/admin/summary.ts`: revenue per month, bookings per status,
popular packages, bookings per manager and completed bookings awaiting payment.

`npm run seed:history` adds a year of demo bookings and payments, all marked `DEMO`.
Use it for a demo site only.

## Security

- Tokens are signed by Better Auth and checked here against its public keys.
- Role and account status are read from the database on every request, not from the token.
- The total of a booking is calculated here from the stored price. A price or total in the request is refused.
- A booking keeps a copy of its package, so later price or menu changes never affect it.
- Customers and managers can reach only their own bookings, packages and payments.
- No endpoint lets a manager or an admin set a payment status.
- Only an admin can give the manager or admin role. A deactivated account is logged out, and its packages leave the site.
