export const money = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const signedMoney = (value: number) => (value > 0 ? "+" : "") + money(value);
export const percent = (value: number, digits = 2) => `${value.toFixed(digits)}%`;
export const signedPercent = (value: number, digits = 2) => (value > 0 ? "+" : "") + percent(value, digits);
export const day = (date: string) => new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const time = (date: string) => new Date(date).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** Text colour for a gain or a loss. Zero is neither. */
export const tone = (value: number) => (value > 0 ? "text-up" : value < 0 ? "text-down" : "text-muted");
