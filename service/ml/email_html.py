"""What a reader sees in the HTML of an email: visible text, hidden text, links and password boxes.

The HTML is read by an HTML5 parser, so broken or badly nested tags end up where a browser puts them. Hiding is recognised
from attributes and inline styles only. Style sheets are not applied.
"""
import html as html_lib
import re
from typing import NamedTuple

from selectolax.lexbor import LexborHTMLParser

MAX_TAGS = 20_000  # per email; very deep nesting is slow to parse

_NEVER_TEXT = {"script", "style", "title", "template"}
_FALLBACK = {"iframe", "noembed", "noframes", "audio", "video", "canvas", "datalist"}  # inner text is not displayed
_NEW_LINE = {"br", "p", "div", "tr", "li", "h1", "h2", "h3"}

_DISPLAY = re.compile(r"(?:none|block|contents|flex|grid|table|list-item|flow-root|inline|initial|inherit|unset|revert)(?:-[a-z]+)*")
_LENGTH = re.compile(r"([+-]?\d*\.?\d+)(px|pt|pc|em|rem|ex|ch|%|vw|vh|cm|mm|in|q)?")
# Rough size in pixels. A percentage of the screen or of the parent only has to be the right order of magnitude.
_PIXELS = {None: 1, "px": 1, "pt": 1.33, "pc": 16, "em": 16, "rem": 16, "ex": 8, "ch": 8, "%": 5, "vw": 10, "vh": 8, "cm": 38, "mm": 3.8, "in": 96, "q": 0.95}
_COLOURS = {
    "white": (255, 255, 255), "snow": (255, 250, 250), "ivory": (255, 255, 240), "floralwhite": (255, 250, 240), "ghostwhite": (248, 248, 255),
    "mintcream": (245, 255, 250), "azure": (240, 255, 255), "aliceblue": (240, 248, 255), "seashell": (255, 245, 238), "whitesmoke": (245, 245, 245),
    "black": (0, 0, 0), "red": (255, 0, 0), "green": (0, 128, 0), "blue": (0, 0, 255), "navy": (0, 0, 128), "gray": (128, 128, 128), "grey": (128, 128, 128),
    "silver": (192, 192, 192), "yellow": (255, 255, 0), "orange": (255, 165, 0), "purple": (128, 0, 128), "teal": (0, 128, 128), "maroon": (128, 0, 0),
}
_CLEAR = "clear"  # fully see-through


class _State(NamedTuple):
    """Inherited by everything inside an element."""
    gone: bool = False  # nothing inside can be shown again
    invisible: bool = False  # an inner element can switch this one and `tiny` off
    tiny: bool = False
    colour: object = (0, 0, 0)  # (r, g, b), _CLEAR, or None when unknown
    behind: object = (255, 255, 255)

    @property
    def hidden(self) -> bool:
        same = isinstance(self.colour, tuple) and isinstance(self.behind, tuple) and max(abs(a - b) for a, b in zip(self.colour, self.behind)) <= 20
        return self.gone or self.invisible or self.tiny or self.colour == _CLEAR or same


class Page:
    def __init__(self):
        self.text, self.everything, self.hidden = [], [], []
        self.links: list[tuple[str, str]] = []  # (address, text shown for it)
        self.password = False
        self.complete = True


def clean_href(href: str) -> str:
    """The web address a browser would open: tabs and line breaks removed, //host completed. Empty for anything else."""
    href = re.sub(r"[\t\r\n]", "", href).strip("".join(map(chr, range(33))))
    m = re.match(r"(?:(https?):[/\\]*|[/\\]{2,})(.*)", href, re.IGNORECASE | re.DOTALL)
    if not m or not m[2]:
        return ""
    where = re.match(r"[^?#]*", m[2])[0]
    return f"{(m[1] or 'https').lower()}://{where.replace(chr(92), '/')}{m[2][len(where):]}"


def _unescape(css: str) -> str:
    def char(m):
        code = int(m[1], 16) if m[1] else 0
        return m[2] or (chr(code) if 0 < code < 0xD800 or 0xDFFF < code < 0x110000 else "\ufffd")
    return re.sub(r"\\(?:([0-9a-f]{1,6})\s?|(.))", char, css, flags=re.IGNORECASE | re.DOTALL)


def _colour(value: str):
    """(r, g, b), _CLEAR or None."""
    if value == "transparent":
        return _CLEAR
    if value in _COLOURS:
        return _COLOURS[value]
    m = re.fullmatch(r"#([0-9a-f]{3,8})", value)
    if m and len(m[1]) in (3, 4, 6, 8):
        digits = m[1] if len(m[1]) > 4 else "".join(c * 2 for c in m[1])
        r, g, b, a = (int((digits + "ff")[i:i + 2], 16) for i in (0, 2, 4, 6))
        return _CLEAR if a <= 13 else (r, g, b)
    if re.match(r"rgba?\(", value):
        parts = re.findall(r"(\d*\.?\d+)(%?)", value)
        if len(parts) in (3, 4):
            numbers = [float(n) for n, _ in parts]
            if len(parts) == 4 and numbers[3] * (0.01 if parts[3][1] else 1) <= 0.05:
                return _CLEAR
            return tuple(min(255, round(n * (2.55 if percent else 1))) for n, (_, percent) in zip(numbers[:3], parts))
    return None


def _style(css: str) -> dict[str, str]:
    """Inline style as {property: value}. The last value wins, unless an earlier one is !important. Values a browser rejects are left out."""
    out, fixed = {}, set()
    for rule in _unescape(re.sub(r"/\*.*?(?:\*/|$)", "", css, flags=re.DOTALL)).lower().split(";"):
        name, _, value = rule.partition(":")
        name, important = name.strip(), "!important" in value.replace(" ", "")
        value = " ".join(value.partition("!")[0].split())
        unknown_colour = name == "color" and name in out and value.isalpha() and value not in _COLOURS and value != "transparent"
        bad_size = name == "font-size" and not (_LENGTH.match(value) or re.fullmatch(r"[a-z]*(?:small|smaller|medium|large|larger|inherit|initial|unset|revert)|(?:calc|var|clamp|min|max)\(.*", value))
        if not value or (name in fixed and not important) or (name == "display" and not _DISPLAY.fullmatch(value)) or unknown_colour or bad_size:
            continue
        if name == "font":  # shorthand: the size is the first length, with or without "/line-height"
            size = next((t.partition("/")[0] for t in value.split() if re.fullmatch(r"(?:0*\.?0+|\d*\.?\d+(?:px|pt|pc|em|rem|ex|ch|%|vw|vh|cm|mm|in|q))", t.partition("/")[0])), None)
            if size:
                out["font-size"] = size
        out[name] = value
        if important:
            fixed.add(name)
    return out


def _pixels(value: str | None) -> float | None:
    m = _LENGTH.match(value or "")
    return float(m[1]) * _PIXELS[m[2]] if m else None


def _at_most(value: str | None, limit: float) -> bool:
    size = _pixels(value)
    return size is not None and size <= limit


def _off_screen(style: dict) -> bool:
    if style.get("position") in ("absolute", "fixed", "relative", "sticky"):
        for side in ("left", "right", "top", "bottom"):
            size = _pixels(style.get(side))
            if size is not None and not -500 < size < 3000:
                return True
    if any(_at_most(style.get(k), -500) for k in ("text-indent", "margin-left", "margin-top", "margin-right")):
        return True
    if any(_at_most(t, -500) for t in style.get("margin", "").split()):
        return True
    moved = re.search(r"(?:translate|scale)[a-z0-9]*\(([^)]*)\)", style.get("transform", ""))
    if moved:
        sizes = [_pixels(x.strip()) or 0 for x in moved[1].split(",")]
        return min(sizes) <= -500 if "translate" in style["transform"] else 0 in sizes
    clip = re.match(r"rect\((.*)\)", style.get("clip", ""))
    if clip and all((_pixels(x) or 0) <= 1 for x in re.split(r"[\s,]+", clip[1].strip())):
        return True
    return bool(re.match(r"inset\((?:[5-9]\d|100)(?:\.\d+)?%|circle\(0", style.get("clip-path", "")))


def _inside(state: _State, tag: str, a: dict) -> _State:
    """State of the contents of an element."""
    style = _style(a["style"][:20_000]) if a.get("style") else {}
    display = style.get("display", "none" if "hidden" in a or (tag == "dialog" and "open" not in a) else "")
    small_box = style.get("overflow", "").startswith(("hidden", "clip")) and any(
        _at_most(style.get(k), 1) for k in ("height", "max-height", "width", "max-width"))
    see_through = _LENGTH.match(style.get("opacity", "")) and float(_LENGTH.match(style["opacity"])[1]) <= 0.05
    gone = bool(state.gone or tag in _FALLBACK or display == "none" or small_box or see_through or style.get("content-visibility") == "hidden" or _off_screen(style))

    invisible = state.invisible
    if style.get("visibility") in ("hidden", "collapse", "visible"):
        invisible = style["visibility"] != "visible"
    tiny, size = state.tiny, style.get("font-size", "")
    # A size relative to a tiny parent is still tiny.
    if size and not (tiny and re.search(r"(?:\d(?:em|ex|ch|%)|smaller|larger|inherit|unset)$", size)):
        tiny = _at_most(size, 5 if size.endswith("%") else 1)  # 1% or 1px

    colour = (0, 0, 238) if tag == "a" else state.colour
    own = style.get("color") or (a.get("color") if tag == "font" else a.get("text") if tag == "body" else "") or ""
    if own and own not in ("inherit", "currentcolor", "unset"):
        colour = _colour(own.strip().lower())
    behind = state.behind
    paint = f"{style.get('background', '')} {style.get('background-color', '')}".strip() or (a.get("bgcolor") or "").strip().lower()
    if paint and paint not in ("none", "transparent", "inherit"):
        if "url(" in paint or "gradient" in paint:
            behind = None
        else:
            found = [c for c in map(_colour, re.findall(r"rgba?\([^)]*\)|[^\s]+", paint)) if c]
            behind = behind if found == [_CLEAR] else found[-1] if found else None
    if a.get("background"):
        behind = None
    return _State(gone, invisible, tiny, colour, behind)


def read_page(source: str, max_tags: int = MAX_TAGS) -> Page:
    """Beyond max_tags only the plain words and web addresses are taken, and `complete` is False."""
    page = Page()
    source, rest = _cut(source, max_tags)
    links = []  # [address, [shown text]]
    root = LexborHTMLParser(source).root
    todo = [(root, _State(), None)] if root is not None else []
    while todo:
        node, state, link = todo.pop()
        tag = node.tag
        if tag == "-text":
            data = node.text_content or ""
            page.everything.append(data)
            if state.hidden:
                page.hidden.append(data)
            else:
                page.text.append(data)
                if link is not None:
                    links[link][1].append(data)
            continue
        if tag in _NEVER_TEXT or tag in ("-comment", "_comment"):
            continue
        a = {k.lower(): v or "" for k, v in node.attributes.items()}
        state = _inside(state, tag, a)
        if tag == "a":
            link = len(links)
            links.append([a.get("href") or a.get("xlink:href", ""), []])
        else:
            for name in {"area": ("href",), "form": ("action",), "input": ("formaction",), "button": ("formaction",)}.get(tag, ()):
                links.append([a.get(name, ""), []])
        page.password = page.password or (tag == "input" and a.get("type", "").strip().lower() == "password")
        if tag in _NEW_LINE:
            page.text.append("\n")
            page.everything.append("\n")
        children, child = [], node.child
        while child is not None:
            children.append((child, state, link))
            child = child.next
        todo.extend(reversed(children))
    if rest:
        page.complete = False
        rest = html_lib.unescape(rest)
        links += [[u, []] for u in re.findall(r"https?://[^\s\"'<>]+", rest, re.IGNORECASE)]
        words = re.sub(r"<[^<>]*>", " ", rest)
        page.text.append(words)
        page.everything.append(words)
    for href, shown in links:
        href = clean_href(href)
        if href:
            page.links.append((href, " ".join("".join(shown).split())))
    return page


def _cut(source: str, max_tags: int) -> tuple[str, str]:
    if source.count("<") <= max_tags:
        return source, ""
    at = 0
    for i, m in enumerate(re.finditer("<", source)):
        at = m.start()
        if i == max_tags:
            break
    return source[:at], source[at:]
