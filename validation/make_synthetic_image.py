"""Generate a synthetic dental arch diagram for the Bedrock smoke test.

This is a software-testing artifact: a schematic drawing, not a radiograph
and not a patient record. Ground-truth features are drawn but NOT labelled
as answers anywhere in the image.
"""

from PIL import Image, ImageDraw, ImageFont

W, H = 1600, 1080
OUT = "validation/synthetic-dental-chart.png"

FONT_DIR = "C:/Windows/Fonts/"


def font(name: str, size: int):
    try:
        return ImageFont.truetype(FONT_DIR + name, size)
    except Exception:
        return ImageFont.load_default()


TITLE_F = font("arialbd.ttf", 46)
SUB_F = font("arial.ttf", 27)
LABEL_F = font("arialbd.ttf", 26)
CAPTION_F = font("ariali.ttf", 24)

BG = (248, 248, 245)
INK = (55, 65, 75)
TOOTH_FILL = (244, 238, 222)
TOOTH_LINE = (70, 80, 90)
ABSENT_LINE = (175, 180, 185)
CROWN_LINE = (150, 110, 30)
PATCH_FILL = (255, 255, 255)
PATCH_LINE = (130, 130, 130)
ROOT_LINE = (90, 70, 50)

UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28]
LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]

ABSENT = {18, 46}
CROWN = {16}
RESTORATION = {11, 25}
ENDODONTIC = {36}


def tooth_kind(fdi: int) -> str:
    pos = fdi % 10  # 1..8 from midline
    if pos <= 2:
        return "incisor"
    if pos == 3:
        return "canine"
    if pos <= 5:
        return "premolar"
    return "molar"


def draw_tooth(draw: ImageDraw.ImageDraw, cx: float, cy: float, fdi: int) -> None:
    kind = tooth_kind(fdi)
    w = {"incisor": 52, "canine": 50, "premolar": 58, "molar": 66}[kind]
    h = {"incisor": 118, "canine": 122, "premolar": 108, "molar": 100}[kind]
    x0, x1 = cx - w / 2, cx + w / 2
    y0, y1 = cy - h / 2, cy + h / 2

    if fdi in ABSENT:
        # faint dotted placeholder only: no tooth drawn
        step = 10
        x = x0
        while x < x1:
            draw.line([(x, y0), (min(x + 5, x1), y0)], fill=ABSENT_LINE, width=2)
            draw.line([(x, y1), (min(x + 5, x1), y1)], fill=ABSENT_LINE, width=2)
            x += step
        y = y0
        while y < y1:
            draw.line([(x0, y), (x0, min(y + 5, y1))], fill=ABSENT_LINE, width=2)
            draw.line([(x1, y), (x1, min(y + 5, y1))], fill=ABSENT_LINE, width=2)
            y += step
        return

    line = CROWN_LINE if fdi in CROWN else TOOTH_LINE
    width = 7 if fdi in CROWN else 3

    if kind == "canine":
        pts = [(x0, y0 + 14), (x1, y0 + 14), (x1, y1 - 30), (cx, y1), (x0, y1 - 30)]
        draw.polygon(pts, fill=TOOTH_FILL, outline=line, width=width)
    else:
        draw.rounded_rectangle([x0, y0, x1, y1], radius=16, fill=TOOTH_FILL, outline=line, width=width)
        if kind in ("molar", "premolar"):
            # two roots
            mid = cx
            draw.line([(x0 + w * 0.25, y1 - 2), (x0 + w * 0.25, y1 + 26)], fill=TOOTH_LINE, width=3)
            draw.line([(x1 - w * 0.25, y1 - 2), (x1 - w * 0.25, y1 + 26)], fill=TOOTH_LINE, width=3)
            draw.line([(mid, y1 - 2), (mid, y1 + 18)], fill=TOOTH_LINE, width=2)

    if fdi in CROWN:
        draw.line([(x0 + 6, y0 + h * 0.38), (x1 - 6, y0 + h * 0.38)], fill=CROWN_LINE, width=4)

    if fdi in RESTORATION:
        pw, ph = w * 0.44, h * 0.30
        draw.ellipse([cx - pw / 2, cy - ph / 2, cx + pw / 2, cy + ph / 2],
                     fill=PATCH_FILL, outline=PATCH_LINE, width=3)

    if fdi in ENDODONTIC:
        for dx in (-w * 0.16, w * 0.16):
            draw.line([(cx + dx, y0 + 16), (cx + dx, y1 - 18)], fill=ROOT_LINE, width=4)


def main() -> None:
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    draw.text((W / 2, 52), "SYNTHETIC TEST IMAGE - NOT A PATIENT", font=TITLE_F, fill=(150, 30, 30), anchor="mm")
    draw.text((W / 2, 108), "Dental arch diagram created for software testing only",
              font=SUB_F, fill=INK, anchor="mm")
    draw.line([(70, 140), (W - 70, 140)], fill=INK, width=3)

    left, right = 95, W - 95
    step = (right - left) / 15

    def arch_y(i: int, base: float) -> float:
        t = abs(i - 7.5) / 7.5
        return base + 44 * t * t

    for i, fdi in enumerate(UPPER):
        cx = left + i * step
        cy = arch_y(i, 330)
        draw_tooth(draw, cx, cy, fdi)
        draw.text((cx, cy + 118), str(fdi), font=LABEL_F, fill=INK, anchor="mm")

    draw.text((W / 2, 560), "UPPER ARCH                                    LOWER ARCH",
              font=SUB_F, fill=INK, anchor="mm")

    for i, fdi in enumerate(LOWER):
        cx = left + i * step
        cy = arch_y(i, 760)
        draw_tooth(draw, cx, cy, fdi)
        draw.text((cx, cy - 118), str(fdi), font=LABEL_F, fill=INK, anchor="mm")

    draw.line([(70, H - 95), (W - 70, H - 95)], fill=INK, width=3)
    draw.text((W / 2, H - 55),
              "Synthetic diagram for software validation. Not a radiograph. Not a patient record.",
              font=CAPTION_F, fill=INK, anchor="mm")

    img.save(OUT, format="PNG")
    print(f"wrote {OUT} {img.size[0]}x{img.size[1]}")


if __name__ == "__main__":
    main()
