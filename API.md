# API документтери

## Корзина

`GET /api/cart`

`POST /api/cart/add`

```json
{"productId":"uuid","quantity":1}
```

`POST /api/cart/remove`

```json
{"productId":"uuid"}
```

## Заказ

`POST /api/checkout`

```json
{"name":"Кардар Аты","email":"customer@example.com","phone":"+996555000000"}
```

Жооп:

```json
{"orderNumber":"FF...","total":650}
```

## Заказ статусу

`GET /api/orders/:number`

## Төлөм webhook

`POST /api/payment/webhook` азырынча өчүрүлгөн жана `503` кайтарат. Реалдуу төлөм провайдери кошулуп, анын webhook кол тамгасын текшерүү даяр болгондо гана иштетилет. Администратор заказ статусун кол менен өзгөртө алат.
