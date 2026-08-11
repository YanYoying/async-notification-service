# Notification Ops

Microsserviço de processamento assíncrono de notificações com API HTTP, RabbitMQ, workers, retry progressivo, dead letter queue, PostgreSQL, logs JSON e dashboard operacional.

## Arquitetura

```text
Cliente -> API -> PostgreSQL
             \-> RabbitMQ (work) -> Worker -> provedor email/SMS/push
                                     | falha
                                     +-> retry 5s -> retry 30s -> retry 2min -> DLQ
```

O envio é simulado para que o projeto funcione sem contas externas. Destinatários contendo `fail` sempre falham, o que permite demonstrar os retries e a DLQ. Em produção, substitua `sendNotification` em `src/providers.ts` pelos SDKs dos provedores.

## Executar

Requisito: Docker com Compose.

```bash
docker compose up --build
```

- Dashboard: http://localhost:3000
- API: http://localhost:3000/api/notifications
- RabbitMQ Management: http://localhost:15672 (`notifications` / `notifications`)

## Testar o fluxo

Notificação bem-sucedida:

```bash
curl -X POST http://localhost:3000/api/notifications \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: cadastro-123" \
  -d '{"eventType":"user.created","channel":"email","recipient":"ana@example.com","subject":"Boas-vindas","body":"Sua conta foi criada."}'
```

Teste de retry e DLQ (leva cerca de 155 segundos):

```bash
curl -X POST http://localhost:3000/api/notifications \
  -H "Content-Type: application/json" \
  -d '{"eventType":"user.created","channel":"sms","recipient":"fail:+5511999999999","body":"Teste de falha."}'
```

O dashboard atualiza a cada cinco segundos e permite reenviar notificações que chegaram ao estado `failed`.

## Endpoints

| Método | Rota | Uso |
|---|---|---|
| `POST` | `/api/notifications` | Enfileira uma notificação; aceita `Idempotency-Key` |
| `GET` | `/api/notifications?limit=50` | Lista atividade recente |
| `GET` | `/api/stats` | Status persistidos e profundidade das filas |
| `POST` | `/api/notifications/:id/retry` | Reenfileira uma falha |
| `GET` | `/health` | Health check da API e banco |

## Desenvolvimento local

Suba somente a infraestrutura e execute API e worker em terminais separados:

```bash
docker compose up postgres rabbitmq
cp .env.example .env
npm install
npm run dev:api
npm run dev:worker
```

Variáveis úteis:

- `WORKER_PREFETCH`: mensagens simultâneas reservadas por worker.
- `SIMULATED_FAILURE_RATE`: taxa aleatória de falha entre `0` e `1`.
- `LOG_LEVEL`: nível dos logs estruturados do Pino.

Para escalar o consumo: `docker compose up --build --scale worker=3`.

## Decisões de confiabilidade

- Mensagens e filas são duráveis; publicação usa mensagens persistentes.
- O worker confirma (`ack`) somente após persistir o resultado ou publicar o retry/DLQ.
- A API aceita chave de idempotência para impedir duplicações na entrada.
- O PostgreSQL mantém o histórico mesmo quando o broker reinicia.
- O encerramento de API e worker trata `SIGTERM`/`SIGINT`.

Em um ambiente crítico, o próximo passo seria usar publisher confirms e o padrão transactional outbox para eliminar a pequena janela entre a gravação no PostgreSQL e a publicação no RabbitMQ.
