.PHONY: start stop

start:
	@echo "Avvio API server..."
	@node server.js & echo $$! > .pid-server
	@echo "Avvio Vite..."
	@npx vite & echo $$! > .pid-vite
	@echo "Pronti → http://localhost:5173"

stop:
	@if [ -f .pid-server ]; then kill $$(cat .pid-server) 2>/dev/null && rm .pid-server && echo "API server fermato"; fi
	@if [ -f .pid-vite ];   then kill $$(cat .pid-vite)   2>/dev/null && rm .pid-vite   && echo "Vite fermato"; fi