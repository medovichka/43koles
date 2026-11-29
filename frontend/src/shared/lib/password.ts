/** Клиентская оценка пароля: подсказка пользователю. Окончательное решение — за сервером (≥ 10 символов, словарь распространённых). */
export const MIN_PASSWORD_LENGTH = 10;
const COMMON = new Set(["password", "password1", "password123", "qwerty", "qwerty123", "qwertyuiop", "1234567890", "12345678910", "123456789", "12345678",
  "1q2w3e4r", "1q2w3e4r5t", "iloveyou", "letmein", "welcome", "admin", "admin123", "пароль", "пароль123", "йцукенгшщз", "привет123", "abc123", "abcd1234", "11111111", "123123123"]);

export interface PasswordCheck {
  /** 0..4 */
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  problems: string[];
}

export function checkPassword(password: string, context: { email?: string; names?: string[] } = {}): PasswordCheck {
  const problems: string[] = [];
  const low = password.toLowerCase();
  if (password.length < MIN_PASSWORD_LENGTH) problems.push(`Минимум ${MIN_PASSWORD_LENGTH} символов`);
  if (password.length > 128) problems.push("Не длиннее 128 символов");
  if (COMMON.has(low)) problems.push("Слишком распространённый пароль");
  if (new Set(password).size < 4 && password.length > 0) problems.push("Слишком мало различных символов");
  const local = context.email?.split("@")[0]?.toLowerCase() ?? "";
  if (local.length >= 4 && low.includes(local)) problems.push("Не используйте часть e-mail");
  if ((context.names ?? []).some((n) => n.length >= 4 && low.includes(n.toLowerCase()))) problems.push("Не используйте своё имя");

  let score = 0;
  if (password.length >= MIN_PASSWORD_LENGTH) score++;
  if (password.length >= 14) score++;
  const classes = [/[a-zа-яё]/, /[A-ZА-ЯЁ]/, /\d/, /[^\w\sа-яёА-ЯЁ]/].filter((r) => r.test(password)).length;
  if (classes >= 3) score++;
  if (classes === 4 && password.length >= 12) score++;
  if (problems.length) score = Math.min(score, 1);
  const s = Math.min(4, score) as PasswordCheck["score"];
  return { score: s, label: ["Очень слабый", "Слабый", "Средний", "Хороший", "Надёжный"][s]!, problems };
}

export const isPasswordAcceptable = (p: string, ctx: Parameters<typeof checkPassword>[1] = {}): boolean => checkPassword(p, ctx).problems.length === 0;
