import { formatIDR } from './format.js';
import { addDays, getWeekRange, isDaily, normalizeWorkdays, parseDate, sumAmount, toDateStr } from './budget.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const inRange = (transactions, start, end) => transactions.filter((tx) => tx.date >= start && tx.date <= end);

export const getDailySeries = (transactions, weeklyBudget, workdayIndexes, now = new Date()) => {
    const workdays = normalizeWorkdays(workdayIndexes);
    const today = toDateStr(now);
    const { start, end } = getWeekRange(now);
    const monday = parseDate(start);
    const incidental = sumAmount(inRange(transactions, start, end).filter((tx) => !isDaily(tx)));
    const target = Math.round(Math.max(weeklyBudget - incidental, 0) / workdays.length);

    return Array.from({ length: 7 }, (_, index) => {
        const date = toDateStr(addDays(monday, index));
        const dayTransactions = transactions.filter((tx) => tx.date === date);
        return {
            date,
            index,
            spent: sumAmount(dayTransactions.filter(isDaily)),
            incidental: sumAmount(dayTransactions.filter((tx) => !isDaily(tx))),
            target: workdays.includes(index) ? target : 0,
            isToday: date === today
        };
    });
};

export const getCategoryTotals = (transactions, start, end) => {
    const totals = new Map();
    inRange(transactions, start, end).forEach((tx) => {
        totals.set(tx.category, (totals.get(tx.category) ?? 0) + Number(tx.amount));
    });
    return [...totals].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total);
};

export const getWeeklyTotals = (transactions, count = 6, now = new Date()) => {
    const currentMonday = parseDate(getWeekRange(now).start);
    return Array.from({ length: count }, (_, index) => {
        const start = toDateStr(addDays(currentMonday, -7 * (count - 1 - index)));
        const end = toDateStr(addDays(parseDate(start), 6));
        return { start, end, spent: sumAmount(inRange(transactions, start, end)), isCurrent: index === count - 1 };
    });
};

export const compareWeeks = (transactions, now = new Date()) => {
    const currentStart = parseDate(getWeekRange(now).start);
    const elapsed = Math.round((parseDate(toDateStr(now)) - currentStart) / DAY_MS);
    const previousStart = addDays(currentStart, -7);
    const range = (monday) => [toDateStr(monday), toDateStr(addDays(monday, elapsed))];
    const [currentFrom, currentTo] = range(currentStart);
    const [previousFrom, previousTo] = range(previousStart);

    const current = sumAmount(inRange(transactions, currentFrom, currentTo));
    const previous = sumAmount(inRange(transactions, previousFrom, previousTo));
    const currentByCategory = new Map(getCategoryTotals(transactions, currentFrom, currentTo).map((row) => [row.category, row.total]));
    const previousByCategory = new Map(getCategoryTotals(transactions, previousFrom, previousTo).map((row) => [row.category, row.total]));
    const categories = [...new Set([...currentByCategory.keys(), ...previousByCategory.keys()])]
        .map((category) => ({
            category,
            current: currentByCategory.get(category) ?? 0,
            previous: previousByCategory.get(category) ?? 0
        }))
        .sort((a, b) => Math.max(b.current, b.previous) - Math.max(a.current, a.previous));

    return {
        elapsedDays: elapsed + 1,
        current,
        previous,
        previousFull: sumAmount(inRange(transactions, previousFrom, toDateStr(addDays(previousStart, 6)))),
        delta: current - previous,
        percent: previous > 0 ? Math.round(((current - previous) / previous) * 100) : null,
        categories
    };
};

const HISTORY_WEEKS = 4;
const RECURRING_WEEKS = 8;

const incidentalOf = (transactions, start, end) => inRange(transactions, start, end).filter((tx) => !isDaily(tx));

const findRecurring = (transactions, currentMonday) => {
    const from = toDateStr(addDays(currentMonday, -7 * (RECURRING_WEEKS - 1)));
    const weeksByTitle = new Map();
    incidentalOf(transactions, from, toDateStr(addDays(currentMonday, 6))).sort((x, y) => x.date.localeCompare(y.date)).forEach((tx) => {
        const key = tx.title.trim().toLowerCase();
        const entry = weeksByTitle.get(key) ?? { weeks: new Set() };
        entry.title = tx.title.trim();
        entry.weeks.add(getWeekRange(parseDate(tx.date)).start);
        weeksByTitle.set(key, entry);
    });
    const [best] = [...weeksByTitle.values()].filter((entry) => entry.weeks.size >= 2).sort((a, b) => b.weeks.size - a.weeks.size);
    return best ? { title: best.title, weeks: best.weeks.size } : null;
};

const buildTip = ({ items, total, share, perDayCut, average, recurring }, weeklyBudget) => {
    const percent = Math.round(share * 100);
    const cut = formatIDR(perDayCut);
    let tip;
    if (!items.length) {
        tip = average > 0
            ? `Belum ada pengeluaran non-harian minggu ini. Rata-rata ${formatIDR(average)} per minggu, sisakan ruang untuk keperluan insidental.`
            : 'Belum ada pengeluaran non-harian minggu ini, jatah harian masih utuh.';
    } else if (total > weeklyBudget) {
        tip = 'Non-harian melebihi batas mingguan sehingga jatah harian jadi Rp 0. Tunda pembelian yang tidak mendesak atau naikkan batas pengeluaran.';
    } else if (share >= 0.4) {
        tip = `Non-harian memakan ${percent}% batas minggu ini dan menurunkan jatah harian ${cut} per hari. Tunda yang tidak mendesak ke minggu depan.`;
    } else if (average > 0 && total > average * 1.5) {
        tip = `Lebih tinggi dari rata-rata ${formatIDR(average)} per minggu, jatah harian turun ${cut} per hari. Pastikan pengeluaran ini memang perlu.`;
    } else if (share >= 0.25) {
        tip = `Cukup besar (${percent}% dari batas), jatah harian turun ${cut} per hari.`;
    } else {
        tip = `Masih ringan (${percent}% dari batas), jatah harian turun ${cut} per hari.`;
    }
    return recurring
        ? `${tip} "${recurring.title}" rutin muncul di ${recurring.weeks} dari ${RECURRING_WEEKS} minggu terakhir, alokasikan dananya sejak awal minggu.`
        : tip;
};

export const getIncidentalInsight = (transactions, weeklyBudget, workdayIndexes, now = new Date()) => {
    const workdays = normalizeWorkdays(workdayIndexes);
    const { start, end } = getWeekRange(now);
    const monday = parseDate(start);
    const items = incidentalOf(transactions, start, end).sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id));
    const total = sumAmount(items);

    const firstDate = transactions.map((tx) => tx.date).sort()[0];
    const historyWeeks = firstDate
        ? Math.min(HISTORY_WEEKS, Math.round((monday - parseDate(getWeekRange(parseDate(firstDate)).start)) / (7 * DAY_MS)))
        : 0;
    const previousTotal = Array.from({ length: historyWeeks }, (_, index) => {
        const weekStart = addDays(monday, -7 * (index + 1));
        return sumAmount(incidentalOf(transactions, toDateStr(weekStart), toDateStr(addDays(weekStart, 6))));
    }).reduce((sum, value) => sum + value, 0);

    const insight = {
        items,
        total,
        share: weeklyBudget > 0 ? total / weeklyBudget : 0,
        perDayCut: Math.round(Math.min(total, weeklyBudget) / workdays.length),
        average: historyWeeks ? Math.round(previousTotal / historyWeeks) : null,
        recurring: findRecurring(transactions, monday)
    };
    return { ...insight, tip: buildTip(insight, weeklyBudget) };
};
