# Estúdio musical BSP — atualização 1.0.3



## Correção 1.0.3

As rotas administrativas agora verificam explicitamente a existência da sessão (`user`) antes de consultar `memberId` ou validar a permissão. Sessões ausentes recebem HTTP 401; usuários autenticados sem permissão recebem HTTP 403.
