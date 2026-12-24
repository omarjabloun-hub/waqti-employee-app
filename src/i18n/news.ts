/* Titles that say the news. Each part of the page opens with what the person
   has to know ("Vous travaillez demain de 22:00 à 06:00."), not with its name.
   The same sentences as the web app (apps/app/src/news.ts). */
import { arForm, type Lang } from "./strings";

const pick = (lang: Lang, fr: string, ar: string) => (lang === "ar" ? ar : fr);
/** A number and its unit stay on one line. */
const nb = (s: string) => s.replace(/ /g, "\u00a0");

export const news = {
  /** `day` is 0 for today, 1 for tomorrow, else the weekday's name. */
  nextShift: (day: 0 | 1 | string, from: string, to: string, lang: Lang) =>
    pick(lang, `Vous travaillez ${day === 0 ? "aujourd'hui" : day === 1 ? "demain" : day} ${nb(`de ${from}`)} ${nb(`à ${to}`)}.`, `تعمل ${day === 0 ? "اليوم" : day === 1 ? "غدًا" : `يوم ${day}`} ${nb(`من ${from}`)} ${nb(`إلى ${to}`)}.`),
  noShift: (lang: Lang) => pick(lang, "Rien n'est prévu pour l'instant.", "لا شيء مبرمج حاليًا."),
  weekDone: (lang: Lang) => pick(lang, "Votre semaine est terminée.", "انتهى أسبوع عملك."),
  workedWeek: (time: string, past: boolean, lang: Lang) =>
    pick(lang, `Vous avez travaillé ${nb(time)} ${past ? "la semaine dernière" : "cette semaine"}.`, `اشتغلت ${nb(time)} ${past ? "الأسبوع الماضي" : "هذا الأسبوع"}.`),
  daysToFix: (n: number, lang: Lang) =>
    lang === "fr"
      ? n === 1 ? "Une journée est à corriger." : `${n} journées sont à corriger.`
      : { one: "يوم واحد يحتاج تصحيحًا.", two: "يومان يحتاجان تصحيحًا.", few: `${n} أيام تحتاج تصحيحًا.`, many: `${n} يومًا تحتاج تصحيحًا.` }[arForm(n)],
  daysLeft: (n: number, lang: Lang) =>
    lang === "fr"
      ? n <= 0
        ? "Il ne vous reste plus de congé."
        : `Il vous reste ${String(n).replace(".", ",")}\u00a0${n < 2 ? "jour" : "jours"} de congé.`
      : n <= 0
        ? "لم يبق لك رصيد إجازة."
        : `بقي لك ${n === 1 ? "يوم واحد" : n === 2 ? "يومان" : Number.isInteger(n) && arForm(n) === "few" ? `${n} أيام` : `${n} يومًا`} من الإجازة.`,
};
