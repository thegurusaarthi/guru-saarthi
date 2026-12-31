// flairbary.in/go/...: links in WhatsApp messages to a page of the dashboard, without a "#" in them (link buttons in
// WhatsApp messages carry plain addresses). The worker turns them into the app's own addresses:
//   /go/check/<copy>                → /app.html#/check/<copy>
//   /go/k/<one-time token>/<page>   → /login.html?next=#/<page>#k=<token>  (choose a first password, then the page)

const SEG = /^[A-Za-z0-9_-]{1,64}$/;

/** Where a /go/ link leads, or null when it isn't one we make. */
export function goTarget(pathname: string): string | null {
  const parts = pathname.replace(/^\/go\/?/, "").replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts[0] === "k") {
    const [, token, ...route] = parts;
    if (!/^[0-9a-f]{48}$/.test(token ?? "") || !route.length || route.length > 6 || !route.every((s) => SEG.test(s))) {
      return null;
    }
    return `/login.html?next=${encodeURIComponent(`#/${route.join("/")}`)}#k=${token}`;
  }
  if (!parts.length || parts.length > 6 || !parts.every((s) => SEG.test(s))) return null;
  return `/app.html#/${parts.join("/")}`;
}
