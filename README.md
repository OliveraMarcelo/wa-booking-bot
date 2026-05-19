# wa-booking-bot

Bot de WhatsApp para gestión de reservas con pago integrado via Mercado Pago.

## Stack

- Node.js + TypeScript + Express
- PostgreSQL
- Docker + Caddy (SSL automático)

## Configuración

1. Copiar `config.example.yaml` a `config.yaml` y completar con los datos del negocio.
2. Copiar `.env.example` a `.env` y completar las variables de entorno.

## Desarrollo

```bash
npm install
npm run dev
```

## Tests

```bash
npm test                  # unit
npm run test:integration  # integración
npm run test:e2e          # e2e
```

## Deploy

```bash
docker compose up -d
```
