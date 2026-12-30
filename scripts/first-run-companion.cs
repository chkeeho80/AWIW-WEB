// While a step takes long, the dot of the start window grows a face, arms and legs, wanders about and talks.
// When there is something to write again it flies back to its place as light. Once all is ready it sits on the i, and
// whoever keeps poking it there finds out that it has a temper. Same lengths as first-run-ribbon.cs.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Media;

namespace Awiw.FirstRun {
  public sealed partial class Ribbon {
    enum Arms { Swing, Up, Wave, Chin, Rest, Point }
    enum Mouth { Smile, Round, Talk, Grin, Flat, Frown, Shout, None }
    const double Leg = 30, Floor = 404, Patience = 12, Again = 8;
    static readonly Brush Paper = Frozen(new SolidColorBrush(Color.FromRgb(248, 247, 243))), Dark = Frozen(new SolidColorBrush(Color.FromRgb(35, 19, 12))), Gleam = Frozen(new SolidColorBrush(Color.FromRgb(255, 244, 234))), Blush = Frozen(new SolidColorBrush(Color.FromArgb(77, 240, 84, 60)));
    static readonly System.Windows.Media.Pen Thin = Stroke(Dark, 3.2);

    // What it says, in the order of first-run-window.ps1, and the letters it says it in.
    public string[] Lines { get; set; }
    public FontFamily Letters { get; set; }

    readonly Random dice = new Random();
    readonly Stack<IEnumerator> life = new Stack<IEnumerator>();
    readonly List<double[]> trail = new List<double[]>();
    readonly Point[] hands = new Point[2];
    double[] ridge; List<double> peaks;
    string step = ""; bool steppedOn, big, onFloor = true, inAir;
    double wait, patience = Patience, tick, phase, walking, facing = 1, face, limb, sit, lean, light, eyes = 1, blink, nextBlink = 1, dozing, lookX, lookY;
    Vector? look; Arms arms; Mouth mouth; int turnOf, said;
    string words; double wordsAge, wordsLife, wordsSize, wordsSpeed;
    double flight, fromX, fromY, fromSit;

    // Which step is at work. A new one calls the dot back; the biggest is worth a word.
    public void Step(string name, bool biggest) { if (name != step) { steppedOn = way == Way.Out; wait = 0; patience = Patience; } step = name; big = biggest; }

    void Calm() { life.Clear(); trail.Clear(); words = null; face = limb = walking = sit = lean = light = dozing = wait = 0; eyes = 1; arms = Arms.Swing; steppedOn = inAir = false; look = null; anger = tremor = leap = pokes = mood = 0; }
    // The line of the tops of the letters, to walk and sit on.
    void Survey() {
      ridge = new double[301]; peaks = new List<double>();
      for (int i = 0; i < ridge.Length; i++) {
        double x = i * 4, least = 1e9;
        foreach (Point[] line in outline) for (int k = 0; k < line.Length; k++) { Point a = line[k], b = line[(k + 1) % line.Length]; if ((a.X - x) * (b.X - x) <= 0 && a.X != b.X) least = Math.Min(least, a.Y + (b.Y - a.Y) * (x - a.X) / (b.X - a.X)); }
        ridge[i] = least;
      }
      for (int i = 6; i < 295; i++) if (ridge[i] < 1e8 && ridge[i] <= ridge.Skip(i - 6).Take(6).Min() && ridge[i] < ridge.Skip(i + 1).Take(6).Min()) peaks.Add(i * 4);
    }
    double Under(double x) { return onFloor ? Floor : ridge[Math.Max(0, Math.Min(300, (int)Math.Round(x / 4)))] + Sag(x); }
    // Squeezed or stretched, the body stays on its legs.
    double Seat { get { return -squash * DotSize * limb; } }
    double Tall { get { return DotSize + Leg * limb * (1 - sit * .82); } }
    static double Near(double from, double to, double pace, double dt) { return from + (to - from) * (1 - Math.Exp(-dt * pace)); }

    // Told by Ribbon in every small step of time.
    void Accompany(double dt) {
      tick = dt;
      if (way == Way.Ride && !landing && Math.Abs(goal - head) < 70 && step.Length > 0) { wait += dt; if (wait > patience) { if (ridge == null) Survey(); way = Way.Out; onFloor = false; steppedOn = false; life.Clear(); life.Push(Wander()); } }
      nextBlink -= dt; if (nextBlink < 0) { blink = .13; nextBlink = 1.6 + dice.NextDouble() * 3; } blink = Math.Max(0, blink - dt);
      if (words != null) { wordsAge += dt; double to = wordsAge < wordsLife ? 1 : 0; wordsSpeed += ((to - wordsSize) * 420 - wordsSpeed * 24) * dt; wordsSize += wordsSpeed * dt; if (to == 0 && wordsSize < .04) words = null; }
      Vector see = look.HasValue ? look.Value : walking < .3 && pointer.HasValue && (pointer.Value - new Point(dotX, dotY)).Length < 420 ? (pointer.Value - new Point(dotX, dotY)) / 160 : new Vector(facing * (.7 + .7 * walking), 0);
      lookX = Near(lookX, Math.Max(-1.4, Math.Min(1.4, see.X)), 9, dt); lookY = Near(lookY, Math.Max(-1.4, Math.Min(1.4, see.Y)), 9, dt);
      foreach (double[] t in trail) t[2] -= dt * 2; trail.RemoveAll(delegate (double[] t) { return t[2] <= 0; });
      for (int i = 0; i < 2; i++) { Point to = Hand(i == 0 ? -1 : 1); hands[i] = new Point(Near(hands[i].X, to.X, 16, dt), Near(hands[i].Y, to.Y, 16, dt)); }
      if (way == Way.Out) {
        turn = Near(turn, Math.Round(turn / (Math.PI / 2)) * Math.PI / 2, 14, dt); course = Math.PI / 2;
        Live();
        if (!inAir && (limb > .02 || onFloor)) dotY = Near(dotY, Under(dotX) - Tall, 30, dt);
        if ((goal - head > 190 || steppedOn || landing) && limb >= 1 && !inAir) { life.Clear(); dozing = 0; wordsLife = 0; way = Way.Home; flight = 0; fromX = dotX; fromY = dotY; fromSit = sit; }
      } else if (way == Way.Home) Fly();
      else if (way == Way.Perch) { Live(); double steam = tremor > .5 ? 1 : 0; anger = Near(anger, Tempers[mood], 5, dt); tremor = Near(tremor, 0, 5, dt); puffing = Near(puffing, Math.Max(steam, anger > .8 ? 1 : 0), 4, dt); }
    }
    void Live() {
      while (life.Count > 0) {
        IEnumerator now = life.Peek();
        if (!now.MoveNext()) { if (life.Count > 0 && life.Peek() == now) life.Pop(); continue; }
        IEnumerator inner = now.Current as IEnumerator; if (inner == null) return; life.Push(inner);
      }
    }
    void Fly() {
      flight += tick; double k = Math.Min(1, flight / .2); limb = face = 1 - k; sit = fromSit * (1 - k); lean = 0; light = Near(light, 1, 16, tick); squash *= Math.Exp(-tick * 10);
      if (flight <= .2) return;
      double u = Math.Min(1, (flight - .2) / .95), e = u * u * (3 - 2 * u), v = 1 - e, ox = dotX, oy = dotY; Point to = OnRibbon(head);
      double ax = fromX + (fromX < 1000 ? 230 : -230), bx = to.X + (to.X < 1000 ? 330 : -330);
      dotX = v * v * v * fromX + 3 * v * v * e * ax + 3 * v * e * e * bx + e * e * e * to.X; dotY = v * v * v * fromY + 3 * v * v * e * (fromY - 330) + 3 * v * e * e * (to.Y - 420) + e * e * e * to.Y;
      course = Math.Atan2(dotY - oy, dotX - ox); squash = .5 * Math.Sin(u * Math.PI); trail.Add(new[] { dotX, dotY, 1 });
      if (u >= 1) { Calm(); patience = Again; way = Way.Ride; flash = .8; squash = -.3; Push(to.X, 520, 5); }
    }

    void Say(int line, double seconds) { if (Lines == null || line >= Lines.Length) return; words = Lines[line]; wordsAge = wordsSize = wordsSpeed = 0; wordsLife = seconds; }
    IEnumerator Hold(double seconds) { for (double t = 0; t < seconds; t += tick) yield return null; }
    IEnumerator Grow(Action<double> set, double from, double to, double seconds) {
      for (double t = 0; t < seconds;) { yield return null; t += tick; double u = Math.Min(1, t / seconds) - 1; set(from + (to - from) * (1 + 2.4 * u * u * u + 1.4 * u * u)); }
      set(to);
    }
    IEnumerator Walk(double x) {
      sit = 0; facing = x < dotX ? -1 : 1; arms = Arms.Swing;
      while (Math.Abs(x - dotX) > 3) { yield return null; walking = Near(walking, 1, 10, tick); dotX += Math.Sign(x - dotX) * Math.Min(Math.Abs(x - dotX), 150 * walking * tick); phase += tick * 150 * walking / 17; }
      for (double t = 0; t < .18; t += tick) { yield return null; walking = Near(walking, 0, 18, tick); }
      walking = 0;
    }
    IEnumerator Jump(double x, bool floor, double high, double seconds) {
      sit = 0; if (Math.Abs(x - dotX) > 8) facing = Math.Sign(x - dotX);
      for (double t = 0; t < .17;) { yield return null; t += tick; squash = -.26 * Math.Sin(Math.Min(1, t / .17) * Math.PI / 2); }
      if (!onFloor) Push(dotX, 260, 4);
      double ax = dotX, ay = dotY; onFloor = floor; inAir = true; arms = Arms.Up;
      for (double t = 0; t < seconds;) { yield return null; t += tick; double u = Math.Min(1, t / seconds), c = Math.Cos(u * Math.PI); dotX = ax + (x - ax) * u; dotY = ay + (Under(x) - Tall - ay) * u - 4 * high * u * (1 - u); squash = .15 * c * c; lean = facing * .16 * c; }
      inAir = false; lean = 0; arms = Arms.Swing; if (!floor) Push(x, 430, 4);
      for (double t = 0; t < .26;) { yield return null; t += tick; squash = -.3 * Math.Sin(Math.Min(1, t / .26) * Math.PI); }
      squash = 0;
    }
    IEnumerator Tell(int line, double seconds) { Say(line, seconds); mouth = Mouth.Talk; yield return Hold(1.1); mouth = Mouth.Smile; yield return Hold(1.6); }

    IEnumerator Wander() {
      mouth = Mouth.Round; arms = Arms.Swing; look = new Vector(0, 0);
      yield return Grow(delegate (double v) { face = v; }, 0, 1, .35); yield return Hold(.35);
      look = new Vector(-1, 0); yield return Hold(.45); look = new Vector(1, 0); yield return Hold(.45); look = null; mouth = Mouth.Smile;
      yield return Grow(delegate (double v) { limb = v; }, 0, 1, .42); yield return Hold(.25);
      yield return Jump(Math.Max(120, Math.Min(1060, dotX + 130)), true, 150, .72); yield return Hold(.2);
      look = new Vector(0, -.1); arms = Arms.Wave; yield return Tell(0, 2.8); look = null; arms = Arms.Swing;
      yield return Days();
    }
    IEnumerator Days() {
      for (; ; ) {
        switch (turnOf++ % 8) { case 0: yield return Peek(); break; case 1: yield return Hills(); break; case 3: case 7: yield return View(); break; case 4: yield return Gym(); break; case 5: yield return Nap(); break; default: yield return Hello(); break; }
        yield return Hold(.5);
      }
    }
    IEnumerator Peek() { yield return Walk(330); look = new Vector(-.7, 1); arms = Arms.Chin; mouth = Mouth.Round; yield return Hold(1); yield return Tell(big ? 1 : 2, 2.6); look = null; arms = Arms.Swing; }
    IEnumerator Hello() { yield return Walk(560); look = new Vector(0, -.1); arms = Arms.Wave; yield return Tell(3 + said++ % 4, 2.7); arms = Arms.Swing; look = null; }
    IEnumerator Gym() {
      yield return Walk(760); Say(7, 2.8); mouth = Mouth.Grin;
      for (int i = 0; i < 6; i++) { arms = i % 2 == 0 ? Arms.Up : Arms.Swing; for (double t = 0; t < .36;) { yield return null; t += tick; double u = Math.Sin(Math.Min(1, t / .36) * Math.PI); squash = (i % 2 == 0 ? .1 : -.16) * u; lean = (i % 2 == 0 ? -.1 : .1) * u; } }
      lean = squash = 0; arms = Arms.Swing; mouth = Mouth.Smile; yield return Hold(.4);
    }
    IEnumerator Hills() {
      List<double> row = peaks.Where(delegate (double p) { return p > dotX - 40; }).Take(4).ToList(); if (row.Count < 2) row = Enumerable.Reverse(peaks).Take(4).ToList();
      mouth = Mouth.Grin; foreach (double p in row) yield return Jump(p, false, 90, .48);
      mouth = Mouth.Smile; yield return Hold(.5); yield return Jump(dotX + (dotX > 600 ? -120 : 120), true, 50, .54);
    }
    IEnumerator View() {
      List<double> far = peaks.Where(delegate (double p) { return Math.Abs(p - dotX) > 120; }).ToList(); double at = far[dice.Next(far.Count)];
      yield return Jump(at, false, 130, .7); yield return Hold(.25); yield return Grow(delegate (double v) { sit = v; }, 0, 1, .3); arms = Arms.Rest;
      look = new Vector(1, -.4); yield return Tell(8, 2.6); look = new Vector(-1, -.2); yield return Hold(1.5); look = null;
      yield return Jump(Math.Max(80, Math.Min(1080, at + (at > 600 ? -150 : 150))), true, 60, .56);
    }
    IEnumerator Nap() {
      yield return Walk(900); mouth = Mouth.Round; arms = Arms.Up; eyes = .15; yield return Hold(.9);
      arms = Arms.Rest; yield return Grow(delegate (double v) { sit = v; }, 0, 1, .4); eyes = .06; mouth = Mouth.Flat; dozing = 1; yield return Hold(4.2);
      dozing = 0; eyes = 1.25; mouth = Mouth.Round; sit = 0; Say(9, 1.8); yield return Hold(1.4); eyes = 1; mouth = Mouth.Smile;
    }
    // Touched.
    bool Tickle(double x, double y) {
      if (way != Way.Out || limb < 1 || inAir || (new Point(x, y) - new Point(dotX, dotY)).Length > 70) return false;
      life.Clear(); life.Push(Giggle()); return true;
    }
    IEnumerator Giggle() {
      bool floor = onFloor; Say(10 + dice.Next(3), 1.6); dozing = walking = lean = 0; look = null; eyes = 1.25; mouth = Mouth.Grin; yield return Jump(dotX, floor, 90, .48);
      eyes = 1; mouth = Mouth.Smile; yield return Hold(.8); if (!floor) yield return Jump(dotX + (dotX > 600 ? -140 : 140), true, 60, .56);
      yield return Days();
    }

    // Poked on the i. Left alone it calms down, but remembers: the second time it is cross sooner, the third time it gives up,
    // and whoever still goes on has made a friend. How many pokes bring the next mood, and the first mood, of each round.
    static readonly int[][] Pokes = { new[] { 3, 6, 10, 15, 21, 28, 36 }, new[] { 3, 5, 8, 11, 15, 20, 26 }, new[] { 3, 14, 24 }, new[] { 1 } };
    static readonly int[] Moods = { 1, 1, Tired, Friend };
    static readonly double[] Tempers = { 0, 0, .12, .45, .7, .95, 1, .3, 0, 0, 0 };
    static readonly int[] Answers = { 0, 20, 22, 23, 24, 25, 18, 26 };
    const int Raging = 6, Sulking = 7, Tired = 8, Curious = 9, Friend = 10, Temper = 13, Left = 21, Bye = 30;
    int pokes, mood, round; bool met; double anger, tremor, puffing, leap, lastPoke;
    bool Poke(double x, double y) {
      if (way != Way.Perch || (new Point(x, y) - new Point(dotX, dotY)).Length > DotSize + 12) return false;
      if (life.Count == 0 && clock - lastPoke > 1.2) pokes = 0;
      pokes++; lastPoke = clock; squash = -.36; tremor = Math.Max(tremor, mood >= Tired ? 0 : .25 + anger); if (face > .5) blink = .12; Push(DotX, 200 + 260 * anger, 4);
      int now = mood; for (int i = 0; i < Pokes[round].Length; i++) if (pokes >= Pokes[round][i]) now = Math.Max(now, Moods[round] + i);
      if (now == mood && now != Friend) return true;
      if (ridge == null) Survey(); onFloor = inAir = false; leap = 0; look = null; life.Clear();
      if (now == Friend && (mood == Friend || round == 3)) life.Push(Laugh()); else if (now >= Tired) life.Push(Yield(now)); else life.Push(Fuss(now));
      mood = now; return true;
    }
    IEnumerator Quiet(double seconds) { while (clock - lastPoke < seconds) yield return null; }
    IEnumerator Face() { if (face < 1) yield return Grow(delegate (double v) { face = v; }, face, 1, .24); }
    IEnumerator Legs() { if (limb < 1) yield return Grow(delegate (double v) { limb = v; }, limb, 1, .3); }
    IEnumerator Fuss(int now) {
      facing = -1; sit = 0; eyes = now < 3 ? 1.2 : 1; arms = Arms.Swing;
      mouth = now == 1 ? Mouth.Round : now == 2 ? Mouth.Frown : now == Sulking ? Mouth.Flat : Mouth.Shout; Say(round > 0 || (now == 1 && met) ? Answers[now] : Temper + now - 1, now == Sulking ? 3.6 : 2.2);
      yield return Face();
      if (now > 3) tremor = 1;
      if (now >= Raging) yield return Legs();
      if (now == Raging) yield return Stamp();
      if (now == Sulking) { eyes = .1; look = new Vector(-1.2, -.9); arms = Arms.Point; facing = 1; }
      yield return Hold(1); if (now < Raging && now > 1) mouth = Mouth.Frown;
      yield return Quiet(now == Sulking ? 4 : 2.4); yield return Gone();
    }
    IEnumerator Stamp() { arms = Arms.Up; for (int i = 0; i < 6; i++) { yield return Bounce(46, .24); squash = -.3; Push(DotX, 760, 6); yield return Hold(.05); } arms = Arms.Swing; }
    IEnumerator Bounce(double high, double seconds) {
      inAir = true; for (double t = 0; t < seconds;) { yield return null; t += tick; double u = Math.Min(1, t / seconds); leap = 4 * high * u * (1 - u); }
      inAir = false; leap = 0;
    }
    // It has no strength left to be angry; poked on, it begins to wonder about the one who pokes.
    IEnumerator Yield(int now) {
      facing = 1; mouth = now == Tired ? Mouth.Flat : now == Curious ? Mouth.Round : Mouth.Grin; eyes = now == Tired ? .5 : now == Curious ? 1.2 : Happy;
      look = now == Tired ? new Vector(.6, .3) : new Vector(0, 0); Say(Temper + 14 + now - Tired, 3.2);
      yield return Face(); yield return Legs();
      if (now == Friend) { if (sit > 0) yield return Grow(delegate (double v) { sit = v; }, sit, 0, .25); arms = Arms.Wave; yield return Bounce(30, .34); yield return Hold(2.2); yield return Stay(); }
      else { arms = Arms.Rest; if (sit < 1) yield return Grow(delegate (double v) { sit = v; }, sit, 1, .5); yield return Quiet(5); yield return Gone(); }
    }
    const double Happy = .01;
    IEnumerator Laugh() {
      facing = 1; sit = 0; mouth = Mouth.Grin; eyes = Happy; arms = Arms.Up; if (words == null || wordsAge > .9) Say(10 + dice.Next(3), 1.4);
      yield return Face(); yield return Legs(); yield return Bounce(28, .32); yield return Hold(.6); yield return Stay();
    }
    IEnumerator Stay() {
      eyes = 1; look = null; mouth = Mouth.Smile; arms = Arms.Swing; yield return Quiet(3.4);
      look = new Vector(0, 0); arms = Arms.Wave; Say(Bye, 2.4); yield return Hold(2.4); round = 3; yield return Fade();
    }
    // Nobody there? Only the eyes stay out and look about; then it is a dot again. Poked now, it is soon as cross as before.
    IEnumerator Gone() {
      int was = mood; mood = 0; pokes = Pokes[round][was - Moods[round]] - 2; met = true; arms = Arms.Swing; eyes = 1.45; mouth = Mouth.None; words = null;
      if (limb > 0) yield return Grow(delegate (double v) { limb = v; }, limb, 0, .3);
      sit = 0; look = new Vector(0, 0); yield return Hold(.5); look = new Vector(-1.4, .1); yield return Hold(.75); look = new Vector(1.4, .1); yield return Hold(.75);
      look = new Vector(-1.4, -.3); yield return Hold(.45); look = new Vector(0, 0); Say(Left, 1.5); yield return Hold(1.7);
      if (was >= 3 && round < 2) round++;
      yield return Fade();
    }
    IEnumerator Fade() {
      eyes = .1; mouth = Mouth.Smile; arms = Arms.Swing; if (limb > 0) yield return Grow(delegate (double v) { limb = v; }, limb, 0, .3);
      yield return Hold(.6); for (double t = 0; t < .3; t += tick) { yield return null; face = Math.Max(0, 1 - t / .3); }
      face = 0; eyes = 1; look = null; pokes = mood = 0;
    }

    Point Hand(int side) {
      double swing = Math.Sin(phase + (side > 0 ? 0 : Math.PI));
      if (arms == Arms.Up) return new Point(side * (DotSize + 18), -32 + Math.Sin(clock * 14 + side) * 2);
      if (arms == Arms.Wave && side > 0) return new Point(DotSize + 20 + Math.Sin(clock * 13) * 14, -34);
      if (arms == Arms.Chin && side == facing) return new Point(side * (DotSize - 14), 19);
      if (arms == Arms.Point && side == 1) return new Point(DotSize + 31 + Math.Sin(clock * 9) * 4, 40 + Math.Sin(clock * 9) * 4);
      if (arms == Arms.Rest) return new Point(side * (DotSize + 15), 30);
      return new Point(side * (DotSize + 17) + facing * swing * 8 * walking, 26 + swing * 11 * walking);
    }
    static System.Windows.Media.Pen Stroke(Brush brush, double wide) { System.Windows.Media.Pen pen = new System.Windows.Media.Pen(brush, wide) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round, LineJoin = PenLineJoin.Round }; pen.Freeze(); return pen; }
    static void Bend(DrawingContext g, System.Windows.Media.Pen pen, Point a, Point b, Point c, double foot) {
      StreamGeometry line = new StreamGeometry(); using (StreamGeometryContext s = line.Open()) { s.BeginFigure(a, false, false); s.QuadraticBezierTo(b, c, true, true); if (foot != 0) s.LineTo(new Point(c.X + foot, c.Y), true, true); } line.Freeze(); g.DrawGeometry(null, pen, line);
    }
    void DrawTrail(DrawingContext g) {
      for (int i = 1; i < trail.Count; i++) { double a = trail[i][2]; g.DrawLine(Stroke(new SolidColorBrush(Color.FromArgb((byte)(a * 217), 255, (byte)(160 + 60 * a), (byte)(96 + 90 * a))), 40 * a * i / trail.Count + 2), new Point(trail[i - 1][0], trail[i - 1][1]), new Point(trail[i][0], trail[i][1])); }
    }
    void DrawLimbs(DrawingContext g) {
      if (limb < .02) return;
      double hip = DotSize - 4; System.Windows.Media.Pen Limb = Stroke(new SolidColorBrush(dotBrush.Color), 7.5);
      if (onFloor && !inAir) g.DrawEllipse(new SolidColorBrush(Glow(.16 * limb, 150, 86)), null, new Point(0, Tall + 3), 54, 9.7);
      for (int side = -1; side < 2; side += 2) {
        double ph = phase + (side > 0 ? Math.PI : 0), x = side * 13, fx, fy;
        if (sit > .5) { fx = x + facing * 22 * sit + Math.Sin(clock * 3 + side) * 3; fy = hip + 10 + Math.Cos(clock * 3 + side) * 3; }
        else { fx = x + facing * Math.Sin(ph) * 17 * walking + (inAir ? side * 7 : 0); fy = Tall - (inAir ? -4 : Math.Max(0, Math.Cos(ph)) * 13 * walking); }
        Bend(g, Limb, new Point(x, hip), new Point((x + fx) / 2 + facing * (5 + 9 * sit + 7 * walking), (hip + Tall) / 2 - 5 * walking), new Point(fx, hip + (fy - hip) * limb), facing * 8 * limb);
        Point hand = hands[side < 0 ? 0 : 1]; double ax = side * (DotSize - 3); bool raised = arms == Arms.Up || (arms == Arms.Wave && side > 0), chin = arms == Arms.Chin && side == facing;
        Point elbow = arms == Arms.Point && side == 1 ? new Point((ax + hand.X) / 2 + 3, (6 + hand.Y) / 2 - 2) : new Point(side * (DotSize + (raised || chin ? 22 : 17)), chin ? 30 : raised ? 1 : 10);
        Bend(g, Limb, new Point(ax, 6 + Seat), new Point(Mix(ax, elbow.X, limb), Mix(6, elbow.Y, limb) + Seat), new Point(Mix(ax, hand.X, limb), Mix(6, hand.Y, limb) + Seat), 0);
      }
    }
    void DrawSteam(DrawingContext g) {
      if (puffing < .03) return;
      for (int i = 0; i < 6; i++) { int side = i % 2 == 0 ? -1 : 1; double u = (clock * 1.3 + i / 6.0) % 1, r = 4 + 9 * u; g.PushOpacity(Math.Sin(u * Math.PI) * .6 * puffing); g.DrawEllipse(Paper, null, new Point(side * (DotSize * .8 + 34 * u), -DotSize * .8 - 30 * u), r, r); g.Pop(); }
    }
    void DrawFace(DrawingContext g) {
      if (face < .02) return;
      double f = Math.Min(1, face), x = lookX * 9, y = lookY * 7 - 3, open = blink > 0 ? .1 : eyes, cross = Math.Max(0, anger - .3) / .7;
      g.PushOpacity(f); g.PushTransform(new MatrixTransform(1 - squash * .8, 0, 0, 1 + squash, 0, Seat));
      for (int s = -1; s < 2; s += 2) {
        if (mouth != Mouth.None) g.DrawEllipse(Blush, null, new Point(x * .8 + s * 21, y + 11), 6.5, 4.2);
        double ex = x + s * 12.5;
        if (open < .2) Bend(g, Thin, new Point(ex - 5, y), new Point(ex, y + (eyes == Happy ? -7 : eyes < .2 ? 4 : 0)), new Point(ex + 5, y), 0);
        else if (open < .9) { g.DrawLine(Thin, new Point(ex - 6.5, y - 1), new Point(ex + 6.5, y - 1)); g.DrawEllipse(Dark, null, new Point(ex + lookX, y + 1.5), 3.8, 4.2); }
        else { g.DrawEllipse(Dark, null, new Point(ex, y), open > 1.3 ? 8 : 5 * Math.Min(1.1, open), (open > 1.3 ? 9.5 : 8 * open) * f); g.DrawEllipse(Gleam, null, new Point(ex + 1.8, y - 3.2), 1.9, 1.9); }
        if (cross > .05) g.DrawLine(Thin, new Point(ex + s * 7, y - 11 - 5 * cross), new Point(ex - s * 6, y - 11 + 4 * cross));
      }
      double m = y + 12;
      if (mouth == Mouth.None) { }
      else if (mouth == Mouth.Shout) g.DrawEllipse(Dark, null, new Point(x, m + 4), 7.5, 5.5 + 2.5 * Math.Abs(Math.Sin(clock * 16)));
      else if (mouth == Mouth.Frown) Bend(g, Thin, new Point(x - 6, m + 5), new Point(x, m - 2), new Point(x + 6, m + 5), 0);
      else if (mouth == Mouth.Round) g.DrawEllipse(Dark, null, new Point(x, m + 2), 3.6, 4.6);
      else if (mouth == Mouth.Flat) g.DrawLine(Thin, new Point(x - 4, m + 1), new Point(x + 4, m + 1));
      else if (mouth == Mouth.Smile) Bend(g, Thin, new Point(x - 6, m), new Point(x, m + 7), new Point(x + 6, m), 0);
      else {
        double deep = mouth == Mouth.Grin ? 8 : 3 + 5 * Math.Abs(Math.Sin(clock * 11)); StreamGeometry lips = new StreamGeometry();
        using (StreamGeometryContext s = lips.Open()) { s.BeginFigure(new Point(x - 7, m - 1), true, true); s.QuadraticBezierTo(new Point(x, m + deep * 1.9), new Point(x + 7, m - 1), false, false); } lips.Freeze(); g.DrawGeometry(Dark, null, lips);
      }
      g.Pop(); g.Pop();
    }
    FormattedText Written(string text, double size, Brush brush) {
      return new FormattedText(text, CultureInfo.CurrentUICulture, FlowDirection.LeftToRight, new Typeface(Letters ?? new FontFamily("Segoe UI"), FontStyles.Normal, FontWeights.SemiBold, FontStretches.Normal), size, brush, VisualTreeHelper.GetDpi(this).PixelsPerDip);
    }
    // What it says, in the window's own lengths; x, y is just above its head.
    void DrawWords(DrawingContext g, double x, double y) {
      if (dozing > 0) for (int i = 0; i < 3; i++) { double u = (clock * .45 + i / 3.0) % 1; g.PushOpacity(Math.Sin(u * Math.PI) * .8); FormattedText z = Written("z", 10 + u * 9, Paper); g.DrawText(z, new Point(x + 14 + u * 22 + Math.Sin(u * 7) * 4, y - u * 34 - z.Baseline)); g.Pop(); }
      if (words == null || wordsSize < .02) return;
      FormattedText text = Written(words, 13.5, Dark); double w = text.Width + 28, h = 32, left = Math.Max(14, Math.Min(ActualWidth - 14 - w, x - w * .35)), above = Math.Max(12, y - h - 13), tip = Math.Max(left + 18, Math.Min(left + w - 18, x));
      g.PushTransform(new ScaleTransform(wordsSize, wordsSize, tip, above + h + 9)); g.PushTransform(new RotateTransform((1 - Math.Min(1, wordsSize)) * -7, tip, above + h + 9));
      g.DrawRoundedRectangle(Paper, null, new Rect(left, above, w, h), 16, 16);
      StreamGeometry tail = new StreamGeometry();
      using (StreamGeometryContext s = tail.Open()) { s.BeginFigure(new Point(tip - 7, above + h - 1), true, true); s.QuadraticBezierTo(new Point(tip - 1, above + h + 3), new Point(tip + 1, above + h + 9), false, false); s.QuadraticBezierTo(new Point(tip + 5, above + h + 4), new Point(tip + 8, above + h - 1), false, false); } tail.Freeze();
      g.DrawGeometry(Paper, null, tail); g.DrawText(text, new Point(left + 14, above + (h - text.Height) / 2)); g.Pop(); g.Pop();
    }
  }
}
