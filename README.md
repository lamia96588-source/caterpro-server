# CaterPro (server)

REST API for CaterPro, a platform for finding and booking catering services.
Built with Express 5, TypeScript and MongoDB.

- Live API: https://caterpro-catering-api.vercel.app
- Website repository: [caterpro-client](https://github.com/lamia96588-source/caterpro-client)

## Key features

- Packages, bookings, payments, reviews, notifications and messages for three roles
- Search, filters, sorting and pages in MongoDB
- Card payment with Stripe, checked on the server
- A chat assistant (Gemini, or built-in rules without a key) that recommends only packages from the database
- Admin figures from aggregation pipelines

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
| POST | `/api/bookings/:id/pay` | Customer, after the event is completed |
| POST | `/api/bookings/:id/review` | Customer, once, after the event is completed |
| GET | `/api/payments` | Customer, Manager |
| POST | `/api/payments/confirm` | Customer, on return from Stripe |
| POST | `/api/payments/webhook` | Stripe only, signature checked |
| GET | `/api/packages/:id/reviews`, `/api/reviews` | Everyone |
| GET | `/api/notifications`, `/api/notifications/unread` | Logged-in users |
| POST | `/api/notifications/read` | Logged-in users |
| POST | `/api/assistant` | Everyone, 20 messages per 10 minutes |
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

## Payment

Payment uses Stripe Checkout in test mode. Put `STRIPE_SECRET_KEY` in `.env`.

1. After an event is completed, the customer asks for the payment page. The amount comes from the booking.
2. Stripe takes the card. No card number reaches this API.
3. The webhook and the return page both ask Stripe for the result, and only that answer marks a booking as paid.
4. A unique index allows one open and one paid payment per booking.

For the webhook on your computer, run
`stripe listen --forward-to localhost:5050/api/payments/webhook` and copy the
secret it prints into `STRIPE_WEBHOOK_SECRET`. On a live site, add the events
`checkout.session.completed`, `checkout.session.expired` and `charge.refunded`.
A full refund made in the Stripe dashboard is saved here through the last one.

## CaterPro Assistant

With `GEMINI_API_KEY` in `.env`, the chatbot uses Gemini. The model gets the packages
that are on sale now and answers with package codes. Names, prices and totals on the
cards come from the database. An answer that mentions any other amount is replaced.

Without a key, the chatbot answers from `built-in.ts`. That is plain code, not AI: it
reads the event type, guests, budget and dishes from the question and compares them
with the packages on sale.

## Security

- Tokens are signed by Better Auth and checked here against its public keys.
- Role and account status are read from the database on every request, not from the token.
- The total of a booking is calculated here from the stored price. A price or total in the request is refused.
- A booking keeps a copy of its package, so later price or menu changes never affect it.
- Customers and managers can reach only their own bookings, packages and payments.
- No endpoint lets a manager or an admin set a payment status.
- Only an admin can give the manager or admin role. A deactivated account is logged out, and its packages leave the site.

## Deploy on Vercel

1. In MongoDB Atlas, make a cluster in Mumbai and a database user, and allow access from anywhere (`0.0.0.0/0`), because Vercel has no fixed address.
2. Import this repository. Vercel finds Express by itself.
3. Add the values from `.env.example`, except `PORT` and `SEED_PASSWORD`. `CLIENT_URL` is the address of the website.
4. Run `npm run seed` once with the Atlas `MONGODB_URI`.
5. In Stripe, add a webhook to `<API address>/api/payments/webhook` with the three events above, and save its secret as `STRIPE_WEBHOOK_SECRET`.

## npm packages

| Package | Used for |
| --- | --- |
| express, cors, helmet | The API, allowed origin and safe headers |
| mongodb | Database |
| jose | Checking login tokens |
| zod | Checking requests and environment values |
| stripe | Payment |
| dotenv | Reading `.env` |
| typescript, tsx | Language and scripts |
| vitest, supertest, mongodb-memory-server | Tests |
| better-auth | Password hashes for the demo accounts |
