# FF STORE KG

Профессионалдуу Node.js/PostgreSQL e-commerce платформа.

## Технологиялар

- Node.js + Express
- PostgreSQL + pg pool
- EJS
- express-session + PostgreSQL session store (production)
- bcrypt, Helmet, CSRF, express-validator, rate limiting
- Модулдук payment adapter архитектурасы

## Локалдык иштетүү

```bash
cp .env.example .env
npm install
npm run migrate
npm run seed
npm run dev
```

Сервер: `http://localhost:3001`

Seed товар/категорияларды кошот, бирок admin email/password берилбесе администратор түзбөйт. Seed production чөйрөсүндө толугу менен бөгөттөлгөн. Бар сырсөздөрдү жаңыртпайт.

Админди интерактивдүү түзүү (email көрүнөт, сырсөз терминалда жашыруун киргизилет):

```bash
npm run create-admin
```

Учурдагы администратордун сырсөзүн коопсуз жаңыртуу:

```bash
npm run reset-admin-password -- admin@example.com
```

Эки команда тең сырсөздү эки жолу жашыруун сурайт, bcrypt менен хештейт жана сырсөздү аргументке, кодго же log'го чыгарбайт. Production'до бул командаларды туура `DATABASE_URL` secrets environment аркылуу берилген өзүнчө админдик console sessionда гана колдонуңуз; `.env` файлын репозиторийге кошпоңуз.

## Негизги маршруттар

- `/` — башкы бет
- `/category/:slug` — категория
- `/product/:slug` — товар
- `/cart` — корзина
- `/checkout` — заказ
- `/track` — заказ текшерүү
- `/admin/login` — админ кирүү
- `/admin` — админ dashboard
- `/health` — сервер/база status
- `/sitemap.xml` — SEO sitemap
- `/api/payment/webhook` — провайдер кошулганга чейин өчүрүлгөн (`503`)

## API

`POST /api/cart/add` — кошуу
`POST /api/cart/update` — санын өзгөртүү
`POST /api/cart/remove` — өчүрүү
`GET /api/cart` — корзина
`POST /api/checkout` — заказ түзүү
`GET /api/orders/:number` — заказ статусу

POST APIларды CSRF токени менен жөнөтүңүз: `X-CSRF-Token: <token>` же `_csrf` form талаасы.

## База

```bash
npm run migrate
npm run seed
```

`.env.example` ичиндеги `DATABASE_URL` форматын колдонуңуз. Заказ түзүлгөндө unit_price order_items ичинде бекитилет.

## Төлөм

Онлайн төлөм азырынча жок. Заказ `pending` статусунда сакталат; webhook провайдер кошулуп, коопсуз текшерүү даяр болгонго чейин иштебейт.

## Deployment

1. PostgreSQL database prepare кылуу.
2. GitHub repository колдонуу.
3. Environment: `DATABASE_URL`, `SESSION_SECRET`, `NODE_ENV=production`. Render'де internal PostgreSQL URL үчүн `DATABASE_SSL_MODE=require` коюңуз; бул TLSти сактап, Render'дин self-signed ички сертификатын текшербейт. External URL колдонсоңуз `DATABASE_SSL_MODE=verify-full` коюңуз.
4. Build: `npm install`
5. Start: `npm start` (таблицаларды автоматтык өзгөртпөйт).
6. Production migration алдында backup алыңыз; Render Shell'де `npm run migration:status` менен база атын жана таблицаларды текшерип, андан кийин гана `npm run migrate` иштетиңиз.
7. HTTPS, custom domain жана production session cookies активдештирүү.
