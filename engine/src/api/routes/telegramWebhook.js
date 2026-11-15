// POST /tg/webhook/:botId — webhook چندشرکتی تلگرام (R7). فقط در حالت MULTI_TENANT نصب می‌شود.
const express = require('express');
const { webhookHandler } = require('../../tenancy/botHub');

function createTelegramWebhookRouter(hub) {
  const router = express.Router();
  router.post('/:botId', webhookHandler(hub));
  return router;
}

module.exports = { createTelegramWebhookRouter };
