.PHONY: up down logs restart
up:
	mkdir -p .cache/huggingface outputs
	docker compose up -d --build

down:
	docker compose down

restart:
	docker compose restart

logs:
	docker compose logs -f --tail 100
