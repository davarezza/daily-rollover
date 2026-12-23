export const DEFAULT_WORKDAYS = [0, 1, 2, 3, 4];
export const DEFAULT_ALLOWANCE = 500000;
export const DEFAULT_BUDGET = 175000;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const pad = (number) => String(number).padStart(2, '0');

export const toDateStr = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const parseDate = (dateStr) => new Date(`${dateStr}T00:00:00`);

export const addDays = (date, days) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
};

export const getWeekRange = (date = new Date()) => {
    const monday = addDays(parseDate(toDateStr(date)), -((date.getDay() + 6) % 7));
    return { start: toDateStr(monday), end: toDateStr(addDays(monday, 6)) };
};

export const normalizeWorkdays = (indexes) => {
    const valid = [...new Set(Array.isArray(indexes) ? indexes : [])]
        .filter((index) => Number.isInteger(index) && index >= 0 && index <= 6)
        .sort((a, b) => a - b);
    return valid.length ? valid : DEFAULT_WORKDAYS;
};

export const sumAmount = (transactions) => transactions.reduce((total, tx) => total + Number(tx.amount), 0);

export const isDaily = (tx) => tx.type !== 'weekly';

export const INCIDENTAL_CAP_RATIO = 0.3;

export const splitIncidental = (weeklyBudget, incidental) => {
    const absorbed = Math.min(incidental, Math.round(weeklyBudget * INCIDENTAL_CAP_RATIO));
    return { absorbed, fromSavings: incidental - absorbed };
};

export const resolveSettings = (raw) => {
    const weeklyBudget = Number.isFinite(raw?.weeklyBudget) ? raw.weeklyBudget : DEFAULT_BUDGET;
    const weeklyAllowance = Number.isFinite(raw?.weeklyAllowance) ? raw.weeklyAllowance : Math.max(DEFAULT_ALLOWANCE, weeklyBudget);
    return { weeklyBudget, weeklyAllowance, workdays: normalizeWorkdays(raw?.workdays) };
};

const countPastWeeks = (pastTransactions, currentStart) => {
    if (!pastTransactions.length) return 0;
    const earliest = pastTransactions.map((tx) => tx.date).sort()[0];
    const firstWeekStart = getWeekRange(parseDate(earliest)).start;
    return Math.round((parseDate(currentStart) - parseDate(firstWeekStart)) / WEEK_MS);
};

export const calculateMetrics = (transactions, { weeklyBudget, weeklyAllowance }, workdayIndexes = DEFAULT_WORKDAYS, now = new Date()) => {
    const today = toDateStr(now);
    const { start, end } = getWeekRange(now);
    const workdays = normalizeWorkdays(workdayIndexes).map((index) => toDateStr(addDays(parseDate(start), index)));

    const weekTransactions = transactions.filter((tx) => tx.date >= start && tx.date <= end);
    const pastTransactions = transactions.filter((tx) => tx.date < start);
    const passedWorkdays = workdays.filter((day) => day < today);
    const isWorkday = workdays.includes(today);

    const dailyTransactions = weekTransactions.filter(isDaily);
    const weeklySpent = sumAmount(weekTransactions);
    const weeklyIncidental = weeklySpent - sumAmount(dailyTransactions);
    const { absorbed: incidentalAbsorbed, fromSavings: incidentalFromSavings } = splitIncidental(weeklyBudget, weeklyIncidental);
    const dailyPool = weeklyBudget - incidentalAbsorbed;
    const baseDaily = Math.round(dailyPool / workdays.length);
    const weeklyCounted = sumAmount(dailyTransactions) + incidentalAbsorbed;
    const weeklyRemaining = weeklyBudget - weeklyCounted;
    const pastWeeks = countPastWeeks(pastTransactions, start);
    const dailySpent = sumAmount(dailyTransactions.filter((tx) => tx.date === today));
    const dailyCarryOver = passedWorkdays.length * baseDaily
        - sumAmount(dailyTransactions.filter((tx) => passedWorkdays.includes(tx.date)));
    const dailyTarget = isWorkday ? baseDaily : 0;
    const dailyLimit = isWorkday ? baseDaily + dailyCarryOver : 0;
    const dailyRemaining = dailyLimit - dailySpent;

    return {
        today,
        workdays,
        isWorkday,
        workdayNumber: workdays.indexOf(today) + 1,
        remainingWorkdays: workdays.filter((day) => day > today).length,
        weeklyBudget,
        weeklyAllowance,
        weeklySpent,
        weeklyCounted,
        weeklyIncidental,
        incidentalAbsorbed,
        incidentalFromSavings,
        dailyPool,
        weeklyRemaining,
        weeklySavingsTarget: weeklyAllowance - weeklyBudget,
        savingsProjection: weeklyAllowance - weeklySpent,
        budgetOverrun: Math.max(weeklyCounted - weeklyBudget, 0),
        savingsCarryOver: pastWeeks * weeklyAllowance - sumAmount(pastTransactions),
        dailyTarget,
        dailyCarryOver,
        dailyLimit,
        dailySpent,
        dailyRemaining,
        spendLimit: isWorkday ? Math.min(dailyRemaining, weeklyRemaining) : 0
    };
};
