-- "Autorizado" saiu dos status (10/12/2026): NF autorizada conta como faturado.
ALTER TABLE "pedido" DROP CONSTRAINT "pedido_status_valido";--> statement-breakpoint
UPDATE "pedido" SET "status" = 'faturado' WHERE "status" = 'autorizado';--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_status_valido" CHECK ("pedido"."status" in ('aguardando_pagamento', 'em_analise', 'pago', 'em_separacao', 'faturado', 'enviado', 'entregue', 'cancelado', 'bloqueado'));
