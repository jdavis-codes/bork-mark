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
Run this and paste its output between the GEN markers in borky.html.
"""
from math import cos, pi, sqrt, atan2, degrees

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
def kf(name, stops, fn):
    out.append(f"  @keyframes {name} {{ " + " ".join(f"{p}% {{ d: {fn(v)}; }}" for p, v in stops) + " }")
kf("earFold", steps, ear.fold)
kf("noseFold", steps, nose_fold)
out.append(f"  .flat .ear .ink  {{ d: {ear.fold(0)}; }}")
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
def ear_free(i):
    c = cos(i / N * pi)
    return add(ear.ffoot, mul(ear.fperp, c)) if i <= N // 2 else add(ear.foot, mul(ear.perp, -c))
nq = [split(N1, N2, q) for q in ((NOSE_X, TOP1[1]), (NOSE_X, JAW0[1]))]
nfoot, nperp = split(N1, N2, N3)
def nose_pts(i, first):   # top start, Q, R, bottom end
    c = cos(i / N * pi)
    if first:
        return TOP1, add(nq[0][0], mul(nq[0][1], c)), add(nq[1][0], mul(nq[1][1], c)), JAW0
    b = add(nfoot, mul(nperp, -c))
    return N1, b, b, N2
fb = ["    /* FB: made by icons/borky-keyframes.py */"]
fb.append(edge("edgeEA", [(BL, ear_free(i)) for i in range(N + 1)]))
fb.append(edge("edgeEB", [(ear_free(i), T) for i in range(N + 1)]))
fb.append(edge("edgeEC", [(T, BL)] * (N + 1)))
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
