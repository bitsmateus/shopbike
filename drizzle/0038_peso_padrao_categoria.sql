ALTER TABLE "categoria" ADD COLUMN "peso_padrao_gramas" integer;--> statement-breakpoint
ALTER TABLE "categoria" ADD COLUMN "altura_padrao_cm" integer;--> statement-breakpoint
ALTER TABLE "categoria" ADD COLUMN "largura_padrao_cm" integer;--> statement-breakpoint
ALTER TABLE "categoria" ADD COLUMN "comprimento_padrao_cm" integer;--> statement-breakpoint
ALTER TABLE "produto" ADD COLUMN "peso_estimado" boolean DEFAULT false NOT NULL;