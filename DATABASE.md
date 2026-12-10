# PostgreSQL setup

## Локалдык setup

```sql
CREATE ROLE ff_store LOGIN PASSWORD 'secure-password';
CREATE DATABASE ff_store OWNER ff_store;
```

Андан кийин:

```bash
DATABASE_URL=postgres://ff_store:secure-password@127.0.0.1:5432/ff_store npm run migrate
npm run seed
```

Migration таблицаларды UUID + pgcrypto менен түзөт: users, admins, categories, products, orders, order_items, payments, payment_events, sessions.

Заказ түзүлгөндө unit_price order_items ичинде бекитилет; товар баасы кийин өзгөрсө да эски заказ өзгөрбөйт.

## Migration tracking

`npm run migrate` аткарылган SQL файлдарын `public.schema_migrations` таблицасына filename жана SHA-256 checksum менен каттайт. Миграциялар PostgreSQL advisory lock астында, ар бири өзүнчө транзакцияда аткарылат. Кайра иштетүү мурда катталган файлдарды өткөрүп жиберет; checksum өзгөрсө runner токтойт.

Мурда migration ledger жок болгон база үчүн runner негизги таблицаларды, marketplace категорияларын жана `orders.player_id` колонкасын текшерип, дал келсе гана эски миграцияларды ledger'ге baseline кылат. Жарым-жартылай же түшүнүксүз схема табылса, маалыматка тийбей токтойт. Маселени тактабай production'до baseline'ды кол менен мажбурлабаңыз.

## Backup жана rollback планы

1. Миграциядан мурда PostgreSQL'дин consistent custom-format backup'ын алыңыз жана backup'тын түзүлгөнүн/окуларын текшериңиз. Сырды command line аргумент катары бербеңиз; коопсуз `.pgpass` же provider secret manager колдонуңуз.
2. Миграцияны алгач staging же production'дун калыбына келтирилген көчүрмөсүндө иштетиңиз. Production өзгөрүүлөрүн maintenance window ичинде жасаңыз.
3. Ар бир миграция транзакция ичинде иштейт: SQL ката берсе schema өзгөрүүлөрү жана tracking жазуусу rollback болот. Commit болгон миграция автоматтык түрдө артка кайтарылбайт.
4. Маселе чыкса кодду rollback кылып, schema өзгөрүүсү эски кодго шайкеш экенин текшериңиз. Шайкеш эмес болсо, backup'ты өзүнчө жаңы базага restore кылып текшериңиз; таблица/колонкаларды production'дон кол менен өчүрбөңүз. Restore базасы текшерилгенден кийин гана cutover чечимин өзүнчө кабыл алыңыз. Баштапкы базаны текшерүү бүткөнгө чейин сактаңыз.

Production базада backup restore, migration же seed бул тапшырманын алкагында аткарылган жок.

## Жаңы migration tools

```bash
npm run migration:status
npm run database:backup
ROLLBACK_BACKUP_FILE=/path/to/backup.dump ROLLBACK_TARGET_DATABASE_URL=postgres://... npm run database:rollback
```

`migration:status` реалдуу schemaга тийбестен ledger жана disk миграцияларын көрсөтөт. `database:backup` source backup custom format `.dump` файлына жаза турган код; Production backup explicit confirmationсыз аткарылбайт. `database:rollback` backup'ту баштапкы базага качан да restore кылбайт — тек өзүнчө target DATABASE_URLга pg_restore кылат.
