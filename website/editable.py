"""Marks every element of a built page with a stable data-e key, so the Admin page can edit any part of it and the
edit stays on the same element after later deploys.

The key comes from the element's own tag and content (not its position), plus a count when the same element appears
more than once. Changing an element's content in the code gives it a new key: an edit made to the old content then
shows as "no longer on the page" in the Admin page, instead of landing on the wrong element.
"""

import hashlib
import re

TOKEN = re.compile(
    r"<!--.*?-->|<(script|style|textarea)\b[^>]*>.*?</\1\s*>|</?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*?)?/?>|[^<]+|<",
    re.S | re.I,
)
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
# Inside these, nothing is keyed (drawings and form internals); the element itself still is.
NO_CHILDREN = {"svg", "math", "select", "picture"}
SKIP = {"html", "head", "body", "br", "wbr", "meta", "link", "base", "script", "style", "noscript", "template",
        "option", "source", "track", "param", "col", "colgroup", "tbody", "thead", "tfoot"}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r'\sdata-e="[^"]*"', "", s)).strip()


def tag_editables(html: str) -> str:
    out: list[str] = []
    # Stack of open elements: [tag, index in out of its start tag, keyable]
    stack: list[list] = []
    seen: dict[str, int] = {}
    in_body = False
    blocked = 0  # depth inside NO_CHILDREN elements

    def key_for(tag: str, start: str, inner: str) -> str:
        if tag == "img":
            src = re.search(r'\ssrc="([^"]*)"', start)
            alt = re.search(r'\salt="([^"]*)"', start)
            basis = f"img|{src.group(1) if src else ''}|{alt.group(1) if alt else ''}"
        else:
            basis = f"{tag}|{_norm(inner)}"
        h = hashlib.sha1(basis.encode("utf-8")).hexdigest()[:8]
        n = seen.get(h, 0)
        seen[h] = n + 1
        return h if n == 0 else f"{h}-{n}"

    def mark(i: int, key: str):
        t = out[i]
        out[i] = t[:-2] + f' data-e="{key}"/>' if t.endswith("/>") else t[:-1] + f' data-e="{key}">'

    for m in TOKEN.finditer(html):
        tok = m.group(0)
        if not tok.startswith("<") or tok.startswith("<!") or m.group(1) or tok == "<":
            out.append(tok)
            continue
        name = re.match(r"</?([a-zA-Z][a-zA-Z0-9-]*)", tok).group(1).lower()
        if tok.startswith("</"):
            out.append(tok)
            # close back to the matching element
            for depth in range(len(stack) - 1, -1, -1):
                if stack[depth][0] == name:
                    for el in stack[depth:][::-1]:
                        tag, i, keyable = el
                        if tag in NO_CHILDREN:
                            blocked -= 1
                        if keyable:
                            inner = "".join(out[i + 1:len(out) - 1]) if el is stack[depth] else ""
                            mark(i, key_for(tag, out[i], inner))
                    del stack[depth:]
                    break
            if name == "body":
                in_body = False
            continue
        if name == "body":
            in_body = True
        keyable = in_body and blocked == 0 and name not in SKIP and "data-e=" not in tok
        out.append(tok)
        i = len(out) - 1
        if name in VOID or tok.endswith("/>"):
            if keyable:
                mark(i, key_for(name, tok, ""))
            continue
        if name in NO_CHILDREN:
            blocked += 1
        stack.append([name, i, keyable])
    return "".join(out)


def tag_page(html: str) -> str:
    """Keys for the page's own title and description too ("title", "description")."""
    html = tag_editables(html)
    html = re.sub(r"<title>", '<title data-e="title">', html, count=1)
    html = re.sub(r'<meta name="description"', '<meta data-e="description" name="description"', html, count=1)
    return html
