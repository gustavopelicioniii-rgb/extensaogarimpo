"""Renders the visual track for video 01 (GTA 6 Launch Day Guide).

Original motion graphics only: no game footage, logos or characters.
Timing comes from the narration blocks in ../audio/01-narration.txt.
If ../audio/01*.mp3 ... 09*.mp3 exist, block durations come from the real
audio and the narration is muxed into the final MP4. Otherwise durations are
estimated from word count, so the edit can be built before the audio arrives.

Usage:
  python render.py              # full render
  python render.py --preview    # a few PNG stills in out/preview
"""
from __future__ import annotations

import argparse
import math
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1920, 1080, 30
HERE = Path(__file__).resolve().parent
AUDIO_DIR = HERE.parent / "audio"
NARRATION = AUDIO_DIR / "01-narration.txt"
OUT = HERE / "out"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
WORDS_PER_SEC = 2.45  # calm narrator pace, used only without real audio

# palette
NIGHT = (18, 10, 36)
MAGENTA = (122, 31, 107)
ORANGE = (255, 122, 69)
PINK = (255, 61, 139)
CYAN = (61, 232, 255)
YELLOW = (255, 210, 63)
WHITE = (255, 255, 255)
CARD = (14, 8, 30, 215)
GREEN = (60, 230, 140)

FONT_DIR = "C:/Windows/Fonts/"


def font(name: str, size: int, variation: Optional[str] = None) -> ImageFont.FreeTypeFont:
    f = ImageFont.truetype(FONT_DIR + name, size)
    if variation:
        try:
            names = [n.decode() if isinstance(n, bytes) else n for n in f.get_variation_names()]
            if variation in names:
                f.set_variation_by_name(variation)
        except Exception:
            pass
    return f


F_HEAD = font("bahnschrift.ttf", 62, "Bold")
F_HEAD_NUM = font("bahnschrift.ttf", 62, "Bold")
F_ITEM = font("bahnschrift.ttf", 48, "SemiBold")
F_ITEM_SMALL = font("bahnschrift.ttf", 38, "SemiBold")
F_LABEL = font("bahnschrift.ttf", 30, "Bold")
F_BIG = font("impact.ttf", 230)
F_BIG_MED = font("impact.ttf", 150)
F_SUB = font("bahnschrift.ttf", 54, "SemiBold")
F_TITLE = font("impact.ttf", 128)


def ease(x: float) -> float:
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


# ---------------------------------------------------------------- background

def _palm(draw: ImageDraw.ImageDraw, base_x: int, base_y: int, height: int, lean: float, color) -> None:
    pts_l, pts_r = [], []
    for i in range(21):
        t = i / 20
        x = base_x + lean * height * (t ** 1.6)
        y = base_y - height * t
        w = 18 * (1 - t) + 7
        pts_l.append((x - w, y))
        pts_r.append((x + w, y))
    draw.polygon(pts_l + pts_r[::-1], fill=color)
    top_x = base_x + lean * height
    top_y = base_y - height
    for ang in (-160, -130, -100, -70, -40, -10, 20, 200):
        a = math.radians(ang)
        length = height * 0.42
        tip = (top_x + math.cos(a) * length, top_y + math.sin(a) * length * 0.55 + length * 0.25)
        mid = ((top_x + tip[0]) / 2, (top_y + tip[1]) / 2 - 30)
        nx, ny = -(tip[1] - top_y), tip[0] - top_x
        n = math.hypot(nx, ny) or 1
        nx, ny = nx / n * 26, ny / n * 26
        draw.polygon([(top_x, top_y), (mid[0] + nx, mid[1] + ny), tip, (mid[0] - nx, mid[1] - ny)], fill=color)


def build_backgrounds() -> list[Image.Image]:
    horizon = 640
    sky = Image.new("RGB", (W, H), NIGHT)
    px = sky.load()
    for y in range(horizon):
        t = y / horizon
        if t < 0.6:
            k = t / 0.6
            c = tuple(int(NIGHT[i] + (MAGENTA[i] - NIGHT[i]) * k) for i in range(3))
        else:
            k = (t - 0.6) / 0.4
            c = tuple(int(MAGENTA[i] + (ORANGE[i] - MAGENTA[i]) * k) for i in range(3))
        for x in range(W):
            px[x, y] = c
    d = ImageDraw.Draw(sky)
    d.rectangle([0, horizon, W, H], fill=(11, 7, 22))

    # sun with stripes
    sun = Image.new("RGBA", (520, 520), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sun)
    for r in range(260, 0, -2):
        k = r / 260
        c = (255, int(210 - 120 * (1 - k) * 0.2 - 90 * k), int(63 + 60 * k), 255)
        sd.ellipse([260 - r, 260 - r, 260 + r, 260 + r], fill=c)
    mask = Image.new("L", (520, 520), 255)
    md = ImageDraw.Draw(mask)
    y, gap = 300, 6
    while y < 520:
        md.rectangle([0, y, 520, y + gap], fill=0)
        y += 26
        gap += 3
    sun.putalpha(Image.composite(sun.getchannel("A"), Image.new("L", (520, 520), 0), mask))
    sun_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sun_layer.alpha_composite(sun, (W // 2 - 260, horizon - 400))
    glow = sun_layer.filter(ImageFilter.GaussianBlur(40))
    sky = sky.convert("RGBA")
    sky.alpha_composite(glow)
    sky.alpha_composite(sun_layer)
    d = ImageDraw.Draw(sky)
    d.rectangle([0, horizon, W, H], fill=(11, 7, 22, 255))

    palms = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pd = ImageDraw.Draw(palms)
    sil = (20, 8, 34, 255)
    _palm(pd, 140, horizon + 30, 520, 0.25, sil)
    _palm(pd, 300, horizon + 30, 380, -0.2, sil)
    _palm(pd, 1780, horizon + 30, 560, -0.22, sil)
    _palm(pd, 1620, horizon + 30, 360, 0.18, sil)
    sky.alpha_composite(palms)

    # darken the middle so cards stay readable
    shade = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shade).rectangle([0, 0, W, H], fill=(8, 4, 18, 70))
    sky.alpha_composite(shade)

    frames = []
    vp = (W / 2, horizon)
    for f in range(FPS):
        img = sky.copy()
        g = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        gd = ImageDraw.Draw(g)
        phase = f / FPS
        for i in range(14):
            z = (i + phase) / 14
            yy = horizon + (H - horizon) * (z ** 2.2)
            a = int(40 + 150 * z)
            gd.line([(0, yy), (W, yy)], fill=(PINK[0], PINK[1], PINK[2], a), width=2)
        for i in range(-16, 17):
            x_bottom = W / 2 + i * 260
            gd.line([vp, (x_bottom, H)], fill=(PINK[0], PINK[1], PINK[2], 110), width=2)
        img.alpha_composite(g)
        frames.append(img)
    return frames


# ---------------------------------------------------------------- sprites

def text_size(txt: str, f) -> tuple[int, int, int, int]:
    return ImageDraw.Draw(Image.new("RGBA", (1, 1))).textbbox((0, 0), txt, font=f)


def text_sprite(txt: str, f, fill=WHITE, stroke=0, stroke_fill=(0, 0, 0)) -> Image.Image:
    l, t, r, b = text_size(txt, f)
    pad = stroke + 4
    img = Image.new("RGBA", (r - l + pad * 2, b - t + pad * 2), (0, 0, 0, 0))
    ImageDraw.Draw(img).text((pad - l, pad - t), txt, font=f, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)
    return img


def shadowed(sprite: Image.Image, radius: int = 18, opacity: int = 150) -> Image.Image:
    pad = radius * 2
    out = Image.new("RGBA", (sprite.width + pad * 2, sprite.height + pad * 2), (0, 0, 0, 0))
    sh = Image.new("RGBA", out.size, (0, 0, 0, 0))
    a = sprite.getchannel("A").point(lambda v: v * opacity // 255)
    blk = Image.new("RGBA", sprite.size, (0, 0, 0, 255))
    blk.putalpha(a)
    sh.alpha_composite(blk, (pad, pad + 8))
    sh = sh.filter(ImageFilter.GaussianBlur(radius))
    out.alpha_composite(sh)
    out.alpha_composite(sprite, (pad, pad))
    return out


def card(lines: list[tuple[str, object, tuple]], width: Optional[int] = None, accent=CYAN, padding=34, gap=14) -> Image.Image:
    sizes = [text_size(t, f) for t, f, _ in lines]
    tw = max(s[2] - s[0] for s in sizes)
    th = sum(s[3] - s[1] for s in sizes) + gap * (len(lines) - 1)
    w = width or tw + padding * 2 + 14
    h = th + padding * 2
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=22, fill=CARD, outline=accent + (160,), width=2)
    d.rounded_rectangle([0, 0, 12, h - 1], radius=6, fill=accent + (255,))
    y = padding
    for (t, f, col), s in zip(lines, sizes):
        d.text((padding + 14 - s[0], y - s[1]), t, font=f, fill=col)
        y += s[3] - s[1] + gap
    return shadowed(img)


def header(num: str, title: str) -> Image.Image:
    a = text_sprite(num, F_HEAD_NUM if num.isalnum() else font("seguisym.ttf", 62), fill=CYAN)
    b = text_sprite(title.upper(), F_HEAD, fill=WHITE)
    w = a.width + 24 + b.width
    h = max(a.height, b.height) + 22
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    img.alpha_composite(a, (0, 0))
    img.alpha_composite(b, (a.width + 24, 0))
    ImageDraw.Draw(img).rectangle([0, h - 8, min(w, 360), h - 1], fill=PINK + (255,))
    return shadowed(img, 14, 170)


def pill(txt: str, bg, fg=WHITE, f=None) -> Image.Image:
    f = f or F_LABEL
    l, t, r, b = text_size(txt, f)
    w, h = r - l + 56, b - t + 30
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=h // 2, fill=bg + (255,) if len(bg) == 3 else bg)
    d.text((28 - l, 15 - t), txt, font=f, fill=fg)
    return shadowed(img, 10, 140)


def big_stat(value: str, sub: str, color=YELLOW, f=None) -> Image.Image:
    f = f or F_BIG
    v = text_sprite(value, f, fill=color, stroke=6, stroke_fill=(30, 8, 40))
    s = text_sprite(sub.upper(), F_SUB, fill=WHITE, stroke=3, stroke_fill=(20, 6, 30))
    w = max(v.width, s.width)
    img = Image.new("RGBA", (w, v.height + s.height + 10), (0, 0, 0, 0))
    img.alpha_composite(v, ((w - v.width) // 2, 0))
    img.alpha_composite(s, ((w - s.width) // 2, v.height + 10))
    return shadowed(img, 22, 170)


def means_card(txt: str) -> Image.Image:
    return card([("WHAT THIS MEANS FOR YOU", F_LABEL, CYAN), (txt, F_ITEM, WHITE)], accent=YELLOW)


def source_tag(txt: str) -> Image.Image:
    return pill("SOURCE: " + txt.upper(), (40, 20, 70), fg=(220, 220, 240), f=font("bahnschrift.ttf", 26, "SemiBold"))


F_SYM = font("seguisym.ttf", 48)


def numbered(n: str, txt: str, accent=PINK, width=1100) -> Image.Image:
    """Card with a leading number or symbol. Symbols use Segoe UI Symbol (Bahnschrift lacks them)."""
    padding = 26
    lead_font = F_ITEM if n.isalnum() or n == "$" or n == "+" else F_SYM
    lead = text_sprite(n, lead_font, fill=accent)
    body = text_sprite(txt, F_ITEM, fill=WHITE)
    h = max(lead.height, body.height) + padding * 2
    w = width
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=22, fill=CARD, outline=accent + (160,), width=2)
    d.rounded_rectangle([0, 0, 12, h - 1], radius=6, fill=accent + (255,))
    img.alpha_composite(lead, (padding + 14, (h - lead.height) // 2))
    img.alpha_composite(body, (padding + 14 + 70, (h - body.height) // 2))
    return shadowed(img)


def star(draw, cx, cy, r, fill):
    pts = []
    for i in range(10):
        ang = -math.pi / 2 + i * math.pi / 5
        rr = r if i % 2 == 0 else r * 0.45
        pts.append((cx + math.cos(ang) * rr, cy + math.sin(ang) * rr))
    draw.polygon(pts, fill=fill)


# ---------------------------------------------------------------- scene model

@dataclass
class El:
    sprite: Optional[Image.Image] = None
    x: int = 0
    y: int = 0
    t_in: float = 0.0
    t_out: Optional[float] = None
    anchor: str = "tl"  # tl, center, tr, bc
    dy: int = 34
    dyn: Optional[Callable[[float], Image.Image]] = None  # progress-based sprite
    dyn_len: float = 1.4
    kind: str = "content"  # header, source, means, content
    _cache: dict = field(default_factory=dict)

    def sprite_at(self, t: float) -> Image.Image:
        if self.dyn is None:
            return self.sprite
        p = round(ease((t - self.t_in) / self.dyn_len), 2)
        if p not in self._cache:
            self._cache[p] = self.dyn(p)
        return self._cache[p]


def place(sprite: Image.Image, x: int, y: int, anchor: str) -> tuple[int, int]:
    if anchor == "center":
        return x - sprite.width // 2, y - sprite.height // 2
    if anchor == "tr":
        return x - sprite.width, y
    if anchor == "bc":
        return x - sprite.width // 2, y - sprite.height
    if anchor == "br":
        return x - sprite.width, y - sprite.height
    return x, y


def faded(sprite: Image.Image, alpha: float, cache: dict) -> Image.Image:
    if alpha >= 0.999:
        return sprite
    key = (id(sprite), round(alpha, 2))
    if key not in cache:
        s = sprite.copy()
        s.putalpha(s.getchannel("A").point(lambda v: int(v * alpha)))
        cache[key] = s
    return cache[key]


# ---------------------------------------------------------------- scenes

def make_scenes(blocks: list[dict]) -> list[list[El]]:
    scenes = []
    for b in blocks:
        text, dur = b["text"], b["dur"]

        def cue(phrase: str, text=text, dur=dur) -> float:
            i = text.find(phrase)
            if i < 0:
                raise ValueError(f"cue not found: {phrase!r}")
            return dur * i / len(text)

        n = b["num"]
        els: list[El] = []
        HX, HY = 110, 70
        MEANS_Y = 1010
        SRC = (1830, 150)

        if n == 1:
            els.append(El(big_stat("212 GB", "the download size"), W // 2, 470, 0.15, cue("It unlocks"), "center"))
            els.append(El(big_stat("MIDNIGHT", "local time  ·  november 19", color=CYAN), W // 2, 470, cue("It unlocks"), cue("And a few habits"), "center"))
            els.append(El(big_stat("GTA 5 HABITS", "will get you arrested", color=PINK, f=F_BIG_MED), W // 2, 470, cue("And a few habits"), cue("This is your launch-day"), "center"))
            title = big_stat("LAUNCH DAY GUIDE", "download · settings · spoilers · first hour", color=YELLOW, f=F_TITLE)
            els.append(El(title, W // 2, 430, cue("This is your launch-day"), None, "center"))
            els.append(El(pill("GTA 6", PINK, f=font("impact.ttf", 70)), W // 2, 250, cue("This is your launch-day"), None, "center"))
            els.append(El(pill("DROP A LIKE", (255, 255, 255), fg=(30, 10, 50), f=font("bahnschrift.ttf", 44, "Bold")), W // 2, 720, cue("Drop a like"), None, "center"))

        elif n == 2:
            els.append(El(header("01", "The Download"), HX, HY, 0.1))
            els.append(El(source_tag("Rockstar Games"), *SRC, cue("Rockstar says"), None, "tr"))

            def bar(p: float) -> Image.Image:
                w, h = 1100, 150
                img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
                d = ImageDraw.Draw(img)
                d.text((0, 0), "STORAGE NEEDED", font=F_LABEL, fill=CYAN)
                d.rounded_rectangle([0, 50, w - 1, 120], radius=35, fill=(20, 10, 40, 230), outline=CYAN + (200,), width=3)
                fw = int((w - 12) * p)
                if fw > 40:
                    d.rounded_rectangle([6, 56, 6 + fw, 114], radius=29, fill=PINK + (255,))
                gb = int(212 * p)
                label = f"UP TO {gb} GB"
                d.text((w - 6 - text_size(label, F_LABEL)[2], 4), label, font=F_LABEL, fill=YELLOW)
                return shadowed(img, 12, 140)

            els.append(El(None, 110, 190, cue("Rockstar says"), dyn=bar, dyn_len=1.6))
            els.append(El(pill("PS5  ·  XBOX SERIES X|S", (40, 20, 70)), 110, 360, cue("Rockstar says") + 0.6))
            steps = [("1", "Check your real free space", "First, check"),
                     ("2", "Delete or move 1–2 big games", "Second, delete"),
                     ("3", "Preload NOW (open since Nov 10)", "Third, if you bought"),
                     ("4", "Rest mode = downloads overnight", "And fourth")]
            for i, (k, t, c) in enumerate(steps):
                els.append(El(numbered(k, t), 110, 450 + i * 128, cue(c)))
            els.append(El(means_card("Play at launch, not next weekend"), W // 2, MEANS_Y, cue("What this means"), None, "bc"))

        elif n == 3:
            els.append(El(header("02", "Unlock Time"), HX, HY, 0.1))
            els.append(El(source_tag("Rockstar Games Support"), *SRC, cue("Rockstar's support page"), None, "tr"))
            els.append(El(big_stat("MIDNIGHT", "local time · nov 19 · every region", color=CYAN, f=F_BIG_MED), W // 2, 380, cue("Rockstar's support page"), None, "center"))
            zones = [("NEW ZEALAND / AUSTRALIA", "Players in New Zealand", "1ST"),
                     ("EUROPE", "Europe follows", "THEN"),
                     ("THE AMERICAS", "and the Americas", "LAST")]
            xs = [380, 960, 1540]
            for (z, c, tag), x in zip(zones, xs):
                els.append(El(card([(tag, F_LABEL, YELLOW), (z, F_ITEM_SMALL, WHITE)], accent=PINK), x, 650, cue(c), None, "center"))
            els.append(El(means_card("Plan your night. Play fresh."), W // 2, MEANS_Y, cue("What this means"), None, "bc"))

        elif n == 4:
            els.append(El(header("03", "Settings to Change"), HX, HY, 0.1))
            els.append(El(source_tag("Hands-on previews"), *SRC, cue("According to the hands-on"), None, "tr"))
            rows = [("AIMING", "Free aim · light assist · adjustable", "Aiming."),
                    ("CAMERA", "Distance / field of view", "Camera."),
                    ("SUBTITLES", "ON", "Subtitles."),
                    ("MOTION BLUR + FILM GRAIN", "Lower if motion sick", "Motion blur"),
                    ("GRAPHICS MODE", "Performance  or  Quality", "Graphics mode.")]
            for i, (k, v, c) in enumerate(rows):
                spr = card([(k, F_LABEL, CYAN), (v, F_ITEM_SMALL, WHITE)], width=1250, accent=CYAN, padding=22, gap=8)
                els.append(El(spr, 110, 185 + i * 140, cue(c)))
            els.append(El(means_card("Fix the controls before habits form"), W // 2, MEANS_Y, cue("What this means"), None, "bc"))

        elif n == 5:
            els.append(El(header("04", "Avoid Spoilers"), HX, HY, 0.1))
            chips = ["character names", "\"ending\"", "\"leak\""]
            for i, c in enumerate(chips):
                els.append(El(pill("MUTE:  " + c.upper(), PINK, f=font("bahnschrift.ttf", 40, "Bold")), 110 + i * 560, 220, cue("Mute keywords") + i * 0.5))
            els.append(El(numbered("▶", "YouTube autoplay: OFF", accent=CYAN), 110, 380, cue("Turn off autoplay")))
            els.append(El(numbered("◼", "Pause recommendations", accent=CYAN), 110, 510, cue("And pause")))
            badge = big_stat("NO SPOILERS", "unless the title says so", color=GREEN, f=F_BIG_MED)
            els.append(El(badge, W // 2, 820, cue("So here's my promise"), None, "center"))

        elif n == 6:
            els.append(El(header("05", "Your First Hour"), HX, HY, 0.1))
            items = [("1", "Don't skip the opening", "One:"),
                     ("2", "Learn the phone early", "Two:"),
                     ("3", "One side activity first", "Three:"),
                     ("4", "Save often", "Four:"),
                     ("5", "Explore one neighborhood on foot", "Five:")]
            for i, (k, t, c) in enumerate(items):
                els.append(El(numbered(k, t, accent=YELLOW), 110, 190 + i * 125, cue(c)))
            els.append(El(means_card("Slow down in the first hours"), W // 2, MEANS_Y, cue("What this means"), None, "bc"))

        elif n == 7:
            els.append(El(header("06", "GTA 5 Habits That Get You Killed"), HX, HY, 0.1))
            els.append(El(source_tag("Hands-on previews"), *SRC, cue("Here's what the hands-on"), None, "tr"))
            triggers = ["A WITNESS", "A VICTIM REPORT", "A SECURITY SYSTEM"]
            els.append(El(text_sprite("WANTED LEVEL ONLY IF...", F_LABEL, fill=CYAN), 110, 210, cue("you only get a wanted level")))
            for i, t in enumerate(triggers):
                els.append(El(pill(t, (40, 20, 70), f=font("bahnschrift.ttf", 40, "Bold")), 110 + i * 520, 260, cue("you only get a wanted level") + 0.4 + i * 0.6))

            def stars(p: float) -> Image.Image:
                w, h = 1100, 170
                img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
                d = ImageDraw.Draw(img)
                filled = p * 6
                for i in range(6):
                    cx = 90 + i * 184
                    star(d, cx, 85, 72, (60, 40, 80, 255))
                    if filled > i:
                        star(d, cx, 85, 72, YELLOW + (int(255 * min(1, filled - i)),))
                return shadowed(img, 14, 160)

            els.append(El(None, W // 2 - 550, 420, cue("six stars") - 0.4, dyn=stars, dyn_len=1.8))
            els.append(El(text_sprite("UP TO 6 STARS", F_SUB, fill=YELLOW, stroke=3, stroke_fill=(30, 8, 40)), W // 2, 640, cue("six stars"), None, "center"))
            els.append(El(pill("NPCs REACT  ·  FIGHT BACK  ·  CALL FOR HELP", PINK, f=font("bahnschrift.ttf", 36, "Bold")), W // 2, 760, cue("People react"), None, "center"))
            els.append(El(means_card("Leonida is NOT a bigger Los Santos"), W // 2, MEANS_Y, cue("What this means"), None, "bc"))

        elif n == 8:
            els.append(El(header("07", "Money"), HX, HY, 0.1))
            els.append(El(source_tag("Hands-on previews"), *SRC, cue("The previews say"), None, "tr"))
            tips = [("✕", "Don't blow your first payday on cars", "Don't spend", PINK),
                    ("$", "Carried cash is lost if you die", "Watch the cash", YELLOW),
                    ("→", "Deposit before big risks", "So deposit", CYAN),
                    ("+", "Armor and ammo first", "And buy armor", GREEN)]
            for i, (k, t, c, col) in enumerate(tips):
                els.append(El(numbered(k, t, accent=col, width=1250), 110, 200 + i * 150, cue(c)))

        elif n == 9:
            els.append(El(header("✓", "Your Launch Checklist"), HX, HY, 0.1))
            checks = ["Storage cleared", "Preload started", "Unlock time checked",
                      "Settings planned", "Spoilers muted", "First-hour plan ready"]
            cues = ["storage cleared", "preload started", "unlock time checked",
                    "settings planned", "spoilers muted", "first-hour plan ready"]
            for i, (t, c) in enumerate(zip(checks, cues)):
                col, row = i % 2, i // 2
                els.append(El(numbered("✓", t, accent=GREEN, width=780), 110 + col * 850, 230 + row * 150, cue(c)))
            els.append(El(card([("COMMENT BELOW", F_LABEL, CYAN), ("What's the FIRST thing you'll do in GTA 6?", F_ITEM, WHITE)], accent=PINK), W // 2, 440, cue("Now tell me"), None, "center", kind="means"))
            els.append(El(pill("SUBSCRIBE", (230, 33, 23), f=font("bahnschrift.ttf", 52, "Bold")), W // 2 - 20, 700, cue("hit like and subscribe"), None, "tr", kind="means"))
            els.append(El(pill("LIKE", (255, 255, 255), fg=(30, 10, 50), f=font("bahnschrift.ttf", 52, "Bold")), W // 2 + 20, 700, cue("hit like and subscribe"), None, "tl", kind="means"))
            els.append(El(text_sprite("SEE YOU IN THE NEXT ONE", F_SUB, fill=YELLOW, stroke=3, stroke_fill=(30, 8, 40)), W // 2, 880, cue("See you"), None, "center", kind="means"))

        # The takeaway beat: when a "means" element arrives, the list clears and the takeaway sits alone in the center.
        for el in els:
            if el.sprite is not None and el.kind == "content" and el.y == HY and el.x == HX:
                el.kind = "header"
            if el.anchor == "tr" and el.y == SRC[1]:
                el.kind = "source"
            if el.anchor == "bc" and el.y == MEANS_Y:
                el.kind = "means"
        means_times = [el.t_in for el in els if el.kind == "means"]
        if means_times:
            tm = min(means_times)
            for el in els:
                if el.kind == "content" and el.t_out is None:
                    el.t_out = tm
                if el.kind == "means" and el.anchor == "bc":
                    el.anchor, el.y = "center", 560

        scenes.append(els)
    return scenes


# ---------------------------------------------------------------- timing

def parse_blocks() -> list[dict]:
    raw = NARRATION.read_text(encoding="utf-8")
    parts = re.split(r"^=== (\d+) (.+?) ===\s*$", raw, flags=re.M)
    blocks = []
    for i in range(1, len(parts), 3):
        num, title, body = int(parts[i]), parts[i + 1].strip(), " ".join(parts[i + 2].split())
        blocks.append({"num": num, "title": title, "text": body})
    return blocks


def audio_duration(path: Path) -> float:
    r = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):(\d+\.\d+)", r.stderr)
    if not m:
        raise RuntimeError(f"Could not read duration of {path}")
    h, mi, s = m.groups()
    return int(h) * 3600 + int(mi) * 60 + float(s)


def find_audio(num: int) -> Optional[Path]:
    for ext in ("mp3", "wav", "m4a"):
        hits = sorted(AUDIO_DIR.glob(f"{num:02d}*.{ext}"))
        if hits:
            return hits[0]
    return None


def assign_durations(blocks: list[dict]) -> bool:
    audio = [find_audio(b["num"]) for b in blocks]
    real = all(audio)
    for b, a in zip(blocks, audio):
        if real:
            b["audio"] = a
            b["dur"] = audio_duration(a)
        else:
            b["dur"] = len(b["text"].split()) / WORDS_PER_SEC + 0.6
    return real


# ---------------------------------------------------------------- render

def chapter_bar(img: Image.Image, t: float, starts: list[float], total: float) -> None:
    d = ImageDraw.Draw(img)
    y = H - 10
    d.rectangle([0, y, W, H], fill=(25, 12, 45, 255))
    d.rectangle([0, y, int(W * t / total), H], fill=PINK + (255,))
    for s in starts[1:]:
        x = int(W * s / total)
        d.rectangle([x - 2, y, x + 2, H], fill=(10, 5, 20, 255))


# ---------------------------------------------------------------- b-roll background

BROLL_DIR = HERE / "broll"
IMG_SECS = 4.5          # a new image every ~4.5 s keeps the pace dynamic
TRANS = 0.45            # crossfade length between images
BASE_SCALE = 1.12       # images are stored slightly larger for zoom/pan room


def load_broll(folder: Path) -> list[Image.Image]:
    files = sorted(p for p in folder.glob("*") if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"))
    out = []
    bw, bh = int(W * BASE_SCALE), int(H * BASE_SCALE)
    for f in files:
        im = Image.open(f).convert("RGB")
        r = max(bw / im.width, bh / im.height)
        im = im.resize((math.ceil(im.width * r), math.ceil(im.height * r)), Image.LANCZOS)
        l, t = (im.width - bw) // 2, (im.height - bh) // 2
        out.append(im.crop((l, t, l + bw, t + bh)))
    return out


def build_overlay() -> Image.Image:
    """Dark gradient + neon tint so text stays readable over any image."""
    ov = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(ov)
    for y in range(H):
        k = y / H
        a = int(165 - 70 * math.sin(math.pi * k))  # darker at top and bottom
        d.line([(0, y), (W, y)], fill=(12, 4, 26, a))
    ov.alpha_composite(Image.new("RGBA", (W, H), (120, 20, 110, 38)))
    return ov


def build_segments(blocks, starts) -> list[tuple[float, float, int, bool]]:
    """(start, end, image index, starts_block): every block is cut into shots of ~IMG_SECS."""
    segs, idx = [], 0
    for b, s in zip(blocks, starts):
        n = max(1, round(b["dur"] / IMG_SECS))
        step = b["dur"] / n
        for k in range(n):
            segs.append((s + k * step, s + (k + 1) * step, idx, k == 0))
            idx += 1
    return segs


class Background:
    def __init__(self, blocks, starts, total):
        self.images = load_broll(BROLL_DIR) if BROLL_DIR.exists() else []
        self.synth = None if self.images else build_backgrounds()
        self.overlay = build_overlay() if self.images else None
        self.segs = build_segments(blocks, starts)

    def _kenburns(self, seg_i: int, T: float) -> Image.Image:
        s0, s1, idx, _ = self.segs[seg_i]
        img = self.images[idx % len(self.images)]
        p = max(0.0, min(1.0, (T - s0) / max(0.01, s1 - s0 + TRANS)))
        z = 1.0 + 0.10 * (p if idx % 2 == 0 else 1 - p)          # slow zoom in or out
        cw, ch = img.width / z, img.height / z
        dirs = [(1, 0), (-1, 0), (0, 1), (1, 1), (-1, 1), (0, -1)]
        dx, dy = dirs[idx % len(dirs)]
        mx, my = (img.width - cw) / 2, (img.height - ch) / 2
        cx = img.width / 2 + dx * mx * (p - 0.5) * 1.6
        cy = img.height / 2 + dy * my * (p - 0.5) * 1.6
        box = (cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2)
        return img.resize((W, H), Image.BILINEAR, box=box).convert("RGBA")

    def frame(self, T: float) -> Image.Image:
        if self.synth:
            return self.synth[int(T * FPS) % FPS].copy()
        si = max(i for i, sg in enumerate(self.segs) if sg[0] <= T + 1e-9)
        cur = self._kenburns(si, T)
        s0, _, _, block_start = self.segs[si]
        dt = T - s0
        if si > 0 and dt < TRANS:
            prev = self._kenburns(si - 1, T)
            k = ease(dt / TRANS)
            if block_start:  # chapter change: punch-in on the new shot
                z = 1.0 + 0.08 * (1 - k)
                big = cur.resize((int(W * z), int(H * z)), Image.BILINEAR)
                ox, oy = (big.width - W) // 2, (big.height - H) // 2
                cur = big.crop((ox, oy, ox + W, oy + H))
            cur = Image.blend(prev, cur, k)
        cur.alpha_composite(self.overlay)
        if block_start and si > 0 and dt < 0.25:  # white flash on chapter change
            cur.alpha_composite(Image.new("RGBA", (W, H), (255, 255, 255, int(150 * (1 - dt / 0.25)))))
        return cur


def render_frame(T: float, blocks, scenes, starts, total, bg: Background, cache) -> Image.Image:
    bi = max(i for i, s in enumerate(starts) if s <= T + 1e-9)
    bi = min(bi, len(blocks) - 1)
    t = T - starts[bi]
    dur = blocks[bi]["dur"]
    frame = bg.frame(T)
    end_fade = 1 - ease((t - (dur - 0.3)) / 0.3) if t > dur - 0.3 else 1.0
    for el in scenes[bi]:
        if t < el.t_in:
            continue
        a = ease((t - el.t_in) / 0.35)
        if el.t_out is not None and t > el.t_out:
            a *= 1 - ease((t - el.t_out) / 0.25)
        a *= end_fade
        if a <= 0.01:
            continue
        spr = el.sprite_at(t)
        x, y = place(spr, el.x, el.y, el.anchor)
        y += int((1 - ease((t - el.t_in) / 0.35)) * el.dy)
        frame.alpha_composite(faded(spr, a, cache), (max(0, x), max(0, y)))
    chapter_bar(frame, T, starts, total)
    return frame


# ---------------------------------------------------------------- sound effects (synthesized, original)

SR = 48000


def sfx_whoosh(length=0.6, bright=1.0):
    import numpy as np
    n = int(SR * length)
    noise = np.random.default_rng(7).standard_normal(n)
    t = np.linspace(0, 1, n)
    env = np.sin(np.pi * t ** 0.7) ** 2
    cut = 0.02 + 0.25 * bright * np.sin(np.pi * t)  # low-pass cutoff sweeps up then down
    out = np.empty(n)
    y = 0.0
    for i in range(n):
        y += cut[i] * (noise[i] - y)
        out[i] = y
    out *= env
    return out / (np.abs(out).max() + 1e-9)


def sfx_impact(length=0.9):
    import numpy as np
    n = int(SR * length)
    t = np.arange(n) / SR
    freq = 70 * np.exp(-t * 3) + 38
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 5)
    click = np.random.default_rng(3).standard_normal(n) * np.exp(-t * 60) * 0.5
    out = body + click
    return out / np.abs(out).max()


def sfx_pop(f0=900, length=0.09):
    import numpy as np
    n = int(SR * length)
    t = np.arange(n) / SR
    out = np.sin(2 * np.pi * np.cumsum(f0 * np.exp(-t * 18)) / SR) * np.exp(-t * 45)
    return out / np.abs(out).max()


def sfx_tick():
    import numpy as np
    t = np.arange(int(SR * 0.03)) / SR
    out = np.sin(2 * np.pi * 2400 * t) * np.exp(-t * 220)
    return out / np.abs(out).max()


def sfx_riser(length=1.2):
    import numpy as np
    n = int(SR * length)
    t = np.arange(n) / SR
    tone = np.sin(2 * np.pi * np.cumsum(200 + 900 * (t / length) ** 2) / SR)
    out = (tone * 0.5 + np.random.default_rng(5).standard_normal(n) * 0.25) * (t / length) ** 2
    return out / np.abs(out).max()


def build_sfx(blocks, scenes, starts, total, segs):
    import numpy as np
    track = np.zeros(int(SR * (total + 2)))

    def add(sig, at, gain):
        i = int(at * SR)
        if 0 <= i < len(track):
            j = min(len(track), i + len(sig))
            track[i:j] += sig[: j - i] * gain

    whoosh, whoosh_big = sfx_whoosh(), sfx_whoosh(0.8, 1.4)
    impact, pop, tick, riser = sfx_impact(), sfx_pop(), sfx_tick(), sfx_riser()

    for s0, _, _, block_start in segs[1:]:
        if block_start:
            add(whoosh_big, s0 - 0.35, 0.55)
            add(impact, s0, 0.5)
        else:
            add(whoosh, s0 - 0.25, 0.22)
    add(riser, max(0, starts[1] - 1.2), 0.25)

    for b, s, els in zip(blocks, starts, scenes):
        for el in els:
            if el.t_in < 0.2:
                continue
            if b["num"] == 1 and el.t_out is not None:   # hook fact cards hit hard
                add(impact, s + el.t_in, 0.45)
                add(whoosh, s + el.t_in - 0.2, 0.3)
            elif b["num"] == 9 and el.kind == "content":
                add(tick, s + el.t_in, 0.35)
                add(pop, s + el.t_in + 0.03, 0.2)
            else:
                add(pop, s + el.t_in, 0.18)
    peak = np.abs(track).max()
    if peak > 0.95:
        track *= 0.95 / peak
    return track.astype(np.float32)


def write_wav(track, path: Path):
    import numpy as np
    stereo = np.repeat(track[:, None], 2, axis=1).astype(np.float32)
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", str(path)],
                   input=stereo.tobytes(), check=True)


# ---------------------------------------------------------------- main

def main() -> None:
    global BROLL_DIR
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", action="store_true")
    ap.add_argument("--broll", help="folder with background images (default: ./broll)")
    ap.add_argument("--seconds", type=float, help="render only the first N seconds (quick test)")
    args = ap.parse_args()
    if args.broll:
        BROLL_DIR = Path(args.broll)

    blocks = parse_blocks()
    real_audio = assign_durations(blocks)
    starts, acc = [], 0.0
    for b in blocks:
        starts.append(acc)
        acc += b["dur"]
    total = acc
    print(f"{len(blocks)} blocks, {total / 60:.1f} min, timing from {'real audio' if real_audio else 'word-count estimate'}")

    scenes = make_scenes(blocks)
    bg = Background(blocks, starts, total)
    print(f"background: {len(bg.images)} b-roll images, {len(bg.segs)} shots" if bg.images else "background: no b-roll images, synthwave fallback")
    cache: dict = {}
    OUT.mkdir(parents=True, exist_ok=True)

    if args.preview:
        pdir = OUT / "preview"
        pdir.mkdir(exist_ok=True)
        for b, s in zip(blocks, starts):
            for frac in (0.5, 0.97):
                T = s + b["dur"] * frac
                render_frame(T, blocks, scenes, starts, total, bg, cache).convert("RGB").save(pdir / f"b{b['num']:02d}_{int(frac * 100):02d}.jpg", quality=88)
        render_frame(starts[1] + 0.08, blocks, scenes, starts, total, bg, cache).convert("RGB").save(pdir / "transition.jpg", quality=88)
        print(f"previews in {pdir}")
        return

    render_total = min(total, args.seconds) if args.seconds else total
    video_only = OUT / "01-launch-day-guide_visual.mp4"
    n_frames = int(math.ceil(render_total * FPS))
    cmd = [FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", str(video_only)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for f in range(n_frames):
        if len(cache) > 4000:
            cache.clear()
        proc.stdin.write(render_frame(f / FPS, blocks, scenes, starts, total, bg, cache).tobytes())
        if f % (FPS * 30) == 0:
            print(f"  {f / FPS / 60:.1f} / {render_total / 60:.1f} min", flush=True)
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit("ffmpeg failed while encoding video")

    sfx_path = OUT / "sfx.wav"
    write_wav(build_sfx(blocks, scenes, starts, total, bg.segs), sfx_path)

    if real_audio:
        listing = OUT / "narration_list.txt"
        listing.write_text("".join(f"file '{b['audio'].as_posix()}'\n" for b in blocks), encoding="utf-8")
        final = OUT / "01-launch-day-guide_FINAL.mp4"
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", str(video_only), "-f", "concat", "-safe", "0", "-i", str(listing),
                        "-i", str(sfx_path), "-filter_complex",
                        "[1:a]volume=1.0[n];[2:a]volume=0.45[s];[n][s]amix=inputs=2:duration=first:normalize=0[a]",
                        "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", str(final)], check=True)
        print(f"final with narration + sfx: {final}")
    else:
        out = OUT / "01-launch-day-guide_visual_sfx.mp4"
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", str(video_only), "-i", str(sfx_path),
                        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", str(out)], check=True)
        print(f"visual + sfx (no narration yet): {out}")


if __name__ == "__main__":
    main()
