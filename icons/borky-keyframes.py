#!/usr/bin/env python3
"""Prints the CSS keyframes in borky.html that move the ear's and the nose's points.

The ear and the nose are corners of a sheet, folded over a crease. Seen straight on, a corner turned
by θ about a line in the plane sits at foot + cos θ · perp (foot: its projection on the line, perp:
its reach from it). The resting shapes are drawn a little off a true fold, so the fold-in is fudged
to look like a squared paper corner: it starts as a right triangle in the page's corner, legs along
the page's edges, turns over the hypotenuse, and over the second half of the turn settles into the
resting shape (the ear's free corner slides a little; the nose's flap, a strip with two free
corners, closes onto the nose's point). The stroked path is "M end L corner L end", the two
outer edges, open; the crease is its own line.
Run this and paste its output over the GEN, FB and PG blocks in borky.css.
"""
from math import cos, sin, pi, sqrt, atan2, degrees

def sub(a, b): return (a[0] - b[0], a[1] - b[1])
def add(a, b): return (a[0] + b[0], a[1] + b[1])
def mul(a, s): return (a[0] * s, a[1] * s)
def dot(a, b): return a[0] * b[0] + a[1] * b[1]
def lerp(a, b, u): return add(a, mul(sub(b, a), u))
def pt(p): return f"{p[0]:.3f} {p[1]:.3f}"
def path(*ps): return 'path("M ' + " L ".join(pt(p) for p in ps) + '")'

def split(F, A, B):
    """B's foot on the line through F and A, and its reach from it."""
    d = sub(A, F); d = mul(d, 1 / sqrt(dot(d, d)))
    v = sub(B, F); foot = add(F, mul(d, dot(v, d)))
    return foot, sub(B, foot)

class Corner:
    """P1, P2: the crease's ends at rest; B: the free corner at rest.
       F1, F2: the crease's ends when flat (the legs' ends on the page's edges); Q: the page's corner."""
    def __init__(self, P1, B, P2, F1, Q, F2):
        self.P1, self.B, self.P2, self.F1, self.Q, self.F2 = P1, B, P2, F1, Q, F2
        self.foot, self.perp = split(P1, P2, B)            # at rest, about the resting crease
        self.ffoot, self.fperp = split(F1, F2, Q)          # flat, about the flat crease
        self.mirror = sub(self.ffoot, self.fperp)          # the page's corner, folded right over
    def at(self, k):                                       # rest shape, the free corner at cos θ = k
        return path(self.P1, add(self.foot, mul(self.perp, k)), self.P2)
    def fold(self, u):                                     # u 0..1: flat, over the crease, settled
        c = cos(u * pi); s = max(0.0, -c)                  # s: how far settled, after edge-on
        corner = add(add(self.ffoot, mul(self.fperp, c)), mul(sub(self.B, self.mirror), s))
        return path(lerp(self.F1, self.P1, s), corner, lerp(self.F2, self.P2, s))
    def crease(self, u):
        s = max(0.0, -cos(u * pi))
        return path(lerp(self.F2, self.P2, s), lerp(self.F1, self.P1, s))

T  = (233.78115, 256.85704); BL = (226.49595, 270.85579); BR = (237.56297, 269.06261)
N1 = (258.21063, 261.38992); N2 = (257.34466, 266.51062); N3 = (255.39834, 264.41058)
EDGE_X = BL[0]            # the page's left edge runs through the ear's bottom-left point
NOSE_X = 259.6                  # the page's right edge
TOP1 = (258.3847, 261.2978)     # where the snout's top line ends; the flap's top edge starts there, so no step shows
JAW0 = (255.8754, 269.8897)     # where the jaw line starts; the flap's bottom edge runs to it, so no gap shows

# ear: at rest its crease is T–BL; flat, the corner is the page's top-left corner, legs to T and BL
ear = Corner(BL, BR, T, BL, (EDGE_X, T[1]), T)

# The ear starts folding while the dog is still an open book, whose left page leans down to the gutter.
# So the corner's top leg starts on that lean: the ear's tip begins a little low (TB) and rises to T as
# the book turns into the dog. The two run on different clocks, so the tip's rise is baked into the
# ear's keyframes, once for Sketch in and once for Pop in: (fold start, fold length, morph start, morph length).
DIP = 2.4                                # how far the gutter sits below the pages' outer corners
GX = (EDGE_X + NOSE_X) / 2               # the gutter: dead centre
TB = (T[0], T[1] + DIP * (T[0] - EDGE_X) / (GX - EDGE_X))
def ease(t):                             # a quick start, past the mark, and back: sudden, with a little spring
    t = t ** 1.5 - 1
    return 1 + 2.4 * t ** 3 + 1.4 * t ** 2
CLOCKS = {"": (0.7, 0.6, 0.85, 0.28), "P": (0.45, 0.45, 0.6, 0.22)}
def tip(u, clock):
    f0, fl, m0, ml = CLOCKS[clock]
    m = min(1.0, max(0.0, (f0 + fl * u - m0) / ml))
    return lerp(TB, T, ease(m))
def ear_at_time(u, clock):
    t = tip(u, clock)
    return Corner(BL, BR, t, BL, (EDGE_X, T[1]), t)
# nose: its crease is the line through N1 and N2, down to the jaw. Flat, the flap is the strip of
# page right of that line: the jaw's start, R (bottom-right), Q (top-right), N1, so the snout ends as a
# rectangle. Folded over, both free corners settle onto N3 and the bottom end slides up to N2.
def nose_fold(u):
    c = cos(u * pi); s = max(0.0, -c); pts = []
    for q in ((NOSE_X, JAW0[1]), (NOSE_X, TOP1[1])):
        foot, perp = split(N1, N2, q); mirror = sub(foot, perp)
        pts.append(add(add(foot, mul(perp, c)), mul(sub(N3, mirror), s)))
    return path(lerp(TOP1, N1, s), pts[1], pts[0], lerp(JAW0, N2, s))     # the pen goes on from the top edge: corner, down, back along the jaw

out = ["  /* GEN: made by icons/borky-keyframes.py */"]
steps = [(int(i * 12.5), i / 8) for i in range(9)]
fine = [(i * 6.25, i / 16) for i in range(17)]
def kf(name, stops, fn):
    out.append(f"  @keyframes {name} {{ " + " ".join(f"{p}% {{ d: {fn(v)}; }}" for p, v in stops) + " }")
for c in CLOCKS:
    kf("earFold" + c, fine, lambda u, c=c: ear_at_time(u, c).fold(u))
kf("noseFold", steps, nose_fold)
out.append(f"  .flat .ear .ink  {{ d: {ear_at_time(0, '').fold(0)}; }}")
out.append(f"  .flat .nose .ink {{ d: {nose_fold(0)}; }}")
kf("earBackD", [(0, 1), (18, 0.4), (55, 0.92), (100, 1)], ear.at)
kf("twitchD",  [(0, 1), (78, 1), (81, 0.78), (84, 0.96), (87, 0.88), (90, 1), (100, 1)], ear.at)
kf("earPant88", [(0, 1), (100, 0.88)], ear.at)
kf("earPant85", [(0, 1), (100, 0.85)], ear.at)
kf("perkD",  [(0, 1), (100, 0.7)], ear.at)
kf("relaxD", [(0, 1), (100, 0.55)], ear.at)
out.append("  /* END GEN */")
print("\n".join(out))

# ---- Where the "d" property can't be animated (Safari): each edge is its own line, a path
# "M 0 0 h 30" moved to its start point, turned, and cut to length with a dash. Strokes stay true.
# First half of a fold: the flat square corner turns up to edge-on. Second half: the resting shape
# comes down from edge-on (no settling needed, both halves meet on the crease).
N = 16
def edge(name, segs):
    stops, prev = [], 0.0
    for i, seg in enumerate(segs):
        pct, (a, b) = (seg[0], seg[1:]) if len(seg) == 3 else (i * 100 / N, seg)
        v = sub(b, a); L = sqrt(dot(v, v))
        ang = degrees(atan2(v[1], v[0])) if L > 1e-6 else prev
        while ang - prev > 180: ang -= 360
        while ang - prev < -180: ang += 360
        prev = ang
        stops.append(f"{pct:g}% {{ transform: translate({a[0]:.3f}px, {a[1]:.3f}px) rotate({ang:.2f}deg); stroke-dasharray: {L:.3f} 99; }}")
    return f"    @keyframes {name} {{ " + " ".join(stops) + " }"
def ear_free(i, c):
    e = ear_at_time(i / N, c); k = cos(i / N * pi)
    return add(e.ffoot, mul(e.fperp, k)) if i <= N // 2 else add(e.foot, mul(e.perp, -k))
nq = [split(N1, N2, q) for q in ((NOSE_X, TOP1[1]), (NOSE_X, JAW0[1]))]
nfoot, nperp = split(N1, N2, N3)
def nose_pts(i, first):   # top start, Q, R, bottom end
    c = cos(i / N * pi)
    if first:
        return TOP1, add(nq[0][0], mul(nq[0][1], c)), add(nq[1][0], mul(nq[1][1], c)), JAW0
    b = add(nfoot, mul(nperp, -c))
    return N1, b, b, N2
fb = ["    /* FB: made by icons/borky-keyframes.py */"]
for c in CLOCKS:
    fb.append(edge("edgeEA" + c, [(BL, ear_free(i, c)) for i in range(N + 1)]))
    fb.append(edge("edgeEB" + c, [(ear_free(i, c), tip(i / N, c)) for i in range(N + 1)]))
    fb.append(edge("edgeEC" + c, [(tip(i / N, c), BL) for i in range(N + 1)]))
# At edge-on the flap's edges and the nose's edges all lie on the crease but start and end at different
# points, so the change is made in one step (49.99% to 50%), not blended across a keyframe gap.
H = N // 2
nose_frames = [((49.99 if i == H else i * 100 / N), nose_pts(i, True)) for i in range(H + 1)] + \
              [(i * 100 / N, nose_pts(i, False)) for i in range(H, N + 1)]
for name, j in (("edgeNA", 0), ("edgeNB", 1), ("edgeNC", 2)):
    fb.append(edge(name, [(pct, pts[j], pts[j + 1]) for pct, pts in nose_frames]))
fb.append(edge("edgeND", [(N1, N2)] * (N + 1)))
fb.append("    /* END FB */")
print("\n".join(fb))

# ---- The book: Sketch in and Pop in start as a book, an upright rectangle, that becomes the dog's flat outline.
# Six loose edges (same technique as above, so it works everywhere): the left edge grows down into
# the neck, the forehead's step drops in, the right edge shortens with it, and the bottom edge pulls
# back to the mouth's corner. Easing is baked into the samples (ease), so the animation is linear.
P1 = (244.3755, 256.9035); P2 = (249.7314, 261.3791); P6 = (241.6968, 269.7974); NECK_END = (EDGE_X, 281.53247)
CORNER = (EDGE_X, T[1])
M = 16
BOOK = (EDGE_X, T[1], NOSE_X, 281.53247)   # the cover: the dog's own left, top and right, down to the neck's end; pages show below it
def page(i):
    u = ease(i / M)
    # the dog's flat outline, as six edges ...
    jm = (P1[0], 269.81)                      # the jaw line, cut under the gutter
    dog = [(NECK_END, BL), (T, P1), (P1, P2), (P2, (NOSE_X, TOP1[1])),
           ((NOSE_X, TOP1[1]), (NOSE_X, JAW0[1])), ((NOSE_X, JAW0[1]), jm), (jm, P6)]
    # ... and the open book's: two pages, each a parallelogram leaning down to the gutter in the middle:
    # left side, left page's top, right page's top in two pieces (cut where the forehead's step ends),
    # right side, right page's bottom, left page's bottom
    tl, tr_, br, bl = (BOOK[0], BOOK[1]), (BOOK[2], BOOK[1]), (BOOK[2], BOOK[3]), (BOOK[0], BOOK[3])
    a, gb = (GX, BOOK[1] + DIP), (GX, BOOK[3] + DIP)
    b = lerp(a, tr_, (P2[0] - a[0]) / (tr_[0] - a[0]))
    book = [(bl, BL), (TB, a), (a, b),       # the top-left corner's two legs are the ear's own lines
            (b, tr_), (tr_, br), (br, gb), (gb, bl)]
    return [(lerp(s0, s1, u), lerp(e0, e1, u)) for (s0, e0), (s1, e1) in zip(book, dog)]
pg = ["  /* PG: made by icons/borky-keyframes.py */"]
for j in range(7):
    pg.append(edge(f"page{j + 1}", [(i * 100 / M,) + page(i)[j] for i in range(M + 1)])[2:])
# the cover (pivot: its bottom right corner) drops flat onto the jaw line and pulls in from the left;
# the bookmark runs down the right-hand page, where the tongue will hang, and out of the bottom; it shrinks (pivot: its top) to the jaw line
cover, ribbon = [], []
for i in range(M + 1):
    u = ease(i / M); pct = f"{i * 100 / M:g}%"
    cover.append(f"{pct} {{ transform: translate(0px, {-15.06 * u:.2f}px) scale({1 - 0.46 * min(u, 1):.3f}, {max(0.0, 1 - u):.3f}); }}")
    ribbon.append(f"{pct} {{ transform: translate(0px, {11.8 * u:.2f}px) scaleY({max(0.0, 1 - u):.3f}); }}")
pg.append("  @keyframes coverTuck { " + " ".join(cover) + " }")
pg.append("  @keyframes ribbonTuck { " + " ".join(ribbon) + " }")
# ---- The ear's shadow: a flat shape on the page, cast by one distant light up and to the left of the
# page and well out in front of it. A point at height z above the page throws its shadow z · SLOPE away,
# down and to the right. The ear is a flap hinged on its crease: at rest it is drawn lifted REST degrees
# off the head (that is why its drawn shadow is bigger than it is), so its true reach is the drawn reach
# over cos REST, and at drawn squeeze k (1 at rest, 0 edge-on) its free corner stands at reach · sin α,
# with cos α = k · cos REST. The drawn shadow fixes SLOPE: at rest the corner's shadow must land on it.
# The two crease corners are on the page, so only the free corner's shadow moves: a slide along the
# crease (--m) plus a stretch across it (--k), two plain numbers every browser animates exactly.
REST = 20 * pi / 180
ST = (233.80078, 256.92891); SBL = (226.67456, 270.8543); S0 = (239.4489, 271.66405)   # the drawn shadow
REACH = sqrt(dot(ear.perp, ear.perp)) / cos(REST)
SLOPE = mul(sub(S0, BR), 1 / (REACH * sin(REST)))
sd = sub(SBL, ST); sd = mul(sd, 1 / sqrt(dot(sd, sd))); sn = (-sd[1], sd[0])
x0, y0 = dot(sub(S0, ST), sd), dot(sub(S0, ST), sn)
def shadow_at(k):
    ca = min(1.0, k * cos(REST)); z = REACH * sqrt(1 - ca * ca)
    s = add(add(ear.foot, mul(ear.perp, k)), mul(SLOPE, z))
    return f"--m: {(dot(sub(s, ST), sd) - x0) / y0:.4f}; --k: {dot(sub(s, ST), sn) / y0:.4f};"
# the fold-in: nothing until the corner is past edge-on (before that the shadow would fall outside the
# page, past its corner); then it fades in while the ear comes down
stops = []
for i in range(N + 1):
    k = -cos(max(i, N // 2) / N * pi)
    stops.append(f"{i * 100 / N:g}% {{ {shadow_at(k)} opacity: {min(1.0, max(0.0, (i - N // 2) / 5)):.3g}; }}")
pg.append("  @keyframes earShadow { " + " ".join(stops) + " }")
# the part-way lifts: the same stops as the ear's own keyframes
for name, stops in (("earBackS", [(0, 1), (18, 0.4), (55, 0.92), (100, 1)]),
                    ("twitchS", [(0, 1), (78, 1), (81, 0.78), (84, 0.96), (87, 0.88), (90, 1), (100, 1)]),
                    ("earPant88S", [(0, 1), (100, 0.88)]), ("earPant85S", [(0, 1), (100, 0.85)]),
                    ("perkS", [(0, 1), (100, 0.7)]), ("relaxS", [(0, 1), (100, 0.55)])):
    pg.append(f"  @keyframes {name} {{ " + " ".join(f"{p}% {{ {shadow_at(k)} }}" for p, k in stops) + " }")
pg.append("  /* END PG */")
print("\n".join(pg))
