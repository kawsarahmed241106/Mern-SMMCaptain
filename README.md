# SMMCaptain

Customers use SMMCaptain ([smmcaptain.xyz](https://smmcaptain.xyz)) to order Facebook/Meta ad campaigns. They choose the budget, duration, targeting and channels, then pay in BDT through UddoktaPay. Admins manage orders, site content, invoices and automated WhatsApp messages (Green API or Meta WhatsApp Cloud API) from `/admin`.

**Stack:** MongoDB (Mongoose) · Express 5 · React 19 (Vite) · Node.js 22.9+

## Quick start

```powershell
npm install
Copy-Item server/.env.example server/.env   # then fill in MONGODB_URI, JWT_SECRET and CREDENTIALS_ENCRYPTION_KEY
npm run admin:create -- --email you@example.com --password "a long password"
npm run dev
```

- Website: http://localhost:5173
- Admin: http://localhost:5173/admin
- API: http://localhost:5000/api (Vite proxies `/api` there)

## Scripts (run from the repo root)

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API (auto-reloads) and the Vite dev server |
| `npm run build` | Builds the React app into `client/dist` |
| `npm start` | Runs the API in production; it also serves `client/dist` |
| `npm test` | Runs the API tests against an in-memory MongoDB |
| `npm run admin:create -- --email … --password …` | Creates an admin, or resets an admin's password |

## Layout

```
client/   React app: public site (index.html → src/public) and admin (admin/index.html → src/admin)
server/   Express API, Mongoose models, payments, WhatsApp automation + worker, tests
```

See [DEPLOYMENT.md](DEPLOYMENT.md) to put the site live.
