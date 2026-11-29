/** Склейка классов: falsy-значения отбрасываются. */
export const cn = (...parts: Array<string | false | null | undefined>): string => parts.filter(Boolean).join(" ");
