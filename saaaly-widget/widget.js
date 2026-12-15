// SääÄly: Turun sää nyt ja lähitunnit. Tausta vaihtaa sävyä taivaan mukaan. Napautus avaa SääÄly-sovelluksen.
const M = Modifier, P = ColorProvider, { Normal, SemiBold, Bold } = FontWeight, middle = Alignment.CenterVertically;
const APP = "https://juukal-ctrl.github.io/saaaly/";
const HERE = { lat: 60.45, lon: 22.27, name: "Turku" };
// Taivaan sävyt: jokaisella oma pohja ja laatikko, valkoinen muste ja keltainen korostus pätevät kaikilla.
const SKIES = {
  clear: ["#1E62C2", "#0F2D57", "#1852A6", "#1B3C6A"],
  night: ["#1B2557", "#0E1433", "#252F66", "#1A2147"],
  cloud: ["#4D5C72", "#252D38", "#435065", "#313B49"],
  rain: ["#2F4E6E", "#172636", "#284460", "#22344A"],
  snow: ["#4B5F80", "#26324A", "#425573", "#313F59"],
  storm: ["#3D3560", "#1E1A33", "#463E6C", "#2A2445"],
};
const kOf = mood => { const s = SKIES[mood]; return { ground: P(s[0], s[1]), box: P(s[2], s[3]), ink: P("#FFFFFF", "#FFFFFF"), soft: P("#EEF3F9", "#D5DDE7"), accent: P("#FFE08A", "#FFE08A"), onAccent: P("#11305A", "#11305A"), sun: P("#FFC24D", "#FFC24D"), moon: P("#FFF1C7", "#EDE3C2"), cloud: P("#FFFFFF", "#DCE5EE") }; };

// from parts.js, as they are
const edge = ctx => (ctx.width < 150 || ctx.height < 130 ? 16 : 20);
const say = (text, size, weight, color, m = M, more) => Text(String(text), m, { fontSize: size, fontWeight: weight, color, letterSpacing: 0, maxLines: 1, overflow: TextOverflow.Ellipsis, ...(more?.maxLines > 1 && size < 20 ? { lineHeight: size * 1.3 } : {}), ...more });
const label = (K, text, icon, m = M) => Row(m, { verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(6) }, icon ? Icon(icon, M.size(20), { tint: K.ink }) : null, say(text, 15, FontWeight.Normal, K.soft));
const heroSize = (value, room, most = 34) => [48, 34, 28].find(s => s <= most && [...String(value)].reduce((w, c) => w + (/[a-z .,:]/.test(c) ? 0.52 : c > '⹿' ? 1 : 0.6), 0) * s <= room * 0.92) ?? 20;
const hero = (K, value, room, m = M, most = 34) => say(value, heroSize(value, room, most), FontWeight.Bold, K.ink, m, { maxLines: 2 });
const well = (K, m, ...kids) => Column(m.background(K.box, RoundedCornerShape(16)).padding({ horizontal: 14, vertical: 12 }), ...kids);
const fits = (room, pitch, ctx) => Math.max(1, Math.floor(room / (pitch * Math.min(ctx.fontScale, 1.2)) + (ctx.fontScale > 1 ? 0.15 : 0)));
const paint = (d, parts) => parts.flat(20).forEach(part => part && part(d));
const oval = (x, y, w, h, color, more) => d => d.drawOval({ color, topLeft: Offset(x, y), size: Size(w, h), ...more });
const cloud = (x, y, w, color) => { const r = (left, top, wide, high = wide) => Rect(x + w * left, y + w * top, x + w * (left + wide), y + w * (top + high)); return d => d.drawPath({ color, path: Path().addRect(r(0.15, 0.2, 0.7, 0.3)).addOval(r(0, 0.2, 0.3)).addOval(r(0.7, 0.2, 0.3)).addOval(r(0.16, 0, 0.42)).addOval(r(0.48, 0.08, 0.32)) }); };
const line = (width = 2, dash, cap = StrokeCap.Round) => ({ style: Stroke({ width, cap, ...(dash ? { pathEffect: PathEffect.dashPathEffect(dash) } : {}) }) });
const fade = (color, alpha) => (typeof color === "string" ? Color(color) : color).copy({ alpha });
const SKY_GLYPHS = { low: "M5 17.4C3.3 17.4 2 16.1 2 14.4C2 12.9 3.1 11.6 4.6 11.4C5.3 9.6 7 8.4 9 8.4C11.4 8.4 13.3 10.1 13.7 12.4C14.9 12.7 15.8 13.7 15.8 14.9C15.8 16.3 14.7 17.4 13.3 17.4Z", mid: "M5.6 15.6C3.7 15.6 2.2 14.1 2.2 12.2C2.2 10.5 3.5 9 5.2 8.8C6 6.4 7.9 4.6 10.2 4.6C12.9 4.6 15.1 6.8 15.5 9.6C16.9 9.9 17.8 11.2 17.8 12.6C17.8 14.3 16.6 15.6 15 15.6Z", high: "M5.6 12.4C3.7 12.4 2.2 10.9 2.2 9C2.2 7.3 3.5 5.8 5.2 5.6C6 3.6 7.9 2.2 10.2 2.2C12.9 2.2 15.1 4.2 15.5 6.8C16.9 7.1 17.8 8.2 17.8 9.6C17.8 11.2 16.6 12.4 15 12.4Z",
  sun: "M9.4 6.8C9.9 5.2 11.4 4.2 13 4.2C15.1 4.2 16.8 5.9 16.8 8C16.8 9.1 16.3 10.1 15.6 10.8C15.3 10.7 15.1 10.6 14.9 10.6C14 8.4 11.9 6.9 9.4 6.8Z", rays: "M13 1L13 2.2M17.9 3.1L17.1 3.9M20 8L18.8 8M8.1 3.1L8.9 3.9", moon: "M10.4 6.9C10.5 4.6 11.9 2.7 13.9 2C13.5 4.9 15.6 7.6 18.6 7.7C18.1 9.3 16.9 10.5 15.4 11C15.2 10.9 15.1 10.8 14.9 10.7C14.1 8.7 12.4 7.3 10.4 6.9Z",
  rain: "M6.4 14.6L5.4 17.8M10.4 14.6L9.4 17.8M14.4 14.6L13.4 17.8", drizzle: "M6 14.8L5.7 15.8M10 16.6L9.7 17.6M14 14.8L13.7 15.8", snow: "M6 15.2L6 15.3M10 15.2L10 15.3M14 15.2L14 15.3M8 17.8L8 17.9M12 17.8L12 17.9", fog: "M4 14.9L14 14.9M6 17.6L16 17.6", storm: "M10.8 13.2L7.6 16.6L9.8 16.6L9 19.4L12.6 15.6L10.2 15.6Z" };
const skyGlyph = (kind, s, cloud, sun, wet = cloud, night = false) => kind === "clear" ? Icon(night ? "moonFilled" : "sunFilled", M.size(s), { tint: sun, contentDescription: kind }) : Canvas(M.size(s).semantics({ contentDescription: kind }), { viewport: [20, 20] }, d => {
  const fill = (k, color) => d.drawPath({ path: Path(SKY_GLYPHS[k]), color }), rule = (k, color, w = 13) => d.drawPath({ path: Path(SKY_GLYPHS[k]), color, ...line(s / w) });
  if (kind === "partly") { fill("low", cloud); fill(night ? "moon" : "sun", sun); if (!night) rule("rays", sun, 16); } else if (kind === "cloud") fill("mid", cloud); else { fill("high", cloud); if (kind === "storm") fill(kind, sun); else rule(kind, kind === "rain" || kind === "drizzle" ? wet : cloud, kind === "snow" ? 11 : 13); } });

const wet = c => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95, white = c => (c >= 71 && c <= 77) || c === 85 || c === 86;
const word = c => (c === 0 ? "Selkeää" : c === 1 ? "Enimmäkseen selkeää" : c === 2 ? "Puolipilvistä" : c === 3 ? "Pilvistä" : c <= 48 ? "Sumua" : [56, 57, 66, 67].includes(c) ? "Jäätävää sadetta" : c <= 57 ? "Tihkua" : c <= 67 ? "Sadetta" : c <= 77 ? "Lumisadetta" : c <= 82 ? "Sadekuuroja" : c <= 86 ? "Lumikuuroja" : "Ukkosta");
const kind = c => (c === 0 ? "clear" : c <= 2 ? "partly" : c === 3 ? "cloud" : c <= 48 ? "fog" : c <= 57 ? "drizzle" : white(c) ? "snow" : c >= 95 ? "storm" : "rain");
const moodOf = (c, day) => (c >= 95 ? "storm" : white(c) ? "snow" : wet(c) ? "rain" : c >= 3 ? "cloud" : day ? "clear" : "night");
const deg = v => Math.round(v) + "°";
const mm = (v, locale, unit = true) => (v >= 0.1 ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v) + (unit ? " mm" : "") : "");

widget = {
  initialState: { w: null },
  refreshMinutes: 30,
  actions: { async refresh(ctx) { await widget.load(ctx); } }, leftOut: { small: ["refresh"] },
  async load(ctx) {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + HERE.lat.toFixed(2) + "&longitude=" + HERE.lon.toFixed(2)
      + "&current=temperature_2m,apparent_temperature,weather_code,is_day&hourly=temperature_2m,weather_code,is_day,precipitation&daily=temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset"
      + "&forecast_days=7&timezone=auto&timeformat=unixtime");
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json(), u = v => (ctx.units.temperature === "fahrenheit" ? v * 9 / 5 + 32 : v);
    if (!d.current || !d.hourly || !d.daily) throw new Error("bad data");
    ctx.state.w = { zone: d.timezone, temp: u(d.current.temperature_2m), feel: u(d.current.apparent_temperature), code: d.current.weather_code, day: d.current.is_day === 1, rise: d.daily.sunrise[0] * 1000, set: d.daily.sunset[0] * 1000,
      hours: d.hourly.time.slice(0, 72).map((t, i) => ({ at: t * 1000, temp: u(d.hourly.temperature_2m[i]), code: d.hourly.weather_code[i], day: d.hourly.is_day[i] === 1, rain: d.hourly.precipitation[i + 1] ?? 0 })),
      days: d.daily.time.map((t, i) => ({ at: t * 1000, hi: u(d.daily.temperature_2m_max[i]), lo: u(d.daily.temperature_2m_min[i]), code: d.daily.weather_code[i] })) };
  },
  timeline(ctx) { const next = Math.ceil((ctx.now + 1000) / 3600000) * 3600000; return Array.from({ length: 6 }, (_, i) => ({ at: next + i * 3600000, state: {} })); },
  render(ctx) {
    const W = ctx.width, H = ctx.height, f = ctx.size, w = ctx.state.w, E = edge(ctx), fs = ctx.fontScale, unit = ctx.units.temperature === "fahrenheit" ? "°F" : "°C";
    const at = w ? w.hours.filter(h => h.at <= ctx.now).pop() ?? w.hours[0] : null, fresh = w && ctx.now - at.at < 3600000;
    const code = w ? (fresh ? at.code : w.code) : 2, day = w ? (fresh ? at.day : w.day) : true;
    const temp = w ? (fresh ? at.temp : w.temp) : 0, feel = w ? w.feel + (temp - w.temp) : 0;
    const K = kOf(moodOf(code, day));
    const skyOf = (c, d, lit) => skyGlyph(kind(c), 20, lit ? K.accent : K.soft, lit ? K.accent : K.soft, lit ? K.accent : K.soft, !d);
    const flat = H < 150, R = f === "large" ? 56 : flat ? 28 : W < 160 ? 36 : 44, KEY = flat ? 32 : 40;
    const sky = Canvas(M.size(R, R).semantics({ contentDescription: word(code) }), d => paint(d, [code >= 51 ? [cloud(0, R * 0.08, R, K.cloud), [0.25, 0.5, 0.75].map((x, i) => white(code) ? oval(R * x - 3, R * (0.66 + (i % 2) * 0.12), 6, 6, K.accent) : oval(R * x - 2, R * (0.64 + (i % 2) * 0.1), 4, R * 0.2, K.accent))]
      : code >= 3 ? cloud(0, R * 0.2, R, K.cloud) : [oval(code >= 2 ? R * 0.3 : R * 0.1, R * 0.1, R * 0.8, R * 0.8, day ? K.sun : K.moon), code >= 2 ? cloud(0, R * 0.42, R * 0.8, K.cloud) : null]]));
    const key = f !== "small" ? IconButton(M.size(KEY), { onClick: action("refresh") }, Icon("arrowClockwise", M.size(20), { bold: true, tint: K.accent, contentDescription: "Päivitä" })) : null;
    const top = Row(M.fillMaxWidth().heightIn({ min: key ? KEY : 18 }), { verticalAlignment: middle }, label(K, HERE.name, null, M.weight(1)), key);
    const open = openUrl(APP);
    const root = (...kids) => Surface({ color: K.ground, contentColor: K.ink }, Column(M.fillMaxSize().padding({ start: E, end: E, top: key ? Math.max(8, E - 10) : E, bottom: E }), top, kids));
    const body = (m, ...kids) => Column(m.clickable(open), kids);
    if (!w) return root(body(M.fillMaxWidth().weight(1), say(ctx.loadError ? "Ei säätietoa" : "Hetki", 28, Bold, K.ink, M, { maxLines: 2 }), Spacer(M.weight(1))));
    const line15 = (t, m = M, lines = 1) => say(t, 15, Normal, K.soft, m, { maxLines: lines });
    const hour = ms => (ctx.units.hours === 12 ? new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: true, timeZone: w.zone }) : new Intl.DateTimeFormat("fi-FI", { hour: "2-digit", hourCycle: "h23", timeZone: w.zone })).format(new Date(ms)).replace(/\s/, "");
    const next = w.hours.filter(h => h.at > ctx.now);
    const change = next.find(h => moodOf(h.code, true) !== moodOf(code, true));
    const changeText = change ? "Klo " + hour(change.at) + " " + word(change.code).toLowerCase() : "Sama sää jatkuu";
    const feelText = "Tuntuu " + deg(feel);
    const heroRow = Row(M.fillMaxWidth(), { verticalAlignment: middle, horizontalArrangement: Arrangement.spacedBy(8) }, hero(K, Math.round(temp) + unit, W - 2 * E - R - 8, M.weight(1)), sky);
    const strip = (n, icons) => Row(M.fillMaxWidth().clickable(open), { horizontalArrangement: Arrangement.SpaceBetween }, next.slice(0, Math.min(n, Math.floor((W - 2 * E) / (44 * fs)))).map((h, i) => Column({ horizontalAlignment: Alignment.CenterHorizontally, verticalArrangement: Arrangement.spacedBy(4) },
      say(hour(h.at), 15, Normal, i ? K.soft : K.accent), icons ? skyOf(h.code, h.day, !i) : null, say(deg(h.temp), 15, SemiBold, i ? K.ink : K.accent, M, { fontFeatureSettings: "tnum" }))));
    const list = (all, room, row, pitch = 38) => { const k = Math.min(all.length, fits(room, pitch, ctx));
      return well(K, M.fillMaxWidth().weight(1), LazyColumn(M.weight(1), items(all, { key: x => x.at }, x => Row(M.fillMaxWidth().fillParentMaxHeight(1 / k).clickable(open), { verticalAlignment: middle, horizontalArrangement: Arrangement.spacedBy(8) }, row(x, x === all[0], W < 160 ? 13 : 15))))); };
    if (f === "small") return root(body(M.fillMaxWidth().weight(1), Row(M.fillMaxWidth(), { verticalAlignment: middle, horizontalArrangement: Arrangement.spacedBy(8) }, hero(K, Math.round(temp) + unit, W - 2 * E - R - 8, M.weight(1)), sky),
      Spacer(M.weight(1)), say(word(code), 15, SemiBold, K.ink, M, { maxLines: 2, autoSize: TextAutoSize.StepBased({ minFontSize: 11, maxFontSize: 15 }) }), Spacer(M.height(4)), line15(H < 180 ? feelText : changeText, M, 2)));
    const meta = W < 240 ? Column(M.padding({ top: 2 }), { verticalArrangement: Arrangement.spacedBy(4) }, say(word(code), 15, Normal, K.soft, M, { maxLines: 2, autoSize: TextAutoSize.StepBased({ minFontSize: 11, maxFontSize: 15 }) }), line15(feelText)) : line15(word(code) + " · " + feelText, M.padding({ top: 2 }));
    if (f === "wide" && H < 190) return root(body(M.fillMaxWidth().weight(1), H < 150 ? Spacer(M.weight(1)) : null, Row(M.fillMaxWidth(), { verticalAlignment: Alignment.Bottom, horizontalArrangement: Arrangement.spacedBy(8) }, hero(K, Math.round(temp) + unit, W / 3, M, flat ? 28 : 34), sky, Spacer(M.weight(1)), Column({ horizontalAlignment: Alignment.End }, line15(word(code)), line15(feelText))), Spacer(M.weight(1)), H < 150 ? null : strip(6, false)));
    if (f === "wide") return root(body(M.fillMaxWidth(), heroRow, meta), Spacer(M.weight(1)), strip(6, H >= 200));
    const headH = 40 + E + 10 + 1.17 * fs * (40 + 17 + (W < 240 ? 17 : 0)) + 2;
    const narrow = W < 240, rainText = h => mm(h.rain, "fi-FI") || "Poutaa";
    const hourRow = (h, lit, z) => narrow ? [Column(M.weight(1), { verticalArrangement: Arrangement.spacedBy(4) }, Row(M.fillMaxWidth(), say(hour(h.at), z, lit ? SemiBold : Normal, lit ? K.accent : K.ink, M.weight(1)), say(deg(h.temp), z, SemiBold, lit ? K.accent : K.ink, M, { fontFeatureSettings: "tnum" })), say(rainText(h), z, Normal, K.soft))]
      : [say(hour(h.at), z, lit ? SemiBold : Normal, lit ? K.accent : K.ink, M.width(44 * fs)), skyOf(h.code, h.day, lit),
      say(mm(h.rain, "fi-FI"), z, Normal, K.soft, M.weight(1), { textAlign: TextAlign.End, fontFeatureSettings: "tnum" }), say(deg(h.temp), z, SemiBold, lit ? K.accent : K.ink, M.width(40 * fs), { textAlign: TextAlign.End, fontFeatureSettings: "tnum" })];
    if (f === "tall") return root(body(M.fillMaxWidth(), heroRow, meta, line15(changeText, M.padding({ top: 4 }), 2)), Spacer(M.height(12)), list(next.slice(0, 24), H - headH - 2.34 * fs * 17 - 4 - 12 - 24, hourRow, narrow ? 50 : 38));
    const days = w.days.filter(d => d.at >= w.days[0].at), today = days[0], low = Math.min(...days.map(d => d.lo)), span = Math.max(1, Math.max(...days.map(d => d.hi)) - low);
    return root(body(M.fillMaxWidth(), heroRow, meta), Spacer(M.height(12)), strip(6, H >= 340), Spacer(M.height(12)), list(days, H - headH - fs * (H >= 340 ? 62 : 38) - 24 - 24, (d, lit) => [
      say(lit ? "Tänään" : new Intl.DateTimeFormat("fi-FI", { weekday: "short", timeZone: w.zone }).format(new Date(d.at + 43200000)), 15, lit ? SemiBold : Normal, lit ? K.accent : K.ink, M.width(56 * fs)),
      W < 300 ? null : skyOf(d.code, true, lit), say(deg(d.lo), 15, Normal, K.soft, M.width(36 * fs), { textAlign: TextAlign.End, fontFeatureSettings: "tnum" }),
      Row(M.weight(1).height(8).background(fade("#FFFFFF", 0.25), CircleShape), Spacer(M.weight(d.lo - low + 0.01)), Box(M.weight(Math.max(0.5, d.hi - d.lo)).fillMaxHeight().background(lit ? K.accent : K.soft, CircleShape)), Spacer(M.weight(low + span - d.hi + 0.01))),
      say(deg(d.hi), 15, SemiBold, lit ? K.accent : K.ink, M.width(36 * fs), { textAlign: TextAlign.End, fontFeatureSettings: "tnum" })]));
  },
};
