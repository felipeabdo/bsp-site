/** Rotas da área do integrante: nelas o site vira um app shell
 *  (header fino + rail lateral + um painel por vez, sem rolagem da página).
 *  A lista vive aqui para Header e MemberShell usarem a mesma regra. */
export const MEMBER_ROUTES = [
  "/area-integrante",
  "/conversas",
  "/estudio",
  "/configuracoes",
  "/notificacoes",
  "/eventos/leitor",
] as const;

export function isMemberRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return MEMBER_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}
