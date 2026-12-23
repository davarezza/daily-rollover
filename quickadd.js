import { parseDate, toDateStr } from './budget.js';

const DEFAULT_CATEGORY = 'Lainnya';
const MAX_AMOUNT = 1000000000;
const MAX_TITLE = 80;

const MONTHS = {
    jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5,
    jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, agt: 8, ags: 8, agus: 8, agustus: 8,
    sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, nop: 11, november: 11, des: 12, desember: 12
};
const MONTH_PATTERN = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const UNITS = { rb: 1000, ribu: 1000, k: 1000, jt: 1000000, juta: 1000000 };

const KEYWORDS = {
    'Makanan & Minuman': ['makan', 'nasi', 'mie', 'mi', 'bakso', 'soto', 'ayam', 'bebek', 'ikan', 'lele', 'sate', 'kopi', 'teh', 'es', 'jus', 'minum', 'sarapan', 'jajan', 'snack', 'roti', 'kue', 'gorengan', 'warteg', 'geprek', 'burger', 'pizza', 'boba', 'seblak', 'martabak', 'cilok', 'lauk', 'sayur', 'buah', 'air mineral', 'galon', 'susu', 'bubur', 'gado', 'pecel', 'kebab', 'donat', 'cemilan', 'camilan', 'kantin', 'resto', 'cafe', 'kafe'],
    'Transportasi': ['ojek', 'ojol', 'grab', 'gojek', 'gocar', 'maxim', 'bensin', 'pertamax', 'pertalite', 'solar', 'parkir', 'tol', 'angkot', 'bus', 'kereta', 'krl', 'mrt', 'lrt', 'transjakarta', 'busway', 'taksi', 'travel', 'ongkos', 'e-toll', 'etoll', 'servis motor', 'tambal ban'],
    'Belanja': ['belanja', 'baju', 'kaos', 'kemeja', 'celana', 'jaket', 'sepatu', 'sandal', 'tas', 'skincare', 'sabun', 'shampo', 'sampo', 'odol', 'tokopedia', 'shopee', 'lazada', 'ongkir', 'alat tulis', 'buku', 'pulpen', 'charger', 'kabel', 'earphone', 'minimarket', 'indomaret', 'alfamart', 'supermarket'],
    'Tagihan': ['listrik', 'token', 'pln', 'wifi', 'internet', 'pulsa', 'paket data', 'kuota', 'kos', 'kost', 'sewa', 'pdam', 'bpjs', 'cicilan', 'angsuran', 'asuransi', 'spp', 'ukt', 'langganan', 'iuran', 'pajak'],
    'Hiburan': ['nonton', 'bioskop', 'film', 'game', 'netflix', 'spotify', 'youtube', 'konser', 'karaoke', 'wisata', 'liburan', 'billiard', 'biliar', 'tiket', 'top up', 'topup', 'playstation', 'ps5']
};
const STOP_WORDS = new Set(['beli', 'bayar', 'buat', 'untuk', 'dan', 'sama', 'yang', 'ini', 'itu', 'dari', 'di', 'ke', 'the', 'tadi', 'pagi', 'siang', 'sore', 'malam']);

const TYPE_FLAG = /\b(?:non[\s-]?harian|insidental|incidental)\b/i;
const AMOUNT = /(?:\brp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt|juta)?(?![a-z\d])/gi;

const monthNumber = (name) => MONTHS[name.toLowerCase()];

const DATE_RULES = [
    {
        pattern: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/,
        resolve: (m) => ({ year: +m[1], month: +m[2], day: +m[3] })
    },
    {
        pattern: new RegExp(`\\b(?:tanggal|tgl)\\.?\\s*(\\d{1,2})(?:\\s*[/-]\\s*(\\d{1,2})(?:\\s*[/-]\\s*(\\d{4}))?|\\s+(${MONTH_PATTERN})\\b(?:\\s+(\\d{4}))?)?`, 'i'),
        resolve: (m) => ({
            day: +m[1],
            month: m[2] ? +m[2] : m[4] ? monthNumber(m[4]) : null,
            year: m[3] ? +m[3] : m[5] ? +m[5] : null
        })
    },
    {
        pattern: new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_PATTERN})\\b(?:\\s+(\\d{4}))?`, 'i'),
        resolve: (m) => ({ day: +m[1], month: monthNumber(m[2]), year: m[3] ? +m[3] : null })
    },
    {
        pattern: /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/,
        resolve: (m) => ({ day: +m[1], month: +m[2], year: m[3] ? +m[3] : null })
    },
    { pattern: /\b(\d+)\s*hari\s*(?:yang\s*)?lalu\b/i, resolve: (m) => ({ ago: +m[1] }) },
    { pattern: /\b(?:kemarin|kemaren|kmrn)\b/i, resolve: () => ({ ago: 1 }) },
    { pattern: /\bhari\s+ini\b/i, resolve: () => ({ ago: 0 }) }
];

const makeDate = (year, month, day) => {
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
};

const latestPast = (spec, today) => {
    const candidates = [];
    if (spec.month) {
        for (let back = 0; back < 8; back++) candidates.push(makeDate(today.getFullYear() - back, spec.month, spec.day));
    } else {
        for (let back = 0; back < 12; back++) {
            const base = new Date(today.getFullYear(), today.getMonth() - back, 1);
            candidates.push(makeDate(base.getFullYear(), base.getMonth() + 1, spec.day));
        }
    }
    return candidates.find((date) => date && date <= today) ?? null;
};

const resolveDate = (spec, today) => {
    if (spec.ago !== undefined) {
        const date = new Date(today);
        date.setDate(date.getDate() - spec.ago);
        return date;
    }
    if (spec.year) return makeDate(spec.year, spec.month, spec.day);
    return latestPast(spec, today);
};

const extractDate = (text, today) => {
    for (const rule of DATE_RULES) {
        const match = rule.pattern.exec(text);
        if (!match) continue;
        const rest = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
        const date = resolveDate(rule.resolve(match), today);
        if (!date) return { error: 'Tanggal tidak valid', rest };
        if (date > today) return { error: 'Tanggal tidak boleh di masa depan', rest };
        return { date: toDateStr(date), rest };
    }
    return { date: toDateStr(today), rest: text };
};

const toAmount = (digits, unit, hasRp) => {
    if (unit) {
        if (!/^\d+(?:[.,]\d+)?$/.test(digits)) return null;
        return Math.round(parseFloat(digits.replace(',', '.')) * UNITS[unit.toLowerCase()]);
    }
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(digits)) return Number(digits.replace(/[.,]/g, ''));
    if (!/^\d+$/.test(digits)) return null;
    const value = Number(digits);
    return hasRp || value >= 1000 ? value : null;
};

const extractAmount = (text) => {
    const found = [...text.matchAll(AMOUNT)]
        .map((match) => ({ match, amount: toAmount(match[1], match[2], /^rp/i.test(match[0])) }))
        .filter((item) => item.amount > 0 && item.amount <= MAX_AMOUNT);
    const last = found.at(-1);
    if (!last) return null;
    const { match, amount } = last;
    return { amount, rest: `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}` };
};

const toTitle = (text) => text
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;\-–]+|[\s,.:;\-–]+$/g, '')
    .split(' ')
    .map((word) => (word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()))
    .join(' ');

const tokens = (title) => title.toLowerCase().split(/[^a-z]+/).filter((word) => word.length >= 3 && !STOP_WORDS.has(word));

const matchesKeyword = (title, keyword) => new RegExp(`(^|[^a-z])${keyword}($|[^a-z])`).test(title);

const guessFromKeywords = (title, categories) => {
    const lower = title.toLowerCase();
    const scored = Object.entries(KEYWORDS)
        .filter(([category]) => categories.includes(category))
        .map(([category, words]) => [category, words.filter((word) => matchesKeyword(lower, word)).length])
        .filter(([, score]) => score > 0)
        .sort((a, b) => b[1] - a[1]);
    return scored[0]?.[0] ?? null;
};

const guessFromHistory = (title, history, categories) => {
    const normalized = title.toLowerCase();
    const known = history.filter((item) => categories.includes(item.category));
    const exact = known.find((item) => item.title.trim().toLowerCase() === normalized);
    if (exact) return { category: exact.category, type: exact.type, source: 'history' };

    const words = new Set(tokens(title));
    const votes = new Map();
    known.forEach((item) => {
        const shared = tokens(item.title).filter((word) => words.has(word)).length;
        if (shared) votes.set(item.category, (votes.get(item.category) ?? 0) + shared);
    });
    const [best] = [...votes].sort((a, b) => b[1] - a[1]);
    return best ? { category: best[0], source: 'history' } : null;
};

export const parseQuickText = (input, { now = new Date(), history = [], categories }) => {
    const raw = input.trim();
    if (!raw) return { empty: true };

    const today = parseDate(toDateStr(now));
    const dated = extractDate(raw, today);
    if (dated.error) return { error: dated.error };

    const weeklyFlag = TYPE_FLAG.test(dated.rest);
    const priced = extractAmount(dated.rest.replace(new RegExp(TYPE_FLAG, 'gi'), ' '));
    if (!priced) return { error: 'Nominal belum terbaca, contoh: 12rb atau 12.000' };

    const title = toTitle(priced.rest.replace(/\brp\b\.?/gi, ' ')).slice(0, MAX_TITLE).trim();
    if (!title) return { error: 'Nama pengeluaran belum ada' };

    const fromHistory = guessFromHistory(title, history, categories);
    const fromKeywords = fromHistory ? null : guessFromKeywords(title, categories);
    const fallback = categories.includes(DEFAULT_CATEGORY) ? DEFAULT_CATEGORY : categories[0];

    return {
        title,
        amount: priced.amount,
        date: dated.date,
        category: fromHistory?.category ?? fromKeywords ?? fallback,
        categorySource: fromHistory ? 'history' : fromKeywords ? 'keyword' : 'default',
        type: weeklyFlag || fromHistory?.type === 'weekly' ? 'weekly' : 'daily'
    };
};
