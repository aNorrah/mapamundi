/**
 * Interface languages: English, Dari and Pashto (both written right to left).
 *
 * Strings are looked up by their English text, with {name} placeholders. Anything without a
 * translation falls back to English, so a missing line never breaks the page.
 *
 * The Dari and Pashto here are a first draft and need review by native speakers before
 * they're relied on. Data from the sources (World Bank questions, Wikidata descriptions)
 * stays in the language it comes in.
 */
export type Lang = 'en' | 'fa' | 'ps';
export const LANGS: { id: Lang; label: string; tag: string }[] = [
  { id: 'en', label: 'English', tag: 'en' },
  { id: 'fa', label: 'دری', tag: 'fa-AF' },
  { id: 'ps', label: 'پښتو', tag: 'ps' },
];

function pick(): Lang {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('lang');
  let saved: string | null = null;
  try { saved = localStorage.getItem('lang'); } catch {}
  const l = fromHash ?? saved;
  return l === 'fa' || l === 'ps' ? l : 'en';
}
export const lang: Lang = pick();
export const rtl = lang !== 'en';
export const tag = LANGS.find(l => l.id === lang)!.tag;

export function setLang(l: Lang) {
  try { localStorage.setItem('lang', l); } catch {}
  const p = new URLSearchParams(location.hash.slice(1));
  if (l === 'en') p.delete('lang'); else p.set('lang', l);
  const hash = p.toString().replace(/%2C/g, ',');
  // Rewrite the address in place, then reload. (Navigating with location.replace and then
  // reloading raced: the reload could win and bring back the old #lang.)
  history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search);
  location.reload();
}

// Dari and Pashto both write Eastern Arabic-Indic digits (۱۲۳). Asked for explicitly, because
// some browsers have no Pashto number data and would fall back to 123.
const numbering = lang === 'en' ? {} : { numberingSystem: 'arabext' };
const nf = new Intl.NumberFormat(tag, numbering);
const yf = new Intl.NumberFormat(tag, { ...numbering, useGrouping: false });
/** A count, with thousands separators and the language's digits. */
export const fmt = (n: number) => nf.format(n);
/** A year in the language's digits ("500 BCE" etc.). */
export const fmtYear = (y: number) => {
  const r = Math.round(y);
  return r < 0 ? t('{y} BCE', { y: yf.format(-r) }) : yf.format(r);
};
/** Swap ASCII digits for the language's own (for numbers already formatted). */
export const digits = (s: string) => (lang === 'en' ? s : s.replace(/\d/g, d => yf.format(Number(d))));

/** Translate, filling {placeholders}. Number placeholders get the language's digits (as years:
 *  no separators; format counts with fmt first). Strings go in as they are (they may be HTML). */
export function t(en: string, vars: Record<string, string | number> = {}) {
  const tr = lang === 'en' ? en : (DICT[en]?.[lang === 'fa' ? 0 : 1] ?? en);
  return tr.replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    return typeof v === 'number' ? yf.format(v) : v ?? `{${k}}`;
  });
}

/** Country names in the interface language. */
// Some browsers have no Pashto country names; Dari's (same script, mostly the same names) are
// a better fallback than English.
const regionNames = lang === 'en' ? null : new Intl.DisplayNames([tag, 'fa'], { type: 'region' });
const faNames = lang === 'en' ? null : new Intl.DisplayNames(['fa'], { type: 'region' });
const latin = /[A-Za-z]/;
const NATIONS: Record<string, [string, string, string]> = {
  AFG: ['Afghanistan', 'افغانستان', 'افغانستان'],
  ENG: ['England', 'انگلستان', 'انګلستان'],
  SCT: ['Scotland', 'اسکاتلند', 'سکاټلېنډ'],
  WLS: ['Wales', 'ویلز', 'ویلز'],
  NIR: ['Northern Ireland', 'ایرلند شمالی', 'شمالي آیرلېنډ'],
};
export function countryName(id: string, a2: string | null, en: string) {
  if (lang === 'en') return NATIONS[id]?.[0] ?? en;
  if (NATIONS[id]) return NATIONS[id][lang === 'fa' ? 1 : 2];
  try {
    const n = a2 ? regionNames!.of(a2) : undefined;
    return (n && !latin.test(n) ? n : a2 && faNames!.of(a2)) || en;
  } catch { return en; }
}

/** English → [Dari, Pashto]. */
const DICT: Record<string, [string, string]> = {
  // header
  'Prototype': ['نمونه اولیه', 'لومړنی بڼه'],
  'Latin: the map that does not deceive': ['لاتین: نقشه‌ای که فریب نمی‌دهد', 'لاتین: هغه نقشه چې دوکه نه کوي'],
  'Lighting': ['نور', 'رڼا'],
  'Night': ['شب', 'شپه'],
  'Now': ['اکنون', 'اوس'],
  'Day': ['روز', 'ورځ'],
  'City lights at night': ['چراغ‌های شهرها در شب', 'د شپې د ښارونو څراغونه'],
  'Day and night as they are right now': ['روز و شب، همان‌طور که همین حالا هست', 'ورځ او شپه، لکه څنګه چې همدا اوس دي'],
  'Daylight everywhere': ['روشنایی روز در همه جا', 'هر ځای کې د ورځې رڼا'],
  'Layers': ['لایه‌ها', 'پاڼې'],
  'Laws': ['قوانین', 'قوانین'],
  'Women': ['زنان', 'ښځې'],
  'Stories': ['داستان‌ها', 'کیسې'],
  'Language': ['زبان', 'ژبه'],
  // intro
  'Close introduction': ['بستن معرفی', 'پېژندنه وتړئ'],
  'The world, through women’s eyes': ['جهان، از چشم زنان', 'نړۍ، د ښځو له سترګو'],
  'The colour of each country shows how equal its laws are for women. The dots are notable women born there. The markers in England and Afghanistan show where recorded stories will appear; these are samples for now.':
    ['رنگ هر کشور نشان می‌دهد که قوانین آن برای زنان تا چه اندازه برابر است. نقطه‌ها زنان سرشناسی هستند که در آن‌جا به دنیا آمده‌اند. نشانه‌ها در انگلستان و افغانستان جای داستان‌های ثبت‌شده را نشان می‌دهند؛ فعلاً نمونه هستند.',
     'د هر هېواد رنګ ښيي چې د هغه قوانین ښځو ته څومره برابر دي. ټکي هغه نامتو ښځې دي چې هلته زېږېدلې دي. په انګلستان او افغانستان کې نښې ښيي چې ثبت شوې کیسې به چېرته راښکاره شي؛ اوس مهال نمونې دي.'],
  'Click a country to explore it. Click a second to compare the two.':
    ['روی یک کشور کلیک کنید تا آن را ببینید. روی کشور دوم کلیک کنید تا هر دو را مقایسه کنید.',
     'پر یوه هېواد کلیک وکړئ چې وې ګورئ. پر دویم کلیک وکړئ چې دواړه پرتله کړئ.'],
  'Try it: England and Afghanistan': ['امتحان کنید: انگلستان و افغانستان', 'وې ازمویئ: انګلستان او افغانستان'],
  'Translation is a first draft and needs review by native speakers.':
    ['این ترجمه پیش‌نویس اول است و باید توسط گویندگان بومی بازبینی شود.', 'دا ژباړه لومړنی مسوده ده او باید د مورنۍ ژبې ویونکي یې وګوري.'],
  // legend, footer
  'Legal equality for women in {y}': ['برابری حقوقی زنان در {y}', 'په {y} کې د ښځو حقوقي برابري'],
  '(World Bank)': ['(بانک جهانی)', '(نړیوال بانک)'],
  'Could all women vote in {y}?': ['آیا در {y} همه زنان حق رأی داشتند؟', 'ایا په {y} کې ټولو ښځو د رایې حق درلود؟'],
  '(Lexical Index; laws from {y})': ['(شاخص لکسیکال؛ قوانین از {y})', '(لېکسیکل شاخص؛ قوانین له {y} راهیسې)'],
  'Yes': ['بله', 'هو'],
  'No': ['نه', 'نه'],
  'Partly': ['تا حدی', 'تر یوه بریده'],
  'Sources & credits': ['منابع و سپاس', 'سرچینې او مننه'],
  'Source code': ['کد منبع', 'سرچینه کوډ'],
  'Loading the world…': ['در حال بارگذاری جهان…', 'نړۍ پورته کېږي…'],
  // timeline
  'Timeline': ['خط زمان', 'د وخت کرښه'],
  'All time': ['همه زمان‌ها', 'ټول وختونه'],
  'Show all time': ['نمایش همه زمان‌ها', 'ټول وختونه وښایه'],
  'today': ['امروز', 'نن'],
  'Laws {y}': ['قوانین {y}', 'قوانین {y}'],
  'Vote {y}': ['رأی {y}', 'رایه {y}'],
  'Vote': ['رأی', 'رایه'],
  'What the map shows': ['آنچه نقشه نشان می‌دهد', 'نقشه څه ښيي'],
  'Could all women vote? No data for these years': ['آیا همه زنان حق رأی داشتند؟ برای این سال‌ها داده‌ای نیست', 'ایا ټولو ښځو د رایې حق درلود؟ د دې کلونو لپاره معلومات نشته'],
  'No law data before {y}': ['پیش از {y} داده قانون نیست', 'له {y} مخکې د قانون معلومات نشته'],
  'Year of the vote shown on the map': ['سال رأی که روی نقشه نشان داده می‌شود', 'د رایې هغه کال چې پر نقشه ښودل کېږي'],
  'Start year': ['سال آغاز', 'د پیل کال'],
  'End year': ['سال پایان', 'د پای کال'],
  'Year of laws shown on the map': ['سال قوانینی که روی نقشه نشان داده می‌شود', 'د هغو قوانینو کال چې پر نقشه ښودل کېږي'],
  'Women on Wikidata alive in each decade (log scale)': ['زنان ویکی‌داده که در هر دهه زنده بودند (مقیاس لگاریتمی)', 'د ویکي‌ډېټا ښځې چې په هره لسیزه کې ژوندۍ وې (لوګاریتمي پیمانه)'],
  "Women's share of the people on Wikidata born in each decade": ['سهم زنان از افراد زاده‌شده در هر دهه در ویکی‌داده', 'په ویکي‌ډېټا کې په هره لسیزه کې د زېږېدلو خلکو د ښځو ونډه'],
  'Women are {p} of the {n} people on Wikidata born in these years': ['زنان {p} از {n} نفر در ویکی‌داده هستند که در این سال‌ها زاده شده‌اند', 'ښځې په ویکي‌ډېټا کې د دې کلونو د {n} زېږېدلو خلکو {p} دي'],
  'Women are roughly {p} of the people on Wikidata born around then. Wikidata records only {n} born in these years, too few to be sure': ['زنان تقریباً {p} از افراد ویکی‌داده هستند که در حدود آن زمان زاده شده‌اند. ویکی‌داده تنها {n} نفر زاده‌شده در این سال‌ها را ثبت کرده است؛ برای اطمینان بسیار کم است', 'ښځې په ویکي‌ډېټا کې د هغه وخت شاوخوا زېږېدلو خلکو نږدې {p} دي. ویکي‌ډېټا په دې کلونو کې یوازې {n} زېږېدلي ثبت کړي، چې د ډاډ لپاره ډېر لږ دي'],
  'Wikidata records no one born in these years': ['ویکی‌داده هیچ کسی را که در این سال‌ها زاده شده ثبت نکرده است', 'ویکي‌ډېټا په دې کلونو کې زېږېدلی هېڅوک نه دی ثبت کړی'],
  'Wikidata records only {n} people born in these years, too few to tell the share': ['ویکی‌داده تنها {n} نفر زاده‌شده در این سال‌ها را ثبت کرده است؛ برای تعیین سهم بسیار کم است', 'ویکي‌ډېټا په دې کلونو کې یوازې {n} زېږېدلي کسان ثبت کړي، چې د ونډې معلومولو لپاره ډېر لږ دي'],
  '{y} BCE': ['{y} پیش از میلاد', '{y} له میلاد مخکې'],
  'vote {y}': ['رأی {y}', 'رایه {y}'],
  'vote again {y}': ['رأی دوباره {y}', 'بیا رایه {y}'],
  '{name}: vote {y}': ['{name}: رأی {y}', '{name}: رایه {y}'],
  '{name}: vote again {y}': ['{name}: رأی دوباره {y}', '{name}: بیا رایه {y}'],
  'Women are {p} of the people on Wikidata': ['زنان {p} از افراد در ویکی‌داده هستند', 'ښځې په ویکي‌ډېټا کې د خلکو {p} دي'],
  '{n} women on the map alive · Women are {p} of the people on Wikidata born in these years':
    ['{n} زن زنده روی نقشه · زنان {p} از افرادی در ویکی‌داده هستند که در این سال‌ها زاده شده‌اند', '{n} ژوندۍ ښځې پر نقشه · ښځې په ویکي‌ډېټا کې د دې کلونو د زېږېدلو خلکو {p} دي'],
  // tooltip, selection
  'Selected': ['انتخاب‌شده', 'ټاکل شوی'],
  'Click to explore': ['برای دیدن کلیک کنید', 'د کتلو لپاره کلیک وکړئ'],
  'Click to compare with {name}': ['برای مقایسه با {name} کلیک کنید', 'له {name} سره د پرتلې لپاره کلیک وکړئ'],
  'Legal equality {y}: {s}': ['برابری حقوقی {y}: {s}', 'حقوقي برابري {y}: {s}'],
  'In {y}, all women could vote': ['در {y} همه زنان حق رأی داشتند', 'په {y} کې ټولو ښځو د رایې حق درلود'],
  'In {y}, not all women could vote': ['در {y} همه زنان حق رأی نداشتند', 'په {y} کې ټولو ښځو د رایې حق نه درلود'],
  '{n} women on Wikidata': ['{n} زن در ویکی‌داده', '{n} ښځې په ویکي‌ډېټا کې'],
  '{n} women on the map alive then': ['{n} زن روی نقشه که آن زمان زنده بودند', '{n} ښځې پر نقشه چې هغه وخت ژوندۍ وې'],
  'Women are {p} of the people on Wikidata born in these years': ['زنان {p} از افرادی در ویکی‌داده هستند که در این سال‌ها زاده شده‌اند', 'ښځې په ویکي‌ډېټا کې د دې کلونو د زېږېدلو خلکو {p} دي'],
  'Remove {name}': ['حذف {name}', '{name} لرې کړئ'],
  'Click another country to compare': ['برای مقایسه روی کشور دیگری کلیک کنید', 'د پرتلې لپاره پر بل هېواد کلیک وکړئ'],
  'vs': ['و', 'او'],
  'Close panel': ['بستن', 'وتړئ'],
  'Show more': ['بیشتر', 'نور'],
  'Show less': ['کمتر', 'لږ'],
  // country panel
  'Pilot area · first stories': ['منطقه آزمایشی · نخستین داستان‌ها', 'ازمېښتي سیمه · لومړۍ کیسې'],
  'legal equality in {y}': ['برابری حقوقی در {y}', 'په {y} کې حقوقي برابري'],
  'all women could vote': ['همه زنان حق رأی داشتند', 'ټولو ښځو د رایې حق درلود'],
  'women on Wikidata born here': ['زن در ویکی‌داده که این‌جا زاده شده‌اند', 'ښځې په ویکي‌ډېټا کې چې دلته زېږېدلې'],
  'of people on Wikidata born here are women': ['از افراد زاده‌شده این‌جا در ویکی‌داده زن هستند', 'په ویکي‌ډېټا کې د دلته زېږېدلو خلکو ښځې دي'],
  'not yet': ['هنوز نه', 'لا نه'],
  'since {y}': ['از {y}', 'له {y} راهیسې'],
  'then since {y}': ['سپس از {y}', 'بیا له {y} راهیسې'],
  'Stories ({n})': ['داستان‌ها ({n})', 'کیسې ({n})'],
  'Sample': ['نمونه', 'نمونه'],
  'Notable women born here': ['زنان سرشناس زاده این‌جا', 'دلته زېږېدلې نامتو ښځې'],
  'From Wikidata, placed by place of birth.': ['از ویکی‌داده، بر اساس محل تولد.', 'له ویکي‌ډېټا، د زېږېدو د ځای له مخې.'],
  'Showing {a} of {b}: the best documented (most Wikipedia languages), up to {c} from each era of birth, so earlier centuries aren’t crowded out.':
    ['نمایش {a} از {b}: آن‌هایی که بهتر ثبت شده‌اند (بیشترین زبان‌های ویکی‌پدیا)، تا {c} نفر از هر دوره تولد، تا سده‌های پیشین گم نشوند.',
     'له {b} څخه {a} ښودل کېږي: هغه چې ښه ثبت شوې (د ویکي‌پېډیا ډېرې ژبې)، د زېږېدو له هرې دورې تر {c} پورې، چې پخوانۍ پېړۍ ورکې نه شي.'],
  'Missing someone?': ['کسی جا مانده؟', 'څوک پاتې دي؟'],
  'Add her to Wikidata': ['او را به ویکی‌داده بیفزایید', 'هغه ویکي‌ډېټا ته ورزیاته کړئ'],
  'and she appears here on the next update.': ['و در به‌روزرسانی بعدی این‌جا دیده می‌شود.', 'او په راتلونکي تازه کېدو کې به دلته ښکاره شي.'],
  'Search {n} women…': ['جستجو در {n} زن…', 'په {n} ښځو کې لټون…'],
  'Loading…': ['در حال بارگذاری…', 'پورته کېږي…'],
  'No women born here have a mapped birthplace on Wikidata yet.': ['هنوز هیچ زنی که این‌جا زاده شده، در ویکی‌داده محل تولد نقشه‌دار ندارد.', 'تر اوسه په ویکي‌ډېټا کې دلته د زېږېدلې هېڅ ښځې د زېږېدو ځای پر نقشه نشته.'],
  '{a} of {b} alive in {span}': ['{a} از {b} زنده در {span}', 'له {b} څخه {a} په {span} کې ژوندۍ'],
  '…and {n} more. Search to narrow down.': ['…و {n} نفر دیگر. برای محدود کردن جستجو کنید.', '…او {n} نورې. د لنډولو لپاره لټون وکړئ.'],
  'No matches.': ['چیزی پیدا نشد.', 'هېڅ ونه موندل شو.'],
  'None of the women on the map from here were alive then.': ['هیچ‌یک از زنان این‌جا روی نقشه در آن زمان زنده نبودند.', 'له دې ځایه پر نقشه هېڅ ښځه هغه وخت ژوندۍ نه وه.'],
  // laws
  'Laws in {y} · World Bank': ['قوانین در {y} · بانک جهانی', 'په {y} کې قوانین · نړیوال بانک'],
  'Previous year': ['سال قبل', 'تېر کال'],
  'Next year': ['سال بعد', 'بل کال'],
  'Year of laws': ['سال قوانین', 'د قوانینو کال'],
  'Not guaranteed in {y} ({n})': ['تضمین‌نشده در {y} ({n})', 'په {y} کې نه دي تضمین شوي ({n})'],
  'Law: {x}': ['قانون: {x}', 'قانون: {x}'],
  'No law found that guarantees this': ['قانونی که این را تضمین کند پیدا نشد', 'داسې قانون ونه موندل شو چې دا تضمین کړي'],
  'In {y} the World Bank found no legal gaps in the areas it measures.': ['در {y} بانک جهانی در حوزه‌هایی که می‌سنجد کمبود حقوقی نیافت.', 'په {y} کې نړیوال بانک په هغو برخو کې چې اندازه کوي، هېڅ حقوقي تشه ونه موندله.'],
  'How the law changed ({n})': ['قانون چگونه تغییر کرد ({n})', 'قانون څنګه بدل شو ({n})'],
  'After {y}': ['پس از {y}', 'له {y} وروسته'],
  'No changes on the World Bank’s questions since {y}.': ['از {y} تاکنون در پرسش‌های بانک جهانی تغییری نبوده است.', 'له {y} راهیسې د نړیوال بانک په پوښتنو کې بدلون نه دی راغلی.'],
  'The World Bank’s newer 2025 measure': ['سنجه جدیدتر ۲۰۲۵ بانک جهانی', 'د نړیوال بانک نوې ۲۰۲۵ پیمانه'],
  'The World Bank has no yearly data for {name}.': ['بانک جهانی برای {name} داده سالانه ندارد.', 'نړیوال بانک د {name} لپاره کلني معلومات نه لري.'],
  'The World Bank published no update for {y}; these are the {z} figures.': ['بانک جهانی برای {y} به‌روزرسانی منتشر نکرد؛ این‌ها ارقام {z} هستند.', 'نړیوال بانک د {y} لپاره تازه معلومات خپاره نه کړل؛ دا د {z} شمېرې دي.'],
  'Figures for {name} are the World Bank’s for the whole United Kingdom.': ['ارقام {name} همان ارقام بانک جهانی برای کل بریتانیا است.', 'د {name} شمېرې د ټول برتانیې لپاره د نړیوال بانک شمېرې دي.'],
  'The World Bank scores the laws that apply in each country’s main business city (for the United States, New York City), so state or regional laws elsewhere may differ.':
    ['بانک جهانی قوانین شهر اصلی تجاری هر کشور را می‌سنجد (برای ایالات متحده، شهر نیویورک)، پس قوانین ایالتی یا منطقه‌ای جاهای دیگر ممکن است فرق کند.',
     'نړیوال بانک د هر هېواد د اصلي سوداګریز ښار قوانین ارزوي (د متحده ایالاتو لپاره نیویارک ښار)، نو په نورو ځایونو کې ایالتي یا سیمه‌ییز قوانین ښايي توپیر ولري.'],
  'Legal equality score over time': ['امتیاز برابری حقوقی در گذر زمان', 'د وخت په اوږدو کې د حقوقي برابرۍ نمره'],
  // World Bank areas
  'Mobility': ['آزادی رفت‌وآمد', 'د تګ راتګ آزادي'],
  'Workplace': ['محل کار', 'د کار ځای'],
  'Pay': ['دستمزد', 'معاش'],
  'Marriage': ['ازدواج', 'واده'],
  'Parenthood': ['پدری و مادری', 'مور او پلارتوب'],
  'Entrepreneurship': ['کارآفرینی', 'سوداګري'],
  'Assets': ['دارایی', 'شتمني'],
  'Pension': ['حقوق بازنشستگی', 'تقاعد'],
  // what's missing
  'What’s missing': ['چه چیزی کم است', 'څه کم دي'],
  '{p} of people recorded are men': ['{p} از افراد ثبت‌شده مرد هستند', 'د ثبت شوو خلکو {p} نارینه دي'],
  "{n} women can't be placed": ['{n} زن را نمی‌شود روی نقشه گذاشت', '{n} ښځې پر نقشه نه شي ایښودل کېدای'],
  "{n} women from the UK can't be placed": ['{n} زن از بریتانیا را نمی‌شود روی نقشه گذاشت', 'له برتانیې {n} ښځې پر نقشه نه شي ایښودل کېدای'],
  '{n} not in {lang}': ['{n} نفر در {lang} نیست', '{n} په {lang} کې نشته'],
  'Who gets remembered': ['چه کسی به یاد می‌ماند', 'څوک په یاد پاتې کېږي'],
  'Of the {n} people on Wikidata born in {name} whose sex is recorded, {w} are women ({p}). By century of birth:':
    ['از {n} نفری که در ویکی‌داده زاده {name} هستند و جنسیتشان ثبت شده، {w} نفر زن هستند ({p}). بر اساس سده تولد:',
     'په ویکي‌ډېټا کې د {name} له {n} زېږېدلو خلکو چې جنس یې ثبت دی، {w} ښځې دي ({p}). د زېږېدو د پېړۍ له مخې:'],
  'Wikidata records almost no one born here.': ['ویکی‌داده تقریباً کسی را که این‌جا زاده شده ثبت نکرده است.', 'ویکي‌ډېټا نږدې هېڅوک چې دلته زېږېدلي ثبت کړي نه دي.'],
  'Women not on this map': ['زنانی که روی این نقشه نیستند', 'هغه ښځې چې پر دې نقشه نشته'],
  '{n} women who are citizens of {name} are on Wikidata with no birthplace that has coordinates, so they can’t be drawn here.':
    ['{n} زن که شهروند {name} هستند در ویکی‌داده محل تولدِ دارای مختصات ندارند، پس این‌جا نشان داده نمی‌شوند.',
     '{n} ښځې چې د {name} اتباع دي، په ویکي‌ډېټا کې د زېږېدو داسې ځای نه لري چې مختصات ولري، نو دلته نه شي ښودل کېدای.'],
  'See the list': ['فهرست را ببینید', 'لېست وګورئ'],
  'and add where they were born.': ['و محل تولدشان را بیفزایید.', 'او د زېږېدو ځای یې ورزیات کړئ.'],
  'Every woman on Wikidata with this citizenship has a mapped birthplace.': ['هر زن با این تابعیت در ویکی‌داده محل تولد نقشه‌دار دارد.', 'په ویکي‌ډېټا کې د دې تابعیت هره ښځه پر نقشه د زېږېدو ځای لري.'],
  'Worldwide, {n} women on Wikidata have neither a birthplace nor a citizenship, so they belong to no country at all.':
    ['در سراسر جهان، {n} زن در ویکی‌داده نه محل تولد دارند و نه تابعیت، پس به هیچ کشوری تعلق ندارند.',
     'په ټوله نړۍ کې، په ویکي‌ډېټا کې {n} ښځې نه د زېږېدو ځای لري او نه تابعیت، نو هېڅ هېواد پورې اړه نه لري.'],
  'the United Kingdom': ['بریتانیا', 'برتانیه'],
  'Not on {lang} Wikipedia ({n})': ['در ویکی‌پدیای {lang} نیست ({n})', 'په {lang} ویکي‌پېډیا کې نشته ({n})'],
  '{n} of the {m} women from {name} with articles in five or more languages have none in {lang}. The best known:':
    ['{n} نفر از {m} زن اهل {name} که در پنج زبان یا بیشتر مقاله دارند، در {lang} مقاله ندارند. سرشناس‌ترین‌ها:',
     'د {name} له هغو {m} ښځو چې په پنځو یا ډېرو ژبو مقالې لري، {n} یې په {lang} کې مقاله نه لري. تر ټولو نامتو:'],
  'translate': ['ترجمه', 'ژباړه'],
  'Missing details': ['جزئیات ناقص', 'نیمګړي جزییات'],
  'Among the {n} women on the map here:': ['از میان {n} زن روی نقشه این‌جا:', 'دلته پر نقشه د {n} ښځو له منځه:'],
  'have no birth year, so they only appear under “All time”': ['سال تولد ندارند، پس فقط در «همه زمان‌ها» دیده می‌شوند', 'د زېږېدو کال نه لري، نو یوازې په «ټول وختونه» کې ښکاري'],
  'were born before 1900 but have no death date': ['پیش از ۱۹۰۰ زاده شده‌اند اما تاریخ مرگ ندارند', 'له ۱۹۰۰ مخکې زېږېدلې خو د مړینې نېټه نه لري'],
  'have no picture': ['تصویر ندارند', 'انځور نه لري'],
  'is the Wikipedia project that writes the missing articles about women. Anything added to Wikidata shows up here at the next weekly update.':
    ['پروژه ویکی‌پدیاست که مقاله‌های کم‌بود درباره زنان را می‌نویسد. هر چه به ویکی‌داده افزوده شود، در به‌روزرسانی هفتگی بعدی این‌جا دیده می‌شود.',
     'د ویکي‌پېډیا هغه پروژه ده چې د ښځو په اړه ورکې مقالې لیکي. هر څه چې ویکي‌ډېټا ته ورزیات شي، په راتلونکي اونیز تازه کېدو کې به دلته ښکاره شي.'],
  'Women in Red': ['زنان در سرخ', 'ښځې په سور کې'],
  // compare
  'Comparing': ['مقایسه', 'پرتله'],
  'Legal equality {y}': ['برابری حقوقی {y}', 'حقوقي برابري {y}'],
  'All women could vote': ['همه زنان حق رأی داشتند', 'ټولو ښځو د رایې حق درلود'],
  'Women on Wikidata': ['زنان در ویکی‌داده', 'ښځې په ویکي‌ډېټا کې'],
  'Women’s share of people recorded': ['سهم زنان از افراد ثبت‌شده', 'د ثبت شوو خلکو کې د ښځو برخه'],
  'By area': ['بر اساس حوزه', 'د برخې له مخې'],
  'Where the law differed in {y} ({n})': ['جاهایی که قانون در {y} فرق داشت ({n})', 'چېرته چې قانون په {y} کې توپیر درلود ({n})'],
  'In {y} their laws matched on every question the World Bank asks.': ['در {y} قوانین آن‌ها در همه پرسش‌های بانک جهانی یکسان بود.', 'په {y} کې د دوی قوانین د نړیوال بانک په ټولو پوښتنو کې یو شان وو.'],
  'The World Bank has no yearly data for one of these countries.': ['بانک جهانی برای یکی از این کشورها داده سالانه ندارد.', 'نړیوال بانک د دې هېوادونو څخه د یوه لپاره کلني معلومات نه لري.'],
  'since {y} ': ['از {y} ', 'له {y} راهیسې '],
  // woman, story
  '← Back': ['→ بازگشت', '→ بېرته'],
  'Improve on Wikidata': ['در ویکی‌داده بهتر کنید', 'په ویکي‌ډېټا کې یې ښه کړئ'],
  'Read on Wikipedia': ['در ویکی‌پدیا بخوانید', 'په ویکي‌پېډیا کې یې ولولئ'],
  'No Wikipedia article in this language yet': ['هنوز مقاله‌ای در ویکی‌پدیا به این زبان نیست', 'تر اوسه په دې ژبه د ویکي‌پېډیا مقاله نشته'],
  'Summary from Wikipedia (CC BY-SA 4.0)': ['خلاصه از ویکی‌پدیا (CC BY-SA 4.0)', 'لنډیز له ویکي‌پېډیا (CC BY-SA 4.0)'],
  'Image:': ['تصویر:', 'انځور:'],
  '(see file page for author and licence)': ['(برای نویسنده و مجوز صفحه پرونده را ببینید)', '(د لیکوال او جواز لپاره د دوتنې پاڼه وګورئ)'],
  'born {y}': ['زاده {y}', 'زېږېدلې {y}'],
  'c. {y}': ['حدود {y}', 'شاوخوا {y}'],
  'Video interview': ['مصاحبه ویدیویی', 'ویډیويي مرکه'],
  'Audio story': ['داستان صوتی', 'غږیزه کیسه'],
  'Written testimony': ['روایت نوشته‌شده', 'لیکلې شاهدي'],
  'Story': ['داستان', 'کیسه'],
  'Recording to come': ['ضبط به‌زودی', 'ثبت به ژر راشي'],
  'Voice altered to protect the narrator': ['صدا برای محافظت از راوی تغییر داده شده', 'د راوي د ساتنې لپاره غږ بدل شوی'],
  'location shown by region only': ['محل فقط در سطح منطقه نشان داده شده', 'ځای یوازې د سیمې په کچه ښودل شوی'],
};
